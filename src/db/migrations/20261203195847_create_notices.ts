import { type Kysely, sql } from "kysely";
import type { DB } from "@/db/types.js";

// Create and delete notices

export async function up(db: Kysely<DB>): Promise<void> {
  await sql`
    CREATE TABLE notices (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      label VARCHAR(30) NOT NULL,
      text TEXT NOT NULL,
      priority INT NOT NULL DEFAULT 0,
      created_by_actor_id UUID NULL REFERENCES actors (id) ON DELETE SET NULL,
      created_at_ms BIGINT NOT NULL DEFAULT get_unix_ms (),
      updated_at_ms BIGINT NULL
    );
  `.execute(db);
}

export async function down(db: Kysely<DB>): Promise<void> {
  await sql` DROP TABLE notices CASCADE; `.execute(db);
}
