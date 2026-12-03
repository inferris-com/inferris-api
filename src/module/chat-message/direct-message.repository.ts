import type { DbExecutor } from "@/db/index.js";
import { config } from "@/config.js";
import type { DirectModeration } from "./direct-message.moderation.js";
import type { MessagePolicy } from "./http/direct-message.schemas.js";

export type DirectPlayer = { id: string; actorId: string; mojangId: string; username: string };
export type DirectRoute = {
  playerId: string;
  mojangId: string;
  proxyServerId: string;
  networkSessionId: string;
};

export class DirectMessageRepository {
  constructor(private readonly db: DbExecutor) {}

  async player(id: string): Promise<DirectPlayer | undefined> {
    return this.db
      .selectFrom("players")
      .select(["id", "actor_id as actorId", "mojang_id as mojangId", "username"])
      .where("id", "=", id)
      .where("deleted_at_ms", "is", null)
      .executeTakeFirst();
  }

  async route(id: string): Promise<DirectRoute | undefined> {
    return this.db
      .selectFrom("network_sessions_current as nc")
      .innerJoin("network_sessions as ns", "ns.id", "nc.network_session_id")
      .innerJoin("server_instances as si", "si.id", "ns.proxy_server_instance_id")
      .innerJoin("players as p", "p.id", "nc.player_id")
      .select([
        "nc.player_id as playerId",
        "p.mojang_id as mojangId",
        "nc.proxy_server_id as proxyServerId",
        "nc.network_session_id as networkSessionId",
      ])
      .where("nc.player_id", "=", id)
      .whereRef("ns.player_id", "=", "nc.player_id")
      .whereRef("ns.proxy_server_id", "=", "nc.proxy_server_id")
      .whereRef("si.server_id", "=", "nc.proxy_server_id")
      .where("p.deleted_at_ms", "is", null)
      .where("ns.disconnected_at_ms", "is", null)
      .where("si.state", "in", ["active", "draining"])
      .where(
        "si.last_heartbeat_at_ms",
        ">=",
        String(Date.now() - config.minecraft.heartbeatStaleSeconds * 1000),
      )
      .executeTakeFirst();
  }

  async muted(actorId: string): Promise<boolean> {
    return Boolean(
      await this.db
        .selectFrom("punishments")
        .select("id")
        .where("subject_actor_id", "=", actorId)
        .where("type", "in", ["mute", "ban"])
        .where("is_active", "=", true)
        .where((eb) =>
          eb.or([eb("ends_at_ms", "is", null), eb("ends_at_ms", ">", String(Date.now()))]),
        )
        .executeTakeFirst(),
    );
  }

  async mayContact(sender: string, recipient: string): Promise<boolean> {
    const [ignore, vanish, policy] = await Promise.all([
      this.db
        .selectFrom("player_message_ignores")
        .select("player_id")
        .where((eb) =>
          eb.or([
            eb.and([eb("player_id", "=", sender), eb("ignored_player_id", "=", recipient)]),
            eb.and([eb("player_id", "=", recipient), eb("ignored_player_id", "=", sender)]),
          ]),
        )
        .executeTakeFirst(),
      this.db
        .selectFrom("player_vanishes")
        .select("player_id")
        .where("player_id", "=", recipient)
        .executeTakeFirst(),
      this.policy(recipient),
    ]);
    if (ignore || vanish || policy === "nobody") return false;
    if (policy === "everyone") return true;
    return Boolean(
      await this.db
        .selectFrom("friendships")
        .select("player_low_id")
        .where("player_low_id", "=", [sender, recipient].sort()[0]!)
        .where("player_high_id", "=", [sender, recipient].sort()[1]!)
        .executeTakeFirst(),
    );
  }

  async policy(playerId: string): Promise<MessagePolicy> {
    const row = await this.db
      .selectFrom("player_message_preferences")
      .select("policy")
      .where("player_id", "=", playerId)
      .executeTakeFirst();
    const value = row?.policy;
    return value === "friends" || value === "nobody" ? value : "everyone";
  }

  async setPolicy(playerId: string, policy: MessagePolicy): Promise<void> {
    await this.db
      .insertInto("player_message_preferences")
      .values({ player_id: playerId, policy })
      .onConflict((oc) =>
        oc.column("player_id").doUpdateSet({ policy, updated_at_ms: String(Date.now()) }),
      )
      .execute();
  }

  async ignores(playerId: string, limit: number, offset: number) {
    return this.db
      .selectFrom("player_message_ignores as i")
      .innerJoin("players as p", "p.id", "i.ignored_player_id")
      .select(["p.id as playerId", "p.username"])
      .where("i.player_id", "=", playerId)
      .where("p.deleted_at_ms", "is", null)
      .orderBy("p.username")
      .orderBy("p.id")
      .limit(limit)
      .offset(offset)
      .execute();
  }

  async ignore(playerId: string, otherId: string, enabled: boolean): Promise<void> {
    if (enabled)
      await this.db
        .insertInto("player_message_ignores")
        .values({ player_id: playerId, ignored_player_id: otherId })
        .onConflict((oc) => oc.columns(["player_id", "ignored_player_id"]).doNothing())
        .execute();
    else
      await this.db
        .deleteFrom("player_message_ignores")
        .where("player_id", "=", playerId)
        .where("ignored_player_id", "=", otherId)
        .execute();
  }

  async persist(input: {
    actorId: string;
    recipientActorId: string;
    originServerId: string;
    producerMessageId: string;
    message: string;
    moderation: DirectModeration;
  }) {
    const row = await this.db
      .insertInto("chat_messages")
      .values({
        actor_id: input.actorId,
        recipient_actor_id: input.recipientActorId,
        origin_server_id: input.originServerId,
        producer_message_id: `direct:${input.producerMessageId}`,
        channel_key: "direct",
        message: input.message,
        verdict: input.moderation.verdict,
        moderation_reason: input.moderation.reason,
        is_flagged: input.moderation.flagged,
        moderation_metadata: JSON.stringify({ source: "direct-message-api" }),
      })
      .onConflict((oc) => oc.columns(["origin_server_id", "producer_message_id"]).doNothing())
      .returning(["id", "verdict"])
      .executeTakeFirst();
    if (row) return { ...row, created: true };
    const duplicate = await this.db
      .selectFrom("chat_messages")
      .select(["id", "verdict"])
      .where("origin_server_id", "=", input.originServerId)
      .where("producer_message_id", "=", `direct:${input.producerMessageId}`)
      .where("channel_key", "=", "direct")
      .where("actor_id", "=", input.actorId)
      .where("recipient_actor_id", "=", input.recipientActorId)
      .where("message", "=", input.message)
      .executeTakeFirst();
    return duplicate ? { ...duplicate, created: false } : null;
  }

  async message(id: string) {
    return this.db
      .selectFrom("chat_messages as m")
      .innerJoin("players as p", "p.actor_id", "m.actor_id")
      .select([
        "m.id",
        "m.message",
        "m.recipient_actor_id as recipientActorId",
        "p.id as senderPlayerId",
        "p.actor_id as senderActorId",
        "p.username as senderUsername",
      ])
      .where("m.id", "=", id)
      .where("m.channel_key", "=", "direct")
      .where("m.verdict", "!=", "deny")
      .where("p.deleted_at_ms", "is", null)
      .executeTakeFirst();
  }
}
