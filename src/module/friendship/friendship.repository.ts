import type { PaginatedResult, PaginationQuery } from "@/shared/pagination.schemas.js";
import type {
  FriendshipAction,
  FriendshipChange,
  FriendshipRecord,
  FriendshipStatus,
} from "./friendship.records.js";

export interface FriendshipRepository {
  list(
    playerId: string,
    query: PaginationQuery & { status?: FriendshipStatus | undefined },
  ): Promise<PaginatedResult<FriendshipRecord>>;
  find(playerId: string, otherPlayerId: string): Promise<FriendshipRecord | undefined>;
  mutate(
    playerId: string,
    otherPlayerId: string,
    action: FriendshipAction,
  ): Promise<FriendshipChange>;
}
