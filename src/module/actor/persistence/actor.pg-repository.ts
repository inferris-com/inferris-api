import type { DB } from "@/db/types.js";
import type { PaginatedResult } from "@/shared/pagination.schemas.js";
import { type Kysely, sql } from "kysely";
import type { ActorPatch, ListActorsInput, SearchActorsInput } from "../actor.operations.js";
import type { ActorRecord } from "../actor.records.js";
import type { ActorRepository } from "../actor.repository.js";

export class ActorPgRepository implements ActorRepository {
  constructor(private readonly db: Kysely<DB>) {}

  async listActors({
    limit,
    offset,
    name,
    type,
  }: ListActorsInput): Promise<PaginatedResult<ActorRecord> | null> {
    return await this.db.transaction().execute(async (trx) => {
      const actors = await trx
        .selectFrom("actors")
        .leftJoin("players", "players.actor_id", "actors.id")
        .selectAll("actors")
        .select("players.id as player_id")
        .$if(name !== undefined, (qb) => qb.where("actors.name", "=", name ?? ""))
        .$if(type !== undefined, (qb) => qb.where("actors.type", "=", type ?? "unspecified"))
        .limit(limit)
        .offset(offset)
        .orderBy("actors.created_at_ms", "asc")
        .execute();

      if (actors.length === 0) {
        return null;
      }

      return {
        rows: actors,
        total: actors.length,
        limit: limit,
        offset: offset,
      };
    });
  }

  async searchActors({ q, limit }: SearchActorsInput) {
    const pattern = `%${q}%`;
    const prefixPattern = `${q}%`;

    return this.db
      .selectFrom("actors")
      .leftJoin("players", "players.actor_id", "actors.id")
      .selectAll("actors")
      .select("players.id as player_id")
      .where("actors.name", "ilike", pattern)
      .orderBy(
        sql<number>`
          CASE
            WHEN lower(actors.name) = lower(${q}) THEN 0
            WHEN actors.name ILIKE ${prefixPattern} THEN 1
            ELSE 2
          END
        `,
        "asc",
      )
      .orderBy("actors.name", "asc")
      .orderBy("actors.id", "asc")
      .limit(limit)
      .execute();
  }

  async findActorById(id: string) {
    return await this.db.transaction().execute(async (trx) => {
      return await trx
        .selectFrom("actors")
        .leftJoin("players", "players.actor_id", "actors.id")
        .selectAll("actors")
        .select("players.id as player_id")
        .where("actors.id", "=", id)
        .executeTakeFirst();
    });
  }

  async findActorByPlayerId(id: string) {
    return await this.db.transaction().execute(async (trx) => {
      const actor = await trx
        .selectFrom("players")
        .innerJoin("actors", "actors.id", "players.actor_id")
        .selectAll("actors")
        .select("players.id as player_id")
        .where("players.id", "=", id)
        .executeTakeFirst();

      if (!actor) return null;

      return actor;
    });
  }

  async updateActorById(id: string, input: ActorPatch) {
    return this.db.transaction().execute(async (trx) => {
      const actor = await trx
        .updateTable("actors")
        .set({ name: input.name, last_updated_at_ms: sql`get_unix_ms ()` })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirst();
      if (!actor) return null;

      const player = await trx
        .selectFrom("players")
        .select("id")
        .where("actor_id", "=", id)
        .executeTakeFirst();
      return { ...actor, player_id: player?.id ?? null };
    });
  }
}
