import z from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { paginatedEnvelope } from "@/openapi/envelope.schemas.js";

extendZodWithOpenApi(z);

export const friendshipStatusSchema = z.enum(["accepted", "incoming", "outgoing"]);
export const friendshipResponseSchema = z
  .object({
    playerId: z.guid(),
    otherPlayerId: z.guid(),
    requestedByPlayerId: z.guid().nullable(),
    status: friendshipStatusSchema,
    requestedAtMs: z.string().regex(/^\d+$/).nullable(),
    acceptedAtMs: z.string().regex(/^\d+$/).nullable(),
  })
  .openapi("FriendshipResponse");
export type FriendshipResponse = z.infer<typeof friendshipResponseSchema>;
export const friendshipListResponseSchema = paginatedEnvelope(friendshipResponseSchema);
export type FriendshipListResponse = z.infer<typeof friendshipListResponseSchema>;
