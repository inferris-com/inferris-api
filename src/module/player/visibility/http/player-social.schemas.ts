import z from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { friendshipResponseSchema } from "@/module/friendship/friendship.response-types.js";

extendZodWithOpenApi(z);
export const socialCompletionQuerySchema = z
  .object({
    prefix: z.string().max(64).default(""),
    limit: z.coerce.number().int().min(1).max(30).default(15),
  })
  .strict();
export const socialRequestSchema = z.object({ name: z.string().trim().min(1).max(64) }).strict();
export const socialFriendMutationParamsSchema = z.object({
  otherPlayerId: z.guid(),
  action: z.enum(["accept", "decline", "cancel", "remove"]),
});
export const socialPreferencesSchema = z.object({ acceptsRequests: z.boolean() }).strict();
export const socialFriendResponseSchema = friendshipResponseSchema
  .extend({
    username: z.string(),
    online: z.boolean(),
  })
  .openapi("SocialFriendResponse");
