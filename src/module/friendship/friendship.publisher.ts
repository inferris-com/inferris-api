import type { RedisClient } from "@/redis/index.js";
import { logger } from "@/logger.js";
import type { FriendshipAction } from "./friendship.records.js";

export const friendshipEventChannel = "friendship.events";
export type FriendshipEvent = {
  event: "friendship.changed";
  action: FriendshipAction;
  playerId: string;
  otherPlayerId: string;
};
export interface FriendshipEventPublisher {
  publish(event: FriendshipEvent): Promise<void>;
}

export class FriendshipPublisher implements FriendshipEventPublisher {
  constructor(private readonly redis: RedisClient) {}
  async publish(event: FriendshipEvent): Promise<void> {
    if (!this.redis.isReady) {
      logger.warn("Redis unavailable; friendship change notification skipped");
      return;
    }
    await this.redis
      .withAbortSignal(AbortSignal.timeout(500))
      .publish(friendshipEventChannel, JSON.stringify(event));
  }
}
