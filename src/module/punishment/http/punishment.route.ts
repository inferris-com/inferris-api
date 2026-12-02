import { Router, type Request } from "express";

import { ValidationError } from "@/error/app-error.js";
import { validatedRoute } from "@/middleware/validation.js";
import {
  auditMutation,
  authorize,
  getRequestActorId,
  requireActor,
} from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import { authorizeListIdentities } from "@/module/actor/http/actor-summary.middleware.js";
import type { PunishmentService } from "../punishment.service.js";
import {
  createPunishmentBodySchema,
  listPunishmentsQuerySchema,
  punishmentCodeParamsSchema,
  punishmentIdParamsSchema,
  revokePunishmentBodySchema,
} from "./punishment.schemas.js";

function requiredActorId(req: Request): string {
  const actorId = getRequestActorId(req);
  if (!actorId) {
    throw new ValidationError({
      code: "ACTOR_REQUIRED",
      message: "This endpoint requires an actor-bearing credential.",
    });
  }
  return actorId;
}

export function createPunishmentRouter(
  service: PunishmentService,
  authRepository: AuthRepository,
): Router {
  const router = Router();
  const readPunishments = authorize(authRepository, {
    apiScopes: ["moderation:read"],
    argusRole: "moderator",
    privilegedRole: "moderator",
  });
  const writePunishments = authorize(authRepository, {
    apiScopes: ["moderation:write"],
    argusRole: "moderator",
    privilegedRole: "moderator",
  });

  const [validateListQuery, listPunishments] = validatedRoute(
    { query: listPunishmentsQuerySchema },
    async (req, res) => {
      res.json(await service.listPunishments(req.query));
    },
  );
  router.get(
    "/",
    readPunishments,
    validateListQuery,
    // Expansion guards must see the parsed query and run before loading identities.
    ...authorizeListIdentities(authRepository),
    listPunishments,
  );
  router.get(
    "/code/:code",
    readPunishments,
    ...validatedRoute({ params: punishmentCodeParamsSchema }, async (req, res) => {
      res.json({ data: await service.getPunishmentByCode(req.params.code) });
    }),
  );
  router.get(
    "/:punishmentId",
    readPunishments,
    ...validatedRoute({ params: punishmentIdParamsSchema }, async (req, res) => {
      res.json({ data: await service.getPunishment(req.params.punishmentId) });
    }),
  );
  router.post(
    "/",
    writePunishments,
    requireActor(),
    auditMutation(authRepository, "punishments.create"),
    ...validatedRoute({ body: createPunishmentBodySchema }, async (req, res) => {
      res.status(201).json({
        data: await service.createPunishment(req.body, requiredActorId(req)),
      });
    }),
  );
  router.post(
    "/:punishmentId/revoke",
    writePunishments,
    requireActor(),
    auditMutation(authRepository, "punishments.revoke"),
    ...validatedRoute(
      { params: punishmentIdParamsSchema, body: revokePunishmentBodySchema },
      async (req, res) => {
        res.json({
          data: await service.revokePunishment(
            req.params.punishmentId,
            req.body,
            requiredActorId(req),
          ),
        });
      },
    ),
  );

  return router;
}
