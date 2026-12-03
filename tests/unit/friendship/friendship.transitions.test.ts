import { describe, expect, test } from "@jest/globals";
import type { FriendshipAction, FriendshipRecord } from "@/module/friendship/friendship.records.js";
import { resolveFriendshipTransition } from "@/module/friendship/friendship.transitions.js";
import {
  FriendshipNotFoundError,
  FriendshipTransitionError,
} from "@/module/friendship/friendship.errors.js";

const requester = "a";
const recipient = "b";
const pending: FriendshipRecord = {
  player_low_id: requester,
  player_high_id: recipient,
  requested_by_player_id: requester,
  requested_at_ms: "100",
  accepted_at_ms: null,
};
const accepted = { ...pending, accepted_at_ms: "200" };
const actions: FriendshipAction[] = ["request", "accept", "decline", "cancel", "remove"];

describe("friendship transitions", () => {
  test("only a request creates a missing relationship", () => {
    expect(resolveFriendshipTransition(undefined, requester, "request")).toBe("insert");
    for (const action of actions.filter((a) => a !== "request"))
      expect(() => resolveFriendshipTransition(undefined, requester, action)).toThrow(
        FriendshipNotFoundError,
      );
  });
  test("only the recipient may accept or decline; opposite requests do not silently accept", () => {
    expect(resolveFriendshipTransition(pending, recipient, "accept")).toBe("accept");
    expect(resolveFriendshipTransition(pending, recipient, "decline")).toBe("delete");
    for (const action of ["request", "cancel", "remove"] as const)
      expect(() => resolveFriendshipTransition(pending, recipient, action)).toThrow(
        FriendshipTransitionError,
      );
    expect(resolveFriendshipTransition(pending, requester, "cancel")).toBe("delete");
    expect(resolveFriendshipTransition(pending, requester, "request")).toBe("unchanged");
    for (const action of ["accept", "decline", "remove"] as const)
      expect(() => resolveFriendshipTransition(pending, requester, action)).toThrow(
        FriendshipTransitionError,
      );
  });
  test("accepted relationships are mutual; the recipient may retry acceptance", () => {
    expect(resolveFriendshipTransition(accepted, recipient, "accept")).toBe("unchanged");
    expect(() => resolveFriendshipTransition(accepted, requester, "accept")).toThrow(
      FriendshipTransitionError,
    );
    for (const playerId of [requester, recipient]) {
      expect(resolveFriendshipTransition(accepted, playerId, "remove")).toBe("delete");
      for (const action of ["request", "decline", "cancel"] as const)
        expect(() => resolveFriendshipTransition(accepted, playerId, action)).toThrow(
          FriendshipTransitionError,
        );
    }
  });
});
