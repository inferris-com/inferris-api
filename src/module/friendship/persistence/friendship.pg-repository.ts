import { sql, type Selectable } from "kysely";
import type { DbExecutor } from "@/db/index.js";
import type { FriendRequests } from "@/db/types.js";
import { PlayerNotFoundError } from "@/module/player/player.errors.js";
import type { PaginationQuery } from "@/shared/pagination.schemas.js";
import { FriendshipSelfError } from "../friendship.errors.js";
import type {
  FriendshipAction,
  FriendshipChange,
  FriendshipRecord,
  FriendshipStatus,
} from "../friendship.records.js";
import type { FriendshipRepository } from "../friendship.repository.js";
import { resolveFriendshipTransition } from "../friendship.transitions.js";

function canonicalPair(playerId: string, otherPlayerId: string): [string, string] {
  if (playerId === otherPlayerId) throw new FriendshipSelfError();
  return playerId < otherPlayerId ? [playerId, otherPlayerId] : [otherPlayerId, playerId];
}

function toRecord(
  request: Selectable<FriendRequests>,
  acceptedAtMs: string | null = null,
): FriendshipRecord {
  const [low, high] = canonicalPair(request.requester_id, request.recipient_id);
  return {
    player_low_id: low,
    player_high_id: high,
    requested_by_player_id: request.requester_id,
    requested_at_ms: request.created_at_ms,
    accepted_at_ms: acceptedAtMs,
  };
}

export class FriendshipPgRepository implements FriendshipRepository {
  constructor(private readonly db: DbExecutor) {}

  async list(playerId: string, query: PaginationQuery & { status?: FriendshipStatus | undefined }) {
    playerId = playerId.toLowerCase();
    return this.db
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute(async (trx) => {
        await this.assertActivePlayer(trx, playerId);
        let base = this.activeRelationships(trx, playerId);
        if (query.status === "accepted") base = base.where("f.accepted_at_ms", "is not", null);
        if (query.status === "incoming" || query.status === "outgoing") {
          base = base
            .where("f.accepted_at_ms", "is", null)
            .where("f.requested_by_player_id", query.status === "incoming" ? "!=" : "=", playerId);
        }
        const rows = await base
          .selectAll("f")
          .orderBy(sql`COALESCE(f.accepted_at_ms, f.requested_at_ms)`, "desc")
          .orderBy("f.player_low_id")
          .orderBy("f.player_high_id")
          .limit(query.limit)
          .offset(query.offset)
          .execute();
        const count = await base
          .select(({ fn }) => fn.countAll<string>().as("total"))
          .executeTakeFirstOrThrow();
        return { rows, total: Number(count.total), limit: query.limit, offset: query.offset };
      });
  }

  async find(playerId: string, otherPlayerId: string): Promise<FriendshipRecord | undefined> {
    playerId = playerId.toLowerCase();
    otherPlayerId = otherPlayerId.toLowerCase();
    const [low, high] = canonicalPair(playerId, otherPlayerId);
    await this.assertActivePlayer(this.db, playerId);
    return this.findPair(this.db, playerId, low, high);
  }

  async mutate(
    playerId: string,
    otherPlayerId: string,
    action: FriendshipAction,
  ): Promise<FriendshipChange> {
    playerId = playerId.toLowerCase();
    otherPlayerId = otherPlayerId.toLowerCase();
    const [low, high] = canonicalPair(playerId, otherPlayerId);
    return this.db.transaction().execute(async (trx) => {
      // All transitions lock the same two active players in canonical order, including first inserts.
      const players = await trx
        .selectFrom("players")
        .select("id")
        .where("id", "in", [low, high])
        .where("deleted_at_ms", "is", null)
        .orderBy("id")
        .forUpdate()
        .execute();
      const active = new Set(players.map((player) => player.id));
      if (!active.has(playerId)) throw new PlayerNotFoundError(playerId);
      if (!active.has(otherPlayerId)) throw new PlayerNotFoundError(otherPlayerId);
      const record = await this.findPair(trx, playerId, low, high);
      switch (resolveFriendshipTransition(record, playerId, action)) {
        case "unchanged":
          return { record: record!, changed: false };
        case "insert": {
          // The existing directional uniqueness keeps the most recent request per direction.
          const request = await trx
            .insertInto("friend_requests")
            .values({ requester_id: playerId, recipient_id: otherPlayerId, status: "pending" })
            .onConflict((oc) =>
              oc
                .columns(["requester_id", "recipient_id"])
                .doUpdateSet({
                  status: "pending",
                  created_at_ms: sql`get_unix_ms ()`,
                  responded_at_ms: null,
                }),
            )
            .returningAll()
            .executeTakeFirstOrThrow();
          return { record: toRecord(request), changed: true };
        }
        case "accept": {
          const request = await this.respond(trx, otherPlayerId, playerId, "accepted");
          const friendship = await trx
            .insertInto("friendships")
            .values({
              player_low_id: low,
              player_high_id: high,
              request_id: request.id,
              created_at_ms: request.responded_at_ms!,
            })
            .returning("created_at_ms")
            .executeTakeFirstOrThrow();
          return { record: toRecord(request, friendship.created_at_ms), changed: true };
        }
        case "delete":
          if (action === "remove") {
            await trx
              .deleteFrom("friendships")
              .where("player_low_id", "=", low)
              .where("player_high_id", "=", high)
              .executeTakeFirstOrThrow();
          } else if (action === "decline") {
            await this.respond(trx, otherPlayerId, playerId, "denied");
          } else {
            await this.respond(trx, playerId, otherPlayerId, "cancelled");
          }
          return { record: null, changed: true };
      }
    });
  }

  private respond(
    db: DbExecutor,
    requesterId: string,
    recipientId: string,
    status: "accepted" | "denied" | "cancelled",
  ) {
    return db
      .updateTable("friend_requests")
      .set({ status, responded_at_ms: sql`GREATEST(get_unix_ms (), created_at_ms)` })
      .where("requester_id", "=", requesterId)
      .where("recipient_id", "=", recipientId)
      .where("status", "=", "pending")
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  private findPair(db: DbExecutor, playerId: string, low: string, high: string) {
    return this.activeRelationships(db, playerId)
      .selectAll("f")
      .where("f.player_low_id", "=", low)
      .where("f.player_high_id", "=", high)
      .executeTakeFirst();
  }

  private activeRelationships(db: DbExecutor, playerId: string) {
    // Select relevant pairs before joining the two player records or sorting a page.
    const accepted = db
      .selectFrom("friendships as f")
      .leftJoin("friend_requests as r", "r.id", "f.request_id")
      .select([
        "f.player_low_id",
        "f.player_high_id",
        "r.requester_id as requested_by_player_id",
        "r.created_at_ms as requested_at_ms",
        sql<string | null>`f.created_at_ms`.as("accepted_at_ms"),
      ])
      .where((eb) =>
        eb.or([eb("f.player_low_id", "=", playerId), eb("f.player_high_id", "=", playerId)]),
      );
    const pending = db
      .selectFrom("friend_requests as r")
      .select([
        sql<string>`LEAST(r.requester_id, r.recipient_id)`.as("player_low_id"),
        sql<string>`GREATEST(r.requester_id, r.recipient_id)`.as("player_high_id"),
        "r.requester_id as requested_by_player_id",
        "r.created_at_ms as requested_at_ms",
        sql<string | null>`NULL::bigint`.as("accepted_at_ms"),
      ])
      .where("r.status", "=", "pending")
      .where((eb) =>
        eb.or([eb("r.requester_id", "=", playerId), eb("r.recipient_id", "=", playerId)]),
      );
    return db
      .selectFrom(accepted.unionAll(pending).as("f"))
      .innerJoin("players as low", "low.id", "f.player_low_id")
      .innerJoin("players as high", "high.id", "f.player_high_id")
      .where("low.deleted_at_ms", "is", null)
      .where("high.deleted_at_ms", "is", null);
  }

  private async assertActivePlayer(db: DbExecutor, playerId: string) {
    if (
      !(await db
        .selectFrom("players")
        .select("id")
        .where("id", "=", playerId)
        .where("deleted_at_ms", "is", null)
        .executeTakeFirst())
    )
      throw new PlayerNotFoundError(playerId);
  }
}
