import type { Selectable } from "kysely";
import type { Notices } from "@/db/types.js";
import type { NoticeResponse } from "./announcements.response-types.js";

export function toNoticeResponse(row: Selectable<Notices>): NoticeResponse {
  return {
    id: row.id,
    label: row.label,
    text: row.text,
    priority: row.priority,
    createdByActorId: row.created_by_actor_id,
    createdAtMs: row.created_at_ms,
    updatedAtMs: row.updated_at_ms,
  };
}
