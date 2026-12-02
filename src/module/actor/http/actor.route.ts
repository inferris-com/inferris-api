import { validatedRoute } from "@/middleware/validation.js";
import { auditMutation, authorize } from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import { playerIdParamsSchema } from "@/module/player/http/player.schemas.js";
import type { ApiListSuccess, ApiSuccess } from "@/shared/http/api-response.types.js";
import { Router } from "express";
import type { ActorResponse } from "../actor.response-types.js";
import type { ActorService } from "../actor.service.js";
import {
  actorIdParamsSchema,
  listActorsQuerySchema,
  searchActorsQuerySchema,
  updateActorBodySchema,
} from "./actor.schemas.js";

export function createActorRouter(service: ActorService, authRepository: AuthRepository): Router {
  const router = Router();

  const readActors = authorize(authRepository, {
    apiScopes: ["actors:read"],
    argusRole: "moderator",
  });
  const writeActors = authorize(authRepository, {
    apiScopes: ["actors:write"],
    argusRole: "admin",
    privilegedRole: "administrator",
  });

  router.get(
    "/by-player/:playerId",
    readActors,
    ...validatedRoute({ params: playerIdParamsSchema }, async (req, res) => {
      const actor = await service.findActorByPlayerId(req.params.playerId);
      const body: ApiSuccess<ActorResponse> = { data: actor };
      res.json(body);
    }),
  );
  router.get(
    "/search",
    readActors,
    ...validatedRoute({ query: searchActorsQuerySchema }, async (req, res) => {
      const actors = await service.searchActors(req.query);
      const body: ApiListSuccess<ActorResponse> = {
        data: actors,
        meta: { count: actors.length },
      };
      res.json(body);
    }),
  );
  router.get(
    "/",
    readActors,
    ...validatedRoute({ query: listActorsQuerySchema }, async (req, res) => {
      const actors = await service.listActors(req.query);
      const body: ApiListSuccess<ActorResponse> = {
        data: actors.data,
        meta: { count: actors.meta.count },
      };
      res.json(body);
    }),
  );
  router.get(
    "/:actorId",
    readActors,
    ...validatedRoute({ params: actorIdParamsSchema }, async (req, res) => {
      const actor = await service.findActorById(req.params.actorId);
      const body: ApiSuccess<ActorResponse> = { data: actor };
      res.json(body);
    }),
  );
  router.patch(
    "/:actorId",
    writeActors,
    auditMutation(authRepository, "actors.update"),
    ...validatedRoute(
      { params: actorIdParamsSchema, body: updateActorBodySchema },
      async (req, res) => {
        const actor = await service.updateActorById(req.params.actorId, req.body);
        const body: ApiSuccess<ActorResponse> = { data: actor };
        res.json(body);
      },
    ),
  );

  return router;
}
