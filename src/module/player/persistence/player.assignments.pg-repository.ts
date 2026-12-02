import { sql, type Kysely } from "kysely";

import type { DB } from "@/db/types.js";
import { ValidationError } from "@/error/app-error.js";
import { GroupNotFoundError } from "@/module/group/group.errors.js";
import { RankNotFoundError } from "@/module/rank/rank.errors.js";
import type { AssignBadgeInput, ReplaceRankAssignmentInput } from "../player.operations.js";
import type { PlayerBadgeRow, PlayerRankRow } from "../player.records.js";
import type {
  CreateBadgeAssignmentResult,
  DeleteBadgeAssignmentResult,
  PlayerAssignmentRepository,
} from "../player.repository.js";
import { activePlayerExists, lockActivePlayer } from "./player.pg-queries.js";

export class PlayerAssignmentPgRepository implements PlayerAssignmentRepository {
  constructor(private readonly db: Kysely<DB>) {}

  async replaceRank(
    playerId: string,
    groupKey: string,
    rankKey: string,
    input: ReplaceRankAssignmentInput,
  ): Promise<PlayerRankRow | null> {
    return this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, playerId))) {
        return null;
      }

      const group = await trx
        .selectFrom("groups")
        .select("key")
        .where("key", "=", groupKey)
        .executeTakeFirst();
      if (!group) throw new GroupNotFoundError(groupKey);
      const rank = await trx
        .selectFrom("ranks")
        .select("group_key")
        .where("key", "=", rankKey)
        .executeTakeFirst();
      if (!rank) throw new RankNotFoundError(rankKey);
      if (rank.group_key !== groupKey) {
        throw new ValidationError({
          code: "PLAYER_RANK_GROUP_MISMATCH",
          message: "The rank does not belong to the specified group.",
          details: { groupKey, rankKey },
        });
      }

      const assignmentValues = {
        source: input.source ?? null,
        assigned_by_actor_id: input.assignedByActorId ?? null,
      };

      return trx
        .insertInto("player_ranks")
        .values({
          player_id: playerId,
          group_key: groupKey,
          rank_key: rankKey,
          ...assignmentValues,
        })
        .onConflict((oc) =>
          oc.columns(["player_id", "group_key"]).doUpdateSet({
            rank_key: rankKey,
            assigned_at_ms: sql`get_unix_ms ()`,
            ...assignmentValues,
          }),
        )
        .returningAll()
        .executeTakeFirstOrThrow();
    });
  }

  async deleteRank(
    playerId: string,
    groupKey: string,
    rankKey: string,
  ): Promise<"deleted" | "player_not_found" | "assignment_not_found"> {
    return this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, playerId))) return "player_not_found";

      const result = await trx
        .deleteFrom("player_ranks")
        .where("player_id", "=", playerId)
        .where("group_key", "=", groupKey)
        .where("rank_key", "=", rankKey)
        .executeTakeFirst();

      return result.numDeletedRows > 0n ? "deleted" : "assignment_not_found";
    });
  }

  async listBadges(playerId: string): Promise<PlayerBadgeRow[] | null> {
    return this.db
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute(async (trx) => {
        if (!(await activePlayerExists(trx, playerId))) {
          return null;
        }

        return trx
          .selectFrom("player_badges")
          .selectAll()
          .where("player_id", "=", playerId)
          .orderBy("badge_id", "asc")
          .execute();
      });
  }

  async assignBadge(
    playerId: string,
    input: AssignBadgeInput,
  ): Promise<CreateBadgeAssignmentResult> {
    return this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, playerId))) {
        return { status: "player_not_found" };
      }

      const badgeExists = await trx
        .selectFrom("badges")
        .select("id")
        .where("id", "=", input.badgeId)
        .executeTakeFirst();

      if (!badgeExists) {
        return { status: "badge_not_found" };
      }

      const badge = await trx
        .insertInto("player_badges")
        .values({
          player_id: playerId,
          badge_id: input.badgeId,
          source: input.source ?? null,
        })
        .onConflict((oc) =>
          oc.columns(["player_id", "badge_id"]).doUpdateSet({
            source: input.source ?? null,
          }),
        )
        .returningAll()
        .executeTakeFirstOrThrow();

      return { status: "assigned", badge };
    });
  }

  async deleteBadge(playerId: string, badgeId: number): Promise<DeleteBadgeAssignmentResult> {
    return this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, playerId))) {
        return { status: "player_not_found" };
      }

      const result = await trx
        .deleteFrom("player_badges")
        .where("player_id", "=", playerId)
        .where("badge_id", "=", badgeId)
        .executeTakeFirst();

      if (result.numDeletedRows === 0n) {
        return { status: "badge_not_found" };
      }

      return { status: "deleted" };
    });
  }
}
