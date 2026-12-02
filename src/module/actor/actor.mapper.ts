import type { ActorRecord } from "./actor.records.js";
import type { ActorResponse } from "./actor.response-types.js";

export function toActorResponse(actor: ActorRecord): ActorResponse {
  return {
    id: actor.id,
    name: actor.name,
    type: actor.type,
    playerId: actor.player_id ?? null,
    createdAtMs: actor.created_at_ms,
    lastUpdatedAtMs: actor.last_updated_at_ms,
  };
}
