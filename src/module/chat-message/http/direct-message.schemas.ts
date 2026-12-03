import z from "zod";

export const messagePolicySchema = z.enum(["everyone", "friends", "nobody"]);
export type MessagePolicy = z.infer<typeof messagePolicySchema>;
export const sendDirectMessageSchema = z
  .object({
    producerMessageId: z.guid(),
    // Omit the recipient to reply to the last successfully acknowledged correspondent.
    recipientPlayerId: z.guid().optional(),
    message: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .refine(
        (value) =>
          !Array.from(value).some(
            (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
          ),
        "Message contains control characters.",
      ),
  })
  .strict();
export type SendDirectMessageInput = z.infer<typeof sendDirectMessageSchema>;
export const directMessageIdParamsSchema = z.object({ messageId: z.guid() });
export const directIgnoreParamsSchema = z.object({ otherPlayerId: z.guid() });
export const directPreferencesSchema = z.object({ policy: messagePolicySchema }).strict();
export const directIgnoreQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();
export const directSendResponseSchema = z.object({
  messageId: z.guid(),
  recipientPlayerId: z.guid(),
  recipientUsername: z.string(),
  delivery: z.enum(["delivered", "unconfirmed", "blocked"]),
});
export const directClaimResponseSchema = z.object({
  messageId: z.guid(),
  senderPlayerId: z.guid(),
  senderUsername: z.string(),
  message: z.string(),
});
export const directIgnoreResponseSchema = z.object({ playerId: z.guid(), username: z.string() });
