export type ServerInstanceRow = {
  id: string;
  server_id: string;
  server_type: string;
  state: string;
  runtime_port: number | null;
  version: string | null;
  started_at_ms: string;
  draining_at_ms: string | null;
  stopped_at_ms: string | null;
  lost_at_ms: string | null;
  superseded_at_ms: string | null;
  last_heartbeat_at_ms: string | null;
  heartbeat_interval_ms: string | null;
  last_event_sequence: string;
  is_synthetic_backfill: boolean;
  created_at_ms: string;
  updated_at_ms: string | null;
};

export type SessionIdentity = {
  actorId: string;
  playerId: string;
  mojangId: string;
  proxyServerId: string;
  networkSessionId: string;
};

export type PlayerIdentity = {
  playerId: string;
  actorId: string;
  mojangId: string;
};
