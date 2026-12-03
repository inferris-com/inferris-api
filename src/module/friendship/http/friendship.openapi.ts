import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import {
  errorResponse,
  noContentResponse,
  paginatedResponse,
  standardErrorResponses,
  successResponse,
} from "@/openapi/openapi.helpers.js";
import { friendshipResponseSchema } from "../friendship.response-types.js";
import {
  friendshipListQuerySchema,
  friendshipPairParamsSchema,
  friendshipPlayerParamsSchema,
} from "./friendship.schemas.js";

export function registerFriendshipOpenApi(registry: OpenAPIRegistry): void {
  const security = [{ minecraftSessionAuth: [] }, { apiKeyAuth: [] }];
  const readAccess =
    "Minecraft sessions may only read their own relationships; service API keys require friends:read.";
  const writeAccess =
    "Minecraft sessions may only act for themselves; service API keys require friends:write.";
  const tags = ["Friends"];
  const mutationErrors = {
    ...standardErrorResponses,
    "409": errorResponse("Invalid friendship transition"),
  };
  registry.registerPath({
    method: "get",
    path: "/friends/{playerId}",
    tags,
    security,
    summary: "List a player's friendships and requests",
    description: readAccess,
    operationId: "listFriendships",
    request: { params: friendshipPlayerParamsSchema, query: friendshipListQuerySchema },
    responses: { "200": paginatedResponse(friendshipResponseSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    method: "get",
    path: "/friends/{playerId}/{otherPlayerId}",
    tags,
    security,
    summary: "Get a relationship",
    description: readAccess,
    operationId: "getFriendship",
    request: { params: friendshipPairParamsSchema },
    responses: { "200": successResponse(friendshipResponseSchema), ...standardErrorResponses },
  });
  const actions = [
    {
      action: "request",
      summary: "Send a friend request",
      operationId: "requestFriendship",
      returnsRelationship: true,
    },
    {
      action: "accept",
      summary: "Accept an incoming friend request",
      operationId: "acceptFriendship",
      returnsRelationship: true,
    },
    {
      action: "decline",
      summary: "Decline an incoming friend request",
      operationId: "declineFriendship",
      returnsRelationship: false,
    },
    {
      action: "cancel",
      summary: "Cancel an outgoing friend request",
      operationId: "cancelFriendship",
      returnsRelationship: false,
    },
  ] as const;
  for (const { action, summary, operationId, returnsRelationship } of actions) {
    registry.registerPath({
      method: "post",
      path: `/friends/{playerId}/{otherPlayerId}/${action}`,
      tags,
      security,
      summary,
      description: writeAccess,
      operationId,
      request: { params: friendshipPairParamsSchema },
      responses: {
        ...(returnsRelationship
          ? { "200": successResponse(friendshipResponseSchema) }
          : { "204": noContentResponse }),
        ...mutationErrors,
      },
    });
  }
  registry.registerPath({
    method: "delete",
    path: "/friends/{playerId}/{otherPlayerId}",
    tags,
    security,
    summary: "Remove an accepted friendship",
    description: writeAccess,
    operationId: "removeFriendship",
    request: { params: friendshipPairParamsSchema },
    responses: { "204": noContentResponse, ...mutationErrors },
  });
}
