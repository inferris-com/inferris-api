import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import {
  errorResponse,
  jsonBody,
  noContentResponse,
  paginatedResponse,
  standardErrorResponses,
  successResponse,
  userOrServiceSecurity,
} from "@/openapi/openapi.helpers.js";
import { alertResponseSchema, noticeResponseSchema } from "../announcements.response-types.js";
import {
  createNoticeSchema,
  listNoticesQuerySchema,
  noticeParamsSchema,
  patchNoticeSchema,
  sendAlertSchema,
} from "./announcements.schemas.js";

export function registerAnnouncementsOpenApi(registry: OpenAPIRegistry): void {
  const common = {
    tags: ["Announcements"],
    security: [...userOrServiceSecurity, { minecraftSessionAuth: [] }],
  };
  const read = "Requires servers:read or moderator-level staff access.";
  const manage = "Requires administrator-level staff access and an authenticated actor.";
  registry.registerPath({
    ...common,
    method: "get",
    path: "/announcements/notices",
    operationId: "listNotices",
    summary: "List notices",
    description: read + " Ordered by descending priority, then newest first.",
    request: { query: listNoticesQuerySchema },
    responses: { "200": paginatedResponse(noticeResponseSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    ...common,
    method: "get",
    path: "/announcements/notices/{id}",
    operationId: "getNotice",
    summary: "Get a notice",
    description: read,
    request: { params: noticeParamsSchema },
    responses: { "200": successResponse(noticeResponseSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    ...common,
    method: "post",
    path: "/announcements/notices",
    operationId: "createNotice",
    summary: "Create a notice",
    description: manage,
    request: {
      body: { required: true, content: { "application/json": jsonBody(createNoticeSchema) } },
    },
    responses: { "201": successResponse(noticeResponseSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    ...common,
    method: "patch",
    path: "/announcements/notices/{id}",
    operationId: "patchNotice",
    summary: "Update a notice",
    description: manage + " Omitted fields are preserved.",
    request: {
      params: noticeParamsSchema,
      body: { required: true, content: { "application/json": jsonBody(patchNoticeSchema) } },
    },
    responses: { "200": successResponse(noticeResponseSchema), ...standardErrorResponses },
  });
  registry.registerPath({
    ...common,
    method: "delete",
    path: "/announcements/notices/{id}",
    operationId: "deleteNotice",
    summary: "Delete a notice",
    description: manage,
    request: { params: noticeParamsSchema },
    responses: { "204": noContentResponse, ...standardErrorResponses },
  });
  registry.registerPath({
    ...common,
    method: "post",
    path: "/announcements/alerts",
    operationId: "sendNetworkAlert",
    summary: "Broadcast a network alert",
    description:
      "Requires moderator-level staff access and an authenticated actor. Publishes a transient Redis event to currently connected subscribers; acceptance is not a player delivery receipt.",
    request: {
      body: { required: true, content: { "application/json": jsonBody(sendAlertSchema) } },
    },
    responses: {
      "202": successResponse(alertResponseSchema, "Alert published"),
      ...standardErrorResponses,
      "429": errorResponse("Rate limited"),
      "503": errorResponse("Alert publication could not be confirmed"),
    },
  });
}
