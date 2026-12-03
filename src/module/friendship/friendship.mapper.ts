import { int8ToStringOrNull } from "@/shared/db/int8.js";
import { friendshipStatus, type FriendshipRecord } from "./friendship.records.js";
import type { FriendshipResponse } from "./friendship.response-types.js";

export function toFriendshipResponse(
  record: FriendshipRecord,
  playerId: string,
): FriendshipResponse {
  return {
    playerId,
    otherPlayerId: record.player_low_id === playerId ? record.player_high_id : record.player_low_id,
    requestedByPlayerId: record.requested_by_player_id,
    status: friendshipStatus(record, playerId),
    requestedAtMs: int8ToStringOrNull(record.requested_at_ms),
    acceptedAtMs: int8ToStringOrNull(record.accepted_at_ms),
  };
}
