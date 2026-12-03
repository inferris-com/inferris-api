import { sql, type InsertObject, type Kysely, type Transaction, type UpdateObject } from "kysely";

import type { DbExecutor } from "@/db/index.js";
import type { DB } from "@/db/types.js";
import { isPgErrorCode, PgErrorCode } from "@/shared/db/pg-error.utils.js";
import type { PlayerFlagDefinition } from "../player-flags.js";
import { PlayerUsernameConflictError } from "../player.errors.js";
import { effectivePlayerFlags } from "./player.flag-projection.js";
import { PlayerAssignmentPgRepository } from "./player.assignments.pg-repository.js";
import { PlayerNicknamePgRepository } from "./player.nicknames.pg-repository.js";
import { PlayerProfilePgRepository } from "./player.profile.pg-repository.js";
import { identityColumns, lockActivePlayer, lockMinecraftIdentity } from "./player.pg-queries.js";
import type {
  CreatePlayerInput,
  ListPlayersInput,
  MinecraftPlayerIdentityInput,
  PlayerPatch,
  SearchPlayersInput,
} from "../player.operations.js";
import type { PlayerDetailsRecord, PlayerIdentityRecord } from "../player.records.js";
import type { CreatePlayerResult, PlayerRepository } from "../player.repository.js";

export class PlayerPgRepository implements PlayerRepository {
  readonly profiles: PlayerProfilePgRepository;
  readonly assignments: PlayerAssignmentPgRepository;
  readonly nicknames: PlayerNicknamePgRepository;

  constructor(
    private readonly db: Kysely<DB>,
    private readonly onPlayerVisibilityChanged?: () => Promise<void>,
  ) {
    this.profiles = new PlayerProfilePgRepository(db);
    this.assignments = new PlayerAssignmentPgRepository(db);
    this.nicknames = new PlayerNicknamePgRepository(db);
  }

  async ensureMinecraftPlayerIdentity(
    input: MinecraftPlayerIdentityInput,
  ): Promise<PlayerIdentityRecord> {
    let restored = false;
    const identity = await this.db
      .transaction()
      .execute(async (trx) => {
        await lockMinecraftIdentity(trx, input.mojangId);
        const existing = await trx
          .selectFrom("players")
          .select([...identityColumns, "deleted_at_ms"])
          .where("mojang_id", "=", input.mojangId)
          .forUpdate()
          .executeTakeFirst();

        if (existing) {
          const { deleted_at_ms, ...identity } = existing;
          restored = deleted_at_ms !== null;
          await this.updateExistingPlayerIdentity(trx, existing.id, input.username, {
            last_seen_at_ms: sql`get_unix_ms ()`,
            last_server_id: input.serverId,
          });
          return { ...identity, username: input.username };
        }

        return this.createPlayerWithActorAndProfile(trx, input, {
          last_seen_at_ms: sql`get_unix_ms ()`,
          last_server_id: input.serverId,
        });
      })
      .catch(rethrowIdentityConflict);
    if (restored) await this.onPlayerVisibilityChanged?.();
    return identity;
  }

  async getPlayerIdentityByMojangId(mojangId: string) {
    return this.db
      .selectFrom("players")
      .select(identityColumns)
      .where("mojang_id", "=", mojangId)
      .where("deleted_at_ms", "is", null)
      .executeTakeFirst();
  }

  async listPlayers({ limit, offset, username }: ListPlayersInput) {
    // Page before projecting flags: PostgreSQL can evaluate SELECT expressions for
    // rows discarded by OFFSET, repeating the related-table checks for every skipped
    // player. Keep flags in the outer query so only this page pays that cost.
    const page = this.db
      .selectFrom("players")
      .select([
        "players.id",
        "players.mojang_id",
        "players.actor_id",
        "players.username",
        "players.orbs",
        "players.active_channel_key",
      ])
      .$if(username !== undefined, (qb) => qb.where("players.username", "ilike", `%${username}%`))
      .where("players.deleted_at_ms", "is", null)
      .orderBy("players.username", "asc")
      .orderBy("players.id", "asc")
      .limit(limit)
      .offset(offset);

    return this.db
      .selectFrom(page.as("players"))
      .select([
        "players.id",
        "players.mojang_id",
        "players.actor_id",
        "players.username",
        "players.orbs",
        "players.active_channel_key",
      ])
      .select(effectivePlayerFlags().as("flags"))
      .orderBy("players.username", "asc")
      .orderBy("players.id", "asc")
      .execute();
  }

  async searchPlayers({ q, limit, sensitive }: SearchPlayersInput) {
    const pattern = `%${q}%`;
    const prefixPattern = `${q}%`;

    return this.db
      .selectFrom("players")
      .select([
        "players.id",
        "players.mojang_id",
        "players.actor_id",
        "players.username",
        "players.deleted_at_ms",
      ])
      .where("players.username", "ilike", pattern)
      .$if(!sensitive, (qb) => qb.where("players.deleted_at_ms", "is", null))
      .orderBy(
        sql<number>`
          CASE
            WHEN lower(players.username) = lower(${q}) THEN 0
            WHEN players.username ILIKE ${prefixPattern} THEN 1
            ELSE 2
          END
        `,
        "asc",
      )
      .orderBy("players.username", "asc")
      .orderBy("players.id", "asc")
      .limit(limit)
      .execute();
  }

  async findPlayerById(id: string): Promise<PlayerDetailsRecord | null> {
    return this.db
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute((trx) => this.loadPlayerDetails(trx, id));
  }

  async createPlayer(input: CreatePlayerInput): Promise<CreatePlayerResult> {
    let restored = false;
    const result = await this.db
      .transaction()
      .execute(async (trx): Promise<CreatePlayerResult> => {
        // Mojang IDs establish Minecraft identity. Names never link identities.
        await lockMinecraftIdentity(trx, input.mojangId);
        const existing = await trx
          .selectFrom("players")
          .select(["id", "deleted_at_ms"])
          .where("mojang_id", "=", input.mojangId)
          .forUpdate()
          .executeTakeFirst();

        if (existing && existing.deleted_at_ms === null) {
          return { status: "player_exists" };
        }

        if (existing) {
          restored = true;
          // Restoring an archive preserves its IDs and gameplay state. Supplied creation
          // defaults must not reset balances, flags, or channel preferences.
          await this.updateExistingPlayerIdentity(trx, existing.id, input.username);
          return {
            status: "created",
            player: await this.loadPlayerDetailsOrThrow(trx, existing.id),
          };
        }

        const player = await this.createPlayerWithActorAndProfile(trx, input, {
          ...(input.id ? { id: input.id } : {}),
          ...(input.orbs !== undefined ? { orbs: input.orbs } : {}),
          active_channel_key: input.chatChannel,
        });

        await this.replaceAssignedFlags(trx, player.id, input.flags);
        return { status: "created", player: await this.loadPlayerDetailsOrThrow(trx, player.id) };
      })
      .catch(rethrowIdentityConflict);
    if (restored) await this.onPlayerVisibilityChanged?.();
    return result;
  }

  async updatePlayer(id: string, input: PlayerPatch): Promise<PlayerDetailsRecord | null> {
    return this.db
      .transaction()
      .execute(async (trx) => {
        if (!(await lockActivePlayer(trx, id))) return null;

        const patch: UpdateObject<DB, "players"> = {
          username: input.username,
          orbs: input.orbs,
          active_channel_key: input.chatChannel,
          last_seen_at_ms: input.lastSeenAtMs,
          last_server_id: input.lastServerId,
        };

        if (Object.values(patch).some((value) => value !== undefined)) {
          await trx
            .updateTable("players")
            .set(patch)
            .where("id", "=", id)
            .executeTakeFirstOrThrow();
        }

        if (input.flags !== undefined) await this.replaceAssignedFlags(trx, id, input.flags);

        return this.loadPlayerDetailsOrThrow(trx, id);
      })
      .catch(rethrowIdentityConflict);
  }

  async deletePlayer(id: string) {
    const deleted = await this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, id))) return "player_not_found" as const;

      await trx
        .updateTable("players")
        .set({ deleted_at_ms: sql`get_unix_ms ()`, deleted_reason: "api_delete" })
        .where("id", "=", id)
        .executeTakeFirstOrThrow();

      const result = await trx
        .deleteFrom("player_vanishes")
        .where("player_id", "=", id)
        .executeTakeFirst();
      return result.numDeletedRows > 0n ? ("deleted_vanished" as const) : ("deleted" as const);
    });
    if (deleted !== "player_not_found") await this.onPlayerVisibilityChanged?.();
    return deleted;
  }

  async listVanishedPlayers() {
    return this.db
      .selectFrom("player_vanishes")
      .innerJoin("players", "players.id", "player_vanishes.player_id")
      .select([
        "players.id",
        "players.mojang_id",
        "players.actor_id",
        "players.username",
        "player_vanishes.vanished_at_ms",
      ])
      .where("players.deleted_at_ms", "is", null)
      .orderBy("players.username", "asc")
      .orderBy("players.id", "asc")
      .execute();
  }

  async setPlayerVanished(playerId: string, vanished: boolean) {
    return this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, playerId))) return "player_not_found" as const;

      if (vanished) {
        const result = await trx
          .insertInto("player_vanishes")
          .values({ player_id: playerId })
          .onConflict((oc) => oc.column("player_id").doNothing())
          .returning("player_id")
          .executeTakeFirst();
        return result ? ("changed" as const) : ("unchanged" as const);
      }

      const result = await trx
        .deleteFrom("player_vanishes")
        .where("player_id", "=", playerId)
        .executeTakeFirst();
      return result.numDeletedRows > 0n ? ("changed" as const) : ("unchanged" as const);
    });
  }

  async listFlagDefinitions(includeInactive: boolean): Promise<PlayerFlagDefinition[]> {
    return this.db
      .selectFrom("player_flag_definitions")
      .selectAll()
      .$if(!includeInactive, (qb) => qb.where("is_active", "=", true))
      .orderBy("bit_position", "asc")
      .execute();
  }

  async setFlagAssignment(playerId: string, flagKey: string, assigned: boolean) {
    return this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, playerId))) return "player_not_found" as const;
      const definition = await trx
        .selectFrom("player_flag_definitions")
        .select(["source", "is_active"])
        .where("flag_key", "=", flagKey)
        .forShare()
        .executeTakeFirst();
      if (!definition) return "flag_not_found" as const;
      if (definition.source !== "assigned") return "flag_derived" as const;
      if (assigned && !definition.is_active) return "flag_inactive" as const;

      if (assigned) {
        await trx
          .insertInto("player_flag_assignments")
          .values({ player_id: playerId, flag_key: flagKey })
          .onConflict((oc) => oc.columns(["player_id", "flag_key"]).doNothing())
          .execute();
      } else {
        await trx
          .deleteFrom("player_flag_assignments")
          .where("player_id", "=", playerId)
          .where("flag_key", "=", flagKey)
          .execute();
      }
      return "updated" as const;
    });
  }

  /** Legacy mask replacement: only active, explicitly assignable definitions are writable. */
  private async replaceAssignedFlags(trx: Transaction<DB>, playerId: string, value: string) {
    await trx
      .deleteFrom("player_flag_assignments")
      .where("player_id", "=", playerId)
      .where("flag_key", "in", (eb) =>
        eb.selectFrom("player_flag_definitions").select("flag_key").where("is_active", "=", true),
      )
      .execute();
    await trx
      .insertInto("player_flag_assignments")
      .columns(["player_id", "flag_key"])
      .expression((eb) =>
        eb
          .selectFrom("player_flag_definitions")
          .select([sql<string>`${playerId}::uuid`.as("player_id"), "flag_key"])
          .where("source", "=", "assigned")
          .where("is_active", "=", true)
          .where(sql<boolean>`
            (
              ${value}::bigint & (1::bigint << bit_position)
            ) <> 0
          `),
      )
      .execute();
  }

  private async createPlayerWithActorAndProfile(
    trx: Transaction<DB>,
    input: { mojangId: string; username: string },
    defaults: Pick<
      InsertObject<DB, "players">,
      "id" | "orbs" | "active_channel_key" | "last_seen_at_ms" | "last_server_id"
    >,
  ): Promise<PlayerIdentityRecord> {
    const actor = await trx
      .insertInto("actors")
      .values({ name: input.username, type: "user" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const player = await trx
      .insertInto("players")
      .values({
        ...defaults,
        mojang_id: input.mojangId,
        actor_id: actor.id,
        username: input.username,
      })
      .returning(identityColumns)
      .executeTakeFirstOrThrow();
    await trx.insertInto("player_profiles").values({ player_id: player.id }).execute();

    return player;
  }

  private async updateExistingPlayerIdentity(
    trx: Transaction<DB>,
    playerId: string,
    username: string,
    activity: Pick<UpdateObject<DB, "players">, "last_seen_at_ms" | "last_server_id"> = {},
  ): Promise<void> {
    await trx
      .updateTable("players")
      .set({
        ...activity,
        username,
        deleted_at_ms: null,
        deleted_reason: null,
      })
      .where("id", "=", playerId)
      .executeTakeFirstOrThrow();
    await trx
      .insertInto("player_profiles")
      .values({ player_id: playerId })
      .onConflict((oc) => oc.column("player_id").doNothing())
      .execute();
  }

  private async loadPlayerDetails(
    executor: DbExecutor,
    id: string,
  ): Promise<PlayerDetailsRecord | null> {
    const player = await executor
      .selectFrom("players")
      .select([
        "players.id",
        "players.mojang_id",
        "players.actor_id",
        "players.username",
        "players.orbs",
        "players.active_channel_key",
        "players.created_at_ms",
        "players.last_seen_at_ms",
        "players.last_server_id",
      ])
      .select(effectivePlayerFlags().as("flags"))
      .where("players.id", "=", id)
      .where("players.deleted_at_ms", "is", null)
      .executeTakeFirst();

    if (!player) {
      return null;
    }

    const [profile, rankAssignments, badgeAssignments] = await Promise.all([
      executor
        .selectFrom("player_profiles")
        .select(["bio", "pronouns", "featured_badge_id", "locale", "preferences"])
        .where("player_id", "=", id)
        .executeTakeFirst(),
      executor
        .selectFrom("player_ranks")
        .innerJoin("groups", "groups.key", "player_ranks.group_key")
        .select(["group_key", "rank_key"])
        .where("player_id", "=", id)
        .orderBy("groups.priority", "desc")
        .orderBy("group_key", "asc")
        .orderBy("rank_key", "asc")
        .execute(),
      executor
        .selectFrom("player_badges")
        .select("badge_id")
        .where("player_id", "=", id)
        .orderBy("badge_id", "asc")
        .execute(),
    ]);

    return {
      player,
      profile: profile ?? null,
      rankAssignments,
      badgeAssignments,
    };
  }

  private async loadPlayerDetailsOrThrow(
    executor: DbExecutor,
    id: string,
  ): Promise<PlayerDetailsRecord> {
    const player = await this.loadPlayerDetails(executor, id);

    if (!player) {
      throw new Error(`Expected player ${id} to exist after repository write.`);
    }

    return player;
  }
}

function rethrowIdentityConflict(error: unknown): never {
  if (
    isPgErrorCode(error, PgErrorCode.UniqueViolation) &&
    error.constraint === "players_username_key"
  ) {
    throw new PlayerUsernameConflictError();
  }
  throw error;
}
