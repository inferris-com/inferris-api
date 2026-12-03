import type { Actors } from "@/db/types.js";
import type { Selectable } from "kysely";

export type ActorRecord = Selectable<Actors> & { player_id: string | null };
