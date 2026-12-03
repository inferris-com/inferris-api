import { sql, type Transaction } from "kysely";

import type { DbExecutor } from "@/db/index.js";
import type { DB } from "@/db/types.js";

export const identityColumns = ["id", "mojang_id", "actor_id", "username"] as const;

export function activePlayerExists(db: DbExecutor, playerId: string): Promise<boolean> {
  return db
    .selectFrom("players")
    .select("id")
    .where("id", "=", playerId)
    .where("deleted_at_ms", "is", null)
    .executeTakeFirst()
    .then(Boolean);
}

/** Serialize player-scoped mutations with archival and other state changes. */
export async function lockActivePlayer(trx: Transaction<DB>, playerId: string): Promise<boolean> {
  const player = await trx
    .selectFrom("players")
    .select("id")
    .where("id", "=", playerId)
    .where("deleted_at_ms", "is", null)
    .forUpdate()
    .executeTakeFirst();

  return Boolean(player);
}

/** FOR UPDATE cannot lock an absent row. Both provisioning paths use this key. */
export async function lockMinecraftIdentity(trx: Transaction<DB>, mojangId: string): Promise<void> {
  await sql`
    SELECT
      pg_advisory_xact_lock(
        hashtextextended (
          'minecraft-player:' || ${mojangId}::uuid::text,
          0
        )
      )
  `.execute(trx);
}
