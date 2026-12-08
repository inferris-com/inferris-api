import { describe, expect, test } from "@jest/globals";
import { createTestApp, ids } from "@tests/integration/app-test-utils.js";
const session = { Authorization: "MinecraftSession player-token", "x-api-key": "server-token" };
describe("session-owned social interactions", () => {
  test("completion and friend list are relative to the authenticated session, never supplied viewer", async () => {
    const { request, dependencies } = createTestApp();
    const social = dependencies.services.playerSocial;
    social.complete.mockResolvedValue(["Alias"]);
    social.list.mockResolvedValue({ data: [], meta: { count: 0, total: 0, limit: 25, offset: 0 } });
    expect(
      (await request.get("/social/targets").set("Authorization", "ApiKey server-token")).status,
    ).toBe(400);
    expect((await request.get("/social/targets?prefix=Al&limit=8").set(session)).body).toEqual({
      data: ["Alias"],
    });
    expect(social.complete).toHaveBeenCalledWith(
      { playerId: ids.player, actorId: ids.actor },
      "Al",
      8,
    );
    expect((await request.get("/social/friends?playerId=" + ids.player).set(session)).status).toBe(
      400,
    );
    expect((await request.get("/social/friends").set(session)).status).toBe(200);
    expect(social.list).toHaveBeenCalledWith(
      { playerId: ids.player, actorId: ids.actor },
      expect.anything(),
    );
  });
  test("requests and preferences accept no arbitrary player identity", async () => {
    const { request, dependencies } = createTestApp();
    const social = dependencies.services.playerSocial;
    social.request.mockResolvedValue(null);
    social.setPreferences.mockResolvedValue({ acceptsRequests: false });
    expect(
      (
        await request
          .post("/social/friends/request")
          .set(session)
          .send({ name: "Alias", playerId: ids.player })
      ).status,
    ).toBe(400);
    expect(
      (await request.post("/social/friends/request").set(session).send({ name: "Alias" })).status,
    ).toBe(200);
    expect(social.request).toHaveBeenCalledWith(
      { playerId: ids.player, actorId: ids.actor },
      "Alias",
    );
    expect(
      (await request.put("/social/preferences").set(session).send({ acceptsRequests: false }))
        .status,
    ).toBe(200);
    expect(social.setPreferences).toHaveBeenCalledWith(
      { playerId: ids.player, actorId: ids.actor },
      false,
    );
    expect(
      (await request.post("/social/friends/" + ids.player + "/request").set(session)).status,
    ).toBe(400);
  });
});
