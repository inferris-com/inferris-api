import { describe, expect, test } from "@jest/globals";
import { createTestApp, ids } from "@tests/integration/app-test-utils.js";

const base = "/chat-messages/direct";
const recipient = "00000000-0000-0000-0000-00000000000e";
const body = { producerMessageId: ids.chatMessage, recipientPlayerId: recipient, message: "hello" };
const session = { Authorization: "MinecraftSession player-token", "x-api-key": "server-token" };

describe("direct message authorization", () => {
  test("only Minecraft sessions can send, and caller cannot supply sender or origin", async () => {
    const { request, dependencies } = createTestApp();
    const service = dependencies.services.directMessage;
    service.send.mockResolvedValue({
      messageId: ids.chatMessage,
      recipientPlayerId: recipient,
      recipientUsername: "Other",
      delivery: "delivered",
    });
    expect(
      (await request.post(base).set("Authorization", "ApiKey server-token").send(body)).status,
    ).toBe(400);
    expect(
      (
        await request
          .post(base)
          .set(session)
          .send({ ...body, senderPlayerId: recipient })
      ).status,
    ).toBe(400);
    expect(
      (
        await request
          .post(base)
          .set(session)
          .send({ ...body, originServerId: recipient })
      ).status,
    ).toBe(400);
    expect((await request.post(base).set(session).send(body)).status).toBe(201);
    expect(service.send).toHaveBeenCalledTimes(1);
    expect(service.send).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: ids.actor,
        playerId: ids.player,
        proxyServerId: ids.server,
      }),
      body,
    );
  });
  test("settings and delivery claims are session-owned; normal staff role cannot read private history", async () => {
    const { request, dependencies } = createTestApp();
    dependencies.services.directMessage.setPreferences.mockResolvedValue({ policy: "friends" });
    expect(
      (await request.put(`${base}/preferences`).set(session).send({ policy: "friends" })).status,
    ).toBe(200);
    expect(dependencies.services.directMessage.setPreferences).toHaveBeenCalledWith(
      ids.player,
      "friends",
    );
    expect(
      (
        await request
          .post(`${base}/${ids.chatMessage}/claim`)
          .set("Authorization", "ApiKey server-token")
      ).status,
    ).toBe(400);
    expect(
      (await request.get(`${base}/history`).set("Authorization", "Bearer admin-token")).status,
    ).toBe(403);
    expect(
      (await request.get(`${base}/history`).set("Authorization", "ApiKey read-only-token")).status,
    ).toBe(403);
    dependencies.services.chatMessage.listDirectMessages.mockResolvedValue({
      data: [],
      meta: { count: 0 },
    });
    expect(
      (await request.get(`${base}/history`).set("Authorization", "ApiKey server-token")).status,
    ).toBe(200);
    expect(dependencies.services.chatMessage.listDirectMessages).toHaveBeenCalledTimes(1);
  });
  test("generic chat ingestion rejects the direct channel and reserved producer IDs", async () => {
    const { request, dependencies } = createTestApp();
    const message = {
      producerMessageId: "direct:spoof",
      playerId: ids.player,
      originServerId: ids.server,
      message: "spoof",
    };
    expect(
      (
        await request
          .post("/chat-messages")
          .set("Authorization", "ApiKey server-token")
          .send(message)
      ).status,
    ).toBe(400);
    expect(
      (
        await request
          .post("/chat-messages")
          .set("Authorization", "ApiKey server-token")
          .send({ ...message, producerMessageId: "other", channelKey: "direct" })
      ).status,
    ).toBe(400);
    expect(dependencies.services.chatMessage.createMessage).not.toHaveBeenCalled();
  });
});
