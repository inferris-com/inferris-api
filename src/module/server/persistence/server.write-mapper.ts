import type { Lockdowns, ServerAccessPolicies } from "@/db/types.js";
import type { Updateable } from "kysely";
import type { LockdownPatch, ReplaceServerAccessInput } from "../server.operations.js";

export function toServerAccessPolicyUpdate(
  input: ReplaceServerAccessInput,
): Updateable<ServerAccessPolicies> {
  return {
    mode: input.mode,
    required_permission_id: input.requiredPermissionId,
    required_rank_key: input.requiredRankKey,
    note: input.note,
  };
}

export function toServerLockdownUpdate(input: LockdownPatch): Updateable<Lockdowns> {
  return {
    required_rank_key: input.requiredRankKey,
    scope: input.scope,
    reason: input.reason,
    is_active: input.isActive,
    starts_at_ms: input.startsAtMs,
    ends_at_ms: input.endsAtMs,
  };
}
