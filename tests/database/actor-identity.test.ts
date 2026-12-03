import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, jest, test } from "@jest/globals";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";

import type { DB } from "@/db/types.js";
import { up as createTables } from "@/db/migrations/20260506000000_create_dev_tables.js";
import { up as allowDisplayLabels } from "@/db/migrations/20260906000000_actor_display_labels.js";
import { up as enforceUniqueArgusActor } from "@/db/migrations/20260929000000_unique_argus_actor.js";
import { ActorPgRepository } from "@/module/actor/persistence/actor.pg-repository.js";
import { loadActorSummaries } from "@/module/actor/persistence/actor-summary.js";
import { ReportPgRepository } from "@/module/report/report.pg-repository.js";
import { PlayerPgRepository } from "@/module/player/persistence/player.pg-repository.js";
import type { PlayerEventPublisher } from "@/module/player/player.publisher.js";
import { PlayerService } from "@/module/player/player.service.js";
import { WatchlistPgRepository } from "@/module/watchlist/watchlist.pg-repository.js";
import { PunishmentPgRepository } from "@/module/punishment/persistence/punishment.pg-repository.js";
import type { PunishmentEventPublisher } from "@/module/punishment/punishment.publisher.js";
import { PunishmentService } from "@/module/punishment/punishment.service.js";

// Explicit opt-in. All fixtures live in a disposable schema; no existing actors,
// accounts, credentials, or gameplay records are read or changed.
const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseTests = databaseUrl ? describe : describe.skip;

databaseTests("actor and player identity (PostgreSQL)", () => {
  const schema = `actor_identity_${randomUUID().replaceAll("-", "")}`;
  let admin: Kysely<DB>;
  let db: Kysely<DB>;
  let players: PlayerPgRepository;
  let service: PlayerService;
  const publishPlayerEvent = jest
    .fn<PlayerEventPublisher["publish"]>()
    .mockResolvedValue(undefined);
  let actors: ActorPgRepository;
  let punishments: PunishmentService;
  let serverId: string;
  let issuerActorId: string;
  const queries: string[] = [];

  beforeAll(async () => {
    admin = new Kysely<DB>({
      dialect: new PostgresDialect({ pool: new Pool({ connectionString: databaseUrl }) }),
    });
    await admin.schema.createSchema(schema).execute();
    const migrationDb = new Kysely<unknown>({
      log: (event) => {
        if (event.level === "query") queries.push(event.query.sql);
      },
      dialect: new PostgresDialect({
        pool: new Pool({
          connectionString: databaseUrl,
          options: `-c search_path=${schema},public`,
        }),
      }),
    });
    db = migrationDb.withTables<{ [Table in keyof DB]: DB[Table] }>();
    await createTables(migrationDb);
    await allowDisplayLabels(migrationDb);
    await enforceUniqueArgusActor(migrationDb);
    await db
      .insertInto("player_flag_definitions")
      .values(
        ["STAFF", "VANISHED", "NICKED", "MUTED", "BANNED", "WATCHLISTED"].map(
          (flag_key, bit_position) => ({
            flag_key,
            bit_position,
            label: flag_key,
            source: "derived" as const,
          }),
        ),
      )
      .execute();
    await db
      .insertInto("player_flag_definitions")
      .values([
        { flag_key: "ARGUS_ACCESS", bit_position: 20, label: "ARGUS_ACCESS", source: "derived" },
        { flag_key: "TEST_HIGH", bit_position: 62, label: "TEST_HIGH", source: "assigned" },
      ])
      .execute();
    await db.insertInto("chat_channels").values({ key: "global" }).execute();
    await db.insertInto("groups").values({ key: "test", label: "Test" }).execute();
    await db
      .insertInto("ranks")
      .values({ key: "test", label: "Test", group_key: "test" })
      .execute();
    await db.insertInto("badges").values({ id: 1, key: "test", label: "Test" }).execute();
    serverId = (
      await db
        .insertInto("servers")
        .values({ name: "Test proxy" })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    issuerActorId = (
      await db
        .insertInto("actors")
        .values({ name: "Automation", type: "system" })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    players = new PlayerPgRepository(db);
    service = new PlayerService(players, { publish: publishPlayerEvent });
    actors = new ActorPgRepository(db);
    punishments = new PunishmentService(new PunishmentPgRepository(db), {
      publish: jest.fn<PunishmentEventPublisher["publish"]>().mockResolvedValue(undefined),
    });
  }, 30_000);

  afterAll(async () => {
    if (db) await db.destroy();
    if (admin) {
      await admin.schema.dropSchema(schema).ifExists().cascade().execute();
      await admin.destroy();
    }
  });

  async function createPlayer(username: string) {
    return service.createPlayer({
      mojangId: randomUUID(),
      username,
      flags: "0",
      chatChannel: "global",
    });
  }

  test("player list pagination preserves filtering, ordering, and effective flags", async () => {
    const fixtures = [];
    for (const suffix of ["d", "b", "a", "c", "e"]) {
      fixtures.push(await createPlayer(`PageCheck_${suffix}`));
    }
    const archived = fixtures.find((player) => player.username === "PageCheck_b")!;
    const nicked = fixtures.find((player) => player.username === "PageCheck_c")!;
    await service.deletePlayer(archived.id);
    await db
      .insertInto("player_nicknames")
      .values({ player_id: nicked.id, nickname: "PageCheckAlias" })
      .execute();
    await service.setPlayerVanished(nicked.id, true); // Derived VANISHED + NICKED.

    queries.length = 0;
    const page = await players.listPlayers({ username: "pagecheck_", limit: 2, offset: 1 });
    expect(queries).toHaveLength(1);
    expect(page.map((player) => player.username)).toEqual(["PageCheck_c", "PageCheck_d"]);
    expect(page[0]?.flags).toBe("6");
    expect(page[0]).toEqual(
      expect.objectContaining({
        id: nicked.id,
        actor_id: nicked.actorId,
        mojang_id: nicked.mojangId,
      }),
    );
    expect(page[0]).not.toHaveProperty("deleted_at_ms");
    const details = await service.getPlayer(nicked.id);
    expect(page[0]?.flags).toBe(details.flags);
    expect(await players.listPlayers({ username: "pagecheck_", limit: 2, offset: 4 })).toEqual([]);
  });

  test("identity expansion keeps list query counts constant at 25 and 100 rows", async () => {
    const subjects = await db
      .insertInto("actors")
      .values(
        Array.from({ length: 100 }, (_, index) => ({
          name: `Catalogue ${index}`,
          type: "user" as const,
        })),
      )
      .returning(["id", "name"])
      .execute();
    await db
      .insertInto("punishments")
      .values(
        subjects.map((actor, index) => ({
          code: `PERF${String(index).padStart(4, "0")}`,
          type: "warn" as const,
          is_active: false,
          subject_actor_id: actor.id,
          issuer_actor_id: issuerActorId,
        })),
      )
      .execute();
    await db
      .insertInto("reports")
      .values(
        subjects.map((actor, index) => ({
          code: `PERF${String(index).padStart(4, "0")}`,
          selected_reason: "Catalogue test",
          subject_actor_id: actor.id,
          reporter_actor_id: issuerActorId,
        })),
      )
      .execute();

    const punishmentRepo = new PunishmentPgRepository(db);
    const reportRepo = new ReportPgRepository(db);
    for (const limit of [25, 100]) {
      for (const list of [
        () =>
          punishmentRepo.listPunishments({
            include: "identities",
            limit,
            offset: 0,
            issuerActorId,
          }),
        () =>
          reportRepo.listReports({
            include: "identities",
            limit,
            offset: 0,
            reporterActorId: issuerActorId,
          }),
      ]) {
        queries.length = 0;
        const result = await list();
        expect(result.rows).toHaveLength(limit);
        expect(result.total).toBe(100);
        expect(result.rows.every((row) => row.subjectActor?.name?.startsWith("Catalogue "))).toBe(
          true,
        );
        expect(queries).toHaveLength(3);
        expect(queries.filter((query) => query.includes('from "actors"'))).toHaveLength(1);
        expect(queries.join(" ")).not.toMatch(/player_profiles|player_ranks|player_badges/);
      }
    }
    queries.length = 0;
    const plain = await punishmentRepo.listPunishments({ limit: 25, offset: 0, issuerActorId });
    expect(queries).toHaveLength(2);
    expect(plain.rows[0]).not.toHaveProperty("subjectActor");
    queries.length = 0;
    const empty = await reportRepo.listReports({
      include: "identities",
      limit: 25,
      offset: 100,
      reporterActorId: issuerActorId,
    });
    expect(empty.rows).toHaveLength(0);
    expect(queries).toHaveLength(2);
  });

  test("identity summaries retain actor labels while omitting archived player links", async () => {
    const player = await createPlayer("SummaryPlayer");
    await actors.updateActorById(player.actorId, { name: "Summary display" });
    await db
      .insertInto("player_nicknames")
      .values({ player_id: player.id, nickname: "CatalogueAlias" })
      .execute();
    let identities = await loadActorSummaries(db, [player.actorId, player.actorId, issuerActorId]);
    expect(identities.size).toBe(2);
    expect(identities.get(player.actorId)).toMatchObject({
      name: "Summary display",
      player: {
        id: player.id,
        username: "SummaryPlayer",
        activeNickname: { nickname: "CatalogueAlias" },
      },
    });
    expect(identities.get(issuerActorId)).toMatchObject({
      name: "Automation",
      type: "system",
      player: null,
    });
    await service.deletePlayer(player.id);
    identities = await loadActorSummaries(db, [player.actorId]);
    expect(identities.get(player.actorId)).toMatchObject({
      name: "Summary display",
      player: null,
    });
    queries.length = 0;
    expect(await loadActorSummaries(db, [])).toEqual(new Map());
    expect(queries).toHaveLength(0);
  });

  test("a player never adopts an existing system or human actor with the same label", async () => {
    const player = await createPlayer("Automation");
    expect(player.actorId).not.toBe(issuerActorId);
    const otherActor = await db
      .insertInto("actors")
      .values({ name: "Unlinked", type: "user" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const identity = await players.ensureMinecraftPlayerIdentity({
      mojangId: randomUUID(),
      username: "Unlinked",
      serverId,
    });
    expect(identity.actor_id).not.toBe(otherActor.id);
    expect((await actors.findActorById(issuerActorId))?.type).toBe("system");
  });

  test("archival and explicit restoration preserve identity, gameplay state, and moderation history", async () => {
    const player = await createPlayer("Archived");
    const assignedBit = 1n << 62n;
    await service.updatePlayer(player.id, { flags: assignedBit.toString(), orbs: "1234" });
    await service.setPlayerVanished(player.id, true);
    await db
      .updateTable("player_profiles")
      .set({ bio: "Keep me" })
      .where("player_id", "=", player.id)
      .execute();
    await db
      .insertInto("player_ranks")
      .values({ player_id: player.id, group_key: "test", rank_key: "test" })
      .execute();
    await db.insertInto("player_badges").values({ player_id: player.id, badge_id: 1 }).execute();
    const punishment = await punishments.createPunishment(
      { subjectPlayerId: player.id, type: "ban", isSilent: false },
      issuerActorId,
    );

    await service.deletePlayer(player.id);
    expect(await players.findPlayerById(player.id)).toBeNull();
    expect((await actors.findActorById(player.actorId))?.player_id).toBe(player.id);
    expect(await players.deletePlayer(player.id)).toBe("player_not_found");

    const restored = await service.createPlayer({
      id: randomUUID(),
      mojangId: player.mojangId,
      username: "Restored",
      flags: "0",
      orbs: "500",
      chatChannel: "global",
    });
    expect(restored).toMatchObject({
      id: player.id,
      actorId: player.actorId,
      mojangId: player.mojangId,
      username: "Restored",
      flags: (assignedBit | 16n).toString(),
      orbs: "1234",
    });
    expect(
      await db
        .selectFrom("player_profiles")
        .select("bio")
        .where("player_id", "=", player.id)
        .executeTakeFirst(),
    ).toEqual({ bio: "Keep me" });
    expect(
      await db.selectFrom("player_ranks").selectAll().where("player_id", "=", player.id).execute(),
    ).toHaveLength(1);
    expect(
      await db.selectFrom("player_badges").selectAll().where("player_id", "=", player.id).execute(),
    ).toHaveLength(1);
    expect(await punishments.getPunishment(punishment.id)).toMatchObject({
      subjectActorId: player.actorId,
      issuerActorId,
      isActive: true,
    });
  });

  test("a returning Mojang identity restores the same actor and respects its independent display label", async () => {
    const player = await createPlayer("Returning");
    await actors.updateActorById(player.actorId, { name: "Staff display" });
    await service.deletePlayer(player.id);
    // Also cover archives made by the older implementation, which deleted profiles.
    await db.deleteFrom("player_profiles").where("player_id", "=", player.id).execute();
    const identity = await players.ensureMinecraftPlayerIdentity({
      mojangId: player.mojangId,
      username: "NewUsername",
      serverId,
    });
    expect(identity).toMatchObject({
      id: player.id,
      actor_id: player.actorId,
      mojang_id: player.mojangId,
      username: "NewUsername",
    });
    expect((await actors.findActorById(player.actorId))?.name).toBe("Staff display");
    expect(await service.getProfile(player.id)).toBeDefined();
  });

  test("identity provisioning preserves explicit defaults and distinguishes activity synchronization", async () => {
    const id = randomUUID();
    const mojangId = randomUUID();
    const input = {
      id,
      mojangId,
      username: "SharedProvision",
      flags: (1n << 62n).toString(),
      orbs: "321",
      chatChannel: "global" as const,
    };
    const result = await players.createPlayer(input);
    expect(result.status).toBe("created");
    expect(await players.createPlayer({ ...input, username: "IgnoredName" })).toEqual({
      status: "player_exists",
    });
    const before = await players.findPlayerById(id);
    expect(before?.player).toMatchObject({
      id,
      mojang_id: mojangId,
      username: input.username,
      flags: input.flags,
      orbs: "321",
      last_server_id: null,
    });
    expect(await players.profiles.update(id, { bio: "Preserved" })).toMatchObject({
      bio: "Preserved",
    });

    await service.setPlayerVanished(id, true);
    const identity = await players.ensureMinecraftPlayerIdentity({
      mojangId,
      username: "Synchronized",
      serverId,
    });
    expect(identity).toEqual({
      id,
      mojang_id: mojangId,
      actor_id: before?.player.actor_id,
      username: "Synchronized",
    });
    const after = await players.findPlayerById(id);
    expect(after?.player).toMatchObject({
      flags: ((1n << 62n) | 2n).toString(),
      orbs: "321",
      last_server_id: serverId,
    });
    expect(after?.player.last_seen_at_ms).not.toBeNull();
    expect(after?.profile).toMatchObject({ bio: "Preserved" });

    await players.deletePlayer(id);
    expect(await players.getPlayerIdentityByMojangId(mojangId)).toBeUndefined();
    await players.createPlayer({ ...input, username: "RestoredShared", flags: "0", orbs: "0" });
    const restored = await players.findPlayerById(id);
    expect(restored?.player).toMatchObject({
      actor_id: identity.actor_id,
      flags: input.flags,
      orbs: "321",
      last_server_id: serverId,
      last_seen_at_ms: after?.player.last_seen_at_ms,
    });
    expect(restored?.profile).toMatchObject({ bio: "Preserved" });
  });

  test("effective flags follow authoritative state in list and detail, combining defined assigned flags with derived flags", async () => {
    const highBit = 1n << 62n;
    const stored = highBit | 2n;
    const player = await service.createPlayer({
      mojangId: randomUUID(),
      username: "FlagProjection",
      chatChannel: "global",
      flags: (highBit | 63n | (1n << 61n)).toString(),
    });
    expect(player.flags).toBe(highBit.toString());
    await service.setPlayerVanished(player.id, true);
    expect((await service.getPlayer(player.id)).flags).toBe(stored.toString());

    // Unknown and derived bits are not persisted. The database also rejects direct
    // assignments of derived or undefined definitions.
    const assignedKeys = async () =>
      (
        await db
          .selectFrom("player_flag_assignments")
          .select("flag_key")
          .where("player_id", "=", player.id)
          .orderBy("flag_key")
          .execute()
      ).map((row) => row.flag_key);
    expect(await assignedKeys()).toEqual(["TEST_HIGH"]);
    for (const flag_key of ["STAFF", "VANISHED", "UNKNOWN"]) {
      await expect(
        db
          .insertInto("player_flag_assignments")
          .values({ player_id: player.id, flag_key })
          .execute(),
      ).rejects.toMatchObject({ code: "23503" });
    }

    async function expectFlags(bits: bigint) {
      const expected = (stored | bits).toString();
      expect((await service.getPlayer(player.id)).flags).toBe(expected);
      expect((await service.getPlayerByMojangId(player.mojangId)).flags).toBe(expected);
      const before = queries.length;
      const list = await service.listPlayers({ limit: 100, offset: 0, username: player.username });
      expect(queries.length - before).toBe(1);
      expect(list.find((row) => row.id === player.id)?.flags).toBe(expected);
    }

    await expectFlags(0n);

    await db
      .insertInto("groups")
      .values({ key: "flagstaff", label: "Flag staff", is_staff: true })
      .execute();
    await db
      .insertInto("ranks")
      .values({ key: "flagstaff", group_key: "flagstaff", label: "Flag staff rank" })
      .execute();
    await players.assignments.replaceRank(player.id, "flagstaff", "flagstaff", {
      assignedByActorId: issuerActorId,
    });
    await players.nicknames.assign(player.id, { nickname: "FlagAlias", coverRankKey: null });
    const mute = await punishments.createPunishment(
      { subjectPlayerId: player.id, type: "mute", isSilent: false },
      issuerActorId,
    );
    const ban = await punishments.createPunishment(
      { subjectPlayerId: player.id, type: "ban", isSilent: false },
      issuerActorId,
    );
    const watchlist = new WatchlistPgRepository(db);
    const watch = await watchlist.addEntry({
      subjectActorId: player.actorId,
      addedByActorId: issuerActorId,
      alertOnJoin: true,
      alertOnChat: false,
    });
    await expectFlags(61n);

    // Read-time expiration does not depend on background maintenance.
    await db
      .updateTable("punishments")
      .set({ ends_at_ms: "1" })
      .where("id", "=", mute.id)
      .execute();
    await db
      .updateTable("actor_watchlist_entries")
      .set({ added_at_ms: "1", expires_at_ms: "2" })
      .where("id", "=", watch.id)
      .execute();
    await expectFlags(21n);
    const replacement = await watchlist.addEntry({
      subjectActorId: player.actorId,
      addedByActorId: issuerActorId,
      alertOnJoin: true,
      alertOnChat: false,
    });
    expect(replacement.id).not.toBe(watch.id);
    await expectFlags(53n);
    await watchlist.clearEntry({ subjectActorId: player.actorId, clearedByActorId: issuerActorId });
    await expectFlags(21n);
    await punishments.revokePunishment(ban.id, {}, issuerActorId);
    await players.nicknames.revoke(player.id, issuerActorId);
    await db
      .updateTable("ranks")
      .set({ is_active: false })
      .where("key", "=", "flagstaff")
      .execute();
    await expectFlags(0n);

    // Mask positions come from the catalog, including when definitions are disabled.
    await db.updateTable("ranks").set({ is_active: true }).where("key", "=", "flagstaff").execute();
    await db
      .updateTable("player_flag_definitions")
      .set({ is_active: false })
      .where("flag_key", "=", "STAFF")
      .execute();
    try {
      await expectFlags(0n);
      await db
        .updateTable("player_flag_definitions")
        .set({ is_active: true, bit_position: 12 })
        .where("flag_key", "=", "STAFF")
        .execute();
      await expectFlags(4096n);
    } finally {
      await db
        .updateTable("player_flag_definitions")
        .set({ is_active: true, bit_position: 0 })
        .where("flag_key", "=", "STAFF")
        .execute();
    }

    expect(
      (await service.updatePlayer(player.id, { flags: (highBit | 63n).toString() })).flags,
    ).toBe((stored | 1n).toString());
    expect(await assignedKeys()).toEqual(["TEST_HIGH"]);

    // Assigned definitions also follow catalog activation and bit-position changes,
    // without reassigning players or retaining old bits.
    await db
      .updateTable("player_flag_definitions")
      .set({ is_active: false })
      .where("flag_key", "=", "TEST_HIGH")
      .execute();
    try {
      expect((await service.getPlayer(player.id)).flags).toBe("3");
      await service.updatePlayer(player.id, { flags: "3" });
      expect(await assignedKeys()).toEqual(["TEST_HIGH"]);
      await expect(service.setFlagAssignment(player.id, "TEST_HIGH", true)).rejects.toMatchObject({
        code: "PLAYER_FLAG_INACTIVE",
      });
      await db
        .updateTable("player_flag_definitions")
        .set({ is_active: true, bit_position: 60 })
        .where("flag_key", "=", "TEST_HIGH")
        .execute();
      expect((await service.getPlayer(player.id)).flags).toBe(((1n << 60n) | 3n).toString());
    } finally {
      await db
        .updateTable("player_flag_definitions")
        .set({ is_active: true, bit_position: 62 })
        .where("flag_key", "=", "TEST_HIGH")
        .execute();
    }

    await expect(service.setFlagAssignment(player.id, "STAFF", true)).rejects.toMatchObject({
      code: "PLAYER_FLAG_DERIVED",
    });
    await expect(service.setFlagAssignment(player.id, "UNKNOWN", true)).rejects.toMatchObject({
      code: "PLAYER_FLAG_NOT_FOUND",
    });
    for (const assigned of [false, true]) {
      await expect(
        service.setFlagAssignment(player.id, "vanished", assigned),
      ).rejects.toMatchObject({
        code: "PLAYER_FLAG_DERIVED",
      });
    }
    await Promise.all([
      service.setPlayerVanished(player.id, false),
      service.setFlagAssignment(player.id, "TEST_HIGH", false),
    ]);
    expect(await assignedKeys()).toEqual([]);
    expect((await service.getPlayer(player.id)).flags).toBe("1");
    await Promise.all([
      service.setPlayerVanished(player.id, true),
      service.setFlagAssignment(player.id, "TEST_HIGH", true),
      service.setPlayerVanished(player.id, true),
    ]);
    expect(await assignedKeys()).toEqual(["TEST_HIGH"]);
    expect((await service.getPlayer(player.id)).flags).toBe((stored | 1n).toString());
  });

  test("vanish actions are idempotent, list persistent state, and publish only transitions", async () => {
    const player = await createPlayer("VanishActions");
    const other = await createPlayer("VanishOther");
    publishPlayerEvent.mockClear();
    await service.setPlayerVanished(player.id, false);
    expect(publishPlayerEvent).not.toHaveBeenCalled();

    await Promise.all([
      service.setPlayerVanished(player.id, true),
      service.setPlayerVanished(player.id, true),
    ]);
    expect(publishPlayerEvent).toHaveBeenCalledTimes(1);
    expect(publishPlayerEvent).toHaveBeenCalledWith({
      event: "vanish.changed",
      playerId: player.id,
      vanished: true,
    });
    const first = (await service.listVanishedPlayers()).find((row) => row.id === player.id);
    expect(first).toEqual({
      id: player.id,
      mojangId: player.mojangId,
      actorId: player.actorId,
      username: player.username,
      vanishedAtMs: expect.stringMatching(/^\d+$/),
    });
    expect((await service.listVanishedPlayers()).some((row) => row.id === other.id)).toBe(false);
    expect((await service.updatePlayer(player.id, { flags: "0" })).flags).toBe("2");
    await service.setPlayerVanished(player.id, true);
    expect((await service.listVanishedPlayers()).find((row) => row.id === player.id)).toEqual(
      first,
    );
    expect(publishPlayerEvent).toHaveBeenCalledTimes(1);

    await Promise.all([
      service.setPlayerVanished(player.id, false),
      service.setPlayerVanished(player.id, false),
    ]);
    expect((await service.getPlayer(player.id)).flags).toBe("0");
    expect((await service.updatePlayer(player.id, { flags: "2" })).flags).toBe("0");
    expect(publishPlayerEvent).toHaveBeenCalledTimes(2);
    expect(publishPlayerEvent).toHaveBeenLastCalledWith({
      event: "vanish.changed",
      playerId: player.id,
      vanished: false,
    });

    await service.setPlayerVanished(player.id, true);
    await service.deletePlayer(player.id);
    expect((await service.listVanishedPlayers()).some((row) => row.id === player.id)).toBe(false);
    expect(
      await db
        .selectFrom("player_vanishes")
        .selectAll()
        .where("player_id", "=", player.id)
        .execute(),
    ).toEqual([]);
    expect(publishPlayerEvent).toHaveBeenCalledTimes(4);
    expect(publishPlayerEvent).toHaveBeenLastCalledWith({
      event: "vanish.changed",
      playerId: player.id,
      vanished: false,
    });
    for (const id of [player.id, randomUUID()]) {
      for (const vanished of [true, false]) {
        await expect(service.setPlayerVanished(id, vanished)).rejects.toMatchObject({
          code: "PLAYER_NOT_FOUND",
        });
      }
    }
    expect(publishPlayerEvent).toHaveBeenCalledTimes(4);
    const restored = await service.createPlayer({
      mojangId: player.mojangId,
      username: player.username,
      flags: "2",
      chatChannel: "global",
    });
    expect(restored.flags).toBe("0");
  });

  test("identity provisioning serializes concurrent joins for the same Mojang ID", async () => {
    const input = { mojangId: randomUUID(), username: "ConcurrentJoin", serverId };
    const identities = await Promise.all(
      Array.from({ length: 5 }, () => players.ensureMinecraftPlayerIdentity(input)),
    );
    expect(new Set(identities.map((identity) => identity.id)).size).toBe(1);
    expect(new Set(identities.map((identity) => identity.actor_id)).size).toBe(1);
  });

  test("profile operations respect archival and activity patches are applied", async () => {
    const player = await createPlayer("ProfileGuard");
    const updated = await service.updatePlayer(player.id, {
      lastSeenAtMs: "1234",
      lastServerId: serverId,
    });
    expect(updated).toMatchObject({ lastSeenAtMs: "1234", lastServerId: serverId });
    await service.deletePlayer(player.id);
    expect(await players.profiles.find(player.id)).toBeNull();
    expect(await players.profiles.update(player.id, { bio: "not active" })).toBeNull();
    expect(await players.assignments.deleteRank(player.id, "test", "test")).toBe(
      "player_not_found",
    );
  });

  test("nickname conflicts on insert and update leave transactions usable", async () => {
    const first = await createPlayer("FirstNick");
    const second = await createPlayer("SecondNick");
    expect(
      await players.nicknames.assign(first.id, { nickname: "SharedAlias", coverRankKey: null }),
    ).toMatchObject({ status: "assigned" });
    expect(
      await players.nicknames.assign(second.id, { nickname: "SharedAlias", coverRankKey: null }),
    ).toEqual({ status: "nickname_conflict" });
    expect(
      await players.nicknames.assign(second.id, { nickname: "OtherAlias", coverRankKey: null }),
    ).toMatchObject({ status: "assigned" });
    expect(
      await players.nicknames.assign(second.id, { nickname: "SharedAlias", coverRankKey: null }),
    ).toEqual({ status: "nickname_conflict" });
    expect((await players.nicknames.list(second.id))?.[0]?.nickname).toBe("OtherAlias");
  });

  test("active player checks preserve missing and archived outcomes across assignments", async () => {
    const player = await createPlayer("AssignmentGuard");
    const rankInput = { assignedByActorId: issuerActorId };
    expect(await players.assignments.listBadges(player.id)).toEqual([]);
    expect(await players.nicknames.list(player.id)).toEqual([]);
    expect(
      await players.assignments.replaceRank(player.id, "test", "test", rankInput),
    ).toMatchObject({ rank_key: "test" });
    expect(await players.assignments.deleteRank(player.id, "test", "test")).toBe("deleted");
    expect(await players.assignments.deleteRank(player.id, "test", "test")).toBe(
      "assignment_not_found",
    );
    expect(await players.assignments.assignBadge(player.id, { badgeId: 1 })).toMatchObject({
      status: "assigned",
    });
    expect(await players.assignments.deleteBadge(player.id, 1)).toEqual({ status: "deleted" });
    expect(
      await players.nicknames.assign(player.id, { nickname: "GuardAlias", coverRankKey: null }),
    ).toMatchObject({ status: "assigned" });
    expect(await players.nicknames.revoke(player.id, issuerActorId)).toMatchObject({
      status: "revoked",
    });

    await players.deletePlayer(player.id);
    for (const id of [player.id, randomUUID()]) {
      expect(await players.updatePlayer(id, { username: "GuardBlocked" })).toBeNull();
      expect(await players.assignments.replaceRank(id, "test", "test", rankInput)).toBeNull();
      expect(await players.assignments.listBadges(id)).toBeNull();
      expect(await players.assignments.assignBadge(id, { badgeId: 1 })).toEqual({
        status: "player_not_found",
      });
      expect(await players.assignments.deleteBadge(id, 1)).toEqual({ status: "player_not_found" });
      expect(await players.nicknames.list(id)).toBeNull();
      expect(
        await players.nicknames.assign(id, { nickname: "GuardBlocked", coverRankKey: null }),
      ).toEqual({ status: "player_not_found" });
      expect(await players.nicknames.revoke(id, issuerActorId)).toEqual({
        status: "player_not_found",
      });
    }
  });

  test("a different Mojang identity cannot take over a player by presenting its username", async () => {
    const player = await createPlayer("Occupied");
    const countBefore = await db
      .selectFrom("actors")
      .select((eb) => eb.fn.countAll().as("count"))
      .executeTakeFirstOrThrow();
    await expect(
      service.ensureMinecraftPlayerIdentity({
        mojangId: randomUUID(),
        username: player.username,
        serverId,
      }),
    ).rejects.toMatchObject({ code: "PLAYER_USERNAME_CONFLICT" });
    expect(await players.getPlayerIdentityByMojangId(player.mojangId)).toMatchObject({
      id: player.id,
      actor_id: player.actorId,
    });
    expect(
      await db
        .selectFrom("actors")
        .select((eb) => eb.fn.countAll().as("count"))
        .executeTakeFirstOrThrow(),
    ).toEqual(countBefore);

    // Once the old player renames, username reuse creates a distinct identity even
    // though the old actor retains that display label.
    await service.updatePlayer(player.id, { username: "MovedOn" });
    const newcomer = await service.ensureMinecraftPlayerIdentity({
      mojangId: randomUUID(),
      username: "Occupied",
      serverId,
    });
    expect(newcomer.id).not.toBe(player.id);
    expect(newcomer.actor_id).not.toBe(player.actorId);
  });

  test("actor edits preserve player links and names across list, search, lookup, and patch projections", async () => {
    const player = await createPlayer("Projection");
    const before = await actors.findActorById(player.actorId);
    const updated = await actors.updateActorById(player.actorId, { name: "Independent label" });
    expect(updated).toMatchObject({
      id: player.actorId,
      player_id: player.id,
      type: "user",
      created_at_ms: before?.created_at_ms,
    });
    expect(updated?.last_updated_at_ms).not.toBeNull();
    expect((await service.getPlayer(player.id)).username).toBe("Projection");
    expect(
      (await actors.listActors({ name: "Independent label", limit: 25, offset: 0 }))?.rows[0],
    ).toMatchObject({ player_id: player.id });
    expect((await actors.searchActors({ q: "Independent label", limit: 10 }))[0]).toMatchObject({
      player_id: player.id,
    });
    expect(await actors.updateActorById(player.actorId, { name: null })).toMatchObject({
      name: null,
      player_id: player.id,
    });
  });

  test("Minecraft punishments reject system and unlinked human targets, but allow system issuers and archived player targets", async () => {
    const unlinked = await db
      .insertInto("actors")
      .values({ name: "Staff only", type: "user" })
      .returning("id")
      .executeTakeFirstOrThrow();
    for (const subjectActorId of [issuerActorId, unlinked.id, randomUUID()]) {
      await expect(
        punishments.createPunishment(
          { subjectActorId, type: "kick", isSilent: false },
          issuerActorId,
        ),
      ).rejects.toMatchObject({ code: "INVALID_PUNISHMENT_SUBJECT" });
    }
    const player = await createPlayer("Moderated");
    await service.deletePlayer(player.id);
    const punishment = await punishments.createPunishment(
      { subjectActorId: player.actorId, type: "mute", isSilent: false },
      issuerActorId,
    );
    expect(punishment).toMatchObject({
      subjectActorId: player.actorId,
      issuerActorId,
      isActive: true,
    });
    expect(await punishments.revokePunishment(punishment.id, {}, issuerActorId)).toMatchObject({
      liftedByActorId: issuerActorId,
      isActive: false,
    });
  });

  test("an actor can back at most one Argus account while unlinked accounts remain valid", async () => {
    const actor = await db
      .insertInto("actors")
      .values({ name: "Argus staff", type: "user" })
      .returning("id")
      .executeTakeFirstOrThrow();

    await db
      .insertInto("argus_users")
      .values({
        username: "argus-one",
        email: "argus-one@example.com",
        role: "moderator",
        actor_id: actor.id,
      })
      .execute();

    await expect(
      db
        .insertInto("argus_users")
        .values({
          username: "argus-two",
          email: "argus-two@example.com",
          role: "moderator",
          actor_id: actor.id,
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });

    await db
      .insertInto("argus_users")
      .values([
        {
          username: "argus-unlinked-one",
          email: "argus-unlinked-one@example.com",
          role: "moderator",
          actor_id: null,
        },
        {
          username: "argus-unlinked-two",
          email: "argus-unlinked-two@example.com",
          role: "moderator",
          actor_id: null,
        },
      ])
      .execute();
  });
  test("actor display-label migration preserves player identity constraints", async () => {
    const constraints = await sql<{ constraint_name: string }>`
      SELECT
        constraint_name
      FROM
        information_schema.table_constraints
      WHERE
        table_schema = ${schema}
        AND table_name = 'players'
        AND constraint_type = 'UNIQUE'
    `.execute(db);
    expect(constraints.rows.map((row) => row.constraint_name)).toEqual(
      expect.arrayContaining([
        "players_actor_id_key",
        "players_mojang_id_key",
        "players_username_key",
      ]),
    );
  });
});
