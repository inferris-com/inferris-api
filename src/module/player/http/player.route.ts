import { Router, type Request } from "express";

import { ForbiddenError, ValidationError } from "@/error/app-error.js";
import { validatedRoute } from "@/middleware/validation.js";
import {
  auditMutation,
  authorize,
  getRequestActorId,
  requireActor,
} from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import type { ApiListSuccess } from "@/shared/http/api-response.types.js";
import {
  assignPlayerNicknameBodySchema,
  createPlayerBadgeAssignmentBodySchema,
  createPlayerBodySchema,
  decodePlayerFlagsQuerySchema,
  deletePlayerQuerySchema,
  encodePlayerFlagsQuerySchema,
  listPlayerFlagDefinitionsQuerySchema,
  listPlayersQuerySchema,
  playerBadgeAssignmentParamsSchema,
  playerFlagAssignmentParamsSchema,
  playerIdParamsSchema,
  playerMojangIdParamsSchema,
  playerRankAssignmentParamsSchema,
  replacePlayerRankAssignmentBodySchema,
  searchPlayersQuerySchema,
  updatePlayerBodySchema,
  updatePlayerProfileBodySchema,
} from "./player.schemas.js";
import type { PlayerService } from "../player.service.js";

function listBody<T>(data: T[]): ApiListSuccess<T> {
  return { data, meta: { count: data.length } };
}

function canSearchSensitivePlayers(auth: Request["auth"]): boolean {
  const role = auth?.privileged?.role;
  const key = auth?.apiKey;
  return (
    auth?.argus?.role === "admin" ||
    role === "administrator" ||
    role === "superadmin" ||
    key?.isSuperKey === true ||
    key?.scopes.includes("*") === true ||
    key?.scopes.includes("players:bypass-sensitive-fields") === true
  );
}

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

export function createPlayerRouter(service: PlayerService, authRepository: AuthRepository): Router {
  const router = Router();
  const readPlayers = authorize(authRepository, {
    apiScopes: ["players:read"],
    argusRole: "moderator",
  });
  const writePlayers = authorize(authRepository, {
    apiScopes: ["players:write"],
    argusRole: "admin",
  });
  const administerPlayers = authorize(authRepository, {
    apiScopes: ["players:write"],
    argusRole: "admin",
    privilegedRole: "administrator",
  });

  router.get(
    "/",
    readPlayers,
    ...validatedRoute({ query: listPlayersQuerySchema }, async (req, res) => {
      res.json(listBody(await service.listPlayers(req.query)));
    }),
  );
  router.get(
    "/search",
    readPlayers,
    ...validatedRoute({ query: searchPlayersQuerySchema }, async (req, res) => {
      if (req.query.sensitive && !canSearchSensitivePlayers(req.auth)) {
        throw new ForbiddenError({
          code: "FORBIDDEN",
          message: "Sensitive player search requires elevated read access.",
        });
      }
      res.json(listBody(await service.searchPlayers(req.query)));
    }),
  );
  router.get(
    "/flags",
    readPlayers,
    ...validatedRoute({ query: listPlayerFlagDefinitionsQuerySchema }, async (req, res) => {
      res.json(listBody(await service.listFlagDefinitions(req.query)));
    }),
  );
  router.get(
    "/flags/encode",
    readPlayers,
    ...validatedRoute({ query: encodePlayerFlagsQuerySchema }, async (req, res) => {
      res.json({ data: await service.encodeFlags(req.query) });
    }),
  );
  router.get(
    "/flags/decode",
    readPlayers,
    ...validatedRoute({ query: decodePlayerFlagsQuerySchema }, async (req, res) => {
      res.json({ data: await service.decodeFlags(req.query) });
    }),
  );
  router.get(
    "/vanished",
    readPlayers,
    ...validatedRoute({}, async (_req, res) => {
      res.json(listBody(await service.listVanishedPlayers()));
    }),
  );
  router.get(
    "/by-mojang/:mojangId",
    readPlayers,
    ...validatedRoute({ params: playerMojangIdParamsSchema }, async (req, res) => {
      res.json({ data: await service.getPlayerByMojangId(req.params.mojangId) });
    }),
  );
  router.get(
    "/:playerId",
    readPlayers,
    ...validatedRoute({ params: playerIdParamsSchema }, async (req, res) => {
      res.json({ data: await service.getPlayer(req.params.playerId) });
    }),
  );
  router.get(
    "/:playerId/profile",
    readPlayers,
    ...validatedRoute({ params: playerIdParamsSchema }, async (req, res) => {
      res.json({ data: await service.getProfile(req.params.playerId) });
    }),
  );
  router.get(
    "/:playerId/badges",
    readPlayers,
    ...validatedRoute({ params: playerIdParamsSchema }, async (req, res) => {
      res.json(listBody(await service.listBadgeAssignments(req.params.playerId)));
    }),
  );
  router.get(
    "/:playerId/nicknames",
    readPlayers,
    ...validatedRoute({ params: playerIdParamsSchema }, async (req, res) => {
      res.json(listBody(await service.listNicknames(req.params.playerId)));
    }),
  );

  router.post(
    "/",
    writePlayers,
    auditMutation(authRepository, "players.create"),
    ...validatedRoute({ body: createPlayerBodySchema }, async (req, res) => {
      res.status(201).json({ data: await service.createPlayer(req.body) });
    }),
  );
  router.post(
    "/:playerId/badges",
    administerPlayers,
    auditMutation(authRepository, "players.badges.create"),
    ...validatedRoute(
      { params: playerIdParamsSchema, body: createPlayerBadgeAssignmentBodySchema },
      async (req, res) => {
        res
          .status(201)
          .json({ data: await service.createBadgeAssignment(req.params.playerId, req.body) });
      },
    ),
  );
  router.post(
    "/:playerId/nicknames",
    administerPlayers,
    requireActor(),
    auditMutation(authRepository, "players.nicknames.create"),
    ...validatedRoute(
      { params: playerIdParamsSchema, body: assignPlayerNicknameBodySchema },
      async (req, res) => {
        res.status(201).json({
          data: await service.assignNickname(req.params.playerId, {
            ...req.body,
            coverRankKey: req.body.coverRankKey ?? null,
          }),
        });
      },
    ),
  );
  router.post(
    "/:playerId/vanish",
    writePlayers,
    auditMutation(authRepository, "players.vanish"),
    ...validatedRoute({ params: playerIdParamsSchema }, async (req, res) => {
      await service.setPlayerVanished(req.params.playerId, true);
      res.status(204).send();
    }),
  );
  router.post(
    "/:playerId/unvanish",
    writePlayers,
    auditMutation(authRepository, "players.unvanish"),
    ...validatedRoute({ params: playerIdParamsSchema }, async (req, res) => {
      await service.setPlayerVanished(req.params.playerId, false);
      res.status(204).send();
    }),
  );
  router.put(
    "/:playerId/flags/:flagKey",
    writePlayers,
    auditMutation(authRepository, "players.flags.assign"),
    ...validatedRoute({ params: playerFlagAssignmentParamsSchema }, async (req, res) => {
      await service.setFlagAssignment(req.params.playerId, req.params.flagKey, true);
      res.status(204).send();
    }),
  );
  router.delete(
    "/:playerId/flags/:flagKey",
    writePlayers,
    auditMutation(authRepository, "players.flags.remove"),
    ...validatedRoute({ params: playerFlagAssignmentParamsSchema }, async (req, res) => {
      await service.setFlagAssignment(req.params.playerId, req.params.flagKey, false);
      res.status(204).send();
    }),
  );
  router.put(
    "/:playerId/ranks/:groupKey/:rankKey",
    administerPlayers,
    requireActor(),
    auditMutation(authRepository, "players.ranks.replace"),
    ...validatedRoute(
      { params: playerRankAssignmentParamsSchema, body: replacePlayerRankAssignmentBodySchema },
      async (req, res) => {
        const { playerId, groupKey, rankKey } = req.params;
        res.json({
          data: await service.updateRankAssignment(playerId, groupKey, rankKey, {
            ...req.body,
            assignedByActorId: requiredActorId(req),
          }),
        });
      },
    ),
  );
  router.patch(
    "/:playerId",
    writePlayers,
    auditMutation(authRepository, "players.update"),
    ...validatedRoute(
      { params: playerIdParamsSchema, body: updatePlayerBodySchema },
      async (req, res) => {
        res.json({ data: await service.updatePlayer(req.params.playerId, req.body) });
      },
    ),
  );
  router.patch(
    "/:playerId/profile",
    writePlayers,
    auditMutation(authRepository, "players.profile.update"),
    ...validatedRoute(
      { params: playerIdParamsSchema, body: updatePlayerProfileBodySchema },
      async (req, res) => {
        res.json({
          data: await service.updateProfile(req.params.playerId, {
            bio: req.body.bio,
            pronouns: req.body.pronouns,
            featuredBadgeId: req.body.featured_badge_id,
            locale: req.body.locale,
          }),
        });
      },
    ),
  );
  router.delete(
    "/:playerId",
    administerPlayers,
    auditMutation(authRepository, "players.delete"),
    ...validatedRoute(
      { params: playerIdParamsSchema, query: deletePlayerQuerySchema },
      async (req, res) => {
        await service.deletePlayer(req.params.playerId);
        res.status(204).send();
      },
    ),
  );
  router.delete(
    "/:playerId/ranks/:groupKey/:rankKey",
    administerPlayers,
    auditMutation(authRepository, "players.ranks.delete"),
    ...validatedRoute({ params: playerRankAssignmentParamsSchema }, async (req, res) => {
      const { playerId, groupKey, rankKey } = req.params;
      await service.deleteRankAssignment(playerId, groupKey, rankKey);
      res.status(204).send();
    }),
  );
  router.delete(
    "/:playerId/badges/:badgeId",
    administerPlayers,
    auditMutation(authRepository, "players.badges.delete"),
    ...validatedRoute({ params: playerBadgeAssignmentParamsSchema }, async (req, res) => {
      await service.deleteBadgeAssignment(req.params.playerId, req.params.badgeId);
      res.status(204).send();
    }),
  );
  router.delete(
    "/:playerId/nicknames/active",
    administerPlayers,
    requireActor(),
    auditMutation(authRepository, "players.nicknames.revoke"),
    ...validatedRoute({ params: playerIdParamsSchema }, async (req, res) => {
      res.json({
        data: await service.revokeActiveNickname(req.params.playerId, requiredActorId(req)),
      });
    }),
  );
  return router;
}
