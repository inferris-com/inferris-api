import type { PaginatedResult } from "@/shared/pagination.schemas.js";
import type { FriendshipAction, FriendshipChange, FriendshipRecord } from "./friendship.records.js";

import type { ListFriendshipsInput } from "./friendship.operations.js";

export interface FriendshipRepository {
  list(playerId: string, query: ListFriendshipsInput): Promise<PaginatedResult<FriendshipRecord>>;
  find(playerId: string, otherPlayerId: string): Promise<FriendshipRecord | undefined>;
  mutate(
    playerId: string,
    otherPlayerId: string,
    action: FriendshipAction,
  ): Promise<FriendshipChange>;
}
