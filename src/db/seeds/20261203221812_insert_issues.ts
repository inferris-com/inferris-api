import type { Kysely } from "kysely";
import type { DB } from "@/db/types.js";
import { seedIdentifiers } from "@/db/seed-identifiers.js";

export async function seed(db: Kysely<DB>): Promise<void> {
  await db
    .insertInto("issues")
    .values([
      /*
          Severity states.
           */
      {
        platform: "minecraft",
        title: "[Low] MC bug (open)",
        description: "Seeded issue.",
        status: "open",
        severity: "low",
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        platform: "minecraft",
        title: "[Medium] MC bug (open)",
        description: "Seeded issue.",
        status: "open",
        severity: "medium",
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        platform: "minecraft",
        title: "[High] MC bug (open)",
        description: "Seeded issue.",
        status: "open",
        severity: "high",
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        platform: "minecraft",
        title: "[Critical] MC bug (open)",
        description: "Seeded issue.",
        status: "open",
        severity: "critical",
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      /*
          Status states.
           */
      {
        platform: "minecraft",
        title: "MC bug (open)",
        description: "Seeded issue.",
        status: "open",
        severity: null,
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        platform: "minecraft",
        title: "MC bug (reviewing)",
        description: "Seeded issue.",
        status: "reviewing",
        severity: null,
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        platform: "minecraft",
        title: "MC bug (confirmed)",
        description: "Seeded issue.",
        status: "confirmed",
        severity: null,
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        platform: "minecraft",
        title: "MC bug (in progress)",
        description: "Seeded issue.",
        status: "in_progress",
        severity: null,
        created_by_actor_id: seedIdentifiers.actors.seed,
      },
      {
        platform: "minecraft",
        title: "MC bug (resolved)",
        description: "Seeded issue.",
        status: "resolved",
        severity: null,
        created_by_actor_id: seedIdentifiers.actors.seed,
        closed_by_actor_id: seedIdentifiers.actors.seed,
        closed_at_ms: Date.now(),
      },
      {
        platform: "minecraft",
        title: "MC bug (duplicate)",
        description: "Seeded issue.",
        status: "duplicate",
        severity: null,
        created_by_actor_id: seedIdentifiers.actors.seed,
        closed_by_actor_id: seedIdentifiers.actors.seed,
        closed_at_ms: Date.now(),
      },
      {
        platform: "minecraft",
        title: "MC bug (invalid)",
        description: "Seeded issue.",
        status: "invalid",
        severity: null,
        created_by_actor_id: seedIdentifiers.actors.seed,
        closed_by_actor_id: seedIdentifiers.actors.seed,
        closed_at_ms: Date.now(),
      },
      {
        platform: "minecraft",
        title: "MC bug (closed)",
        description: "Seeded issue.",
        status: "closed",
        severity: null,
        created_by_actor_id: seedIdentifiers.actors.seed,
        closed_by_actor_id: seedIdentifiers.actors.seed,
        closed_at_ms: Date.now(),
      },
    ])
    .execute();
}
