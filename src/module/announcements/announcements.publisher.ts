import type { RedisClient } from "@/redis/index.js";
import type { AlertResponse } from "./announcements.response-types.js";

export const announcementEventChannel = "announcement.events";
export type AnnouncementEvent = { event: "alert.created"; alert: AlertResponse };

export interface AnnouncementEventPublisher {
  publish(event: AnnouncementEvent): Promise<void>;
}

export class AnnouncementPublisher implements AnnouncementEventPublisher {
  constructor(private readonly redis: RedisClient) {}

  async publish(event: AnnouncementEvent): Promise<void> {
    if (!this.redis.isReady) throw new Error("Announcement publisher unavailable");
    await this.redis
      .withAbortSignal(AbortSignal.timeout(1000))
      .publish(announcementEventChannel, JSON.stringify(event));
  }
}
