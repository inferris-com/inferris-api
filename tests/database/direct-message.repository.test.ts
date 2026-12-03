import { up as upgradeFriendships } from "@/db/migrations/20261203000000_enforce_friendship_invariants.js";
import { FriendshipService } from "@/module/friendship/friendship.service.js";
import { FriendshipPgRepository } from "@/module/friendship/persistence/friendship.pg-repository.js";
import { FriendshipRedisCache } from "@/module/friendship/persistence/friendship.redis-cache.js";
import { PlayerSocialService } from "@/module/player/visibility/player-social.service.js";
import { visibilityPermissions } from "@/module/player/visibility/player-visibility.service.js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import type { DB } from "@/db/types.js";
import { up as createTables } from "@/db/migrations/20260506000000_create_dev_tables.js";
import { up as upgrade } from "@/db/migrations/20261203010000_add_direct_chat.js";
import { up as upgradeSocial } from "@/db/migrations/20261203203000_add_social_privacy.js";
import { createRedisClient, type RedisClient } from "@/redis/index.js";
import { DirectMessageRepository } from "@/module/chat-message/direct-message.repository.js";
import {
  DirectMessageRedisDelivery,
  directMessageEventChannel,
} from "@/module/chat-message/direct-message.redis-delivery.js";
import {
  DirectMessageService,
  type DirectSession,
} from "@/module/chat-message/direct-message.service.js";
import { ChatMessagePgRepository } from "@/module/chat-message/persistence/chat-message.pg-repository.js";
import { ChatMessageRedisBuffer } from "@/module/chat-message/persistence/chat-message.redis-buffer.js";
import { ChatMessageService } from "@/module/chat-message/chat-message.service.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;
const integration = databaseUrl && redisUrl ? describe : describe.skip;
integration("direct messages across two proxy sessions", () => {
  const schema = `direct_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Kysely<unknown>, migrationDb: Kysely<unknown>, db: Kysely<DB>;
  let redis: RedisClient, subscriber: RedisClient;
  let a: DirectSession,
    b: DirectSession,
    repo: DirectMessageRepository,
    service: DirectMessageService,
    chat: ChatMessageService;
  const received: string[] = [];
  const events: Record<string, unknown>[] = [];
  let notificationError: unknown;
  async function player(username: string): Promise<DirectSession> {
    const actor = await db
      .insertInto("actors")
      .values({ type: "user", name: randomUUID() })
      .returning("id")
      .executeTakeFirstOrThrow();
    const mojangId = randomUUID();
    const p = await db
      .insertInto("players")
      .values({ actor_id: actor.id, mojang_id: mojangId, username })
      .returning("id")
      .executeTakeFirstOrThrow();
    const proxy = await db
      .insertInto("servers")
      .values({ name: username + "-proxy", type: "velocity" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const instance = await db
      .insertInto("server_instances")
      .values({
        server_id: proxy.id,
        boot_id: randomUUID(),
        last_heartbeat_at_ms: String(Date.now()),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const ns = await db
      .insertInto("network_sessions")
      .values({ player_id: p.id, proxy_server_id: proxy.id, proxy_server_instance_id: instance.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    return {
      playerId: p.id,
      actorId: actor.id,
      mojangId,
      proxyServerId: proxy.id,
      networkSessionId: ns.id,
    };
  }
  beforeAll(async () => {
    admin = new Kysely({
      dialect: new PostgresDialect({ pool: new Pool({ connectionString: databaseUrl }) }),
    });
    await admin.schema.createSchema(schema).execute();
    migrationDb = new Kysely({
      dialect: new PostgresDialect({
        pool: new Pool({
          connectionString: databaseUrl,
          options: `-c search_path=${schema},public`,
        }),
      }),
    });
    db = migrationDb.withTables<DB>();
    await createTables(migrationDb);
    await db.insertInto("chat_channels").values({ key: "global" }).execute();
    await upgradeFriendships(migrationDb);
    await upgrade(migrationDb);
    await upgradeSocial(migrationDb);
    a = await player("Alice");
    b = await player("Bob");
    redis = createRedisClient(redisUrl);
    subscriber = createRedisClient(redisUrl);
    await Promise.all([redis.connect(), subscriber.connect()]);
    repo = new DirectMessageRepository(db);
    service = new DirectMessageService(repo, new DirectMessageRedisDelivery(redis));
    chat = new ChatMessageService(
      new ChatMessagePgRepository(db),
      new ChatMessageRedisBuffer(redis),
    );
    await subscriber.subscribe(directMessageEventChannel, (raw) => {
      void (async () => {
        const event = JSON.parse(raw) as {
          messageId: string;
          proxyServerId: string;
          recipientMojangId: string;
        };
        const target = [a, b].find(
          (s) => s.proxyServerId === event.proxyServerId && s.mojangId === event.recipientMojangId,
        );
        if (!target) return;
        events.push(event);
        const wrong = target === a ? b : a;
        await expect(service.claim(wrong, event.messageId)).rejects.toMatchObject({
          code: "DIRECT_DELIVERY_UNAVAILABLE",
        });
        await expect(
          service.claim({ ...target, networkSessionId: randomUUID() }, event.messageId),
        ).rejects.toMatchObject({ code: "DIRECT_DELIVERY_UNAVAILABLE" });
        await expect(service.acknowledge(target, event.messageId)).rejects.toMatchObject({
          code: "DIRECT_DELIVERY_UNAVAILABLE",
        });
        const message = await service.claim(target, event.messageId);
        received.push(message.message);
        await expect(service.claim(target, event.messageId)).rejects.toMatchObject({
          code: "DIRECT_DELIVERY_UNAVAILABLE",
        });
        await service.acknowledge(target, event.messageId);
        await service.acknowledge(target, event.messageId);
      })().catch((error) => {
        notificationError = error;
      });
    });
  });
  afterAll(async () => {
    if (subscriber?.isOpen) await subscriber.quit();
    if (redis?.isOpen) await redis.quit();
    if (migrationDb) await migrationDb.destroy();
    if (admin) {
      await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(admin);
      await admin.destroy();
    }
  });
  test("persists in chat_messages, privately routes across proxies, confirms and replies without duplicate delivery", async () => {
    const input = {
      recipientPlayerId: b.playerId,
      producerMessageId: randomUUID(),
      message: "private hello",
    };
    const result = await service.send(a, input);
    expect(notificationError).toBeUndefined();
    expect(result.delivery).toBe("delivered");
    expect(received).toEqual([input.message]);
    expect(events[0]).not.toHaveProperty("message");
    const duplicate = await service.send(a, input);
    expect(duplicate).toEqual(result);
    expect(received).toHaveLength(1);
    const reply = await service.send(b, { producerMessageId: randomUUID(), message: "reply" });
    expect(reply.recipientPlayerId).toBe(a.playerId);
    expect(reply.delivery).toBe("delivered");
    expect(received).toEqual([input.message, "reply"]);
    const publicRows = await chat.listMessages({ limit: 25, includePending: true });
    expect(publicRows.data).toEqual([]);
    await expect(
      chat.listMessages({ limit: 25, includePending: false, channelKey: "direct" }),
    ).rejects.toMatchObject({ code: "DIRECT_CHAT_PRIVATE" });
    const privateRows = await chat.listDirectMessages({ limit: 25, includePending: true });
    expect(privateRows.data).toHaveLength(2);
    expect(privateRows.data.find((row) => row.id === result.messageId)?.recipientActorId).toBe(
      b.actorId,
    );
    await expect(
      db
        .insertInto("chat_messages")
        .values({
          actor_id: a.actorId,
          channel_key: "direct",
          producer_message_id: randomUUID(),
          origin_server_id: a.proxyServerId,
          message: "invalid",
        })
        .execute(),
    ).rejects.toThrow();
  });
  test("blocked content is recorded without delivering it", async () => {
    const before = received.length;
    const result = await service.send(a, {
      recipientPlayerId: b.playerId,
      producerMessageId: randomUUID(),
      message: "visit unrelated.example.com",
    });
    expect(result.delivery).toBe("blocked");
    const row = await db
      .selectFrom("chat_messages")
      .select(["verdict", "is_flagged", "moderation_reason"])
      .where("id", "=", result.messageId)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ verdict: "deny", is_flagged: true, moderation_reason: "advertisement" });
    expect(received).toHaveLength(before);
  });
  test("without a recipient acknowledgement the result is unconfirmed, not delivered", async () => {
    await subscriber.unsubscribe(directMessageEventChannel);
    const input = {
      recipientPlayerId: b.playerId,
      producerMessageId: randomUUID(),
      message: "unacknowledged message",
    };
    const result = await service.send(a, input);
    expect(result.delivery).toBe("unconfirmed");
    expect(await service.send(a, input)).toEqual(result);
    expect(
      await db
        .selectFrom("chat_messages")
        .select("id")
        .where("id", "=", result.messageId)
        .executeTakeFirst(),
    ).toBeDefined();
  });
  test("preferences, ignores, vanish, mute, and stale routes prevent delivery", async () => {
    const send = () =>
      service.send(a, {
        recipientPlayerId: b.playerId,
        producerMessageId: randomUUID(),
        message: "test",
      });
    await service.setPreferences(b.playerId, "nobody");
    await expect(send()).rejects.toMatchObject({ code: "DIRECT_RECIPIENT_UNAVAILABLE" });
    await service.setPreferences(b.playerId, "friends");
    await expect(send()).rejects.toMatchObject({ code: "DIRECT_RECIPIENT_UNAVAILABLE" });
    const [low, high] = [a.playerId, b.playerId].sort();
    await db
      .insertInto("friendships")
      .values({ player_low_id: low!, player_high_id: high! })
      .execute();
    expect(await repo.mayContact(a.playerId, b.playerId)).toBe(true);
    await service.setIgnore(b.playerId, a.playerId, true);
    await expect(send()).rejects.toMatchObject({ code: "DIRECT_RECIPIENT_UNAVAILABLE" });
    await service.setIgnore(b.playerId, a.playerId, false);
    await db.insertInto("player_vanishes").values({ player_id: b.playerId }).execute();
    await expect(send()).rejects.toMatchObject({ code: "DIRECT_RECIPIENT_UNAVAILABLE" });
    await db.deleteFrom("player_vanishes").where("player_id", "=", b.playerId).execute();
    await db
      .insertInto("punishments")
      .values({
        code: "DMTEST",
        type: "mute",
        subject_actor_id: a.actorId,
        issuer_actor_id: b.actorId,
      })
      .execute();
    await expect(send()).rejects.toMatchObject({ code: "DIRECT_MUTED" });
    await db.deleteFrom("punishments").where("subject_actor_id", "=", a.actorId).execute();
    await db
      .updateTable("server_instances")
      .set({ last_heartbeat_at_ms: "1" })
      .where("server_id", "=", b.proxyServerId)
      .execute();
    await expect(send()).rejects.toMatchObject({ code: "DIRECT_RECIPIENT_UNAVAILABLE" });
  });
  test("projects nicknames, hides actual identities, and gates autocomplete and vanish by viewer", async () => {
    const visible = await player("VisibleUser");
    const hidden = await player("HiddenUser");
    await db
      .insertInto("player_nicknames")
      .values({ player_id: hidden.playerId, nickname: "PublicAlias", cover_rank_key: null })
      .execute();
    const visibility = repo.visibility;
    const regular = await visibility.policy(visible);
    expect(await visibility.resolve(regular, "HiddenUser")).toBeUndefined();
    expect(await visibility.resolveId(regular, hidden.playerId)).toBeUndefined();
    expect((await visibility.resolve(regular, "publicalias"))?.presented).toEqual({
      username: "PublicAlias",
    });
    expect(await visibility.complete(regular, "Public", 10)).toEqual(["PublicAlias"]);
    expect(await visibility.complete(regular, "Hidden", 10)).toEqual([]);
    const subject = (await visibility.subject(hidden.playerId))!;
    expect(visibility.visibleOnline(regular, subject, "actual")).toBe(false);
    const staff = { ...regular, revealNick: true, revealVanish: true };
    expect((await visibility.resolve(staff, "HiddenUser"))?.presented).toEqual({
      username: "PublicAlias",
      playerId: hidden.playerId,
      actualUsername: "HiddenUser",
    });
    expect(visibility.visibleOnline(staff, subject, "actual")).toBe(true);
    await db.insertInto("player_vanishes").values({ player_id: hidden.playerId }).execute();
    expect(await visibility.resolve(regular, "PublicAlias")).toBeUndefined();
    expect(await visibility.complete(regular, "Public", 10)).toEqual([]);
    expect((await visibility.resolve(staff, "PublicAlias"))?.subject.id).toBe(hidden.playerId);
    expect(await visibility.acceptsRequests(hidden.playerId)).toBe(true);
    await visibility.setAcceptsRequests(hidden.playerId, false);
    expect(await visibility.acceptsRequests(hidden.playerId)).toBe(false);
  });

  test("nickname delivery and reply are viewer-specific; staff grants and friend inboxes are enforced", async () => {
    const alice = await player("PrivacyAlice");
    const bob = await player("PrivacyBob");
    const staff = await player("PrivacyStaff");
    await db
      .insertInto("groups")
      .values({ key: "privacy-staff", label: "Privacy staff" })
      .execute();
    await db
      .insertInto("ranks")
      .values({
        key: "privacy-staff",
        label: "Privacy staff",
        group_key: "privacy-staff",
        is_staff: true,
      })
      .execute();
    await db
      .insertInto("player_ranks")
      .values({ player_id: staff.playerId, group_key: "privacy-staff", rank_key: "privacy-staff" })
      .execute();
    const permissions = await db
      .selectFrom("permission_nodes")
      .select("id")
      .where("key", "in", Object.values(visibilityPermissions))
      .execute();
    await db
      .insertInto("permission_policies")
      .values(
        permissions.map((p) => ({
          permission_id: p.id,
          rank_key: "privacy-staff",
          effect: "allow" as const,
        })),
      )
      .execute();
    await db
      .insertInto("player_nicknames")
      .values({ player_id: bob.playerId, nickname: "PrivacyAlias", cover_rank_key: null })
      .execute();
    await expect(
      service.send(alice, {
        recipientName: "PrivacyBob",
        producerMessageId: randomUUID(),
        message: "hidden",
      }),
    ).rejects.toMatchObject({ code: "DIRECT_RECIPIENT_UNAVAILABLE" });
    await expect(
      service.send(alice, {
        recipientPlayerId: bob.playerId,
        producerMessageId: randomUUID(),
        message: "hidden",
      }),
    ).rejects.toMatchObject({ code: "DIRECT_RECIPIENT_UNAVAILABLE" });
    const claims: Awaited<ReturnType<DirectMessageService["claim"]>>[] = [];
    await subscriber.subscribe(directMessageEventChannel, (raw) => {
      void (async () => {
        const event = JSON.parse(raw) as { messageId: string; recipientMojangId: string };
        const target = [alice, bob, staff].find((p) => p.mojangId === event.recipientMojangId);
        if (!target) return;
        claims.push(await service.claim(target, event.messageId));
        await service.acknowledge(target, event.messageId);
      })().catch((error) => {
        notificationError = error;
      });
    });
    const sendName = (sender: DirectSession, recipientName: string) =>
      service.send(sender, { recipientName, producerMessageId: randomUUID(), message: "hello" });
    try {
      const sent = await sendName(alice, "PrivacyAlias");
      expect(sent).toMatchObject({ delivery: "delivered", recipientUsername: "PrivacyAlias" });
      expect(sent.recipientPlayerId).toBeUndefined();
      expect(sent.recipientActualUsername).toBeUndefined();
      const fromAlias = await sendName(bob, "PrivacyAlice");
      expect(fromAlias.delivery).toBe("delivered");
      expect(claims.at(-1)).toMatchObject({ senderUsername: "PrivacyAlias" });
      expect(claims.at(-1)?.senderPlayerId).toBeUndefined();
      expect(claims.at(-1)?.senderActualUsername).toBeUndefined();
      const revealed = await sendName(staff, "PrivacyBob");
      expect(revealed).toMatchObject({
        delivery: "delivered",
        recipientUsername: "PrivacyAlias",
        recipientActualUsername: "PrivacyBob",
        recipientPlayerId: bob.playerId,
      });
      await sendName(bob, "PrivacyStaff");
      expect(claims.at(-1)).toMatchObject({
        senderUsername: "PrivacyAlias",
        senderActualUsername: "PrivacyBob",
      });
      await db
        .updateTable("player_nicknames")
        .set({ nickname: "NewPrivacyAlias" })
        .where("player_id", "=", bob.playerId)
        .execute();
      await expect(
        service.send(alice, { producerMessageId: randomUUID(), message: "old alias reply" }),
      ).rejects.toMatchObject({ code: "DIRECT_RECIPIENT_UNAVAILABLE" });
      await db.insertInto("player_vanishes").values({ player_id: bob.playerId }).execute();
      await expect(sendName(alice, "NewPrivacyAlias")).rejects.toMatchObject({
        code: "DIRECT_RECIPIENT_UNAVAILABLE",
      });
      expect((await sendName(bob, "PrivacyAlice")).delivery).toBe("delivered");
      expect((await sendName(staff, "NewPrivacyAlias")).delivery).toBe("delivered");
      expect(notificationError).toBeUndefined();
    } finally {
      await subscriber.unsubscribe(directMessageEventChannel);
    }
    const friends = new FriendshipService(
      new FriendshipPgRepository(db),
      { publish: async () => {} },
      new FriendshipRedisCache(redis, schema),
    );
    const social = new PlayerSocialService(repo.visibility, friends);
    const page = { limit: 25, offset: 0 };
    await db.deleteFrom("player_vanishes").where("player_id", "=", bob.playerId).execute();
    await expect(social.request(alice, "NewPrivacyAlias")).rejects.toMatchObject({
      code: "FRIEND_REQUEST_NOT_ACCEPTED",
    });
    await expect(social.request(alice, "PrivacyBob")).rejects.toMatchObject({
      code: "SOCIAL_PLAYER_NOT_FOUND",
    });
    await social.setPreferences(bob, false);
    await expect(social.request(alice, "NewPrivacyAlias")).rejects.toMatchObject({
      code: "FRIEND_REQUEST_NOT_ACCEPTED",
    });
    expect((await social.request(staff, "PrivacyBob"))?.status).toBe("outgoing");
    await social.mutate(bob, staff.playerId, "accept");
    expect((await social.list(staff, page)).data[0]).toMatchObject({
      username: "PrivacyBob",
      online: true,
    });
    await db
      .updateTable("player_nicknames")
      .set({
        is_active: false,
        revoked_at_ms: String(Date.now()),
        revoked_by_actor_id: bob.actorId,
      })
      .where("player_id", "=", bob.playerId)
      .execute();
    await expect(social.request(alice, "PrivacyBob")).rejects.toMatchObject({
      code: "FRIEND_REQUEST_NOT_ACCEPTED",
    });
    await social.setPreferences(bob, true);
    expect((await social.request(alice, "PrivacyBob"))?.status).toBe("outgoing");
    await social.mutate(bob, alice.playerId, "accept");
    expect((await social.list(alice, page)).data[0]).toMatchObject({
      username: "PrivacyBob",
      online: true,
    });
    await db
      .insertInto("player_nicknames")
      .values({ player_id: bob.playerId, nickname: "YetAnotherAlias", cover_rank_key: null })
      .execute();
    expect((await social.list(alice, page)).data[0]).toMatchObject({
      username: "PrivacyBob",
      online: false,
    });
    await db.insertInto("player_vanishes").values({ player_id: bob.playerId }).execute();
    expect((await social.list(alice, page)).data[0]).toMatchObject({
      username: "PrivacyBob",
      online: false,
    });
    expect((await social.list(staff, page)).data[0]).toMatchObject({
      username: "PrivacyBob",
      online: true,
    });
  });
});
