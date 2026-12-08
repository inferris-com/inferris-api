import z from "zod";
import { paginationQuerySchema } from "@/shared/pagination.schemas.js";

const fields = {
  label: z.string().trim().min(1).max(30),
  text: z.string().trim().min(1).max(2000),
  priority: z.int().min(0).max(9999),
};

export const createNoticeSchema = z
  .object({ ...fields, priority: fields.priority.default(0) })
  .strict();
export const patchNoticeSchema = z
  .object(fields)
  .partial()
  .strict()
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    message: "At least one field must be provided",
  });
export const noticeParamsSchema = z.object({ id: z.guid() }).strict();
export const listNoticesQuerySchema = paginationQuerySchema
  .extend({
    search: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const sendAlertSchema = z.object({ text: fields.text }).strict();
