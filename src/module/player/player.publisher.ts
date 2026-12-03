import type { RedisClient } from "@/redis/index.js";
import type {
  PlayerBadgeAssignmentResponse,
  PlayerRankAssignmentResponse,
} from "@/module/player/player.response-types.js";
import type { WatchlistEntryResponse } from "@/module/watchlist/watchlist.response-types.js";

export const playerEventChannel = "player.events";

export type PlayerEvent =
  | { event: "rank.assigned"; rank: PlayerRankAssignmentResponse }
  | { event: "badge.assigned"; badge: PlayerBadgeAssignmentResponse }
  | { event: "watchlist.created"; entry: WatchlistEntryResponse }
  | { event: "rank.revoked"; playerId: string; groupKey: string; rankKey: string }
  | { event: "badge.revoked"; playerId: string; badgeId: number }
  | { event: "watchlist.removed"; subjectActorId: string }
  | { event: "vanish.changed"; playerId: string; vanished: boolean };

export interface PlayerEventPublisher {
  publish(event: PlayerEvent): Promise<void>;
}

export class PlayerPublisher implements PlayerEventPublisher {
  constructor(private readonly redis: RedisClient) {}

  async publish(event: PlayerEvent): Promise<void> {
    await this.redis.publish(playerEventChannel, JSON.stringify(event));
  }
}
