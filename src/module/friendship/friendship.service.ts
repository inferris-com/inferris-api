import { logger } from "@/logger.js";
import { FriendshipNotFoundError, FriendshipSelfError } from "./friendship.errors.js";
import type { FriendshipEventPublisher } from "./friendship.publisher.js";
import type { FriendshipRepository } from "./friendship.repository.js";
import type { FriendshipAction } from "./friendship.records.js";
import { toFriendshipResponse } from "./friendship.mapper.js";
import type { FriendshipListResponse, FriendshipResponse } from "./friendship.response-types.js";
import type { ListFriendshipsInput } from "./friendship.operations.js";
import type { FriendshipCache } from "./friendship.cache.js";

export class FriendshipService {
  constructor(
    private readonly repository: FriendshipRepository,
    private readonly publisher: FriendshipEventPublisher,
    private readonly cache: FriendshipCache,
  ) {}

  async list(playerId: string, query: ListFriendshipsInput): Promise<FriendshipListResponse> {
    playerId = playerId.toLowerCase();
    const cached = await this.cache.lookup(playerId, query);
    if (cached?.value) return cached.value;
    const result = await this.repository.list(playerId, query);
    const value = {
      data: result.rows.map((record) => toFriendshipResponse(record, playerId)),
      meta: {
        count: result.rows.length,
        total: result.total,
        limit: result.limit,
        offset: result.offset,
      },
    };
    if (cached) await this.cache.store(cached.key, value);
    return value;
  }

  async get(playerId: string, otherPlayerId: string): Promise<FriendshipResponse> {
    playerId = playerId.toLowerCase();
    otherPlayerId = otherPlayerId.toLowerCase();
    this.assertDistinct(playerId, otherPlayerId);
    const record = await this.repository.find(playerId, otherPlayerId);
    if (!record) throw new FriendshipNotFoundError();
    return toFriendshipResponse(record, playerId);
  }

  async mutate(
    playerId: string,
    otherPlayerId: string,
    action: FriendshipAction,
  ): Promise<FriendshipResponse | null> {
    playerId = playerId.toLowerCase();
    otherPlayerId = otherPlayerId.toLowerCase();
    this.assertDistinct(playerId, otherPlayerId);
    const result = await this.repository.mutate(playerId, otherPlayerId, action);
    if (result.changed) {
      await this.cache.invalidate(playerId, otherPlayerId);
      try {
        await this.publisher.publish({
          event: "friendship.changed",
          action,
          playerId,
          otherPlayerId,
        });
      } catch (error) {
        logger.warn({ err: error }, "Committed friendship notification failed");
      }
    }
    return result.record ? toFriendshipResponse(result.record, playerId) : null;
  }

  private assertDistinct(playerId: string, otherPlayerId: string): void {
    if (playerId === otherPlayerId) throw new FriendshipSelfError();
  }
}
