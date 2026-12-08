import { sql, type UpdateObject } from "kysely";
import type { DbExecutor } from "@/db/index.js";
import type { DB } from "@/db/types.js";
import type {
  CreateNoticeInput,
  ListNoticesInput,
  NoticePatch,
} from "../announcements.operations.js";

export class AnnouncementsPgRepository {
  constructor(private readonly db: DbExecutor) {}

  async listNotices(input: ListNoticesInput) {
    let select = this.db.selectFrom("notices").selectAll();
    if (input.search !== undefined) {
      const search = input.search;
      select = select.where(sql<boolean>`
        strpos(
          lower(label),
          lower(${search})
        ) > 0
        OR strpos(
          lower(text),
          lower(${search})
        ) > 0
      `);
    }
    const [rows, count] = await Promise.all([
      select
        .orderBy("priority", "desc")
        .orderBy("created_at_ms", "desc")
        .orderBy("id", "asc")
        .limit(input.limit)
        .offset(input.offset)
        .execute(),
      select
        .clearSelect()
        .select((eb) => eb.fn.countAll<string>().as("total"))
        .executeTakeFirstOrThrow(),
    ]);
    return { rows, total: Number(count.total), limit: input.limit, offset: input.offset };
  }

  async getNoticeById(id: string) {
    return this.db.selectFrom("notices").where("id", "=", id).selectAll().executeTakeFirst();
  }

  async createNotice(input: CreateNoticeInput) {
    return this.db
      .insertInto("notices")
      .values({
        label: input.label,
        text: input.text,
        priority: input.priority,
        created_by_actor_id: input.createdByActorId,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async patchNotice(id: string, input: NoticePatch) {
    const values: UpdateObject<DB, "notices"> = { updated_at_ms: sql<string>`get_unix_ms ()` };
    if (input.label !== undefined) values.label = input.label;
    if (input.text !== undefined) values.text = input.text;
    if (input.priority !== undefined) values.priority = input.priority;
    return this.db
      .updateTable("notices")
      .set(values)
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirst();
  }

  async deleteNotice(id: string) {
    return this.db.deleteFrom("notices").where("id", "=", id).returning("id").executeTakeFirst();
  }
}
