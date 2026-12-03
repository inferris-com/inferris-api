import { beforeAll, describe, expect, jest, test } from "@jest/globals";
import { config } from "@/config.js";
import {
  createApiKeyToken,
  hashPassword,
  hashRefreshToken,
  hashServerInstanceToken,
  hashMinecraftSessionToken,
  signAccessToken,
  verifyAccessToken,
} from "@/module/auth/auth.crypto.js";
import {
  AuthService,
  argusSessionKey,
  argusUserSessionsKey,
  minecraftSessionTokenKey,
} from "@/module/auth/auth.service.js";
import type { AuthRepository, ArgusAuthRecord } from "@/module/auth/auth.repository.js";
import type { PasswordSecurityService } from "@/module/argus/password-security/password-security.service.js";
import type { RedisClient } from "@/redis/index.js";
import type { AuthContext } from "@/module/auth/auth.types.js";

const user: ArgusAuthRecord = {
  id: "user",
  username: "TestUser",
  email: "test@example.com",
  actorId: "actor",
  role: "moderator",
  accountState: "active",
  accountSecurityLock: null,
  passwordHash: null,
};
const privilege = { id: "privilege", role: "administrator" } as const;
const password = "test-only-password";
const sessionId = "session";
const now = 1_800_000_000_000;
const login = { usernameOrEmail: user.username, password };
const refreshKey = (token: string) => "auth:refresh:" + hashRefreshToken(token);
const auth: AuthContext = {
  principalType: "argus_user",
  principalId: user.id,
  actorId: user.actorId,
  platform: "argus",
  argus: { userId: user.id, role: user.role, sessionId },
};

beforeAll(async () => {
  user.passwordHash = await hashPassword(password);
});

function setup() {
  const repo = {
    findApiKeyByPublicId: jest.fn<AuthRepository["findApiKeyByPublicId"]>().mockResolvedValue(null),
    findActivePrivilegedSubject: jest
      .fn<AuthRepository["findActivePrivilegedSubject"]>()
      .mockResolvedValue(null),
    findCurrentNetworkSession: jest
      .fn<AuthRepository["findCurrentNetworkSession"]>()
      .mockResolvedValue(null),
    findActiveArgusUserById: jest
      .fn<AuthRepository["findActiveArgusUserById"]>()
      .mockResolvedValue(user),
    findActiveServerInstanceByTokenHash: jest
      .fn<AuthRepository["findActiveServerInstanceByTokenHash"]>()
      .mockResolvedValue(null),
    findArgusUserByUsernameOrEmail: jest
      .fn<AuthRepository["findArgusUserByUsernameOrEmail"]>()
      .mockResolvedValue(user),
    upsertArgusSession: jest
      .fn<AuthRepository["upsertArgusSession"]>()
      .mockResolvedValue(undefined),
    revokeArgusSession: jest.fn<AuthRepository["revokeArgusSession"]>().mockResolvedValue(true),
    listArgusSessions: jest.fn<AuthRepository["listArgusSessions"]>().mockResolvedValue([]),
  };
  const store = new Map<string, string>();
  const redis = {
    get: jest.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    del: jest.fn((key: string) => Promise.resolve(Number(store.delete(key)))),
    set: jest.fn((key: string, value: string, _options: { EX: number }) => {
      store.set(key, value);
      return Promise.resolve("OK");
    }),
    sAdd: jest.fn((_key: string, _value: string) => Promise.resolve(1)),
    sRem: jest.fn((_key: string, _value: string) => Promise.resolve(1)),
    expire: jest.fn((_key: string, _seconds: number) => Promise.resolve(true)),
  };
  const security = {
    refreshPasswordSecurityCue: jest
      .fn<PasswordSecurityService["refreshPasswordSecurityCue"]>()
      .mockResolvedValue({ breached: false, breachCount: 0, checkedAtMs: now }),
  };
  return {
    service: new AuthService(
      repo as unknown as AuthRepository,
      redis as unknown as RedisClient,
      security as unknown as PasswordSecurityService,
    ),
    repo,
    redis,
    store,
    security,
  };
}

describe("AuthService credential and session boundaries", () => {
  test("rejects malformed, unknown and incorrect API keys without granting privileges", async () => {
    const { service, repo } = setup();
    const key = createApiKeyToken();
    await expect(service.authenticateApiKey("malformed")).resolves.toBeNull();
    expect(repo.findApiKeyByPublicId).not.toHaveBeenCalled();
    await expect(service.authenticateApiKey(key.token)).resolves.toBeNull();
    repo.findApiKeyByPublicId.mockResolvedValue({
      id: key.keyId,
      principalType: "service_actor_api_key",
      platform: "argus",
      keyHash: key.keyHash,
      ownerActorId: "owner",
      scopes: ["staff:read"],
      isSuperKey: false,
    });
    await expect(service.authenticateApiKey(key.keyId + ".wrong")).resolves.toBeNull();
    expect(repo.findActivePrivilegedSubject).not.toHaveBeenCalled();
  });

  test.each(["service_actor_api_key", "server_api_key"] as const)(
    "authenticates %s with correct ownership and scope",
    async (principalType) => {
      const { service, repo } = setup();
      const key = createApiKeyToken();
      const actorId = principalType === "service_actor_api_key" ? "owner" : null;
      repo.findApiKeyByPublicId.mockResolvedValue({
        id: key.keyId,
        principalType,
        platform: "minecraft",
        keyHash: key.keyHash,
        ownerActorId: "owner",
        scopes: ["players:read"],
        isSuperKey: false,
      });
      repo.findActivePrivilegedSubject.mockResolvedValue(actorId ? privilege : null);
      await expect(service.authenticateApiKey(key.token)).resolves.toEqual({
        principalType,
        principalId: key.keyId,
        actorId,
        credentialOwnerActorId: "owner",
        platform: "minecraft",
        apiKey: { id: key.keyId, scopes: ["players:read"], isSuperKey: false },
        ...(actorId ? { privileged: privilege } : {}),
      });
      expect(repo.findActivePrivilegedSubject).toHaveBeenCalledWith(actorId);
    },
  );

  const mc = {
    actorId: "actor",
    playerId: "player",
    mojangId: "mojang",
    proxyServerId: "proxy",
    networkSessionId: "network",
    issuedAtMs: now,
  };
  test("Minecraft sessions require a live matching network session", async () => {
    const { service, repo, store } = setup();
    const token = "minecraft-test-token";
    await expect(service.authenticateMinecraftSession(token)).resolves.toBeNull();
    expect(repo.findCurrentNetworkSession).not.toHaveBeenCalled();
    store.set(minecraftSessionTokenKey(hashMinecraftSessionToken(token)), JSON.stringify(mc));
    await expect(service.authenticateMinecraftSession(token)).resolves.toBeNull();
    repo.findCurrentNetworkSession.mockResolvedValue({ ...mc, proxyServerId: "other" });
    await expect(service.authenticateMinecraftSession(token)).resolves.toBeNull();
    repo.findCurrentNetworkSession.mockResolvedValue({ ...mc, networkSessionId: "other" });
    await expect(service.authenticateMinecraftSession(token)).resolves.toBeNull();
    expect(repo.findActivePrivilegedSubject).not.toHaveBeenCalled();
    repo.findCurrentNetworkSession.mockResolvedValue(mc);
    repo.findActivePrivilegedSubject.mockResolvedValue(privilege);
    await expect(service.authenticateMinecraftSession(token)).resolves.toEqual({
      principalType: "minecraft_session",
      principalId: "network",
      actorId: "actor",
      platform: "minecraft",
      minecraftSession: {
        playerId: "player",
        mojangId: "mojang",
        proxyServerId: "proxy",
        networkSessionId: "network",
      },
      privileged: privilege,
    });
  });

  test("JWT authentication uses the current database identity and privilege, not stale token claims", async () => {
    const { service, repo } = setup();
    const token = await signAccessToken({
      sub: user.id,
      actorId: "old-actor",
      role: "admin",
      sessionId,
    });
    repo.findActivePrivilegedSubject.mockResolvedValue(privilege);
    await expect(service.authenticateAccessToken(token)).resolves.toEqual({
      ...auth,
      privileged: privilege,
    });
    expect(repo.findActivePrivilegedSubject).toHaveBeenCalledWith(user.actorId);
    repo.findActiveArgusUserById.mockResolvedValue(null);
    await expect(service.authenticateAccessToken(token)).resolves.toBeNull();
    expect(repo.findActiveServerInstanceByTokenHash).not.toHaveBeenCalled();
  });

  test("non-JWT bearer tokens authenticate only through a matching active server instance", async () => {
    const { service, repo } = setup();
    const token = "opaque-instance-token";
    await expect(service.authenticateAccessToken(token)).resolves.toBeNull();
    const instance = { id: "instance", serverId: "server", serverType: "proxy", state: "running" };
    repo.findActiveServerInstanceByTokenHash.mockResolvedValue(instance);
    await expect(service.authenticateAccessToken(token)).resolves.toEqual({
      principalType: "server_instance",
      principalId: instance.id,
      actorId: null,
      platform: "minecraft",
      serverInstance: instance,
    });
    expect(repo.findActiveServerInstanceByTokenHash).toHaveBeenCalledWith(
      hashServerInstanceToken(token),
    );
  });

  test("unknown user, absent password hash and incorrect password cannot issue sessions", async () => {
    const { service, repo, redis, security } = setup();
    repo.findArgusUserByUsernameOrEmail
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...user, passwordHash: null });
    await expect(service.login(login)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(service.login(login)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(service.login({ ...login, password: "wrong" })).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    expect(repo.upsertArgusSession).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
    expect(security.refreshPasswordSecurityCue).not.toHaveBeenCalled();
  });

  test.each([
    ["verify_email", "ACCOUNT_VERIFY_EMAIL"],
    ["suspended", "ACCOUNT_SUSPENDED"],
    ["disabled", "ACCOUNT_DISABLED"],
  ] as const)("rejects %s when disallowed by policy", async (accountState, code) => {
    const { service, repo, redis } = setup();
    const states = config.argus.loginAllowedAccountStates;
    const original = [...states];
    states.splice(0, states.length, "active");
    try {
      repo.findArgusUserByUsernameOrEmail.mockResolvedValue({ ...user, accountState });
      await expect(service.login(login)).rejects.toMatchObject({ code });
      expect(redis.set).not.toHaveBeenCalled();
    } finally {
      states.splice(0, states.length, ...original);
    }
  });

  test("refresh rotates the token, preserves session identity and metadata, and rejects reuse", async () => {
    const { service, store, repo, redis } = setup();
    const first = await service.login(login, { userAgent: "test-browser", ipAddress: "192.0.2.1" });
    const firstClaims = await verifyAccessToken(first.accessToken);
    const second = await service.refresh(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect((await verifyAccessToken(second.accessToken)).sessionId).toBe(firstClaims.sessionId);
    expect(store.has(refreshKey(first.refreshToken))).toBe(false);
    expect(store.has(refreshKey(second.refreshToken))).toBe(true);
    expect(JSON.parse(store.get(argusSessionKey(firstClaims.sessionId!))!)).toMatchObject({
      userAgent: "test-browser",
      ipAddress: "192.0.2.1",
      refreshTokenHash: hashRefreshToken(second.refreshToken),
    });
    expect(repo.upsertArgusSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: firstClaims.sessionId, userAgent: "test-browser" }),
    );
    expect(redis.set).toHaveBeenLastCalledWith(
      argusSessionKey(firstClaims.sessionId!),
      expect.any(String),
      { EX: config.auth.refreshTokenTtlSeconds },
    );
    await expect(service.refresh(first.refreshToken)).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    repo.findActiveArgusUserById.mockResolvedValue(null);
    await expect(service.refresh(second.refreshToken)).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    expect(store.has(refreshKey(second.refreshToken))).toBe(false);
  });

  test("logout revokes the stored refresh session and removes its index", async () => {
    const { service, store, repo, redis } = setup();
    const token = await service.login(login);
    const claims = await verifyAccessToken(token.accessToken);
    await service.logout(token.refreshToken);
    expect(store.has(refreshKey(token.refreshToken))).toBe(false);
    expect(store.has(argusSessionKey(claims.sessionId!))).toBe(false);
    expect(redis.sRem).toHaveBeenCalledWith(argusUserSessionsKey(user.id), claims.sessionId!);
    expect(repo.revokeArgusSession).toHaveBeenCalledWith({
      argusUserId: user.id,
      sessionId: claims.sessionId!,
      revokedByArgusUserId: user.id,
    });
    await service.logout(token.refreshToken);
    expect(repo.revokeArgusSession).toHaveBeenCalledTimes(1);
  });

  test("current-user lookup requires Argus authentication and an active user", async () => {
    const { service, repo } = setup();
    await expect(
      service.getCurrentUser({
        principalType: "server_instance",
        principalId: "instance",
        actorId: null,
        platform: "minecraft",
      }),
    ).rejects.toMatchObject({
      code: "ARGUS_AUTH_REQUIRED",
    });
    await expect(service.getCurrentUser(auth)).resolves.toEqual({
      id: user.id,
      username: user.username,
      email: user.email,
      actorId: user.actorId,
      role: user.role,
      accountState: "active",
      accountSecurityLock: null,
      privilegedRole: null,
    });
    repo.findActiveArgusUserById.mockResolvedValue(null);
    await expect(service.getCurrentUser(auth)).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
  });

  test("session listings mark only the current session", async () => {
    const { service, repo } = setup();
    const row = {
      id: sessionId,
      argusUserId: user.id,
      createdAtMs: now,
      lastSeenAtMs: now,
      expiresAtMs: now + 1000,
      revokedAtMs: null,
      ipAddress: null,
      userAgent: null,
    };
    repo.listArgusSessions.mockResolvedValue([row, { ...row, id: "other" }]);
    const { argusUserId: _owner, ...publicRow } = row;
    await expect(service.listArgusSessions(user.id, sessionId)).resolves.toEqual([
      { ...publicRow, isCurrent: true },
      { ...publicRow, id: "other", isCurrent: false },
    ]);
  });

  test("cannot revoke another user's session or remove its credentials", async () => {
    const { service, store, repo, redis } = setup();
    store.set(argusSessionKey(sessionId), JSON.stringify({ argusUserId: "other-user", sessionId }));
    await expect(service.revokeArgusSession(user.id, sessionId)).resolves.toBe(false);
    expect(repo.revokeArgusSession).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  test("revocation clears both session and refresh token, with actor attribution", async () => {
    const { service, store, repo, redis } = setup();
    const token = await service.login(login);
    const claims = await verifyAccessToken(token.accessToken);
    await expect(service.revokeArgusSession(user.id, claims.sessionId!, "revoker")).resolves.toBe(
      true,
    );
    expect(repo.revokeArgusSession).toHaveBeenCalledWith({
      argusUserId: user.id,
      sessionId: claims.sessionId!,
      revokedByArgusUserId: user.id,
      revokedByActorId: "revoker",
    });
    expect(store.has(refreshKey(token.refreshToken))).toBe(false);
    expect(store.has(argusSessionKey(claims.sessionId!))).toBe(false);
    expect(redis.sRem).toHaveBeenCalledWith(argusUserSessionsKey(user.id), claims.sessionId!);
  });

  test("failed revocation cleans stale indexes only when the session is absent", async () => {
    const { service, repo, redis, store } = setup();
    repo.revokeArgusSession.mockResolvedValue(false);
    await expect(service.revokeArgusSession(user.id, sessionId)).resolves.toBe(false);
    expect(redis.sRem).toHaveBeenCalledWith(argusUserSessionsKey(user.id), sessionId);
    redis.sRem.mockClear();
    store.set(argusSessionKey(sessionId), JSON.stringify({ argusUserId: user.id, sessionId }));
    await expect(service.revokeArgusSession(user.id, sessionId)).resolves.toBe(false);
    expect(redis.sRem).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });
});
