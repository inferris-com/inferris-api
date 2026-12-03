import z from "zod";
import { friendshipStatus, type FriendshipRecord } from "./friendship.records.js";

export const friendshipStatusSchema = z.enum(["accepted", "incoming", "outgoing"]);
export const friendshipResponseSchema = z.object({
  playerId: z.guid(),
  otherPlayerId: z.guid(),
  requestedByPlayerId: z.guid().nullable(),
  status: friendshipStatusSchema,
  requestedAtMs: z.string().regex(/^\d+$/).nullable(),
  acceptedAtMs: z.string().regex(/^\d+$/).nullable(),
});
export type FriendshipResponse = z.infer<typeof friendshipResponseSchema>;
export const friendshipListResponseSchema = z.object({
  data: z.array(friendshipResponseSchema),
  meta: z.object({
    count: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
    offset: z.number().int().nonnegative(),
  }),
});
export type FriendshipListResponse = z.infer<typeof friendshipListResponseSchema>;

export function toFriendshipResponse(
  record: FriendshipRecord,
  playerId: string,
): FriendshipResponse {
  return {
    playerId,
    otherPlayerId: record.player_low_id === playerId ? record.player_high_id : record.player_low_id,
    requestedByPlayerId: record.requested_by_player_id,
    status: friendshipStatus(record, playerId),
    requestedAtMs: record.requested_at_ms,
    acceptedAtMs: record.accepted_at_ms,
  };
}
