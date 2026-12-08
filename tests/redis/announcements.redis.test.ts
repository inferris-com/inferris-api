import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import { createRedisClient, type RedisClient } from "@/redis/index.js";
import {
  AnnouncementPublisher,
  announcementEventChannel,
} from "@/module/announcements/announcements.publisher.js";
import { AnnouncementsService } from "@/module/announcements/announcements.service.js";
import type { AnnouncementsPgRepository } from "@/module/announcements/persistence/announcements.pg-repository.js";
import { alertResponseSchema } from "@/module/announcements/announcements.response-types.js";

const url = process.env.TEST_REDIS_URL;
const redisTests = url ? describe : describe.skip;

redisTests("Network alert fan-out", () => {
  let publisher: RedisClient;
  let first: RedisClient;
  let second: RedisClient;
  beforeAll(async () => {
    publisher = createRedisClient(url);
    first = createRedisClient(url);
    second = createRedisClient(url);
    await Promise.all([publisher.connect(), first.connect(), second.connect()]);
  });
  afterAll(async () => {
    await Promise.all([publisher, first, second].filter((c) => c?.isOpen).map((c) => c.close()));
  });

  test("each subscriber receives the identical alert with server-generated metadata", async () => {
    let receiveFirst!: (value: string) => void;
    let receiveSecond!: (value: string) => void;
    const firstMessage = new Promise<string>((resolve) => {
      receiveFirst = resolve;
    });
    const secondMessage = new Promise<string>((resolve) => {
      receiveSecond = resolve;
    });
    await Promise.all([
      first.subscribe(announcementEventChannel, receiveFirst),
      second.subscribe(announcementEventChannel, receiveSecond),
    ]);
    const service = new AnnouncementsService(
      {} as AnnouncementsPgRepository,
      new AnnouncementPublisher(publisher),
    );
    const createdByActorId = randomUUID();
    const alert = await service.sendAlert({ text: "Network restart", createdByActorId });
    expect(alertResponseSchema.parse(alert)).toEqual(alert);
    expect(alert).toMatchObject({ text: "Network restart", createdByActorId });
    expect(Number(alert.createdAtMs)).toBeLessThanOrEqual(Date.now());
    for (const message of await Promise.all([firstMessage, secondMessage])) {
      expect(JSON.parse(message)).toEqual({ event: "alert.created", alert });
    }
  });

  test("offline Redis returns a typed failure instead of falsely accepting an alert", async () => {
    const service = new AnnouncementsService(
      {} as AnnouncementsPgRepository,
      new AnnouncementPublisher(createRedisClient(url)),
    );
    await expect(
      service.sendAlert({ text: "Test", createdByActorId: randomUUID() }),
    ).rejects.toMatchObject({ code: "ALERT_DELIVERY_UNAVAILABLE" });
  });
});
