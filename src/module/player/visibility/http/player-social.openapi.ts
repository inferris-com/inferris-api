import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import z from "zod";
import {
  jsonBody,
  paginatedResponse,
  standardErrorResponses,
  successResponse,
} from "@/openapi/openapi.helpers.js";
import { friendshipListQuerySchema } from "@/module/friendship/http/friendship.schemas.js";
import { friendshipResponseSchema } from "@/module/friendship/friendship.response-types.js";
import {
  socialCompletionQuerySchema,
  socialRequestSchema,
  socialFriendMutationParamsSchema,
  socialPreferencesSchema,
  socialFriendResponseSchema,
} from "./player-social.schemas.js";

export function registerPlayerSocialOpenApi(registry: OpenAPIRegistry) {
  const tags = ["Player Social"];
  const security = [{ minecraftSessionAuth: [] }];
  const base = "/social";
  registry.registerPath({
    method: "get",
    path: base + "/targets",
    tags,
    security,
    operationId: "completeSocialTargets",
    summary: "Find visible online names",
    request: { query: socialCompletionQuerySchema },
    responses: { "200": successResponse(z.array(z.string())), ...standardErrorResponses },
  });
  registry.registerPath({
    method: "get",
    path: base + "/friends",
    tags,
    security,
    operationId: "listSocialFriends",
    summary: "List own friendships and viewer-relative actual-identity presence",
    request: { query: friendshipListQuerySchema },
    responses: { "200": paginatedResponse(socialFriendResponseSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    method: "post",
    path: base + "/friends/request",
    tags,
    security,
    operationId: "requestSocialFriend",
    summary: "Request a persistent friendship by name",
    request: { body: { content: { "application/json": jsonBody(socialRequestSchema) } } },
    responses: {
      "200": successResponse(friendshipResponseSchema.nullable()),
      ...standardErrorResponses,
    },
  });
  registry.registerPath({
    method: "post",
    path: base + "/friends/{otherPlayerId}/{action}",
    tags,
    security,
    operationId: "mutateSocialFriend",
    summary: "Respond to or remove an existing friendship",
    request: { params: socialFriendMutationParamsSchema },
    responses: {
      "200": successResponse(friendshipResponseSchema.nullable()),
      ...standardErrorResponses,
    },
  });
  registry.registerPath({
    method: "get",
    path: base + "/preferences",
    tags,
    security,
    operationId: "getSocialPreferences",
    summary: "Read own friend request preferences",
    responses: { "200": successResponse(socialPreferencesSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    method: "put",
    path: base + "/preferences",
    tags,
    security,
    operationId: "updateSocialPreferences",
    summary: "Update own friend request preferences",
    request: { body: { content: { "application/json": jsonBody(socialPreferencesSchema) } } },
    responses: { "200": successResponse(socialPreferencesSchema), ...standardErrorResponses },
  });
}
