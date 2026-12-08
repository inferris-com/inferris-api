import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import type { DB } from "@/db/types.js";
import { up as createTables } from "@/db/migrations/20260506000000_create_dev_tables.js";
import {
  up as createNotices,
  down as dropNotices,
} from "@/db/migrations/20261203195847_create_notices.js";
import { AnnouncementsPgRepository } from "@/module/announcements/persistence/announcements.pg-repository.js";
import { AnnouncementsService } from "@/module/announcements/announcements.service.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseTests = databaseUrl ? describe : describe.skip;

databaseTests("Notices PostgreSQL lifecycle", () => {
  const schema = "notices_test_" + randomUUID().replaceAll("-", "");
  let admin: Kysely<unknown>;
  let db: Kysely<DB>;
  let service: AnnouncementsService;
  let actorId: string;

  beforeAll(async () => {
    admin = new Kysely({
      dialect: new PostgresDialect({ pool: new Pool({ connectionString: databaseUrl }) }),
    });
    await admin.schema.createSchema(schema).execute();
    const migrationDb = new Kysely<unknown>({
      dialect: new PostgresDialect({
        pool: new Pool({
          connectionString: databaseUrl,
          options: "-c search_path=" + schema + ",public",
        }),
      }),
    });
    db = migrationDb.withTables<{ [Table in keyof DB]: DB[Table] }>();
    await createTables(migrationDb);
    await createNotices(db);
    actorId = (
      await db
        .insertInto("actors")
        .values({ type: "system", name: "Notice creator" })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    service = new AnnouncementsService(new AnnouncementsPgRepository(db), {
      publish: async () => {},
    });
  });

  afterAll(async () => {
    if (db) await db.destroy();
    if (admin) {
      await admin.schema.dropSchema(schema).ifExists().cascade().execute();
      await admin.destroy();
    }
  });

  test("creates, orders, searches, partially patches, deletes and handles nullable creator", async () => {
    const low = await service.createNotice({
      label: "News",
      text: "A new lobby",
      priority: 0,
      createdByActorId: actorId,
    });
    const high = await service.createNotice({
      label: "Maintenance",
      text: "Network restart 100%",
      priority: 5,
      createdByActorId: actorId,
    });
    expect(low.createdAtMs).toMatch(/^\d+$/);
    expect(high.updatedAtMs).toBeNull();
    expect((await service.listNotices({ limit: 1, offset: 0 })).data).toEqual([high]);
    expect((await service.listNotices({ limit: 1, offset: 1 })).data).toEqual([low]);
    expect((await service.listNotices({ limit: 1, offset: 1 })).meta).toEqual({
      count: 1,
      total: 2,
      limit: 1,
      offset: 1,
    });
    expect(
      (await service.listNotices({ limit: 25, offset: 0, search: "RESTART 100%" })).data,
    ).toEqual([high]);
    const patched = await service.patchNotice(low.id, { priority: 7 });
    expect(patched).toMatchObject({
      label: low.label,
      text: low.text,
      createdByActorId: actorId,
      createdAtMs: low.createdAtMs,
      priority: 7,
    });
    expect(patched.updatedAtMs).toMatch(/^\d+$/);
    expect((await service.listNotices({ limit: 25, offset: 0 })).data.map((n) => n.id)).toEqual([
      low.id,
      high.id,
    ]);
    await db.deleteFrom("actors").where("id", "=", actorId).execute();
    expect((await service.getNotice(high.id)).createdByActorId).toBeNull();
    await service.deleteNotice(high.id);
    for (const result of [
      service.getNotice(high.id),
      service.patchNotice(high.id, { label: "missing" }),
      service.deleteNotice(high.id),
    ]) {
      await expect(result).rejects.toMatchObject({ code: "NOTICE_NOT_FOUND" });
    }
    await expect(
      service.createNotice({
        label: "Missing actor",
        text: "Test",
        priority: 0,
        createdByActorId: actorId,
      }),
    ).rejects.toMatchObject({ code: "NOTICE_ACTOR_NOT_FOUND" });
    await dropNotices(db);
    await createNotices(db);
    expect((await service.listNotices({ limit: 25, offset: 0 })).data).toEqual([]);
  });
});
