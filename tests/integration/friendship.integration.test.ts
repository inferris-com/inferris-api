import { describe, expect, test } from "@jest/globals";
import { createTestApp, ids } from "@tests/integration/app-test-utils.js";

const other = "00000000-0000-0000-0000-00000000000e";
const base = `/friends/${ids.player}`;
const pair = `${base}/${other}`;
const session = "MinecraftSession player-token";
const data = {
  playerId: ids.player,
  otherPlayerId: other,
  requestedByPlayerId: ids.player,
  status: "outgoing",
  requestedAtMs: "100",
  acceptedAtMs: null,
};

describe("friendship API", () => {
  test("lists relationships with normalized pagination and status only for scoped API keys", async () => {
    const { request, dependencies } = createTestApp();
    const service = dependencies.services.friendship;
    const result = { data: [data], meta: { count: 1, total: 1, offset: 0, limit: 25 } };
    service.list.mockResolvedValue(result);
    expect((await request.get(base)).status).toBe(401);
    for (const token of [
      "Bearer admin-token",
      "ApiKey read-only-token",
      "ApiKey friendship-write-token",
      session,
      "Bearer instance-token",
    ]) {
      expect((await request.get(base).set("Authorization", token)).status).toBe(403);
    }
    const response = await request
      .get(`${base}?status=outgoing`)
      .set("Authorization", "ApiKey friendship-read-token");
    expect(response.status).toBe(200);
    expect(response.body).toEqual(result);
    expect(service.list).toHaveBeenCalledWith(ids.player, {
      status: "outgoing",
      offset: 0,
      limit: 25,
    });
    // A combined credential uses API-key authority, not the session player's identity.
    expect(
      (await request.get(base).set("Authorization", session).set("x-api-key", "server-token"))
        .status,
    ).toBe(200);
    expect(
      (
        await request
          .get(`/friends/${other}`)
          .set("Authorization", session)
          .set("x-api-key", "server-token")
      ).status,
    ).toBe(200);
    expect(
      (await request.get(base).set("Authorization", session).set("x-api-key", "read-only-token"))
        .status,
    ).toBe(403);
    expect(service.list).toHaveBeenCalledTimes(3);
    expect(dependencies.authRepository.insertAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        result: "denied",
        action: `GET ${base}`,
        principalType: "minecraft_session",
      }),
    );
  });

  test("pair reads use the same centralized scope policy", async () => {
    const { request, dependencies } = createTestApp();
    expect((await request.get(pair)).status).toBe(401);
    for (const token of [
      session,
      "ApiKey friendship-write-token",
      "ApiKey read-only-token",
      "Bearer admin-token",
      "Bearer instance-token",
    ]) {
      expect((await request.get(pair).set("Authorization", token)).status).toBe(403);
    }
    expect(
      (await request.get(pair).set("Authorization", session).set("x-api-key", "read-only-token"))
        .status,
    ).toBe(403);
    expect(dependencies.services.friendship.get).not.toHaveBeenCalled();
    expect(dependencies.authRepository.insertAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        result: "denied",
        action: `GET ${pair}`,
        metadata: expect.objectContaining({ policy: { apiScopes: ["friends:read"] } }),
      }),
    );
  });

  test("validates UUIDs and list parameters before calling the service", async () => {
    const { request, dependencies } = createTestApp();
    for (const path of [
      "/friends/not-a-uuid",
      `${base}?limit=101`,
      `${base}?offset=-1`,
      `${base}?status=other`,
    ]) {
      expect(
        (await request.get(path).set("Authorization", "ApiKey friendship-read-token")).status,
      ).toBe(400);
    }
    expect(
      (await request.get(`${base}/not-a-uuid`).set("Authorization", "ApiKey friendship-read-token"))
        .status,
    ).toBe(400);
    expect(dependencies.services.friendship.list).not.toHaveBeenCalled();
    expect(dependencies.services.friendship.get).not.toHaveBeenCalled();
  });

  test("requires authentication and write scope on every mutation, including combined credentials", async () => {
    const { request, dependencies } = createTestApp();
    const audit = dependencies.authRepository.insertAuditLog;
    for (const action of ["request", "accept", "decline", "cancel", "remove"] as const) {
      const path = action === "remove" ? pair : `${pair}/${action}`;
      const method = action === "remove" ? "delete" : "post";
      expect((await request[method](path)).status).toBe(401);
      for (const token of [
        session,
        "ApiKey friendship-read-token",
        "ApiKey read-only-token",
        "Bearer admin-token",
        "Bearer instance-token",
      ]) {
        expect((await request[method](path).set("Authorization", token)).status).toBe(403);
      }
      expect(
        (
          await request[method](path)
            .set("Authorization", session)
            .set("x-api-key", "read-only-token")
        ).status,
      ).toBe(403);
      expect(audit).toHaveBeenCalledWith(
        expect.objectContaining({
          result: "denied",
          action: `${method.toUpperCase()} ${path}`,
          metadata: expect.objectContaining({ policy: { apiScopes: ["friends:write"] } }),
        }),
      );
    }
    expect(dependencies.services.friendship.mutate).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalledWith(expect.objectContaining({ result: "allowed" }));
  });

  test("dispatches all lifecycle routes with correct actor, peer, action and response", async () => {
    const { request, dependencies } = createTestApp();
    const service = dependencies.services.friendship;
    service.get.mockResolvedValue(data);
    const single = await request.get(pair).set("Authorization", "ApiKey friendship-read-token");
    expect(single.body).toEqual({ data });
    expect(service.get).toHaveBeenCalledWith(ids.player, other);
    for (const action of ["request", "accept", "decline", "cancel"] as const) {
      const returnsData = action === "request" || action === "accept";
      service.mutate.mockResolvedValue(returnsData ? data : null);
      const response = await request
        .post(`${pair}/${action}`)
        .set("Authorization", "ApiKey friendship-write-token");
      expect(response.status).toBe(returnsData ? 200 : 204);
      if (returnsData) expect(response.body).toEqual({ data });
      expect(service.mutate).toHaveBeenLastCalledWith(ids.player, other, action);
    }
    expect(
      (await request.delete(pair).set("Authorization", "ApiKey friendship-write-token")).status,
    ).toBe(204);
    expect(service.mutate).toHaveBeenLastCalledWith(ids.player, other, "remove");
    service.mutate.mockResolvedValue(data);
    expect(
      (
        await request
          .post(`${base}/${other.toUpperCase()}/request`)
          .set("Authorization", session)
          .set("x-api-key", "server-token")
      ).status,
    ).toBe(200);
    expect(service.mutate).toHaveBeenLastCalledWith(ids.player, other, "request");
    for (const action of ["request", "accept", "decline", "cancel", "remove"]) {
      expect(dependencies.authRepository.insertAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({ action: `friends.${action}`, result: "allowed" }),
      );
    }
    expect(
      (
        await request
          .post(`/friends/${other}/${ids.player}/request`)
          .set("Authorization", session)
          .set("x-api-key", "server-token")
      ).status,
    ).toBe(200);
    expect(service.mutate).toHaveBeenLastCalledWith(other, ids.player, "request");
  });
});
