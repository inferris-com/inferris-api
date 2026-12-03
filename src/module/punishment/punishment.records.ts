import type { Selectable } from "kysely";

import type { Punishments } from "@/db/types.js";
import type { ActorSummaryResponse } from "@/module/actor/actor.response-types.js";

export type PunishmentRecord = Selectable<Punishments>;

export type PunishmentListRecord = PunishmentRecord & {
  subjectActor?: ActorSummaryResponse | null;
  issuerActor?: ActorSummaryResponse | null;
};
