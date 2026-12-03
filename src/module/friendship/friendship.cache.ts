import type { ListFriendshipsInput } from "./friendship.operations.js";
import type { FriendshipListResponse } from "./friendship.response-types.js";

export interface FriendshipCache {
  lookup(
    playerId: string,
    query: ListFriendshipsInput,
  ): Promise<{ key: string; value?: FriendshipListResponse } | undefined>;
  store(key: string, value: FriendshipListResponse): Promise<void>;
  invalidate(playerId: string, otherPlayerId: string): Promise<void>;
  invalidateAll(): Promise<void>;
}
