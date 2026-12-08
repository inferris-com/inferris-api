import { Router } from "express";
import { validatedRoute } from "@/middleware/validation.js";
import type { createRateLimiter } from "@/middleware/rate-limiter.js";
import {
  auditMutation,
  authorize,
  getRequestActorId,
  requireActor,
} from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import type { AnnouncementsService } from "../announcements.service.js";
import {
  createNoticeSchema,
  listNoticesQuerySchema,
  noticeParamsSchema,
  patchNoticeSchema,
  sendAlertSchema,
} from "./announcements.schemas.js";

export function createAnnouncementsRouter(
  service: AnnouncementsService,
  authRepository: AuthRepository,
  rateLimit: ReturnType<typeof createRateLimiter>,
) {
  const router = Router();
  const read = authorize(authRepository, {
    apiScopes: ["servers:read"],
    argusRole: "moderator",
    privilegedRole: "moderator",
  });
  const manageNotices = authorize(authRepository, {
    argusRole: "admin",
    privilegedRole: "administrator",
  });
  const sendAlerts = authorize(authRepository, {
    argusRole: "moderator",
    privilegedRole: "moderator",
  });

  router.get(
    "/notices",
    read,
    ...validatedRoute({ query: listNoticesQuerySchema }, async (req, res) => {
      res.json(await service.listNotices(req.query));
    }),
  );
  router.get(
    "/notices/:id",
    read,
    ...validatedRoute({ params: noticeParamsSchema }, async (req, res) => {
      res.json({ data: await service.getNotice(req.params.id) });
    }),
  );
  router.post(
    "/notices",
    manageNotices,
    requireActor(),
    auditMutation(authRepository, "notice.create"),
    ...validatedRoute({ body: createNoticeSchema }, async (req, res) => {
      res
        .status(201)
        .json({
          data: await service.createNotice({
            ...req.body,
            createdByActorId: getRequestActorId(req)!,
          }),
        });
    }),
  );
  router.patch(
    "/notices/:id",
    manageNotices,
    requireActor(),
    auditMutation(authRepository, "notice.update"),
    ...validatedRoute({ params: noticeParamsSchema, body: patchNoticeSchema }, async (req, res) => {
      res.json({ data: await service.patchNotice(req.params.id, req.body) });
    }),
  );
  router.delete(
    "/notices/:id",
    manageNotices,
    requireActor(),
    auditMutation(authRepository, "notice.delete"),
    ...validatedRoute({ params: noticeParamsSchema }, async (req, res) => {
      await service.deleteNotice(req.params.id);
      res.status(204).send();
    }),
  );
  router.post(
    "/alerts",
    sendAlerts,
    requireActor(),
    rateLimit({ name: "network-alert-send", subject: "actor", maxRequests: 5, windowMs: 10_000 }),
    auditMutation(authRepository, "network-alert.send"),
    ...validatedRoute({ body: sendAlertSchema }, async (req, res) => {
      res
        .status(202)
        .json({
          data: await service.sendAlert({ ...req.body, createdByActorId: getRequestActorId(req)! }),
        });
    }),
  );
  return router;
}
