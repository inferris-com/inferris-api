// Read model spanning pending requests and accepted friendships.
export type FriendshipRecord = {
  player_low_id: string;
  player_high_id: string;
  requested_by_player_id: string | null;
  requested_at_ms: string | null;
  accepted_at_ms: string | null;
};

export type FriendshipAction = "request" | "accept" | "decline" | "cancel" | "remove";
export type FriendshipStatus = "accepted" | "incoming" | "outgoing";
export type FriendshipChange = { record: FriendshipRecord | null; changed: boolean };

export function friendshipStatus(record: FriendshipRecord, playerId: string): FriendshipStatus {
  if (record.accepted_at_ms !== null) return "accepted";
  return record.requested_by_player_id === playerId ? "outgoing" : "incoming";
}
