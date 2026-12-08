import { describe, expect, jest, test } from "@jest/globals";
import type { NextFunction, Request, Response } from "express";

import {
  authenticate,
  authorize,
  requireActor,
  requireMinecraftPermission,
} from "@/module/auth/auth.middleware.js";
import type { AuthService } from "@/module/auth/auth.service.js";
import type { AuthContext } from "@/module/auth/auth.types.js";
import { parseApiScopes, type AuthRepository } from "@/module/auth/auth.repository.js";

describe("auth middleware", () => {
  test("parseApiScopes accepts legacy nested scope arrays", () => {
    expect(parseApiScopes([["players:read"], "servers:read"])).toEqual([
      "players:read",
      "servers:read",
    ]);
  });

  test("authorize treats Argus role and privileged role policies as alternate authorities", async () => {
    const insertAuditLog = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const repo = { insertAuditLog } as unknown as AuthRepository;
    const req = {
      auth: {
        principalType: "argus_user",
        principalId: "argus-user-1",
        actorId: "00000000-0000-0000-0000-000000000005",
        platform: "argus",
        argus: {
          userId: "argus-user-1",
          role: "moderator",
        },
      },
    } as Request;
    const next = jest.fn() as NextFunction;

    await authorize(repo, {
      apiScopes: ["moderation:write"],
      argusRole: "moderator",
      privilegedRole: "moderator",
    })(req, {} as Response, next);

    expect(insertAuditLog).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  test("authorize still allows privileged actors without Argus auth", async () => {
    const insertAuditLog = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const repo = { insertAuditLog } as unknown as AuthRepository;
    const req = {
      auth: {
        principalType: "minecraft_session",
        principalId: "minecraft-actor-1",
        actorId: "00000000-0000-0000-0000-000000000005",
        platform: "minecraft",
        privileged: {
          id: "privileged-subject-1",
          role: "moderator",
        },
      },
    } as unknown;
    const next = jest.fn() as NextFunction;

    await authorize(repo, {
      apiScopes: ["moderation:write"],
      argusRole: "moderator",
      privilegedRole: "moderator",
    })(req as Request, {} as Response, next);

    expect(insertAuditLog).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  test("a delegated session never inherits the API key owner's privileged role", async () => {
    const owner: AuthContext = {
      principalType: "service_actor_api_key",
      principalId: "owner-key",
      actorId: "owner",
      platform: "minecraft",
      apiKey: { id: "owner-key", scopes: ["*"], isSuperKey: false },
      privileged: { id: "owner-privilege", role: "administrator" },
    };
    const session: AuthContext = {
      principalType: "minecraft_session",
      principalId: "session",
      actorId: "player",
      platform: "minecraft",
      minecraftSession: {
        playerId: "player",
        mojangId: "mojang",
        proxyServerId: "proxy",
        networkSessionId: "session",
      },
    };
    const authenticateMinecraftSession = jest
      .fn<() => Promise<AuthContext>>()
      .mockResolvedValueOnce(session)
      .mockResolvedValueOnce({
        ...session,
        privileged: { id: "player-privilege", role: "moderator" },
      });
    const service = {
      authenticateMinecraftSession,
      authenticateApiKey: jest.fn<() => Promise<AuthContext>>().mockResolvedValue(owner),
    } as unknown as AuthService;
    const middleware = authenticate(service);
    const req = {
      header: (name: string) =>
        name === "authorization"
          ? "MinecraftSession token"
          : name === "x-api-key"
            ? "key"
            : undefined,
    } as Request;
    const next = jest.fn() as NextFunction;
    await middleware(req, {} as Response, next);
    expect(req.auth?.actorId).toBe("player");
    expect(req.auth?.privileged).toBeUndefined();
    await middleware(req, {} as Response, next);
    expect(req.auth?.privileged).toEqual({ id: "player-privilege", role: "moderator" });
  });

  test("requireActor rejects service credentials without a resolved actor", () => {
    const req = {
      auth: {
        principalType: "server_api_key",
        principalId: "server-key-1",
        actorId: null,
        credentialOwnerActorId: "00000000-0000-0000-0000-000000000005",
        platform: "minecraft",
        apiKey: {
          id: "server-key-1",
          scopes: ["moderation:write"],
          isSuperKey: false,
        },
      },
    } as unknown as Request;
    const next = jest.fn() as NextFunction;

    requireActor()(req, {} as Response, next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "ACTOR_REQUIRED",
        message: "This endpoint requires an actor-bearing credential.",
      }),
    );
  });

  test("requireActor accepts actor-bearing credentials", () => {
    const req = {
      auth: {
        principalType: "service_actor_api_key",
        principalId: "service-key-1",
        actorId: "00000000-0000-0000-0000-000000000006",
        platform: "minecraft",
        apiKey: {
          id: "service-key-1",
          scopes: ["moderation:write"],
          isSuperKey: false,
        },
      },
    } as unknown as Request;
    const next = jest.fn() as NextFunction;

    requireActor()(req, {} as Response, next);

    expect(next).toHaveBeenCalledWith();
  });

  test("requireMinecraftPermission evaluates the resolved actor", async () => {
    const actorHasMinecraftPermission = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue(true);
    const insertAuditLog = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const repo = {
      actorHasMinecraftPermission,
      insertAuditLog,
    } as unknown as AuthRepository;
    const req = {
      auth: {
        principalType: "server_api_key",
        principalId: "server-key-1",
        actorId: "00000000-0000-0000-0000-000000000006",
        credentialOwnerActorId: "00000000-0000-0000-0000-000000000005",
        platform: "minecraft",
        apiKey: {
          id: "server-key-1",
          scopes: ["minecraft:permission-check"],
          isSuperKey: false,
        },
      },
    } as Request;
    const next = jest.fn() as NextFunction;

    await requireMinecraftPermission(repo, "server.lockdown.bypass")(req, {} as Response, next);

    expect(actorHasMinecraftPermission).toHaveBeenCalledWith(
      "00000000-0000-0000-0000-000000000006",
      "server.lockdown.bypass",
    );
    expect(next).toHaveBeenCalledWith();
  });
});
