import type { Lockdowns, ServerAccessPolicies, Servers } from "@/db/types.js";
import type { Selectable } from "kysely";

export type ServerWithPresence = Selectable<Servers> & {
  status?: "online" | "offline";
};

export type ServerRecord = Selectable<Servers>;
export type LockdownRecord = Selectable<Lockdowns>;
export type ServerAccessPolicyRecord = Selectable<ServerAccessPolicies>;

export type ServerPresenceStatus = "online" | "offline";

export type PlayerSessionIdentity = {
  playerId: string;
  actorId: string;
  mojangId: string;
};

export type PlayerSessionRecord = PlayerSessionIdentity & {
  proxyServerId: string;
  networkSessionId: string;
};

export type BackendSessionRecord = PlayerSessionIdentity & {
  networkSessionId: string;
  serverId: string;
  backendSessionId: string;
};
