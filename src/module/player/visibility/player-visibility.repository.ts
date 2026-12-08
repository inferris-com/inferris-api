import { sql } from "kysely";
import type { DbExecutor } from "@/db/index.js";
import { config } from "@/config.js";

export type PlayerRoute = {
  playerId: string;
  mojangId: string;
  proxyServerId: string;
  networkSessionId: string;
};
export type VisibilitySubject = {
  id: string;
  actorId: string;
  mojangId: string;
  username: string;
  nickname: string | null;
  vanished: boolean;
  online: boolean;
};

export class PlayerVisibilityRepository {
  constructor(private readonly db: DbExecutor) {}

  private activeRoutes() {
    return this.db
      .selectFrom("network_sessions_current as nc")
      .innerJoin("network_sessions as ns", "ns.id", "nc.network_session_id")
      .innerJoin("server_instances as si", "si.id", "ns.proxy_server_instance_id")
      .whereRef("ns.player_id", "=", "nc.player_id")
      .whereRef("ns.proxy_server_id", "=", "nc.proxy_server_id")
      .whereRef("si.server_id", "=", "nc.proxy_server_id")
      .where("ns.disconnected_at_ms", "is", null)
      .where("si.state", "in", ["active", "draining"])
      .where(
        "si.last_heartbeat_at_ms",
        ">=",
        String(Date.now() - config.minecraft.heartbeatStaleSeconds * 1000),
      )
      .select(["nc.player_id", "nc.proxy_server_id", "nc.network_session_id"]);
  }

  async route(id: string): Promise<PlayerRoute | undefined> {
    return this.db
      .selectFrom(this.activeRoutes().as("route"))
      .innerJoin("players as p", "p.id", "route.player_id")
      .where("p.deleted_at_ms", "is", null)
      .where("p.id", "=", id)
      .select([
        "p.id as playerId",
        "p.mojang_id as mojangId",
        "route.proxy_server_id as proxyServerId",
        "route.network_session_id as networkSessionId",
      ])
      .executeTakeFirst();
  }

  private subjects() {
    return this.db
      .selectFrom("players as p")
      .leftJoin("player_nicknames as n", (join) =>
        join.onRef("n.player_id", "=", "p.id").on("n.is_active", "=", true),
      )
      .leftJoin("player_vanishes as v", "v.player_id", "p.id")
      .leftJoin(this.activeRoutes().as("presence"), "presence.player_id", "p.id")
      .where("p.deleted_at_ms", "is", null)
      .select([
        "p.id",
        "p.actor_id as actorId",
        "p.mojang_id as mojangId",
        "p.username",
        "n.nickname",
        sql<boolean>`v.player_id IS NOT NULL`.as("vanished"),
        sql<boolean>`presence.player_id IS NOT NULL`.as("online"),
      ]);
  }

  async byIds(ids: string[]): Promise<VisibilitySubject[]> {
    if (!ids.length) return [];
    return this.subjects()
      .where("p.id", "in", [...new Set(ids)])
      .execute();
  }

  async byNames(names: string[]): Promise<VisibilitySubject[]> {
    if (!names.length) return [];
    const normalized = [...new Set(names.map((name) => name.toLowerCase()))];
    return this.subjects()
      .where((eb) =>
        eb.or([
          eb(sql<string>`lower(p.username)`, "in", normalized),
          eb(sql<string>`lower(n.nickname)`, "in", normalized),
        ]),
      )
      .execute();
  }

  async onlineMatches(
    prefix: string,
    revealVanish: boolean,
    revealNick: boolean,
    limit: number,
  ): Promise<VisibilitySubject[]> {
    const pattern = prefix.toLowerCase();
    const starts = (expression: string) => sql<boolean>`
      starts_with(
        lower(${sql.ref(expression)}),
        ${pattern}
      )
    `;
    return this.subjects()
      .where("presence.player_id", "is not", null)
      .$if(!revealVanish, (qb) => qb.where("v.player_id", "is", null))
      .where((eb) =>
        eb.or([
          starts("n.nickname"),
          eb.and([
            starts("p.username"),
            revealNick ? sql<boolean>`TRUE` : eb("n.nickname", "is", null),
          ]),
        ]),
      )
      .orderBy(sql`lower(coalesce(n.nickname, p.username))`)
      .orderBy("p.id")
      .limit(limit)
      .execute();
  }

  async acceptsRequests(id: string): Promise<boolean> {
    return (
      (
        await this.db
          .selectFrom("player_friend_preferences")
          .select("accepts_requests")
          .where("player_id", "=", id)
          .executeTakeFirst()
      )?.accepts_requests ?? true
    );
  }

  async setAcceptsRequests(id: string, accepts: boolean): Promise<void> {
    await this.db
      .insertInto("player_friend_preferences")
      .values({ player_id: id, accepts_requests: accepts })
      .onConflict((oc) => oc.column("player_id").doUpdateSet({ accepts_requests: accepts }))
      .execute();
  }
}
