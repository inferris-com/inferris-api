import { randomUUID } from "node:crypto";
import { isForeignKeyViolation } from "@/shared/db/pg-error.utils.js";
import type { AnnouncementsPgRepository } from "./persistence/announcements.pg-repository.js";
import type {
  CreateNoticeInput,
  ListNoticesInput,
  NoticePatch,
  SendAlertInput,
} from "./announcements.operations.js";
import type { AnnouncementEventPublisher } from "./announcements.publisher.js";
import type { AlertResponse } from "./announcements.response-types.js";
import { toNoticeResponse } from "./announcements.mapper.js";
import {
  AlertDeliveryUnavailableError,
  NoticeActorNotFoundError,
  NoticeNotFoundError,
} from "./announcements.errors.js";

export class AnnouncementsService {
  constructor(
    private readonly repo: AnnouncementsPgRepository,
    private readonly publisher: AnnouncementEventPublisher,
  ) {}

  async listNotices(input: ListNoticesInput) {
    const { rows, total, limit, offset } = await this.repo.listNotices(input);
    return { data: rows.map(toNoticeResponse), meta: { count: rows.length, total, limit, offset } };
  }

  async getNotice(id: string) {
    const row = await this.repo.getNoticeById(id);
    if (!row) throw new NoticeNotFoundError(id);
    return toNoticeResponse(row);
  }

  async createNotice(input: CreateNoticeInput) {
    try {
      return toNoticeResponse(await this.repo.createNotice(input));
    } catch (error) {
      if (isForeignKeyViolation(error)) throw new NoticeActorNotFoundError();
      throw error;
    }
  }

  async patchNotice(id: string, input: NoticePatch) {
    const row = await this.repo.patchNotice(id, input);
    if (!row) throw new NoticeNotFoundError(id);
    return toNoticeResponse(row);
  }

  async deleteNotice(id: string): Promise<void> {
    if (!(await this.repo.deleteNotice(id))) throw new NoticeNotFoundError(id);
  }

  async sendAlert(input: SendAlertInput): Promise<AlertResponse> {
    const alert: AlertResponse = {
      id: randomUUID(),
      text: input.text,
      createdByActorId: input.createdByActorId,
      createdAtMs: String(Date.now()),
    };
    try {
      await this.publisher.publish({ event: "alert.created", alert });
    } catch (error) {
      throw new AlertDeliveryUnavailableError(error);
    }
    return alert;
  }
}
