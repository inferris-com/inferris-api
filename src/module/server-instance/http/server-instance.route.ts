import { Router } from "express";
import type { AuthenticatedServerInstance } from "../server-instance.operations.js";

import { ForbiddenError } from "@/error/app-error.js";
import { validatedRoute } from "@/middleware/validation.js";
import { authorize, requireServerInstance } from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import type { ApiSuccess } from "@/shared/http/api-response.types.js";
import type {
  RegisterServerInstanceResponse,
  ServerInstanceEventResponse,
  ServerInstanceHeartbeatResponse,
  ServerInstanceMetricsResponse,
  ServerInstancePresenceResponse,
  ServerInstanceResponse,
} from "../server-instance.response-types.js";
import type { ServerInstanceService } from "../server-instance.service.js";
import {
  registerServerInstanceBodySchema,
  serverInstanceEventBodySchema,
  serverInstanceHeartbeatBodySchema,
  serverInstanceIdParamsSchema,
  serverInstanceMetricsBodySchema,
  serverInstancePresenceBodySchema,
} from "./server-instance.schemas.js";

export function createServerInstanceRouter(
  service: ServerInstanceService,
  authRepository: AuthRepository,
): Router {
  const router = Router();
  const registerInstances = authorize(authRepository, {
    apiScopes: ["minecraft:sessions:manage", "servers:write"],
    argusRole: "admin",
    privilegedRole: "administrator",
  });
  const readServers = authorize(authRepository, {
    apiScopes: ["servers:read"],
    argusRole: "moderator",
    privilegedRole: "moderator",
  });

  router.post(
    "/register",
    registerInstances,
    ...validatedRoute({ body: registerServerInstanceBodySchema }, async (req, res) => {
      const instance = await service.registerInstance(req.body, req.auth);
      const body: ApiSuccess<RegisterServerInstanceResponse> = { data: instance };

      res.status(201).json(body);
    }),
  );
  router.get(
    "/:serverInstanceId",
    readServers,
    ...validatedRoute({ params: serverInstanceIdParamsSchema }, async (req, res) => {
      const instance = await service.getInstance(req.params.serverInstanceId);
      const body: ApiSuccess<ServerInstanceResponse> = { data: instance };

      res.json(body);
    }),
  );
  router.put(
    "/:serverInstanceId/heartbeat",
    requireServerInstance(),
    ...validatedRoute(
      {
        params: serverInstanceIdParamsSchema,
        body: serverInstanceHeartbeatBodySchema,
      },
      async (req, res) => {
        const auth = requireMatchingInstance(req.params.serverInstanceId, req.auth?.serverInstance);
        const result = await service.heartbeat(auth, req.body);
        const body: ApiSuccess<ServerInstanceHeartbeatResponse> = { data: result };

        res.json(body);
      },
    ),
  );
  router.post(
    "/:serverInstanceId/metrics",
    requireServerInstance(),
    ...validatedRoute(
      {
        params: serverInstanceIdParamsSchema,
        body: serverInstanceMetricsBodySchema,
      },
      async (req, res) => {
        const auth = requireMatchingInstance(req.params.serverInstanceId, req.auth?.serverInstance);
        const result = await service.recordMetrics(auth, req.body);
        const body: ApiSuccess<ServerInstanceMetricsResponse> = { data: result };

        res.status(201).json(body);
      },
    ),
  );
  router.put(
    "/:serverInstanceId/presence",
    requireServerInstance(),
    ...validatedRoute(
      {
        params: serverInstanceIdParamsSchema,
        body: serverInstancePresenceBodySchema,
      },
      async (req, res) => {
        const auth = requireMatchingInstance(req.params.serverInstanceId, req.auth?.serverInstance);
        const result = await service.reconcilePresence(auth, req.body);
        const body: ApiSuccess<ServerInstancePresenceResponse> = { data: result };

        res.json(body);
      },
    ),
  );
  router.post(
    "/:serverInstanceId/events",
    requireServerInstance(),
    ...validatedRoute(
      { params: serverInstanceIdParamsSchema, body: serverInstanceEventBodySchema },
      async (req, res) => {
        const auth = requireMatchingInstance(req.params.serverInstanceId, req.auth?.serverInstance);
        const result = await service.processEvent(auth, req.body);
        const body: ApiSuccess<ServerInstanceEventResponse> = { data: result };

        res.status(result.idempotent ? 200 : 201).json(body);
      },
    ),
  );

  return router;
}

function requireMatchingInstance(
  serverInstanceId: string,
  auth: AuthenticatedServerInstance | undefined,
): AuthenticatedServerInstance {
  if (auth?.id === serverInstanceId) {
    return auth;
  }

  throw new ForbiddenError({
    code: "SERVER_INSTANCE_TOKEN_MISMATCH",
    message: "Server instance token cannot report for a different instance.",
  });
}
