import type { CreateResult, DeleteResult } from "@/shared/results.types.js";
import type {
  CreateLockdownInput,
  CreateServerInput,
  LockdownPatch,
  ReplaceServerAccessInput,
  ServerHeartbeatInput,
  ServerPatch,
} from "./server.operations.js";
import type {
  BackendSessionRecord,
  ServerRecord,
  LockdownRecord,
  ServerAccessPolicyRecord,
  PlayerSessionIdentity,
  PlayerSessionRecord,
  ServerWithPresence,
} from "./server.records.js";

export type CreateServerResult = CreateResult<ServerRecord>;
export type CreateLockdownResult = CreateResult<LockdownRecord>;

export interface ServerRepository {
  readonly sessions: ServerSessionRepository;
  listServers(): Promise<ServerWithPresence[]>;
  registerServer(input: CreateServerInput): Promise<ServerRecord>;
  createServer(input: CreateServerInput): Promise<CreateServerResult>;
  createLockdown(serverId: string, input: CreateLockdownInput): Promise<CreateLockdownResult>;
  createAccessPolicy(
    serverId: string,
    input: ReplaceServerAccessInput,
  ): Promise<ServerAccessPolicyRecord>;
  updateServerById(id: string, input: ServerPatch): Promise<ServerWithPresence | null>;
  updateAccessPolicyByServerId(
    serverId: string,
    input: ReplaceServerAccessInput,
  ): Promise<ServerAccessPolicyRecord | null>;
  updateLockdownByServerId(id: string, input: LockdownPatch): Promise<LockdownRecord | null>;
  findServerById(id: string): Promise<ServerWithPresence | null>;
  findServerByName(name: string): Promise<ServerWithPresence | null>;
  findAccessPolicyByServerId(id: string): Promise<ServerAccessPolicyRecord | null>;
  findLockdownByServerId(id: string): Promise<LockdownRecord | null>;
  findActiveGlobalLockdown(): Promise<LockdownRecord | null>;
  findLockdownByLockdownId(id: string): Promise<LockdownRecord | null>;
  deleteServerById(id: string): Promise<DeleteResult>;
  deletePolicyByServerId(serverId: string): Promise<DeleteResult>;
  deleteLockdownByServerId(serverId: string): Promise<DeleteResult>;
}

export interface ServerSessionRepository {
  startNetworkSession(
    serverId: string,
    player: PlayerSessionIdentity,
  ): Promise<PlayerSessionRecord | null>;
  endNetworkSession(
    serverId: string,
    player: PlayerSessionIdentity,
    reason: string,
  ): Promise<PlayerSessionRecord | null>;
  startBackendSession(
    serverId: string,
    player: PlayerSessionIdentity,
  ): Promise<BackendSessionRecord | null>;
  endBackendSession(
    serverId: string,
    player: PlayerSessionIdentity,
    reason: string,
  ): Promise<BackendSessionRecord | null>;
  heartbeat(serverId: string, input: ServerHeartbeatInput): Promise<PlayerSessionRecord[] | null>;
  expireInactiveServers(inactiveBeforeMs: string): Promise<number>;
}
