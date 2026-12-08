import type { Kysely } from "kysely";
import type { DB } from "@/db/types.js";
import { seedIdentifiers } from "@/db/seed-identifiers.js";

export async function seed(db: Kysely<DB>): Promise<void> {
  await db
    .insertInto("notices")
    .values([
      {
        label: "P1 Test notice (seed)",
        text: "This is a test notice.",
        priority: 1,
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        label: "P2 Test notice (seed)",
        text: "This is a test notice.",
        priority: 2,
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        label: "P3 Test notice (seed)",
        text: "This is a test notice.",
        priority: 3,
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
    ])
    .execute();
}
