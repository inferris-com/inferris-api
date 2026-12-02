// Application inputs are independent of HTTP validation and PostgreSQL storage.
export type PunishmentType = "ban" | "mute" | "warn" | "kick";

export type PunishmentSubjectInput = {
  subjectActorId?: string | undefined;
  subjectPlayerId?: string | undefined;
};

export type CreatePunishmentInput = PunishmentSubjectInput & {
  serverOriginId?: string | null | undefined;
  type: PunishmentType;
  reason?: string | null | undefined;
  note?: string | null | undefined;
  isSilent: boolean;
  endsAtMs?: string | null | undefined;
};

export type ListPunishmentsInput = PunishmentSubjectInput & {
  limit: number;
  offset: number;
  include?: "identities" | undefined;
  issuerActorId?: string | undefined;
  serverOriginId?: string | undefined;
  type?: PunishmentType | undefined;
  active?: boolean | undefined;
  revoked?: boolean | undefined;
};

export type RevokePunishmentInput = {
  reason?: string | null | undefined;
};

export type InsertPunishmentInput = Omit<
  CreatePunishmentInput,
  "subjectActorId" | "subjectPlayerId"
> & {
  code: string;
  subjectActorId: string;
  issuerActorId: string;
};

export type RevokePunishmentRecordInput = {
  punishmentId: string;
  liftedByActorId: string;
  reason: string | null;
};
