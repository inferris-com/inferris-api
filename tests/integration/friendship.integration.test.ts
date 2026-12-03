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
  test("lists relationships with normalized pagination and status only for the player or scoped service", async () => {
    const { request, dependencies } = createTestApp();
    const service = dependencies.services.friendship;
    const result = { data: [data], meta: { count: 1, total: 1, offset: 0, limit: 25 } };
    service.list.mockResolvedValue(result);
    expect((await request.get(base)).status).toBe(401);
    for (const token of [
      "Bearer admin-token",
      "ApiKey read-only-token",
      "ApiKey friendship-write-token",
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
    ).toBe(403);
    expect(service.list).toHaveBeenCalledTimes(2);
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

  test("does not allow read-only or other-player sessions to mutate", async () => {
    const { request, dependencies } = createTestApp();
    expect(
      (await request.post(`${pair}/request`).set("Authorization", "ApiKey friendship-read-token"))
        .status,
    ).toBe(403);
    expect(
      (
        await request
          .post(`/friends/${other}/${ids.player}/accept`)
          .set("Authorization", session)
          .set("x-api-key", "server-token")
      ).status,
    ).toBe(403);
    expect(
      (
        await request
          .delete(`/friends/${other}/${ids.player}`)
          .set("Authorization", session)
          .set("x-api-key", "server-token")
      ).status,
    ).toBe(403);
    expect(dependencies.services.friendship.mutate).not.toHaveBeenCalled();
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
  });
});
