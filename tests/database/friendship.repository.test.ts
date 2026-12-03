import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "@jest/globals";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import type { DB } from "@/db/types.js";
import { up as createTables } from "@/db/migrations/20260506000000_create_dev_tables.js";
import {
  up as upgrade,
  down as downgrade,
} from "@/db/migrations/20261203000000_enforce_friendship_invariants.js";
import { createRedisClient } from "@/redis/index.js";
import { FriendshipRedisCache } from "@/module/friendship/persistence/friendship.redis-cache.js";
import { FriendshipService } from "@/module/friendship/friendship.service.js";
import { PlayerPgRepository } from "@/module/player/persistence/player.pg-repository.js";
import { FriendshipPgRepository } from "@/module/friendship/persistence/friendship.pg-repository.js";
import { friendshipStatus } from "@/module/friendship/friendship.records.js";
import {
  FriendshipNotFoundError,
  FriendshipSelfError,
  FriendshipTransitionError,
} from "@/module/friendship/friendship.errors.js";
import { PlayerNotFoundError } from "@/module/player/player.errors.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseTests = databaseUrl ? describe : describe.skip;
const page = { limit: 25, offset: 0 };

databaseTests("PostgreSQL friendships", () => {
  const schema = `friendship_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Kysely<unknown>;
  let migrationDb: Kysely<unknown>;
  let db: Kysely<DB>;
  let repo: FriendshipPgRepository;
  let a: string;
  let b: string;
  let c: string;

  async function createPlayer() {
    const actor = await db
      .insertInto("actors")
      .values({ type: "user", name: randomUUID() })
      .returning("id")
      .executeTakeFirstOrThrow();
    return (
      await db
        .insertInto("players")
        .values({ actor_id: actor.id, mojang_id: randomUUID(), username: randomUUID() })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
  }

  beforeAll(async () => {
    admin = new Kysely({
      dialect: new PostgresDialect({ pool: new Pool({ connectionString: databaseUrl }) }),
    });
    await admin.schema.createSchema(schema).execute();
    migrationDb = new Kysely<unknown>({
      dialect: new PostgresDialect({
        pool: new Pool({
          connectionString: databaseUrl,
          options: `-c search_path=${schema},public`,
        }),
      }),
    });
    db = migrationDb.withTables<DB>();
    await createTables(migrationDb);
    await db.insertInto("chat_channels").values({ key: "global" }).execute();
    await upgrade(migrationDb);
    repo = new FriendshipPgRepository(db);
  });
  beforeEach(async () => {
    a = await createPlayer();
    b = await createPlayer();
    c = await createPlayer();
  });
  afterAll(async () => {
    if (db) await db.destroy();
    if (admin) {
      await admin.schema.dropSchema(schema).ifExists().cascade().execute();
      await admin.destroy();
    }
  });

  test("complete lifecycle preserves outcome and provenance across directional requests", async () => {
    const first = await repo.mutate(a, b, "request");
    expect(first.changed).toBe(true);
    expect(friendshipStatus(first.record!, a)).toBe("outgoing");
    expect(friendshipStatus((await repo.find(b, a))!, b)).toBe("incoming");
    expect((await repo.mutate(a, b, "request")).changed).toBe(false);
    await expect(repo.mutate(a, b, "accept")).rejects.toBeInstanceOf(FriendshipTransitionError);
    await expect(repo.mutate(b, a, "request")).rejects.toBeInstanceOf(FriendshipTransitionError);
    await repo.mutate(b, a, "decline");
    expect(await repo.find(a, b)).toBeUndefined();
    expect(
      (
        await db
          .selectFrom("friend_requests")
          .selectAll()
          .where("requester_id", "=", a)
          .where("recipient_id", "=", b)
          .executeTakeFirstOrThrow()
      ).status,
    ).toBe("denied");
    await repo.mutate(a, b, "request");
    await repo.mutate(a, b, "cancel");
    expect(
      (
        await db
          .selectFrom("friend_requests")
          .selectAll()
          .where("requester_id", "=", a)
          .where("recipient_id", "=", b)
          .executeTakeFirstOrThrow()
      ).status,
    ).toBe("cancelled");
    await repo.mutate(b, a, "request");
    const accepted = await repo.mutate(a, b, "accept");
    expect(accepted.record).toMatchObject({
      requested_by_player_id: b,
      accepted_at_ms: expect.any(String),
    });
    expect(await repo.find(b, a)).toEqual(accepted.record);
    expect((await repo.mutate(a, b, "accept")).changed).toBe(false);
    const relationship = await db
      .selectFrom("friendships")
      .selectAll()
      .where("player_low_id", "=", [a, b].sort()[0]!)
      .where("player_high_id", "=", [a, b].sort()[1]!)
      .executeTakeFirstOrThrow();
    const acceptedRequest = await db
      .selectFrom("friend_requests")
      .selectAll()
      .where("id", "=", relationship.request_id!)
      .executeTakeFirstOrThrow();
    expect(acceptedRequest.status).toBe("accepted");
    expect(acceptedRequest.responded_at_ms).toBe(relationship.created_at_ms);
    await repo.mutate(b, a, "remove");
    expect(await repo.find(a, b)).toBeUndefined();
    await expect(repo.mutate(a, b, "remove")).rejects.toBeInstanceOf(FriendshipNotFoundError);
    expect(
      (
        await db
          .selectFrom("friend_requests")
          .select("status")
          .where("id", "=", acceptedRequest.id)
          .executeTakeFirstOrThrow()
      ).status,
    ).toBe("accepted");
  });

  test("concurrent duplicate and crossed requests cannot create conflicting state", async () => {
    const duplicates = await Promise.all(
      Array.from({ length: 8 }, () => repo.mutate(a, b, "request")),
    );
    expect(duplicates.filter((result) => result.changed)).toHaveLength(1);
    const cross = await Promise.allSettled([
      repo.mutate(a, c, "request"),
      repo.mutate(c, a, "request"),
    ]);
    expect(cross.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = cross.find((result) => result.status === "rejected");
    expect(rejected).toMatchObject({
      status: "rejected",
      reason: expect.any(FriendshipTransitionError),
    });
    const accepts = await Promise.all(Array.from({ length: 6 }, () => repo.mutate(b, a, "accept")));
    expect(accepts.filter((result) => result.changed)).toHaveLength(1);
    expect((await repo.list(a, { ...page, status: "accepted" })).total).toBe(1);
    expect((await repo.list(b, { ...page, status: "accepted" })).total).toBe(1);
    expect((await repo.list(a, page)).total).toBe(2);
  });

  test("lists all three statuses with deterministic pagination, hides archived players", async () => {
    await repo.mutate(a, b, "request");
    await repo.mutate(b, a, "accept");
    await repo.mutate(c, a, "request");
    const d = await createPlayer();
    await repo.mutate(a, d, "request");
    expect((await repo.list(a, { ...page, status: "accepted" })).total).toBe(1);
    expect(
      (await repo.list(a, { ...page, status: "incoming" })).rows[0]?.requested_by_player_id,
    ).toBe(c);
    expect(
      (await repo.list(a, { ...page, status: "outgoing" })).rows[0]?.requested_by_player_id,
    ).toBe(a);
    const all = await repo.list(a, page);
    const first = await repo.list(a, { limit: 1, offset: 0 });
    const second = await repo.list(a, { limit: 2, offset: 1 });
    expect(first.total).toBe(3);
    expect(second.total).toBe(3);
    expect([...first.rows, ...second.rows]).toEqual(all.rows);
    await db.updateTable("players").set({ deleted_at_ms: "123" }).where("id", "=", b).execute();
    expect((await repo.list(a, page)).total).toBe(2);
    expect(await repo.find(a, b)).toBeUndefined();
    await expect(repo.list(b, page)).rejects.toBeInstanceOf(PlayerNotFoundError);
    await expect(repo.mutate(a, b, "request")).rejects.toBeInstanceOf(PlayerNotFoundError);
    await db.updateTable("players").set({ deleted_at_ms: null }).where("id", "=", b).execute();
    expect((await repo.list(a, page)).total).toBe(3);
  });

  test("self, missing targets and direct crossed pending writes are rejected", async () => {
    await expect(repo.mutate(a, a.toUpperCase(), "request")).rejects.toBeInstanceOf(
      FriendshipSelfError,
    );
    await expect(repo.mutate(a, randomUUID(), "request")).rejects.toBeInstanceOf(
      PlayerNotFoundError,
    );
    await repo.mutate(a, b, "request");
    await expect(
      db
        .insertInto("friend_requests")
        .values({ requester_id: b, recipient_id: a, status: "pending" })
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
  });

  test("legacy friendships remain readable without fabricated request metadata", async () => {
    const [low, high] = [a, b].sort() as [string, string];
    await db
      .insertInto("friendships")
      .values({ player_low_id: low, player_high_id: high })
      .execute();
    expect(await repo.find(a, b)).toMatchObject({
      requested_by_player_id: null,
      requested_at_ms: null,
      accepted_at_ms: expect.any(String),
    });
    await repo.mutate(a, b, "remove");
    expect(await repo.find(a, b)).toBeUndefined();
  });

  const redisTest = process.env.TEST_REDIS_URL ? test : test.skip;
  redisTest(
    "database, service and Redis cache remain consistent across relationship and player visibility mutations",
    async () => {
      const client = createRedisClient(process.env.TEST_REDIS_URL);
      const namespace = `friendship_e2e:${randomUUID()}`;
      await client.connect();
      try {
        const cache = new FriendshipRedisCache(client, namespace);
        const service = new FriendshipService(repo, { publish: async () => {} }, cache);
        const players = new PlayerPgRepository(db, () => cache.invalidateAll());
        const player = await db
          .selectFrom("players")
          .selectAll()
          .where("id", "=", b)
          .executeTakeFirstOrThrow();
        const server = await db
          .insertInto("servers")
          .values({ name: randomUUID() })
          .returning("id")
          .executeTakeFirstOrThrow();
        expect((await service.list(a, page)).data).toEqual([]);
        expect((await service.list(b, page)).data).toEqual([]);
        await service.mutate(a, b, "request");
        expect((await service.list(a, page)).data[0]?.status).toBe("outgoing");
        expect((await service.list(b, page)).data[0]?.status).toBe("incoming");
        await service.mutate(b, a, "accept");
        expect((await service.list(a, page)).data[0]?.status).toBe("accepted");
        await players.deletePlayer(b);
        expect((await service.list(a, page)).data).toEqual([]);
        const identity = {
          mojangId: player.mojang_id,
          username: player.username,
          serverId: server.id,
        };
        await players.ensureMinecraftPlayerIdentity(identity);
        expect((await service.list(a, page)).data[0]?.status).toBe("accepted");
        const cached = await cache.lookup(a, page);
        await players.ensureMinecraftPlayerIdentity(identity);
        expect((await cache.lookup(a, page))?.key).toBe(cached?.key);
        await service.mutate(a, b, "remove");
        expect((await service.list(a, page)).data).toEqual([]);
        expect((await service.list(b, page)).data).toEqual([]);
      } finally {
        for await (const keys of client.scanIterator({ MATCH: `${namespace}:*`, COUNT: 100 }))
          if (keys.length) await client.del(keys);
        await client.close();
      }
    },
  );

  test("migration can roll back and reapply without discarding existing relationships", async () => {
    await repo.mutate(a, b, "request");
    const accepted = await repo.mutate(b, a, "accept");
    await downgrade(migrationDb);
    const count = await sql<{ count: string }>`
      SELECT
        count(*)
      FROM
        friendships
    `.execute(migrationDb);
    expect(Number(count.rows[0]?.count)).toBeGreaterThan(0);
    await upgrade(migrationDb);
    expect(await repo.find(a, b)).toEqual(accepted.record);
  });
});
