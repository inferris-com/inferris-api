import { Router, type RequestHandler } from "express";
import { ForbiddenError, UnauthorizedError } from "@/error/app-error.js";
import { validatedRoute } from "@/middleware/validation.js";
import { authorize } from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import type { FriendshipService } from "../friendship.service.js";
import {
  friendshipListQuerySchema,
  friendshipPairParamsSchema,
  friendshipPlayerParamsSchema,
} from "./friendship.schemas.js";

export function createFriendshipRouter(
  service: FriendshipService,
  authRepository: AuthRepository,
): Router {
  const router = Router();
  // A session always acts as its authenticated player, even when combined with an API key.
  const requireAccess =
    (write: boolean): RequestHandler =>
    (req, res, next) => {
      if (!req.auth)
        return next(
          new UnauthorizedError({ code: "UNAUTHORIZED", message: "Authentication required." }),
        );
      if (req.auth.minecraftSession) {
        const playerId = req.params.playerId;
        if (
          typeof playerId !== "string" ||
          req.auth.minecraftSession.playerId.toLowerCase() !== playerId.toLowerCase()
        )
          return next(
            new ForbiddenError({
              code: "FRIENDSHIP_PLAYER_FORBIDDEN",
              message: "A Minecraft session may only access its own friendships.",
            }),
          );
        return next();
      }
      return authorize(authRepository, { apiScopes: [write ? "friends:write" : "friends:read"] })(
        req,
        res,
        next,
      );
    };

  router.get(
    "/:playerId",
    requireAccess(false),
    ...validatedRoute(
      { params: friendshipPlayerParamsSchema, query: friendshipListQuerySchema },
      async (req, res) => {
        res.json(await service.list(req.params.playerId, req.query));
      },
    ),
  );
  router.get(
    "/:playerId/:otherPlayerId",
    requireAccess(false),
    ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
      const { playerId, otherPlayerId } = req.params;
      res.json({ data: await service.get(playerId, otherPlayerId) });
    }),
  );
  for (const action of ["request", "accept", "decline", "cancel"] as const) {
    router.post(
      `/:playerId/:otherPlayerId/${action}`,
      requireAccess(true),
      ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
        const { playerId, otherPlayerId } = req.params;
        const result = await service.mutate(playerId, otherPlayerId, action);
        if (result === null) res.status(204).send();
        else res.json({ data: result });
      }),
    );
  }
  router.delete(
    "/:playerId/:otherPlayerId",
    requireAccess(true),
    ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
      const { playerId, otherPlayerId } = req.params;
      await service.mutate(playerId, otherPlayerId, "remove");
      res.status(204).send();
    }),
  );
  return router;
}
