import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";

import type { DB } from "@/db/types.js";
import { up as createTables } from "@/db/migrations/20260506000000_create_dev_tables.js";
import { PunishmentPgRepository } from "@/module/punishment/persistence/punishment.pg-repository.js";
import type { InsertPunishmentInput } from "@/module/punishment/punishment.operations.js";

// Opt-in database coverage uses a disposable schema, never existing moderation data.
const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseTests = databaseUrl ? describe : describe.skip;

databaseTests("punishment repository (PostgreSQL)", () => {
  const schema = `punishment_repository_${randomUUID().replaceAll("-", "")}`;
  let admin: Kysely<DB>;
  let db: Kysely<DB>;
  let repository: PunishmentPgRepository;
  let input: InsertPunishmentInput;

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
    const subject = await db
      .insertInto("actors")
      .values({ name: "Punishment subject", type: "user" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const issuer = await db
      .insertInto("actors")
      .values({ name: "Punishment issuer", type: "system" })
      .returning("id")
      .executeTakeFirstOrThrow();
    repository = new PunishmentPgRepository(db);
    input = {
      code: "BOUNDARY01",
      subjectActorId: subject.id,
      issuerActorId: issuer.id,
      type: "warn",
      isSilent: false,
    };
  }, 30_000);

  afterAll(async () => {
    if (db) await db.destroy();
    if (admin) {
      await admin.schema.dropSchema(schema).ifExists().cascade().execute();
      await admin.destroy();
    }
  });

  test("returns a code conflict without inserting a second punishment", async () => {
    const created = await repository.createPunishment(input);
    expect(created).toMatchObject({
      status: "created",
      punishment: { code: input.code, subject_actor_id: input.subjectActorId },
    });
    await expect(repository.createPunishment(input)).resolves.toEqual({ status: "code_conflict" });
    const count = await db
      .selectFrom("punishments")
      .select((eb) => eb.fn.countAll<string>().as("total"))
      .where("code", "=", input.code)
      .executeTakeFirstOrThrow();
    expect(Number(count.total)).toBe(1);
  });

  test("does not misclassify active-punishment uniqueness as a code collision", async () => {
    await repository.createPunishment({ ...input, code: "ACTIVEBAN01", type: "ban" });
    await expect(
      repository.createPunishment({ ...input, code: "ACTIVEBAN02", type: "ban" }),
    ).rejects.toMatchObject({
      code: "23505",
      constraint: "uq_punishments_one_active_ban_or_mute",
    });
  });

  test("propagates foreign-key errors without treating them as retryable", async () => {
    await expect(
      repository.createPunishment({ ...input, code: "INVALIDFK01", issuerActorId: randomUUID() }),
    ).rejects.toMatchObject({ code: "23503" });
  });
});
