// Application inputs are independent of HTTP validation and storage implementations.
export type CreateServerInput = {
  name: string;
  type: "paper" | "velocity" | "unspecified";
  environment: "production" | "beta" | "alpha" | "development";
  port: number | null;
};

export type LockdownInput = {
  scope: "global" | "local";
  requiredRankKey: string;
  reason: string;
  isActive: boolean;
  startsAtMs: string;
  endsAtMs?: string | null | undefined;
};

export type CreatePlayerSessionInput = { mojangId: string; username: string };

export type CreateLockdownInput = LockdownInput & { issuedByActorId: string };

export type ServerHeartbeatMetricsInput = {
  onlinePlayerCount?: number | undefined;
  maxPlayers?: number | undefined;
  tps1m?: number | undefined;
  tps5m?: number | undefined;
  tps15m?: number | undefined;
  msptAvg?: number | undefined;
  msptP95?: number | undefined;
  heapUsedBytes?: number | undefined;
  heapMaxBytes?: number | undefined;
  loadedChunks?: number | undefined;
  loadedWorlds?: number | undefined;
  backendServerCount?: number | undefined;
  extra?: Record<string, unknown> | undefined;
};

export type ServerHeartbeatInput = {
  onlineMojangIds: string[];
  status?: "online" | "offline" | undefined;
  port?: number | null | undefined;
  version?: string | undefined;
  metrics?: ServerHeartbeatMetricsInput | undefined;
};

export type ServerPatch = {
  name?: string | undefined;
  type?: "paper" | "velocity" | "unspecified" | undefined;
  environment?: "production" | "beta" | "alpha" | "development" | undefined;
  port?: number | null | undefined;
  createdAtMs?: string | undefined;
  lastUpdatedAtMs?: string | null | undefined;
};

export type ReplaceServerAccessInput = {
  mode: "open" | "min_rank" | "permission";
  requiredPermissionId: string | null;
  requiredRankKey: string | null;
  note: string | null;
};

export type LockdownPatch = {
  scope?: "global" | "local" | undefined;
  requiredRankKey?: string | undefined;
  reason?: string | undefined;
  isActive?: boolean | undefined;
  startsAtMs?: string | undefined;
  endsAtMs?: string | null | undefined;
};
