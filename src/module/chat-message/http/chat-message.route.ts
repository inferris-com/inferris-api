import { Router } from "express";

import { validatedRoute } from "@/middleware/validation.js";
import { authorizeListIdentities } from "@/module/actor/http/actor-summary.middleware.js";
import { auditMutation, authorize } from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import type { ApiListSuccess, ApiSuccess } from "@/shared/http/api-response.types.js";
import type { ChatMessageResponse } from "../chat-message.response-types.js";
import type { ChatMessageService } from "../chat-message.service.js";
import {
  createChatMessageBatchBodySchema,
  createChatMessageBodySchema,
  listChatMessagesQuerySchema,
} from "./chat-message.schemas.js";

export function createChatMessageRouter(
  service: ChatMessageService,
  authRepository: AuthRepository,
): Router {
  const router = Router();

  const readChat = authorize(authRepository, {
    apiScopes: ["chat:read"],
    privilegedRole: "moderator",
    argusRole: "moderator",
  });
  const writeChat = authorize(authRepository, {
    apiScopes: ["chat:write"],
  });

  const [validateListMessages, listMessages] = validatedRoute(
    { query: listChatMessagesQuerySchema },
    async (req, res) => {
      const result = await service.listMessages(req.query);
      res.json(result);
    },
  );

  router.get(
    "/",
    readChat,
    validateListMessages,
    authorizeListIdentities(authRepository),
    listMessages,
  );
  router.post(
    "/",
    writeChat,
    auditMutation(authRepository, "chat-messages.create"),
    ...validatedRoute({ body: createChatMessageBodySchema }, async (req, res) => {
      const message = await service.createMessage(req.body);
      const body: ApiSuccess<ChatMessageResponse> = { data: message };

      res.status(202).json(body);
    }),
  );
  router.post(
    "/batch",
    writeChat,
    auditMutation(authRepository, "chat-messages.batch.create"),
    ...validatedRoute({ body: createChatMessageBatchBodySchema }, async (req, res) => {
      const messages = await service.createBatch(req.body);
      const body: ApiListSuccess<ChatMessageResponse> = {
        data: messages,
        meta: { count: messages.length },
      };

      res.status(202).json(body);
    }),
  );

  return router;
}
