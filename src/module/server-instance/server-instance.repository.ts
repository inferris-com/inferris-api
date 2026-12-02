import type {
  InstanceIdentity,
  RegisterInstanceAuth,
  RegisterServerInstanceInput,
  ServerInstanceEventInput,
  ServerInstanceHeartbeatInput,
  ServerInstanceMetricsInput,
  ServerInstancePresenceInput,
} from "./server-instance.operations.js";
import type {
  PlayerIdentity,
  ServerInstanceRow,
  SessionIdentity,
} from "./server-instance.records.js";

export type RegisterInstanceResult =
  | { status: "not_found" }
  | { status: "forbidden" }
  | { status: "created" | "idempotent"; instance: ServerInstanceRow };

export type HeartbeatResult =
  | {
      status?: "active";
      serverInstanceId: string;
      state: string;
      lastHeartbeatAtMs: string;
    }
  | { status: "inactive" };

export type MetricsResult =
  | {
      status?: "active";
      serverInstanceId: string;
      observationId: string;
      observedAtMs: string;
    }
  | { status: "inactive" };

export type PresenceResult =
  | {
      status: "inactive";
    }
  | {
      status: "active" | "stale";
      serverInstanceId: string;
      observedAtMs: string;
      observedPlayerCount: number;
      closedNetworkSessionCount: number;
      closedBackendSessionCount: number;
      observedSessions: SessionIdentity[];
      closedSessions: Pick<SessionIdentity, "playerId">[];
    };

export type EventResult =
  | {
      status: "processed" | "idempotent";
      serverInstanceId: string;
      eventId: string;
      sequence: string;
      type: string;
      startedSession?: SessionIdentity;
      closedSessions: Pick<SessionIdentity, "playerId">[];
    }
  | { status: "sequence_gap"; expectedSequence: string }
  | { status: "conflict" }
  | { status: "forbidden" }
  | { status: "inactive" }
  | { status: "invalid"; message: string };

export interface ServerInstanceRepository {
  registerInstance(
    input: RegisterServerInstanceInput,
    tokenHash: string,
    auth: RegisterInstanceAuth,
  ): Promise<RegisterInstanceResult>;
  getInstance(instanceId: string): Promise<ServerInstanceRow | null>;
  heartbeat(
    instance: InstanceIdentity,
    input: ServerInstanceHeartbeatInput,
  ): Promise<HeartbeatResult>;
  recordMetrics(
    instance: InstanceIdentity,
    input: ServerInstanceMetricsInput,
  ): Promise<MetricsResult>;
  reconcilePresence(
    instance: InstanceIdentity,
    input: ServerInstancePresenceInput,
  ): Promise<PresenceResult>;
  processEvent(
    instance: InstanceIdentity,
    input: ServerInstanceEventInput,
    resolvePlayer: (payload: Record<string, unknown>) => Promise<PlayerIdentity | null>,
  ): Promise<EventResult>;
}
