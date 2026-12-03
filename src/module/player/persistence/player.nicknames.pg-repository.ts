import { sql, type Kysely } from "kysely";

import type { DB } from "@/db/types.js";
import { isPgErrorCode, PgErrorCode } from "@/shared/db/pg-error.utils.js";
import type { AssignNicknameInput } from "../player.operations.js";
import type { PlayerNicknameRecord } from "../player.records.js";
import type {
  AssignNicknameResult,
  PlayerNicknameRepository,
  RevokeNicknameResult,
} from "../player.repository.js";
import { activePlayerExists, lockActivePlayer } from "./player.pg-queries.js";

export class PlayerNicknamePgRepository implements PlayerNicknameRepository {
  constructor(private readonly db: Kysely<DB>) {}

  async list(playerId: string): Promise<PlayerNicknameRecord[] | null> {
    return this.db
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute(async (trx) => {
        if (!(await activePlayerExists(trx, playerId))) {
          return null;
        }

        return trx
          .selectFrom("player_nicknames")
          .selectAll()
          .where("player_id", "=", playerId)
          .orderBy("created_at_ms", "desc")
          .orderBy("id", "desc")
          .execute();
      });
  }

  async assign(playerId: string, input: AssignNicknameInput): Promise<AssignNicknameResult> {
    return this.db
      .transaction()
      .execute(async (trx): Promise<AssignNicknameResult> => {
        if (!(await lockActivePlayer(trx, playerId))) {
          return { status: "player_not_found" };
        }

        if (input.coverRankKey !== null) {
          const rankExists = await trx
            .selectFrom("ranks")
            .select("key")
            .where("key", "=", input.coverRankKey)
            .executeTakeFirst();

          if (!rankExists) {
            return { status: "rank_not_found" };
          }
        }

        const activeForPlayer = await trx
          .selectFrom("player_nicknames")
          .select("id")
          .where("player_id", "=", playerId)
          .where("is_active", "=", true)
          .executeTakeFirst();

        const values = {
          nickname: input.nickname,
          cover_rank_key: input.coverRankKey,
          meta: JSON.stringify(input.meta ?? {}),
        };

        if (activeForPlayer) {
          const updated = await trx
            .updateTable("player_nicknames")
            .set(values)
            .where("id", "=", activeForPlayer.id)
            .returningAll()
            .executeTakeFirstOrThrow();

          return { status: "assigned", nickname: updated };
        }

        const nickname = await trx
          .insertInto("player_nicknames")
          .values({ player_id: playerId, ...values })
          .returningAll()
          .executeTakeFirstOrThrow();

        return { status: "assigned", nickname };
      })
      .catch((error: unknown): AssignNicknameResult => {
        // The transaction has already rolled back before translating the conflict.
        if (
          isPgErrorCode(error, PgErrorCode.UniqueViolation) &&
          error.constraint === "uq_player_nicknames_one_active_per_nickname_ci"
        ) {
          return { status: "nickname_conflict" };
        }
        throw error;
      });
  }

  async revoke(playerId: string, revokedByActorId: string): Promise<RevokeNicknameResult> {
    return this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, playerId))) {
        return { status: "player_not_found" };
      }

      const nickname = await trx
        .updateTable("player_nicknames")
        .set({
          is_active: false,
          revoked_by_actor_id: revokedByActorId,
          revoked_at_ms: sql`get_unix_ms ()`,
        })
        .where("player_id", "=", playerId)
        .where("is_active", "=", true)
        .returningAll()
        .executeTakeFirst();

      return nickname ? { status: "revoked", nickname } : { status: "nickname_not_found" };
    });
  }
}
