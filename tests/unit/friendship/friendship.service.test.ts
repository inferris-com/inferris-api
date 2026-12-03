import { describe, expect, jest, test } from "@jest/globals";
import type { FriendshipRecord } from "@/module/friendship/friendship.records.js";
import type { FriendshipRepository } from "@/module/friendship/friendship.repository.js";
import type { FriendshipEventPublisher } from "@/module/friendship/friendship.publisher.js";
import type { FriendshipCache } from "@/module/friendship/persistence/friendship.redis-cache.js";
import { FriendshipService } from "@/module/friendship/friendship.service.js";
import {
  FriendshipNotFoundError,
  FriendshipSelfError,
} from "@/module/friendship/friendship.errors.js";

const a = "00000000-0000-0000-0000-00000000000a";
const b = "00000000-0000-0000-0000-00000000000b";
const row: FriendshipRecord = {
  player_low_id: a,
  player_high_id: b,
  requested_by_player_id: a,
  requested_at_ms: "100",
  accepted_at_ms: null,
};
const query = { limit: 25, offset: 0 };
function setup() {
  const repository = {
    list: jest
      .fn<FriendshipRepository["list"]>()
      .mockResolvedValue({ rows: [row], total: 1, limit: 25, offset: 0 }),
    find: jest.fn<FriendshipRepository["find"]>().mockResolvedValue(row),
    mutate: jest
      .fn<FriendshipRepository["mutate"]>()
      .mockResolvedValue({ record: row, changed: true }),
  };
  const publisher = {
    publish: jest.fn<FriendshipEventPublisher["publish"]>().mockResolvedValue(undefined),
  };
  const cache = {
    lookup: jest.fn<FriendshipCache["lookup"]>().mockResolvedValue({ key: "generation-1" }),
    store: jest.fn<FriendshipCache["store"]>().mockResolvedValue(undefined),
    invalidate: jest.fn<FriendshipCache["invalidate"]>().mockResolvedValue(undefined),
    invalidateAll: jest.fn<FriendshipCache["invalidateAll"]>().mockResolvedValue(undefined),
  };
  return {
    repository,
    publisher,
    cache,
    service: new FriendshipService(repository, publisher, cache),
  };
}

describe("FriendshipService", () => {
  test("maps both perspectives; timestamps retain the DB bigint string contract", async () => {
    const { service } = setup();
    expect(await service.get(a.toUpperCase(), b)).toEqual({
      playerId: a,
      otherPlayerId: b,
      requestedByPlayerId: a,
      status: "outgoing",
      requestedAtMs: "100",
      acceptedAtMs: null,
    });
    expect(await service.get(b, a)).toMatchObject({
      playerId: b,
      otherPlayerId: a,
      status: "incoming",
    });
  });
  test("cache miss fills a generation; a hit does not query PostgreSQL", async () => {
    const { service, repository, cache } = setup();
    const result = await service.list(a, query);
    expect(result.meta).toEqual({ count: 1, total: 1, limit: 25, offset: 0 });
    expect(cache.store).toHaveBeenCalledWith("generation-1", result);
    cache.lookup.mockResolvedValue({ key: "generation-1", value: result });
    expect(await service.list(a, query)).toEqual(result);
    expect(repository.list).toHaveBeenCalledTimes(1);
    expect(cache.store).toHaveBeenCalledTimes(1);
  });
  test("cache unavailable means DB reads without a cache fill", async () => {
    const { service, cache, repository } = setup();
    cache.lookup.mockResolvedValue(undefined);
    expect((await service.list(a, query)).data).toHaveLength(1);
    expect(repository.list).toHaveBeenCalledWith(a, query);
    expect(cache.store).not.toHaveBeenCalled();
  });
  test("invalidates and publishes only after a committed transition, in that order", async () => {
    const { service, repository, publisher, cache } = setup();
    const calls: string[] = [];
    repository.mutate.mockImplementation(() => {
      calls.push("commit");
      return Promise.resolve({ record: row, changed: true });
    });
    cache.invalidate.mockImplementation(() => {
      calls.push("invalidate");
      return Promise.resolve();
    });
    publisher.publish.mockImplementation(() => {
      calls.push("publish");
      return Promise.resolve();
    });
    expect(await service.mutate(a, b, "request")).toMatchObject({ status: "outgoing" });
    expect(calls).toEqual(["commit", "invalidate", "publish"]);
    expect(cache.invalidate).toHaveBeenCalledWith(a, b);
    expect(publisher.publish).toHaveBeenCalledWith({
      event: "friendship.changed",
      action: "request",
      playerId: a,
      otherPlayerId: b,
    });
    repository.mutate.mockResolvedValue({ record: row, changed: false });
    await service.mutate(a, b, "request");
    expect(cache.invalidate).toHaveBeenCalledTimes(1);
    expect(publisher.publish).toHaveBeenCalledTimes(1);
    repository.mutate.mockRejectedValue(new Error("database failure"));
    await expect(service.mutate(a, b, "request")).rejects.toThrow("database failure");
    expect(cache.invalidate).toHaveBeenCalledTimes(1);
  });
  test("notification failure does not mask a successful mutation", async () => {
    const { service, publisher } = setup();
    publisher.publish.mockRejectedValue(new Error("Redis offline"));
    expect(await service.mutate(a, b, "request")).toMatchObject({ status: "outgoing" });
  });
  test("self-targets and nonexistent relationships fail before publication", async () => {
    const { service, repository, publisher } = setup();
    await expect(service.mutate(a, a.toUpperCase(), "request")).rejects.toBeInstanceOf(
      FriendshipSelfError,
    );
    expect(repository.mutate).not.toHaveBeenCalled();
    repository.find.mockResolvedValue(undefined);
    await expect(service.get(a, b)).rejects.toBeInstanceOf(FriendshipNotFoundError);
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
