import { int8ToStringOrDefault, int8ToStringOrNull } from "@/shared/db/int8.js";
import type {
  ServerWithPresence,
  ServerAccessPolicyRecord,
  LockdownRecord,
} from "./server.records.js";
import type { AccessResponse, LockdownResponse, ServerResponse } from "./server.response-types.js";

export function toServerResponse(servers: ServerWithPresence): ServerResponse {
  return {
    id: servers.id,
    name: servers.name,
    type: servers.type,
    environment: servers.environment,
    status: servers.status ?? "offline",
    port: servers.port,

    createdAtMs: int8ToStringOrDefault(servers.created_at_ms, "0"),
    lastUpdatedAtMs: int8ToStringOrNull(servers.last_updated_at_ms),
  };
}

export function toAccessResponse(access: ServerAccessPolicyRecord): AccessResponse {
  return {
    id: access.server_id,
    mode: access.mode,
    note: access.note,
    requiredPermissionId: access.required_permission_id ? access.required_permission_id : null,
    requiredRankKey: access.required_rank_key ? access.required_rank_key : null,
    createdAtMs: access.created_at_ms,
    updatedAtMs: access.updated_at_ms ? access.updated_at_ms : null,
  };
}

export function toLockdownResponse(lockdown: LockdownRecord): LockdownResponse {
  return {
    id: lockdown.id,
    scope: lockdown.scope,
    serverId: lockdown.server_id ? lockdown.server_id : null,
    requiredRankKey: lockdown.required_rank_key,
    reason: lockdown.reason,
    issuedByActorId: lockdown.issued_by_actor_id,
    isActive: lockdown.is_active,
    startedAtMs: lockdown.starts_at_ms,
    endsAtMs: lockdown.ends_at_ms ? lockdown.ends_at_ms : null,
  };
}
