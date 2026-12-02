import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";

import type { DB } from "@/db/types.js";
import { up as createTables } from "@/db/migrations/20260506000000_create_dev_tables.js";
import { ServerInstancePgRepository } from "@/module/server-instance/persistence/server-instance.pg-repository.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseTests = databaseUrl ? describe : describe.skip;

databaseTests("server instance session transactions (PostgreSQL)", () => {
  const schema = `instance_transactions_${randomUUID().replaceAll("-", "")}`;
  let admin: Kysely<DB>;
  let db: Kysely<DB>;

  beforeAll(async () => {
    admin = new Kysely<DB>({
      dialect: new PostgresDialect({ pool: new Pool({ connectionString: databaseUrl }) }),
    });
    await admin.schema.createSchema(schema).execute();
    const migrationDb = new Kysely<unknown>({
      dialect: new PostgresDialect({
        pool: new Pool({
          connectionString: databaseUrl,
          options: `-c search_path=${schema},public`,
        }),
      }),
    });
    db = migrationDb.withTables<{ [Table in keyof DB]: DB[Table] }>();
    await createTables(migrationDb);
  }, 30_000);

  afterAll(async () => {
    if (db) await db.destroy();
    if (admin) {
      await admin.schema.dropSchema(schema).ifExists().cascade().execute();
      await admin.destroy();
    }
  });

  test("event-ledger failure rolls back session replacement and sequence advancement", async () => {
    await db.insertInto("chat_channels").values({ key: "global" }).execute();
    const server = await db
      .insertInto("servers")
      .values({ name: "Transaction proxy", type: "velocity" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const actor = await db
      .insertInto("actors")
      .values({ name: "Transaction player", type: "user" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const player = await db
      .insertInto("players")
      .values({
        actor_id: actor.id,
        mojang_id: randomUUID(),
        username: "TransactionPlayer",
        flags: "0",
      })
      .returning(["id", "mojang_id"])
      .executeTakeFirstOrThrow();
    const repository = new ServerInstancePgRepository(db);
    const registration = await repository.registerInstance(
      { serverId: server.id, bootId: "transaction-boot" },
      "transaction-token-hash",
    );
    if (registration.status !== "created") throw new Error("Expected a new instance");
    const instance = { id: registration.instance.id, serverId: server.id, serverType: "velocity" };
    const identity = { playerId: player.id, actorId: actor.id, mojangId: player.mojang_id };
    const originalSessionId = randomUUID();
    const failedSessionId = randomUUID();
    const event = {
      eventId: "first-session",
      sequence: 1,
      type: "NETWORK_SESSION_STARTED" as const,
      occurredAtMs: "1000",
      payload: {
        networkSessionId: originalSessionId,
        mojangId: player.mojang_id,
        username: "TransactionPlayer",
      },
    };
    expect(
      await repository.processEvent(instance, event, () => Promise.resolve(identity)),
    ).toMatchObject({
      status: "processed",
      startedSession: { networkSessionId: originalSessionId },
    });

    // Inject a ledger failure in this disposable schema, after session writes run.
    await db.schema
      .alterTable("server_events")
      .addCheckConstraint("reject_test_event", sql`event_id <> 'force-ledger-failure'`)
      .execute();
    await expect(
      repository.processEvent(
        instance,
        {
          ...event,
          eventId: "force-ledger-failure",
          sequence: 2,
          occurredAtMs: "2000",
          payload: { ...event.payload, networkSessionId: failedSessionId },
        },
        () => Promise.resolve(identity),
      ),
    ).rejects.toMatchObject({ code: "23514" });

    const sessions = await db
      .selectFrom("network_sessions")
      .select(["id", "disconnected_at_ms"])
      .where("player_id", "=", player.id)
      .execute();
    expect(sessions).toEqual([{ id: originalSessionId, disconnected_at_ms: null }]);
    expect(await repository.getInstance(instance.id)).toMatchObject({ last_event_sequence: "1" });
    const events = await db
      .selectFrom("server_events")
      .select("event_id")
      .where("server_instance_id", "=", instance.id)
      .execute();
    expect(events).toEqual([{ event_id: "first-session" }]);
  });
});
