import z from "zod";
import { BigIntStringSchema, UsernameSchema } from "@/shared/common.schemas.js";

export const playerIdParamsSchema = z.object({
  playerId: z.guid({ message: "Invalid player UUID format." }),
});

export const playerFlagAssignmentParamsSchema = playerIdParamsSchema.extend({
  flagKey: z.string().trim().min(1).max(64),
});

export const playerMojangIdParamsSchema = z.object({
  mojangId: z.guid({ message: "Invalid Mojang UUID format." }),
});

export const playerRankAssignmentParamsSchema = playerIdParamsSchema.extend({
  groupKey: z.string().trim().min(1).max(64),
  rankKey: z.string().trim().min(1).max(64),
});

export const playerBadgeAssignmentParamsSchema = playerIdParamsSchema.extend({
  badgeId: z.coerce.number().int().positive(),
});

// PostgreSQL bigint and the catalog's bit positions 0..62 define the writable range.
const playerFlagMaskSchema = z
  .union([z.string(), z.number().int(), z.bigint()])
  .transform((value) => value.toString())
  .pipe(
    z.string().refine((value) => /^\d+$/.test(value) && BigInt(value) <= 9223372036854775807n, {
      message: "Flag bitmask must be a non-negative signed 64-bit integer.",
    }),
  )
  .openapi({ type: "string", pattern: "^\\d+$" });

const flagKeysQuerySchema = z.preprocess(
  (value) => {
    if (Array.isArray(value)) {
      return value.flatMap((item) => String(item).split(","));
    }

    if (typeof value === "string") {
      return value.split(",");
    }

    return value;
  },
  z.array(z.string().trim().min(1).max(64)).min(1),
);

const includeInactiveQuerySchema = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

export const listPlayersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
  username: z.string().trim().min(1).max(32).optional(),
});

export const searchPlayersQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(32),
    limit: z.coerce.number().int().min(1).max(25).default(10),
    sensitive: z
      .enum(["true", "false"])
      .optional()
      .transform((value) => value === "true"),
  })
  .strict();

export const listPlayerFlagDefinitionsQuerySchema = z
  .object({
    includeInactive: includeInactiveQuerySchema,
  })
  .strict();

export const encodePlayerFlagsQuerySchema = z
  .object({
    flags: flagKeysQuerySchema,
    includeInactive: includeInactiveQuerySchema,
  })
  .strict();

export const decodePlayerFlagsQuerySchema = z
  .object({
    value: playerFlagMaskSchema,
    includeInactive: includeInactiveQuerySchema,
  })
  .strict();

export const createPlayerBodySchema = z
  .object({
    id: z.guid().optional(),

    mojangId: z.guid(),

    username: UsernameSchema,

    flags: playerFlagMaskSchema
      .describe(
        "Legacy assignment mask. Only active assigned flag definitions are accepted; derived and unknown bits are ignored.",
      )
      .default("0"),

    orbs: BigIntStringSchema.optional(),

    chatChannel: z.enum(["global", "staff", "testing"]).default("global"),
  })
  .strict();

export const updatePlayerBodySchema = z
  .object({
    username: UsernameSchema.optional(),

    flags: playerFlagMaskSchema
      .describe(
        "Legacy replacement of active assigned flags. Prefer individual flag assignment endpoints; derived and unknown bits are ignored.",
      )
      .optional(),

    orbs: BigIntStringSchema.optional(),

    chatChannel: z.enum(["global", "staff", "testing"]).optional(),

    lastSeenAtMs: BigIntStringSchema.optional().nullable(),
    lastServerId: z.guid().optional().nullable(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: "At least one field must be provided.",
  });

export const updatePlayerProfileBodySchema = z
  .object({
    bio: z.string().max(500).optional().nullable(),
    pronouns: z.string().max(16).optional().nullable(),
    featured_badge_id: z.int().optional().nullable(),
    locale: z.string().max(9).optional(),
    // Non-implemented, but allow to exist
    preferences: z.array(z.string()).optional(),
  })
  .strict()
  .refine(
    (body) =>
      [body.bio, body.pronouns, body.featured_badge_id, body.locale].some(
        (value) => value !== undefined,
      ),
    {
      message: "At least one implemented profile field must be provided.",
    },
  )
  .refine((body) => (body.preferences?.length ?? 0) === 0, {
    message: "Player preferences are not implemented yet.",
  });

export const replacePlayerRankAssignmentBodySchema = z
  .object({
    source: z.string().max(64).nullable().optional(),
  })
  .strict();

export const createPlayerBadgeAssignmentBodySchema = z
  .object({
    badgeId: z.int().positive(),
    source: z.string().max(64).nullable().optional(),
  })
  .strict();

export const assignPlayerNicknameBodySchema = z
  .object({
    nickname: UsernameSchema,
    coverRankKey: z.string().trim().min(1).max(30).nullable().optional(),
    meta: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const deletePlayerQuerySchema = z
  .object({
    // Accept the old explicit soft-delete option, but never hard-delete identities.
    hard: z.literal("false").optional(),
  })
  .strict();

export type PlayerIdParams = z.infer<typeof playerIdParamsSchema>;
export type PlayerMojangIdParams = z.infer<typeof playerMojangIdParamsSchema>;
export type PlayerRankAssignmentParams = z.infer<typeof playerRankAssignmentParamsSchema>;
export type PlayerBadgeAssignmentParams = z.infer<typeof playerBadgeAssignmentParamsSchema>;

export type ListPlayersQuery = z.infer<typeof listPlayersQuerySchema>;
export type SearchPlayersQuery = z.infer<typeof searchPlayersQuerySchema>;
export type ListPlayerFlagDefinitionsQuery = z.infer<typeof listPlayerFlagDefinitionsQuerySchema>;
export type EncodePlayerFlagsQuery = z.infer<typeof encodePlayerFlagsQuerySchema>;
export type DecodePlayerFlagsQuery = z.infer<typeof decodePlayerFlagsQuerySchema>;

export type CreatePlayerBody = z.infer<typeof createPlayerBodySchema>;
export type CreatePlayerBadgeAssignmentBody = z.infer<typeof createPlayerBadgeAssignmentBodySchema>;
export type AssignPlayerNicknameBody = z.infer<typeof assignPlayerNicknameBodySchema>;
export type ReplaceRankAssignmentBody = z.infer<typeof replacePlayerRankAssignmentBodySchema>;
export type UpdatePlayerBody = z.infer<typeof updatePlayerBodySchema>;
export type UpdateProfileBody = z.infer<typeof updatePlayerProfileBodySchema>;
