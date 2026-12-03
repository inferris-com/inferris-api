import { type RequestHandler, Router } from "express";

import { validatedRoute } from "@/middleware/validation.js";
import {
  auditMutation,
  authorize,
  getRequestActorId,
  requireActor,
} from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import type { ApiListSuccess, ApiSuccess } from "@/shared/http/api-response.types.js";
import type { AccessResponse, LockdownResponse, ServerResponse } from "../server.response-types.js";
import type { ServerService } from "../server.service.js";
import {
  createLockdownBodySchema,
  createServerBodySchema,
  replaceServerAccessBodySchema,
  serverIdParamsSchema,
  serverNameParamsSchema,
  updateLockdownBodySchema,
  updateServerBodySchema,
} from "./server.schemas.js";

export function createServerRouter(service: ServerService, authRepository: AuthRepository): Router {
  const router = Router();

  const listServers: RequestHandler = async (_req, res) => {
    const servers = await service.listServers();
    const body: ApiListSuccess<ServerResponse> = {
      data: servers,
      meta: { count: servers.length },
    };

    res.json(body);
  };

  const getActiveGlobalLockdown: RequestHandler = async (_req, res) => {
    const server = await service.getActiveGlobalLockdown();
    const body: ApiSuccess<LockdownResponse> = { data: server };

    res.json(body);
  };

  const readServers = authorize(authRepository, {
    apiScopes: ["servers:read"],
    privilegedRole: "moderator",
    argusRole: "moderator",
  });
  const writeServers = authorize(authRepository, {
    apiScopes: ["servers:write"],
    argusRole: "admin",
    privilegedRole: "administrator",
  });
  const manageLockdowns = authorize(authRepository, {
    apiScopes: ["servers:write"],
    argusRole: "moderator",
    privilegedRole: "moderator",
  });
  router.post(
    "/",
    writeServers,
    auditMutation(authRepository, "servers.create"),
    ...validatedRoute({ body: createServerBodySchema }, async (req, res) => {
      const server = await service.createServer(req.body);
      const body: ApiSuccess<ServerResponse> = { data: server };

      res.json(body);
    }),
  );
  router.post(
    "/register",
    writeServers,
    auditMutation(authRepository, "servers.register"),
    ...validatedRoute({ body: createServerBodySchema }, async (req, res) => {
      const server = await service.registerServer(req.body);
      const body: ApiSuccess<ServerResponse> = { data: server };

      res.json(body);
    }),
  );
  router.get("/", readServers, listServers);
  router.post(
    "/:serverId/lockdown",
    manageLockdowns,
    requireActor(),
    auditMutation(authRepository, "servers.lockdowns.create"),
    ...validatedRoute(
      { params: serverIdParamsSchema, body: createLockdownBodySchema },
      async (req, res) => {
        const server = await service.createLockdown(req.params.serverId, {
          ...req.body,
          issuedByActorId: getRequestActorId(req) ?? "",
        });
        const body: ApiSuccess<LockdownResponse> = { data: server };

        res.json(body);
      },
    ),
  );
  router.put(
    "/:serverId/access",
    writeServers,
    auditMutation(authRepository, "servers.access.replace"),
    ...validatedRoute(
      { params: serverIdParamsSchema, body: replaceServerAccessBodySchema },
      async (req, res) => {
        const policy = await service.updateAccessPolicy(req.params.serverId, req.body);
        const body: ApiSuccess<AccessResponse> = { data: policy };

        res.json(body);
      },
    ),
  );
  router.patch(
    "/:serverId",
    writeServers,
    auditMutation(authRepository, "servers.update"),
    ...validatedRoute(
      { params: serverIdParamsSchema, body: updateServerBodySchema },
      async (req, res) => {
        const server = await service.patchServer(req.params.serverId, req.body);
        const body: ApiSuccess<ServerResponse> = { data: server };

        res.json(body);
      },
    ),
  );
  router.patch(
    "/:serverId/lockdown",
    manageLockdowns,
    auditMutation(authRepository, "servers.lockdowns.update"),
    ...validatedRoute(
      { params: serverIdParamsSchema, body: updateLockdownBodySchema },
      async (req, res) => {
        const server = await service.patchLockdown(req.params.serverId, req.body);
        const body: ApiSuccess<LockdownResponse> = { data: server };

        res.json(body);
      },
    ),
  );
  router.get("/lockdowns/global/active", readServers, getActiveGlobalLockdown);
  router.get(
    "/by-name/:serverName",
    readServers,
    ...validatedRoute({ params: serverNameParamsSchema }, async (req, res) => {
      const server = await service.getServerByName(req.params.serverName);
      const body: ApiSuccess<ServerResponse> = { data: server };

      res.json(body);
    }),
  );
  router.get(
    "/:serverId",
    readServers,
    ...validatedRoute({ params: serverIdParamsSchema }, async (req, res) => {
      const server = await service.getServer(req.params.serverId);
      const body: ApiSuccess<ServerResponse> = { data: server };

      res.json(body);
    }),
  );
  router.get(
    "/:serverId/access",
    readServers,
    ...validatedRoute({ params: serverIdParamsSchema }, async (req, res) => {
      const server = await service.getAccessPolicy(req.params.serverId);
      const body: ApiSuccess<AccessResponse> = { data: server };

      res.json(body);
    }),
  );
  router.get(
    "/:serverId/lockdown",
    readServers,
    ...validatedRoute({ params: serverIdParamsSchema }, async (req, res) => {
      const server = await service.getLockdownByServer(req.params.serverId);
      const body: ApiSuccess<LockdownResponse> = { data: server };

      res.json(body);
    }),
  );
  router.delete(
    "/:serverId",
    writeServers,
    auditMutation(authRepository, "servers.delete"),
    ...validatedRoute({ params: serverIdParamsSchema }, async (req, res) => {
      await service.deleteServer(req.params.serverId);

      res.status(204).send();
    }),
  );
  router.delete(
    "/:serverId/lockdown",
    manageLockdowns,
    auditMutation(authRepository, "servers.lockdowns.delete"),
    ...validatedRoute({ params: serverIdParamsSchema }, async (req, res) => {
      await service.deleteLockdown(req.params.serverId);

      res.status(204).send();
    }),
  );
  router.delete(
    "/:serverId/access",
    writeServers,
    auditMutation(authRepository, "servers.access.delete"),
    ...validatedRoute({ params: serverIdParamsSchema }, async (req, res) => {
      await service.deletePolicy(req.params.serverId);

      res.status(204).send();
    }),
  );
  return router;
}
