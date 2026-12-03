import type z from "zod";
import { playerIdParamsSchema } from "@/module/player/http/player.schemas.js";
import { paginationQuerySchema } from "@/shared/pagination.schemas.js";
import { friendshipStatusSchema } from "../friendship.response-types.js";

// Normalize internal UUIDs for canonical pairing and Redis keys.
const playerId = playerIdParamsSchema.shape.playerId.transform((value) => value.toLowerCase());
export const friendshipPlayerParamsSchema = playerIdParamsSchema.extend({ playerId });
export const friendshipPairParamsSchema = friendshipPlayerParamsSchema.extend({
  otherPlayerId: playerId,
});
export const friendshipListQuerySchema = paginationQuerySchema
  .extend({
    status: friendshipStatusSchema.optional(),
  })
  .strict();
export type FriendshipListQuery = z.infer<typeof friendshipListQuerySchema>;
