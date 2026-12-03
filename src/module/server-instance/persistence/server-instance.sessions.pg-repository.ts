import type { Transaction } from "kysely";
import type { DB } from "@/db/types.js";
import { sql } from "kysely";
import type { InstanceIdentity } from "../server-instance.operations.js";
import type { PlayerIdentity, SessionIdentity } from "../server-instance.records.js";

// Callers supply their transaction so event sequencing and session changes stay atomic.
export class ServerInstanceSessionPgRepository {
  async startNetworkSession(
    trx: Transaction<DB>,
    instance: InstanceIdentity,
    player: PlayerIdentity,
    networkSessionId: string,
    occurredAtMs: string,
  ): Promise<{ closedSessions: Pick<SessionIdentity, "playerId">[] }> {
    const closed = await sql<{ player_id: string }>`
      UPDATE network_sessions
      SET
        disconnected_at_ms = ${occurredAtMs}::bigint,
        disconnect_reason = 'replaced',
        updated_at_ms = get_unix_ms ()
      WHERE
        player_id = ${player.playerId}::uuid
        AND disconnected_at_ms IS NULL
      RETURNING
        player_id
    `.execute(trx);

    const rows = await sql<{ id: string }>`
      INSERT INTO
        network_sessions (
          id,
          player_id,
          proxy_server_id,
          proxy_server_instance_id,
          connected_at_ms
        )
      VALUES
        (
          ${networkSessionId}::uuid,
          ${player.playerId}::uuid,
          ${instance.serverId}::uuid,
          ${instance.id}::uuid,
          ${occurredAtMs}::bigint
        )
      RETURNING
        id
    `.execute(trx);

    await sql`
      UPDATE players
      SET
        last_seen_at_ms = ${occurredAtMs}::bigint,
        last_server_id = ${instance.serverId}::uuid
      WHERE
        id = ${player.playerId}::uuid
    `.execute(trx);

    const row = rows.rows[0];

    if (!row) {
      throw new Error("Network session insert did not return a row.");
    }

    return { closedSessions: closed.rows.map((closedRow) => ({ playerId: closedRow.player_id })) };
  }

  async connectBackend(
    trx: Transaction<DB>,
    instance: InstanceIdentity,
    networkSessionId: string,
    backendServerId: string,
    backendServerInstanceId: string | null,
    occurredAtMs: string,
  ): Promise<string | null> {
    const validBackend = await sql<{ ok: number }>`
      SELECT
        1 AS ok
      FROM
        servers backend
        LEFT JOIN server_instances bsi ON bsi.id = ${backendServerInstanceId}::uuid
      WHERE
        backend.id = ${backendServerId}::uuid
        AND backend.type <> 'velocity'
        AND (
          ${backendServerInstanceId}::uuid IS NULL
          OR (
            bsi.server_id = backend.id
            AND bsi.state IN ('active', 'draining')
          )
        )
      LIMIT
        1
    `.execute(trx);

    if (!validBackend.rows[0]) {
      return null;
    }

    await sql`
      UPDATE backend_sessions
      SET
        left_at_ms = ${occurredAtMs}::bigint,
        leave_reason = 'transfer',
        updated_at_ms = get_unix_ms ()
      WHERE
        network_session_id = ${networkSessionId}::uuid
        AND EXISTS (
          SELECT
            1
          FROM
            network_sessions ns
          WHERE
            ns.id = ${networkSessionId}::uuid
            AND ns.proxy_server_instance_id = ${instance.id}::uuid
            AND ns.disconnected_at_ms IS NULL
        )
        AND left_at_ms IS NULL
    `.execute(trx);

    const rows = await sql<{ id: string }>`
      INSERT INTO
        backend_sessions (
          network_session_id,
          player_id,
          backend_server_id,
          backend_server_instance_id,
          joined_at_ms
        )
      SELECT
        ns.id,
        ns.player_id,
        ${backendServerId}::uuid,
        ${backendServerInstanceId}::uuid,
        ${occurredAtMs}::bigint
      FROM
        network_sessions ns
      WHERE
        ns.id = ${networkSessionId}::uuid
        AND ns.proxy_server_instance_id = ${instance.id}::uuid
        AND ns.disconnected_at_ms IS NULL
      RETURNING
        id
    `.execute(trx);

    const row = rows.rows[0];

    if (!row) {
      return null;
    }

    return row.id;
  }

  async endNetworkSession(
    trx: Transaction<DB>,
    instance: InstanceIdentity,
    networkSessionId: string,
    occurredAtMs: string,
  ): Promise<Pick<SessionIdentity, "playerId">[]> {
    const rows = await sql<{ player_id: string }>`
      UPDATE network_sessions
      SET
        disconnected_at_ms = ${occurredAtMs}::bigint,
        disconnect_reason = 'disconnect',
        updated_at_ms = get_unix_ms ()
      WHERE
        id = ${networkSessionId}::uuid
        AND proxy_server_instance_id = ${instance.id}::uuid
        AND disconnected_at_ms IS NULL
      RETURNING
        player_id
    `.execute(trx);

    return rows.rows.map((row) => ({ playerId: row.player_id }));
  }

  async closeNetworkSessionsMissingFromPresence(
    trx: Transaction<DB>,
    proxyServerInstanceId: string,
    onlineMojangIds: string[],
    observedAtMs: string,
  ): Promise<{ count: number; sessions: Pick<SessionIdentity, "playerId">[] }> {
    const result = await sql<{ player_id: string }>`
      WITH
        closed AS (
          UPDATE network_sessions ns
          SET
            disconnected_at_ms = ${observedAtMs}::bigint,
            disconnect_reason = 'presence_absent',
            updated_at_ms = get_unix_ms ()
          FROM
            players p
          WHERE
            p.id = ns.player_id
            AND ns.proxy_server_instance_id = ${proxyServerInstanceId}::uuid
            AND ns.disconnected_at_ms IS NULL
            AND ns.connected_at_ms <= ${observedAtMs}::bigint
            AND NOT (
              p.mojang_id = ANY (${onlineMojangIds}::UUID[])
            )
          RETURNING
            ns.player_id
        )
      SELECT
        player_id
      FROM
        closed
    `.execute(trx);

    return {
      count: result.rows.length,
      sessions: result.rows.map((row) => ({ playerId: row.player_id })),
    };
  }

  async closeBackendSessionsMissingFromPresence(
    trx: Transaction<DB>,
    backendServerInstanceId: string,
    onlineMojangIds: string[],
    observedAtMs: string,
  ): Promise<{ count: number; sessions: Pick<SessionIdentity, "playerId">[] }> {
    const result = await sql<{ player_id: string }>`
      WITH
        closed AS (
          UPDATE backend_sessions bs
          SET
            left_at_ms = ${observedAtMs}::bigint,
            leave_reason = 'presence_absent',
            updated_at_ms = get_unix_ms ()
          FROM
            players p
          WHERE
            p.id = bs.player_id
            AND bs.backend_server_instance_id = ${backendServerInstanceId}::uuid
            AND bs.left_at_ms IS NULL
            AND bs.joined_at_ms <= ${observedAtMs}::bigint
            AND NOT (
              p.mojang_id = ANY (${onlineMojangIds}::UUID[])
            )
          RETURNING
            bs.player_id
        )
      SELECT
        player_id
      FROM
        closed
    `.execute(trx);

    return {
      count: result.rows.length,
      sessions: result.rows.map((row) => ({ playerId: row.player_id })),
    };
  }

  async closeProxyOwnedSessions(
    trx: Transaction<DB>,
    serverInstanceIds: string[],
    occurredAtMs: string,
    reason: string,
  ): Promise<Pick<SessionIdentity, "playerId">[]> {
    if (serverInstanceIds.length === 0) {
      return [];
    }

    const rows = await sql<{ player_id: string }>`
      UPDATE network_sessions
      SET
        disconnected_at_ms = ${occurredAtMs === "get_unix_ms()"
          ? sql`get_unix_ms ()`
          : sql`${occurredAtMs}::bigint`},
        disconnect_reason = ${reason},
        updated_at_ms = get_unix_ms ()
      WHERE
        proxy_server_instance_id IN (${sql.join(serverInstanceIds)})
        AND disconnected_at_ms IS NULL
      RETURNING
        player_id
    `.execute(trx);

    return rows.rows.map((row) => ({ playerId: row.player_id }));
  }

  async closeBackendInstanceSessions(
    trx: Transaction<DB>,
    serverInstanceIds: string[],
    occurredAtMs: string,
    reason: string,
  ): Promise<Pick<SessionIdentity, "playerId">[]> {
    if (serverInstanceIds.length === 0) {
      return [];
    }

    const rows = await sql<{ player_id: string }>`
      UPDATE backend_sessions
      SET
        left_at_ms = ${occurredAtMs === "get_unix_ms()"
          ? sql`get_unix_ms ()`
          : sql`${occurredAtMs}::bigint`},
        leave_reason = ${reason},
        updated_at_ms = get_unix_ms ()
      WHERE
        backend_server_instance_id IN (${sql.join(serverInstanceIds)})
        AND left_at_ms IS NULL
      RETURNING
        player_id
    `.execute(trx);

    return rows.rows.map((row) => ({ playerId: row.player_id }));
  }

  async findObservedSessions(
    trx: Transaction<DB>,
    instance: InstanceIdentity,
    onlineMojangIds: string[],
  ): Promise<SessionIdentity[]> {
    if (onlineMojangIds.length === 0) {
      return [];
    }

    const rows =
      instance.serverType === "velocity"
        ? await sql<SessionIdentity>`
            SELECT
              p.actor_id AS "actorId",
              p.id AS "playerId",
              p.mojang_id AS "mojangId",
              ns.proxy_server_id AS "proxyServerId",
              ns.id AS "networkSessionId"
            FROM
              network_sessions ns
              INNER JOIN players p ON p.id = ns.player_id
            WHERE
              ns.proxy_server_instance_id = ${instance.id}::uuid
              AND ns.disconnected_at_ms IS NULL
              AND p.mojang_id = ANY (${onlineMojangIds}::UUID[])
          `.execute(trx)
        : await sql<SessionIdentity>`
            SELECT
              p.actor_id AS "actorId",
              p.id AS "playerId",
              p.mojang_id AS "mojangId",
              ns.proxy_server_id AS "proxyServerId",
              ns.id AS "networkSessionId"
            FROM
              backend_sessions bs
              INNER JOIN network_sessions ns ON ns.id = bs.network_session_id
              INNER JOIN players p ON p.id = ns.player_id
            WHERE
              bs.backend_server_instance_id = ${instance.id}::uuid
              AND bs.left_at_ms IS NULL
              AND ns.disconnected_at_ms IS NULL
              AND p.mojang_id = ANY (${onlineMojangIds}::UUID[])
          `.execute(trx);

    return rows.rows;
  }
}
