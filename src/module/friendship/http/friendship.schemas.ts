import z from "zod";
import { paginationQuerySchema } from "@/shared/pagination.schemas.js";
import { friendshipStatusSchema } from "../friendship.response-types.js";

// Normalize UUIDs for canonical pairing, authorization and Redis keys.
const playerId = z.guid().transform((value) => value.toLowerCase());
export const friendshipPlayerParamsSchema = z.object({ playerId });
export const friendshipPairParamsSchema = friendshipPlayerParamsSchema.extend({
  otherPlayerId: playerId,
});
export const friendshipListQuerySchema = paginationQuerySchema.extend({
  status: friendshipStatusSchema.optional(),
});
export type FriendshipListQuery = z.infer<typeof friendshipListQuerySchema>;
