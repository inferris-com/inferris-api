import type { Kysely, UpdateObject } from "kysely";

import type { DB } from "@/db/types.js";
import type { ProfilePatch } from "../player.operations.js";
import type { PlayerProfileRow } from "../player.records.js";
import type { PlayerProfileRepository } from "../player.repository.js";
import { lockActivePlayer } from "./player.pg-queries.js";

export class PlayerProfilePgRepository implements PlayerProfileRepository {
  constructor(private readonly db: Kysely<DB>) {}

  async find(playerId: string): Promise<PlayerProfileRow | null> {
    const profile = await this.db
      .selectFrom("player_profiles")
      .innerJoin("players", "players.id", "player_profiles.player_id")
      .selectAll("player_profiles")
      .where("player_profiles.player_id", "=", playerId)
      .where("players.deleted_at_ms", "is", null)
      .executeTakeFirst();

    return profile ?? null;
  }

  async update(playerId: string, input: ProfilePatch): Promise<PlayerProfileRow | null> {
    return this.db.transaction().execute(async (trx) => {
      if (!(await lockActivePlayer(trx, playerId))) return null;

      const patch: UpdateObject<DB, "player_profiles"> = {
        bio: input.bio,
        pronouns: input.pronouns,
        featured_badge_id: input.featuredBadgeId,
        locale: input.locale,
      };

      const query = trx.selectFrom("player_profiles").selectAll().where("player_id", "=", playerId);
      if (Object.values(patch).every((value) => value === undefined)) {
        return (await query.executeTakeFirst()) ?? null;
      }

      return (
        (await trx
          .updateTable("player_profiles")
          .set(patch)
          .where("player_id", "=", playerId)
          .returningAll()
          .executeTakeFirst()) ?? null
      );
    });
  }
}
