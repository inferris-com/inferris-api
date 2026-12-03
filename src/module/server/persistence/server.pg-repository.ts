import { isPgErrorCode, PgErrorCode } from "@/shared/db/pg-error.utils.js";
import { type Kysely, type Selectable, sql } from "kysely";
import { ServerAlreadyExistsError, ServerLockdownAlreadyExistsError } from "../server.errors.js";
import type { ServerPresenceStatus, ServerWithPresence } from "../server.records.js";
import type {
  CreateLockdownResult,
  CreateServerResult,
  ServerRepository,
} from "../server.repository.js";
import { ServerSessionPgRepository } from "./server.sessions.pg-repository.js";

import type {
  DB,
  Lockdowns,
  ServerAccessPolicies,
  ServerEnv,
  Servers,
  ServerType,
} from "@/db/types.js";
import { ConflictError, ValidationError } from "@/error/app-error.js";
import type { DeleteResult } from "@/shared/results.types.js";
import type {
  CreateLockdownInput,
  CreateServerInput,
  LockdownPatch,
  ReplaceServerAccessInput,
  ServerPatch,
} from "../server.operations.js";
import { toServerAccessPolicyUpdate, toServerLockdownUpdate } from "./server.write-mapper.js";

export class ServerPgRepository implements ServerRepository {
  readonly sessions: ServerSessionPgRepository;

  constructor(private readonly db: Kysely<DB>) {
    this.sessions = new ServerSessionPgRepository(db);
  }

  async listServers(): Promise<ServerWithPresence[]> {
    const rows = await sql<Selectable<Servers> & { status: ServerPresenceStatus }>`
      SELECT
        s.*,
        CASE
          WHEN count(si.id) FILTER (
            WHERE
              si.state IN ('active', 'draining')
          ) > 0 THEN 'online'
          ELSE 'offline'
        END AS status
      FROM
        servers s
        LEFT JOIN server_instances si ON si.server_id = s.id
      GROUP BY
        s.id
      ORDER BY
        s.environment ASC,
        s.type ASC,
        s.name ASC
    `.execute(this.db);

    return rows.rows;
  }

  async registerServer(input: CreateServerInput): Promise<Selectable<Servers>> {
    return await this.db.transaction().execute(async (trx) => {
      const now = Date.now().toString();
      const server = await trx
        .insertInto("servers")
        .values({
          name: input.name,
          type: input.type,
          environment: input.environment,
          port: input.port,
        })
        .onConflict((oc) =>
          oc.column("name").doUpdateSet({
            type: input.type,
            environment: input.environment,
            port: input.port,
            last_updated_at_ms: now,
          }),
        )
        .returningAll()
        .executeTakeFirstOrThrow();

      await trx
        .insertInto("server_access_policies")
        .values({
          server_id: server.id,
          mode: "open",
          required_permission_id: null,
          required_rank_key: null,
          note: "Default open access policy created during server registration.",
        })
        .onConflict((oc) => oc.column("server_id").doNothing())
        .execute();

      return server;
    });
  }

  async createServer(input: CreateServerInput): Promise<CreateServerResult> {
    return await this.db.transaction().execute(async (trx) => {
      const server = await trx
        .insertInto("servers")
        .values({
          name: input.name,
          type: input.type,
          environment: input.environment,
          port: input.port,
        })
        .onConflict((oc) => oc.column("name").doNothing())
        .returningAll()
        .executeTakeFirst();

      if (!server) return { status: "conflict" };

      await trx
        .insertInto("server_access_policies")
        .values({ server_id: server.id, mode: "open" })
        .execute();

      return { status: "created", data: server };
    });
  }

  async createLockdown(
    serverId: string,
    {
      scope,
      reason,
      issuedByActorId,
      requiredRankKey,
      isActive,
      startsAtMs,
      endsAtMs,
    }: CreateLockdownInput,
  ): Promise<CreateLockdownResult> {
    try {
      return await this.db.transaction().execute(async (trx) => {
        const lockdown = await trx
          .insertInto("lockdowns")
          .values({
            server_id: scope === "global" ? null : serverId,
            scope: scope,
            reason: reason,
            issued_by_actor_id: issuedByActorId,
            required_rank_key: requiredRankKey,
            is_active: isActive,
            starts_at_ms: startsAtMs,
            ends_at_ms: endsAtMs,
          })
          .returningAll()
          .executeTakeFirst();

        if (!lockdown) return { status: "conflict" };

        return { status: "created", data: lockdown };
      });
    } catch (error: unknown) {
      if (isPgErrorCode(error, PgErrorCode.UniqueViolation)) {
        throw new ServerLockdownAlreadyExistsError(serverId);
      }
      return rethrowServerInputError(error);
    }
  }

  async createAccessPolicy(
    serverId: string,
    input: ReplaceServerAccessInput,
  ): Promise<Selectable<ServerAccessPolicies>> {
    return await this.db.transaction().execute(async (trx) => {
      const policy = await trx
        .insertInto("server_access_policies")
        .values({
          server_id: serverId,
          mode: input.mode,
          required_permission_id: input.requiredPermissionId,
          required_rank_key: input.requiredRankKey,
          note: input.note,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return policy;
    });
  }

  async updateServerById(id: string, input: ServerPatch): Promise<ServerWithPresence | null> {
    try {
      return await this.db.transaction().execute(async (trx) => {
        const server = await this.findServerById(id);

        if (!server) return null;

        const serverUpdate: {
          name?: string;
          type?: ServerType;
          environment?: ServerEnv;
          port?: number | null;
          created_at_ms?: string;
          last_updated_at_ms?: string | null;
        } = {};

        if (input.name !== undefined) {
          serverUpdate.name = input.name;
        }
        if (input.type !== undefined) {
          serverUpdate.type = input.type;
        }
        if (input.environment !== undefined) {
          serverUpdate.environment = input.environment;
        }
        if (input.port !== undefined) {
          serverUpdate.port = input.port;
        }
        if (input.createdAtMs !== undefined) {
          serverUpdate.created_at_ms = input.createdAtMs;
        }
        if (input.lastUpdatedAtMs !== undefined) {
          serverUpdate.last_updated_at_ms = input.lastUpdatedAtMs;
        }

        if (Object.keys(serverUpdate).length === 0) {
          return null;
        }

        const updatedServer = await trx
          .updateTable("servers")
          .set(serverUpdate)
          .where("id", "=", id)
          .returningAll()
          .executeTakeFirst();

        return updatedServer ? { ...updatedServer, status: server.status ?? "offline" } : null;
      });
    } catch (error: unknown) {
      if (isPgErrorCode(error, PgErrorCode.UniqueViolation)) {
        throw new ServerAlreadyExistsError(input.name ?? id);
      }
      throw error;
    }
  }

  async updateAccessPolicyByServerId(
    serverId: string,
    input: ReplaceServerAccessInput,
  ): Promise<Selectable<ServerAccessPolicies> | null> {
    try {
      const mappedInput = toServerAccessPolicyUpdate(input);

      return await this.db.transaction().execute(async (trx) => {
        const serverExists = await trx
          .selectFrom("servers")
          .selectAll()
          .where("id", "=", serverId)
          .forUpdate()
          .executeTakeFirst();

        if (!serverExists) {
          return null;
        }

        return await trx
          .insertInto("server_access_policies")
          .values({
            server_id: serverId,
            mode: input.mode,
            required_permission_id: input.requiredPermissionId,
            required_rank_key: input.requiredRankKey,
            note: input.note,
          })
          .onConflict((oc) =>
            oc
              .column("server_id")
              .doUpdateSet({ ...mappedInput, updated_at_ms: sql`get_unix_ms ()` }),
          )
          .returningAll()
          .executeTakeFirstOrThrow();
      });
    } catch (error: unknown) {
      return rethrowServerInputError(error);
    }
  }

  async updateLockdownByServerId(
    id: string,
    input: LockdownPatch,
  ): Promise<Selectable<Lockdowns> | null> {
    try {
      return await this.db.transaction().execute(async (trx) => {
        const serverExists = await trx
          .selectFrom("servers")
          .selectAll()
          .where("id", "=", id)
          .executeTakeFirst();

        const lockdownExists = await trx
          .selectFrom("lockdowns")
          .selectAll()
          .where("server_id", "=", id)
          .where("scope", "=", "local")
          .orderBy("is_active", "desc")
          .orderBy("starts_at_ms", "desc")
          .orderBy("id", "desc")
          .limit(1)
          .forUpdate()
          .executeTakeFirst();

        if (!serverExists) {
          return null;
        }
        if (!lockdownExists) {
          return null;
        }

        const startsAtMs = input.startsAtMs ?? lockdownExists.starts_at_ms;
        const endsAtMs = input.endsAtMs === undefined ? lockdownExists.ends_at_ms : input.endsAtMs;
        if (endsAtMs !== null && BigInt(endsAtMs) < BigInt(startsAtMs)) {
          throw new ValidationError({
            code: "VALIDATION_ERROR",
            message: "Lockdown end must be at or after its start.",
          });
        }

        const lockdown = await trx
          .updateTable("lockdowns")
          .set({
            ...toServerLockdownUpdate(input),
            ...(input.scope === "global" ? { server_id: null } : {}),
            updated_at_ms: sql`get_unix_ms ()`,
          })
          .where("id", "=", lockdownExists.id)
          .returningAll()
          .executeTakeFirstOrThrow();

        return lockdown;
      });
    } catch (error: unknown) {
      if (isPgErrorCode(error, PgErrorCode.UniqueViolation)) {
        throw new ServerLockdownAlreadyExistsError(id);
      }
      return rethrowServerInputError(error);
    }
  }

  async findServerById(id: string): Promise<ServerWithPresence | null> {
    const rows = await sql<Selectable<Servers> & { status: ServerPresenceStatus }>`
      SELECT
        s.*,
        CASE
          WHEN count(si.id) FILTER (
            WHERE
              si.state IN ('active', 'draining')
          ) > 0 THEN 'online'
          ELSE 'offline'
        END AS status
      FROM
        servers s
        LEFT JOIN server_instances si ON si.server_id = s.id
      WHERE
        s.id = ${id}::uuid
      GROUP BY
        s.id
    `.execute(this.db);

    return rows.rows[0] ?? null;
  }

  async findServerByName(name: string): Promise<ServerWithPresence | null> {
    const rows = await sql<Selectable<Servers> & { status: ServerPresenceStatus }>`
      SELECT
        s.*,
        CASE
          WHEN count(si.id) FILTER (
            WHERE
              si.state IN ('active', 'draining')
          ) > 0 THEN 'online'
          ELSE 'offline'
        END AS status
      FROM
        servers s
        LEFT JOIN server_instances si ON si.server_id = s.id
      WHERE
        s.name = ${name}
      GROUP BY
        s.id
    `.execute(this.db);

    return rows.rows[0] ?? null;
  }

  async findAccessPolicyByServerId(id: string) {
    return this.db.transaction().execute(async (trx) => {
      const server = await trx
        .selectFrom("server_access_policies")
        .selectAll()
        .where("server_id", "=", id)
        .executeTakeFirst();

      if (!server) {
        return null;
      }

      return server;
    });
  }

  async findLockdownByServerId(id: string) {
    return this.db.transaction().execute(async (trx) => {
      const server = await trx
        .selectFrom("lockdowns")
        .selectAll()
        .where("server_id", "=", id)
        .where("scope", "=", "local")
        .where("is_active", "=", true)
        .where("starts_at_ms", "<=", Date.now().toString())
        .where((eb) =>
          eb.or([eb("ends_at_ms", "is", null), eb("ends_at_ms", ">", Date.now().toString())]),
        )
        .orderBy("starts_at_ms", "desc")
        .executeTakeFirst();

      if (!server) {
        return null;
      }

      return server;
    });
  }

  async findActiveGlobalLockdown() {
    return this.db.transaction().execute(async (trx) => {
      const server = await trx
        .selectFrom("lockdowns")
        .selectAll()
        .where("scope", "=", "global")
        .where("is_active", "=", true)
        .where("starts_at_ms", "<=", Date.now().toString())
        .where((eb) =>
          eb.or([eb("ends_at_ms", "is", null), eb("ends_at_ms", ">", Date.now().toString())]),
        )
        .orderBy("starts_at_ms", "desc")
        .executeTakeFirst();

      if (!server) {
        return null;
      }

      return server;
    });
  }

  async findLockdownByLockdownId(id: string) {
    return this.db.transaction().execute(async (trx) => {
      const server = await trx
        .selectFrom("lockdowns")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();

      if (!server) {
        return null;
      }

      return server;
    });
  }

  async deleteServerById(id: string): Promise<DeleteResult> {
    try {
      const result = await this.db.deleteFrom("servers").where("id", "=", id).executeTakeFirst();
      return { status: result.numDeletedRows > 0n ? "deleted" : "not_found" };
    } catch (error: unknown) {
      if (
        isPgErrorCode(error, PgErrorCode.ForeignKeyViolation) ||
        isPgErrorCode(error, PgErrorCode.RestrictViolation)
      ) {
        throw new ConflictError({
          code: "SERVER_IN_USE",
          message: "Server is referenced by other records.",
        });
      }
      throw error;
    }
  }

  async deletePolicyByServerId(serverId: string): Promise<DeleteResult> {
    const result = await this.db
      .deleteFrom("server_access_policies")
      .where("server_id", "=", serverId)
      .executeTakeFirst();

    return { status: result.numDeletedRows > 0n ? "deleted" : "not_found" };
  }

  async deleteLockdownByServerId(serverId: string): Promise<DeleteResult> {
    const result = await this.db
      .deleteFrom("lockdowns")
      .where("server_id", "=", serverId)
      .executeTakeFirst();

    return { status: result.numDeletedRows > 0n ? "deleted" : "not_found" };
  }
}

function rethrowServerInputError(error: unknown): never {
  if (isPgErrorCode(error, PgErrorCode.ForeignKeyViolation)) {
    throw new ValidationError({
      code: "VALIDATION_ERROR",
      message: "Referenced server, rank, permission, or actor does not exist.",
    });
  }
  if (isPgErrorCode(error, PgErrorCode.CheckViolation)) {
    throw new ValidationError({
      code: "VALIDATION_ERROR",
      message: "Invalid access policy or lockdown requirements.",
    });
  }
  throw error;
}
