import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import { createRedisClient, type RedisClient } from "@/redis/index.js";
import { FriendshipRedisCache } from "@/module/friendship/persistence/friendship.redis-cache.js";
import {
  FriendshipPublisher,
  friendshipEventChannel,
  type FriendshipEvent,
} from "@/module/friendship/friendship.publisher.js";
import type { FriendshipListResponse } from "@/module/friendship/friendship.response-types.js";

const url = process.env.TEST_REDIS_URL;
const redisTests = url ? describe : describe.skip;
const a = randomUUID();
const b = randomUUID();
const query = { limit: 25, offset: 0 };
const result: FriendshipListResponse = {
  data: [],
  meta: { count: 0, total: 0, limit: 25, offset: 0 },
};

redisTests("Redis friendship integration", () => {
  const namespace = `friendship_test:${randomUUID()}`;
  let client: RedisClient;
  let cache: FriendshipRedisCache;
  beforeAll(async () => {
    client = createRedisClient(url);
    await client.connect();
    cache = new FriendshipRedisCache(client, namespace);
  });
  afterAll(async () => {
    if (!client?.isOpen) return;
    for await (const keys of client.scanIterator({ MATCH: `${namespace}:*`, COUNT: 100 }))
      if (keys.length > 0) await client.del(keys);
    await client.close();
  });
  test("cache hit, TTL, filter isolation and bypass for deeper pages", async () => {
    const miss = await cache.lookup(a, query);
    expect(miss?.value).toBeUndefined();
    await cache.store(miss!.key, result);
    expect((await cache.lookup(a, query))?.value).toEqual(result);
    expect(await client.ttl(miss!.key)).toBeGreaterThan(0);
    expect(await client.ttl(miss!.key)).toBeLessThanOrEqual(30);
    expect((await cache.lookup(a, { ...query, status: "incoming" }))?.value).toBeUndefined();
    expect((await cache.lookup(a, { ...query, limit: 100 }))?.value).toBeUndefined();
    expect(await cache.lookup(a, { ...query, offset: 25 })).toBeUndefined();
  });
  test("invalidates both sides and prevents stale concurrent population", async () => {
    const first = (await cache.lookup(a, query))!;
    const second = (await cache.lookup(b, query))!;
    await cache.store(first.key, result);
    await cache.store(second.key, result);
    await cache.invalidate(a, b);
    // Simulate an old PostgreSQL read that completes after the mutation invalidated its generation.
    await cache.store(first.key, result);
    const afterA = (await cache.lookup(a, query))!;
    const afterB = (await cache.lookup(b, query))!;
    expect(afterA.key).not.toBe(first.key);
    expect(afterB.key).not.toBe(second.key);
    expect(afterA.value).toBeUndefined();
    expect(afterB.value).toBeUndefined();
  });
  test("global invalidation handles player visibility changes and corrupted values are misses", async () => {
    const before = (await cache.lookup(a, query))!;
    await client.set(before.key, "not-json", { EX: 30 });
    expect((await cache.lookup(a, query))?.value).toBeUndefined();
    await cache.invalidateAll();
    const after = (await cache.lookup(a, query))!;
    expect(after.key).not.toBe(before.key);
    expect(after.value).toBeUndefined();
  });
  test("publisher emits JSON to the actual Redis Pub/Sub channel", async () => {
    const subscriber = client.duplicate();
    await subscriber.connect();
    try {
      let resolveMessage!: (message: string) => void;
      const message = new Promise<string>((resolve) => {
        resolveMessage = resolve;
      });
      await subscriber.subscribe(friendshipEventChannel, resolveMessage);
      const event: FriendshipEvent = {
        event: "friendship.changed",
        action: "accept",
        playerId: a,
        otherPlayerId: b,
      };
      await new FriendshipPublisher(client).publish(event);
      expect(JSON.parse(await message)).toEqual(event);
    } finally {
      await subscriber.close();
    }
  });
  test("offline Redis is optional", async () => {
    const disconnected = createRedisClient(url);
    const offline = new FriendshipRedisCache(disconnected, namespace);
    expect(await offline.lookup(a, query)).toBeUndefined();
    await expect(offline.invalidate(a, b)).resolves.toBeUndefined();
    await expect(offline.invalidateAll()).resolves.toBeUndefined();
    await expect(offline.store("ignored", result)).resolves.toBeUndefined();
  });
});
