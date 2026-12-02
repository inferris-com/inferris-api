import type { PaginatedResult } from "@/shared/pagination.schemas.js";
import type {
  InsertPunishmentInput,
  ListPunishmentsInput,
  PunishmentSubjectInput,
  PunishmentType,
  RevokePunishmentRecordInput,
} from "./punishment.operations.js";
import type { PunishmentListRecord, PunishmentRecord } from "./punishment.records.js";

export type CreatePunishmentResult =
  | { status: "created"; punishment: PunishmentRecord }
  | { status: "code_conflict" };

export interface PunishmentRepository {
  listPunishments(input: ListPunishmentsInput): Promise<PaginatedResult<PunishmentListRecord>>;
  findPunishmentById(id: string): Promise<PunishmentRecord | null>;
  findPunishmentByCode(code: string): Promise<PunishmentRecord | null>;
  findSubjectActorId(input: PunishmentSubjectInput): Promise<string | null>;
  createPunishment(input: InsertPunishmentInput): Promise<CreatePunishmentResult>;
  revokePunishment(input: RevokePunishmentRecordInput): Promise<PunishmentRecord | null>;
  expirePunishments(
    subjectActorId?: string,
    type?: PunishmentType,
    punishmentId?: string,
  ): Promise<PunishmentRecord[]>;
  findActivePunishment(
    subjectActorId: string,
    type: "ban" | "mute",
  ): Promise<PunishmentRecord | null>;
  punishmentExists(id: string): Promise<boolean>;
}
