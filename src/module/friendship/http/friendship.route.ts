import { Router } from "express";
import { validatedRoute } from "@/middleware/validation.js";
import { auditMutation, authorize } from "@/module/auth/auth.middleware.js";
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
  const readFriends = authorize(authRepository, { apiScopes: ["friends:read"] });
  const writeFriends = authorize(authRepository, { apiScopes: ["friends:write"] });

  router.get(
    "/:playerId",
    readFriends,
    ...validatedRoute(
      { params: friendshipPlayerParamsSchema, query: friendshipListQuerySchema },
      async (req, res) => {
        res.json(await service.list(req.params.playerId, req.query));
      },
    ),
  );
  router.get(
    "/:playerId/:otherPlayerId",
    readFriends,
    ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
      const { playerId, otherPlayerId } = req.params;
      res.json({ data: await service.get(playerId, otherPlayerId) });
    }),
  );
  router.post(
    "/:playerId/:otherPlayerId/request",
    writeFriends,
    auditMutation(authRepository, "friends.request"),
    ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
      const { playerId, otherPlayerId } = req.params;
      res.json({ data: await service.mutate(playerId, otherPlayerId, "request") });
    }),
  );
  router.post(
    "/:playerId/:otherPlayerId/accept",
    writeFriends,
    auditMutation(authRepository, "friends.accept"),
    ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
      const { playerId, otherPlayerId } = req.params;
      res.json({ data: await service.mutate(playerId, otherPlayerId, "accept") });
    }),
  );
  router.post(
    "/:playerId/:otherPlayerId/decline",
    writeFriends,
    auditMutation(authRepository, "friends.decline"),
    ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
      const { playerId, otherPlayerId } = req.params;
      await service.mutate(playerId, otherPlayerId, "decline");
      res.status(204).send();
    }),
  );
  router.post(
    "/:playerId/:otherPlayerId/cancel",
    writeFriends,
    auditMutation(authRepository, "friends.cancel"),
    ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
      const { playerId, otherPlayerId } = req.params;
      await service.mutate(playerId, otherPlayerId, "cancel");
      res.status(204).send();
    }),
  );
  router.delete(
    "/:playerId/:otherPlayerId",
    writeFriends,
    auditMutation(authRepository, "friends.remove"),
    ...validatedRoute({ params: friendshipPairParamsSchema }, async (req, res) => {
      const { playerId, otherPlayerId } = req.params;
      await service.mutate(playerId, otherPlayerId, "remove");
      res.status(204).send();
    }),
  );
  return router;
}
