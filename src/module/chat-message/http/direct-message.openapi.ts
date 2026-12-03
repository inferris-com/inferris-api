import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import {
  jsonBody,
  listResponse,
  standardErrorResponses,
  successResponse,
  serviceSecurity,
} from "@/openapi/openapi.helpers.js";
import { chatMessageListResponseSchema } from "../chat-message.response-types.js";
import { listChatMessagesQuerySchema } from "./chat-message.schemas.js";
import {
  sendDirectMessageSchema,
  directMessageIdParamsSchema,
  directIgnoreParamsSchema,
  directPreferencesSchema,
  directIgnoreQuerySchema,
  directSendResponseSchema,
  directClaimResponseSchema,
  directIgnoreResponseSchema,
} from "./direct-message.schemas.js";

export function registerDirectMessageOpenApi(registry: OpenAPIRegistry) {
  const tags = ["Direct Messages"];
  const security = [{ minecraftSessionAuth: [] }];
  const prefix = "/chat-messages/direct";
  registry.registerPath({
    method: "post",
    path: prefix,
    tags,
    security,
    operationId: "sendDirectMessage",
    summary: "Send a direct message or reply",
    description:
      "Sender and origin are derived from the Minecraft session. Use recipientName to resolve a visible nickname or username. Omitting both recipient fields replies to the last acknowledged correspondent. IDs and actual usernames are withheld when the viewer cannot see through a nickname. The result distinguishes proxy acknowledgement from unconfirmed delivery.",
    request: { body: { content: { "application/json": jsonBody(sendDirectMessageSchema) } } },
    responses: { "201": successResponse(directSendResponseSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    method: "post",
    path: `${prefix}/{messageId}/claim`,
    tags,
    security,
    operationId: "claimDirectMessage",
    summary: "Claim a routed direct message once",
    description:
      "Only the target Minecraft network session may claim message content. Claiming is at-most-once.",
    request: { params: directMessageIdParamsSchema },
    responses: { "200": successResponse(directClaimResponseSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    method: "post",
    path: `${prefix}/{messageId}/ack`,
    tags,
    security,
    operationId: "acknowledgeDirectMessage",
    summary: "Acknowledge a claimed message after proxy delivery",
    request: { params: directMessageIdParamsSchema },
    responses: { "204": { description: "Acknowledged" }, ...standardErrorResponses },
  });
  registry.registerPath({
    method: "get",
    path: `${prefix}/preferences`,
    tags,
    security,
    operationId: "getDirectMessagePreferences",
    summary: "Get your messaging policy",
    responses: { "200": successResponse(directPreferencesSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    method: "put",
    path: `${prefix}/preferences`,
    tags,
    security,
    operationId: "setDirectMessagePreferences",
    summary: "Set your messaging policy",
    request: { body: { content: { "application/json": jsonBody(directPreferencesSchema) } } },
    responses: { "200": successResponse(directPreferencesSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    method: "get",
    path: `${prefix}/ignores`,
    tags,
    security,
    operationId: "listDirectMessageIgnores",
    summary: "List your ignored players",
    request: { query: directIgnoreQuerySchema },
    responses: { "200": listResponse(directIgnoreResponseSchema), ...standardErrorResponses },
  });
  for (const method of ["put", "delete"] as const) {
    registry.registerPath({
      method,
      path: `${prefix}/ignores/{otherPlayerId}`,
      tags,
      security,
      operationId: method === "put" ? "ignoreDirectMessagePlayer" : "unignoreDirectMessagePlayer",
      summary: method === "put" ? "Ignore a player" : "Remove a player ignore",
      request: { params: directIgnoreParamsSchema },
      responses: { "204": { description: "Updated" }, ...standardErrorResponses },
    });
  }
  registry.registerPath({
    method: "get",
    path: `${prefix}/history`,
    tags,
    security: serviceSecurity,
    operationId: "listDirectMessageHistory",
    summary: "Read private message moderation records",
    description:
      "Requires the dedicated chat:direct:read scope. Access is audited; ordinary chat history never includes private messages.",
    request: { query: listChatMessagesQuerySchema },
    responses: {
      "200": {
        description: "Private messages",
        content: { "application/json": jsonBody(chatMessageListResponseSchema) },
      },
      ...standardErrorResponses,
    },
  });
}
