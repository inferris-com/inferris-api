import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";

import { playerIdParamsSchema } from "@/module/player/http/player.schemas.js";
import {
  jsonBody,
  listResponse,
  standardErrorResponses,
  successResponse,
  userOrServiceSecurity,
} from "@/openapi/openapi.helpers.js";
import { actorResponseSchema } from "../actor.response-types.js";
import {
  actorIdParamsSchema,
  listActorsQuerySchema,
  searchActorsQuerySchema,
  updateActorBodySchema,
} from "./actor.schemas.js";

export function registerActorOpenApi(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/actors/by-player/{playerId}",
    tags: ["Actors"],
    security: userOrServiceSecurity,
    summary: "Get an actor by player ID",
    operationId: "getActorByPlayerId",
    request: { params: playerIdParamsSchema },
    responses: { "200": successResponse(actorResponseSchema), ...standardErrorResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/actors",
    tags: ["Actors"],
    security: userOrServiceSecurity,
    summary: "List actors",
    operationId: "listActors",
    request: { query: listActorsQuerySchema },
    responses: { "200": listResponse(actorResponseSchema), ...standardErrorResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/actors/search",
    tags: ["Actors"],
    security: userOrServiceSecurity,
    summary: "Search actors by name",
    operationId: "searchActors",
    request: { query: searchActorsQuerySchema },
    responses: { "200": listResponse(actorResponseSchema), ...standardErrorResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/actors/{actorId}",
    tags: ["Actors"],
    security: userOrServiceSecurity,
    summary: "Get an actor",
    operationId: "getActor",
    request: { params: actorIdParamsSchema },
    responses: { "200": successResponse(actorResponseSchema), ...standardErrorResponses },
  });

  registry.registerPath({
    method: "patch",
    path: "/actors/{actorId}",
    tags: ["Actors"],
    security: userOrServiceSecurity,
    summary: "Update an actor display label",
    description:
      "Changes only the nullable display label. Actor kind, identity links, and timestamps are server-managed.",
    operationId: "updateActor",
    request: {
      params: actorIdParamsSchema,
      body: { required: true, content: { "application/json": jsonBody(updateActorBodySchema) } },
    },
    responses: { "200": successResponse(actorResponseSchema), ...standardErrorResponses },
  });
}
