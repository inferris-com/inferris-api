import { FriendshipNotFoundError, FriendshipTransitionError } from "./friendship.errors.js";
import {
  friendshipStatus,
  type FriendshipAction,
  type FriendshipRecord,
} from "./friendship.records.js";

export type FriendshipTransition = "insert" | "accept" | "delete" | "unchanged";

/** Evaluate only after the repository has locked both participants. */
export function resolveFriendshipTransition(
  record: FriendshipRecord | undefined,
  playerId: string,
  action: FriendshipAction,
): FriendshipTransition {
  if (!record) {
    if (action === "request") return "insert";
    throw new FriendshipNotFoundError();
  }
  const status = friendshipStatus(record, playerId);
  switch (action) {
    case "request":
      if (status === "outgoing") return "unchanged";
      throw new FriendshipTransitionError(
        status === "incoming"
          ? "Accept the incoming request instead."
          : "Players are already friends.",
      );
    case "accept":
      if (status === "incoming") return "accept";
      if (
        status === "accepted" &&
        record.requested_by_player_id !== null &&
        record.requested_by_player_id !== playerId
      )
        return "unchanged";
      break;
    case "decline":
      if (status === "incoming") return "delete";
      break;
    case "cancel":
      if (status === "outgoing") return "delete";
      break;
    case "remove":
      if (status === "accepted") return "delete";
      break;
  }
  throw new FriendshipTransitionError("This action is not valid for the current relationship.");
}
