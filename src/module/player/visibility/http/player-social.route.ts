import { Router, type Request } from "express";
import { UnauthorizedError } from "@/error/app-error.js";
import { validatedRoute } from "@/middleware/validation.js";
import type { createRateLimiter } from "@/middleware/rate-limiter.js";
import {
  auditMutation,
  requireActor,
  requireMinecraftSession,
} from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import { friendshipListQuerySchema } from "@/module/friendship/http/friendship.schemas.js";
import type { PlayerSocialService } from "../player-social.service.js";
import {
  socialCompletionQuerySchema,
  socialRequestSchema,
  socialFriendMutationParamsSchema,
  socialPreferencesSchema,
} from "./player-social.schemas.js";

function viewer(req: Pick<Request, "auth">) {
  if (!req.auth?.minecraftSession || !req.auth.actorId)
    throw new UnauthorizedError({ code: "UNAUTHORIZED", message: "Authentication required." });
  return { playerId: req.auth.minecraftSession.playerId, actorId: req.auth.actorId };
}

export function createPlayerSocialRouter(
  service: PlayerSocialService,
  auth: AuthRepository,
  rateLimit: ReturnType<typeof createRateLimiter>,
) {
  const router = Router();
  router.use(requireMinecraftSession(), requireActor());
  router.get(
    "/targets",
    rateLimit({
      name: "social-target-search",
      subject: "actor",
      maxRequests: 30,
      windowMs: 10_000,
    }),
    ...validatedRoute({ query: socialCompletionQuerySchema }, async (req, res) => {
      res.json({ data: await service.complete(viewer(req), req.query.prefix, req.query.limit) });
    }),
  );
  router.get(
    "/friends",
    ...validatedRoute({ query: friendshipListQuerySchema }, async (req, res) => {
      res.json(await service.list(viewer(req), req.query));
    }),
  );
  router.post(
    "/friends/request",
    rateLimit({
      name: "social-friend-request",
      subject: "actor",
      maxRequests: 10,
      windowMs: 10_000,
    }),
    auditMutation(auth, "friends.request"),
    ...validatedRoute({ body: socialRequestSchema }, async (req, res) => {
      res.json({ data: await service.request(viewer(req), req.body.name) });
    }),
  );
  router.post(
    "/friends/:otherPlayerId/:action",
    auditMutation(auth, "friends.respond"),
    ...validatedRoute({ params: socialFriendMutationParamsSchema }, async (req, res) => {
      const result = await service.mutate(viewer(req), req.params.otherPlayerId, req.params.action);
      res.json({ data: result });
    }),
  );
  router.get("/preferences", async (req, res) => {
    res.json({ data: await service.preferences(viewer(req)) });
  });
  router.put(
    "/preferences",
    auditMutation(auth, "friends.preferences.update"),
    ...validatedRoute({ body: socialPreferencesSchema }, async (req, res) => {
      res.json({ data: await service.setPreferences(viewer(req), req.body.acceptsRequests) });
    }),
  );
  return router;
}
