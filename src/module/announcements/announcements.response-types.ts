import z from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";

extendZodWithOpenApi(z);

export const noticeResponseSchema = z
  .object({
    id: z.guid(),
    label: z.string(),
    text: z.string(),
    priority: z.int(),
    createdByActorId: z.guid().nullable(),
    createdAtMs: z.string(),
    updatedAtMs: z.string().nullable(),
  })
  .strict()
  .openapi("NoticeResponse");

export const alertResponseSchema = z
  .object({
    id: z.guid(),
    text: z.string(),
    createdByActorId: z.guid(),
    createdAtMs: z.string(),
  })
  .strict()
  .openapi("NetworkAlertResponse");

export type NoticeResponse = z.infer<typeof noticeResponseSchema>;
export type AlertResponse = z.infer<typeof alertResponseSchema>;
