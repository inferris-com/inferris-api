// Application inputs are independent of HTTP validation and storage implementations.
export type RegisterServerInstanceInput = {
  serverId: string;
  bootId: string;
  runtimePort?: number | null | undefined;
  version?: string | undefined;
  heartbeatIntervalMs?: number | undefined;
};

export type ServerInstanceHeartbeatInput = {
  observedAtMs?: string | undefined;
  heartbeatIntervalMs?: number | undefined;
  runtimePort?: number | null | undefined;
  version?: string | undefined;
};

export type ServerInstanceMetricsInput = {
  observedAtMs?: string | undefined;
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

export type ServerInstancePresenceInput = {
  snapshotSequence: number;
  observedAtMs?: string | undefined;
  onlineMojangIds?: string[] | undefined;
};

export type ServerInstanceEventInput =
  | {
      eventId: string;
      sequence: number;
      occurredAtMs: string;
      type: "NETWORK_SESSION_STARTED";
      payload: {
        mojangId: string;
        username: string;
        networkSessionId: string;
        playerId?: string | undefined;
        actorId?: string | undefined;
      };
    }
  | {
      eventId: string;
      sequence: number;
      occurredAtMs: string;
      type: "BACKEND_CONNECTED";
      payload: {
        networkSessionId: string;
        backendServerId: string;
        backendServerInstanceId?: string | null | undefined;
      };
    }
  | {
      eventId: string;
      sequence: number;
      occurredAtMs: string;
      type: "NETWORK_SESSION_ENDED";
      payload: { networkSessionId: string };
    }
  | {
      eventId: string;
      sequence: number;
      occurredAtMs: string;
      type: "SERVER_SHUTTING_DOWN";
      payload: Record<string, never>;
    }
  | {
      eventId: string;
      sequence: number;
      occurredAtMs: string;
      type: "SERVER_STOPPED";
      payload: Record<string, never>;
    };

export type RegisterInstanceAuth = {
  apiKeyId: string | null;
  bypassServerBinding: boolean;
};

export type InstanceIdentity = {
  id: string;
  serverId: string;
  serverType: string;
};

export type AuthenticatedServerInstance = InstanceIdentity & { state: string };
