// Application input is independent of HTTP validation and persistence.
import type { FriendshipStatus } from "./friendship.records.js";

export type ListFriendshipsInput = {
  limit: number;
  offset: number;
  status?: FriendshipStatus | undefined;
};
