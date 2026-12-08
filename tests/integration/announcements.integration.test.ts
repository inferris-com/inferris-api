import { expect, test } from "@jest/globals";
import { createTestApp, ids } from "@tests/integration/app-test-utils.js";
import {
  AlertDeliveryUnavailableError,
  NoticeNotFoundError,
} from "@/module/announcements/announcements.errors.js";

const root = "/announcements";

test("trusted services can read multiple notices with pagination and search", async () => {
  const { request, dependencies } = createTestApp();
  const result = {
    data: [{ id: ids.report }, { id: ids.chatMessage }],
    meta: { count: 2, total: 2, limit: 25, offset: 0 },
  };
  dependencies.services.announcements.listNotices.mockResolvedValue(result);
  const response = await request
    .get(root + "/notices?search=restart")
    .set("Authorization", "ApiKey server-token");
  expect(response.status).toBe(200);
  expect(response.body).toEqual(result);
  expect(dependencies.services.announcements.listNotices).toHaveBeenCalledWith({
    limit: 25,
    offset: 0,
    search: "restart",
  });
});

test("administrator creates, reads, patches and deletes a notice", async () => {
  const { request, dependencies } = createTestApp();
  const notices = dependencies.services.announcements;
  const result = { id: ids.report, label: "Maintenance", text: "Restart soon", priority: 0 };
  notices.createNotice.mockResolvedValue(result);
  notices.getNotice.mockResolvedValue(result);
  notices.patchNotice.mockResolvedValue({ ...result, priority: 4 });
  const path = root + "/notices/" + ids.report;
  expect(
    (
      await request
        .post(root + "/notices")
        .set("Authorization", "Bearer admin-token")
        .send({ label: " Maintenance ", text: "Restart soon" })
    ).status,
  ).toBe(201);
  expect(notices.createNotice).toHaveBeenCalledWith({
    label: "Maintenance",
    text: "Restart soon",
    priority: 0,
    createdByActorId: ids.actor,
  });
  expect((await request.get(path).set("Authorization", "Bearer moderator-token")).body).toEqual({
    data: result,
  });
  expect(
    (await request.patch(path).set("Authorization", "Bearer admin-token").send({ priority: 4 }))
      .body,
  ).toEqual({ data: { ...result, priority: 4 } });
  expect(notices.patchNotice).toHaveBeenCalledWith(ids.report, { priority: 4 });
  expect((await request.delete(path).set("Authorization", "Bearer admin-token")).status).toBe(204);
  expect(notices.deleteNotice).toHaveBeenCalledWith(ids.report);
  for (const action of ["notice.create", "notice.update", "notice.delete"]) {
    expect(dependencies.authRepository.insertAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action, actorId: ids.actor }),
    );
  }
});

test("notice validation and missing records return 400/404", async () => {
  const { request, dependencies } = createTestApp();
  const path = root + "/notices/" + ids.report;
  const admin = "Bearer admin-token";
  expect((await request.patch(path).set("Authorization", admin).send({})).status).toBe(400);
  expect(
    (
      await request
        .post(root + "/notices")
        .set("Authorization", admin)
        .send({ label: "a", text: "  ", priority: -1 })
    ).status,
  ).toBe(400);
  expect(
    (
      await request
        .post(root + "/notices")
        .set("Authorization", admin)
        .send({ label: "a", text: "b", createdByActorId: ids.actor })
    ).status,
  ).toBe(400);
  expect((await request.get(root + "/notices/not-a-uuid").set("Authorization", admin)).status).toBe(
    400,
  );
  expect((await request.get(root + "/notices?limit=101").set("Authorization", admin)).status).toBe(
    400,
  );
  dependencies.services.announcements.getNotice.mockRejectedValue(
    new NoticeNotFoundError(ids.report),
  );
  dependencies.services.announcements.patchNotice.mockRejectedValue(
    new NoticeNotFoundError(ids.report),
  );
  dependencies.services.announcements.deleteNotice.mockRejectedValue(
    new NoticeNotFoundError(ids.report),
  );
  expect((await request.get(path).set("Authorization", admin)).status).toBe(404);
  expect(
    (await request.patch(path).set("Authorization", admin).send({ text: "updated" })).status,
  ).toBe(404);
  expect((await request.delete(path).set("Authorization", admin)).status).toBe(404);
});

test("only authorized staff can mutate notices or send alerts, even with a broad proxy key", async () => {
  const { request, dependencies } = createTestApp();
  expect((await request.get(root + "/notices")).status).toBe(401);
  expect(
    (await request.get(root + "/notices").set("Authorization", "ApiKey read-only-token")).status,
  ).toBe(403);
  expect(
    (
      await request
        .post(root + "/notices")
        .set("Authorization", "Bearer moderator-token")
        .send({ label: "a", text: "b" })
    ).status,
  ).toBe(403);
  for (const token of [
    "ApiKey server-token",
    "ApiKey service-actor-token",
    "MinecraftSession player-token",
  ]) {
    expect(
      (
        await request
          .post(root + "/alerts")
          .set("Authorization", token)
          .send({ text: "alert" })
      ).status,
    ).toBe(403);
  }
  expect(
    (
      await request
        .post(root + "/alerts")
        .set("Authorization", "MinecraftSession player-token")
        .set("x-api-key", "server-token")
        .send({ text: "alert" })
    ).status,
  ).toBe(403);
  expect(dependencies.services.announcements.createNotice).not.toHaveBeenCalled();
  expect(dependencies.services.announcements.sendAlert).not.toHaveBeenCalled();
});

test("staff alerts return 202, stamp the actor, audit and surface publication failure", async () => {
  const { request, dependencies } = createTestApp();
  const result = {
    id: ids.report,
    text: "Restart",
    createdByActorId: ids.actor,
    createdAtMs: "123",
  };
  dependencies.services.announcements.sendAlert
    .mockResolvedValueOnce(result)
    .mockRejectedValueOnce(new AlertDeliveryUnavailableError(new Error("offline")));
  const path = root + "/alerts";
  expect(
    (await request.post(path).set("Authorization", "Bearer admin-token").send({ text: " " }))
      .status,
  ).toBe(400);
  expect(
    (
      await request
        .post(path)
        .set("Authorization", "Bearer admin-token")
        .send({ text: "Restart", createdByActorId: ids.actor })
    ).status,
  ).toBe(400);
  const response = await request
    .post(path)
    .set("Authorization", "Bearer moderator-token")
    .send({ text: " Restart " });
  expect(response.status).toBe(202);
  expect(response.body).toEqual({ data: result });
  expect(dependencies.services.announcements.sendAlert).toHaveBeenCalledWith({
    text: "Restart",
    createdByActorId: ids.actor,
  });
  expect(dependencies.authRepository.insertAuditLog).toHaveBeenCalledWith(
    expect.objectContaining({ action: "network-alert.send", actorId: ids.actor }),
  );
  expect(
    (await request.post(path).set("Authorization", "Bearer admin-token").send({ text: "Restart" }))
      .status,
  ).toBe(503);
});
