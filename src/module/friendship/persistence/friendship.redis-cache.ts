import { randomUUID } from "node:crypto";
import { logger } from "@/logger.js";
import type { RedisClient } from "@/redis/index.js";
import type { FriendshipListQuery } from "../http/friendship.schemas.js";
import {
  friendshipListResponseSchema,
  type FriendshipListResponse,
} from "../friendship.response-types.js";

const ttlSeconds = 30;
const generationTtlSeconds = 120;

export interface FriendshipCache {
  lookup(
    playerId: string,
    query: FriendshipListQuery,
  ): Promise<{ key: string; value?: FriendshipListResponse } | undefined>;
  store(key: string, value: FriendshipListResponse): Promise<void>;
  invalidate(playerId: string, otherPlayerId: string): Promise<void>;
  invalidateAll(): Promise<void>;
}

export class FriendshipRedisCache implements FriendshipCache {
  constructor(
    private readonly redis: RedisClient,
    private readonly namespace = "friendships:v1",
  ) {}

  private get globalGenerationKey() {
    return `${this.namespace}:generation`;
  }
  private playerGenerationKey(id: string) {
    return `${this.namespace}:player:${id}:generation`;
  }

  async lookup(playerId: string, query: FriendshipListQuery) {
    // Bound cache cardinality: deeper pages are always fetched from PostgreSQL.
    if (!this.redis.isReady || query.offset !== 0) return undefined;
    try {
      const client = this.redis.withAbortSignal(AbortSignal.timeout(500));
      const [global, player] = await Promise.all([
        this.generation(client, this.globalGenerationKey),
        this.generation(client, this.playerGenerationKey(playerId)),
      ]);
      if (!global || !player) return undefined;
      const key = `${this.namespace}:list:${playerId}:${global}:${player}:${query.status ?? "all"}:${query.limit}`;
      const raw = await client.get(key);
      if (raw !== null) {
        const parsed = friendshipListResponseSchema.safeParse(JSON.parse(raw));
        if (
          parsed.success &&
          parsed.data.meta.limit === query.limit &&
          parsed.data.meta.offset === 0 &&
          parsed.data.data.every(
            (entry) =>
              entry.playerId === playerId && (!query.status || entry.status === query.status),
          )
        )
          return { key, value: parsed.data };
      }
      return { key };
    } catch (error) {
      logger.warn({ err: error }, "Friendship cache lookup failed");
      return undefined;
    }
  }

  async store(key: string, value: FriendshipListResponse): Promise<void> {
    if (!this.redis.isReady) return;
    try {
      // An invalidation makes this generation unreachable even if an old read finishes late.
      await this.redis
        .withAbortSignal(AbortSignal.timeout(500))
        .set(key, JSON.stringify(value), { EX: ttlSeconds });
    } catch (error) {
      logger.warn({ err: error }, "Friendship cache write failed");
    }
  }

  async invalidate(playerId: string, otherPlayerId: string): Promise<void> {
    await this.deleteGenerations([
      this.playerGenerationKey(playerId),
      this.playerGenerationKey(otherPlayerId),
    ]);
  }

  async invalidateAll(): Promise<void> {
    await this.deleteGenerations([this.globalGenerationKey]);
  }

  private async deleteGenerations(keys: string[]): Promise<void> {
    if (!this.redis.isReady) {
      logger.warn("Redis unavailable; friendship cache invalidation skipped");
      return;
    }
    try {
      await this.redis.withAbortSignal(AbortSignal.timeout(500)).del(keys);
    } catch (error) {
      logger.warn({ err: error }, "Friendship cache invalidation failed");
    }
  }

  private async generation(
    client: ReturnType<RedisClient["withAbortSignal"]>,
    key: string,
  ): Promise<string | null> {
    const current = await client.get(key);
    if (current !== null) return current;
    const next = randomUUID();
    return (await client.set(key, next, { NX: true, EX: generationTtlSeconds })) === "OK"
      ? next
      : client.get(key);
  }
}
