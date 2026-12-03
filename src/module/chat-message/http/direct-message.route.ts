import { Router, type Request } from "express";
import { UnauthorizedError } from "@/error/app-error.js";
import { validatedRoute } from "@/middleware/validation.js";
import type { createRateLimiter } from "@/middleware/rate-limiter.js";
import {
  auditMutation,
  authorize,
  requireActor,
  requireMinecraftSession,
} from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import { authorizeListIdentities } from "@/module/actor/http/actor-summary.middleware.js";
import type { DirectMessageService, DirectSession } from "../direct-message.service.js";
import type { ChatMessageService } from "../chat-message.service.js";
import { listChatMessagesQuerySchema } from "./chat-message.schemas.js";
import {
  sendDirectMessageSchema,
  directMessageIdParamsSchema,
  directIgnoreParamsSchema,
  directPreferencesSchema,
  directIgnoreQuerySchema,
} from "./direct-message.schemas.js";

function session(req: Pick<Request, "auth">): DirectSession {
  // The existing requireMinecraftSession and requireActor guards run before each player handler.
  const auth = req.auth;
  if (!auth?.minecraftSession || !auth.actorId)
    throw new UnauthorizedError({ code: "UNAUTHORIZED", message: "Authentication required." });
  return { ...auth.minecraftSession, actorId: auth.actorId };
}

export function createDirectMessageRouter(
  service: DirectMessageService,
  chat: ChatMessageService,
  authRepository: AuthRepository,
  rateLimit: ReturnType<typeof createRateLimiter>,
) {
  const router = Router();
  const player = [requireMinecraftSession(), requireActor()];
  const [validateHistory, history] = validatedRoute(
    { query: listChatMessagesQuerySchema },
    async (req, res) => {
      res.json(await chat.listDirectMessages(req.query));
    },
  );
  // A distinct scope, not the ordinary chat:read scope or a general moderator role.
  router.get(
    "/history",
    authorize(authRepository, { apiScopes: ["chat:direct:read"] }),
    validateHistory,
    authorizeListIdentities(authRepository),
    auditMutation(authRepository, "chat-messages.direct.history.read"),
    history,
  );
  router.post(
    "/",
    ...player,
    rateLimit({ name: "direct-message-send", subject: "actor", maxRequests: 10, windowMs: 10_000 }),
    ...validatedRoute({ body: sendDirectMessageSchema }, async (req, res) => {
      res.status(201).json({ data: await service.send(session(req), req.body) });
    }),
  );
  router.get("/preferences", ...player, async (req, res) => {
    res.json({ data: await service.preferences(session(req).playerId) });
  });
  router.put(
    "/preferences",
    ...player,
    auditMutation(authRepository, "chat-messages.direct.preferences.update"),
    ...validatedRoute({ body: directPreferencesSchema }, async (req, res) => {
      res.json({ data: await service.setPreferences(session(req).playerId, req.body.policy) });
    }),
  );
  router.get(
    "/ignores",
    ...player,
    ...validatedRoute({ query: directIgnoreQuerySchema }, async (req, res) => {
      const data = await service.ignores(session(req).playerId, req.query.limit, req.query.offset);
      res.json({ data, meta: { count: data.length } });
    }),
  );
  router.put(
    "/ignores/:otherPlayerId",
    ...player,
    auditMutation(authRepository, "chat-messages.direct.ignore"),
    ...validatedRoute({ params: directIgnoreParamsSchema }, async (req, res) => {
      await service.setIgnore(session(req).playerId, req.params.otherPlayerId, true);
      res.status(204).send();
    }),
  );
  router.delete(
    "/ignores/:otherPlayerId",
    ...player,
    auditMutation(authRepository, "chat-messages.direct.unignore"),
    ...validatedRoute({ params: directIgnoreParamsSchema }, async (req, res) => {
      await service.setIgnore(session(req).playerId, req.params.otherPlayerId, false);
      res.status(204).send();
    }),
  );
  router.post(
    "/:messageId/claim",
    ...player,
    ...validatedRoute({ params: directMessageIdParamsSchema }, async (req, res) => {
      res.json({ data: await service.claim(session(req), req.params.messageId.toLowerCase()) });
    }),
  );
  router.post(
    "/:messageId/ack",
    ...player,
    ...validatedRoute({ params: directMessageIdParamsSchema }, async (req, res) => {
      await service.acknowledge(session(req), req.params.messageId.toLowerCase());
      res.status(204).send();
    }),
  );
  return router;
}
