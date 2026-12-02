import { expect, test } from "@jest/globals";

import { getNextCursor, toFilters } from "@/module/chat-message/chat-message.pagination.js";
import type { ChatMessageRecord } from "@/module/chat-message/chat-message.records.js";

test.each([
  "not-a-cursor",
  Buffer.from(
    JSON.stringify({ occurredAtMs: "invalid", ingestStreamId: null, id: "one" }),
  ).toString("base64url"),
  Buffer.from(JSON.stringify({ occurredAtMs: "1000", ingestStreamId: 42, id: "one" })).toString(
    "base64url",
  ),
])("rejects malformed cursor payloads: %s", (cursor) => {
  expect(() => toFilters({ cursor, limit: 25, includePending: false })).toThrow(
    expect.objectContaining({ code: "INVALID_CHAT_CURSOR" }),
  );
});

test("cursor round trips large timestamps and falls back to message ID without a stream ID", () => {
  const record: ChatMessageRecord = {
    id: "00000000-0000-0000-0000-000000000001",
    producerMessageId: "cursor-test",
    ingestStreamId: null,
    actorId: "00000000-0000-0000-0000-000000000002",
    playerId: null,
    originServerId: "00000000-0000-0000-0000-000000000003",
    channelKey: "global",
    message: "Cursor test",
    verdict: "allow",
    moderationReason: null,
    moderationMetadata: {},
    isFlagged: false,
    occurredAtMs: "9007199254740993",
    persistenceState: "persisted",
  };
  const cursor = getNextCursor([record], 1);
  expect(cursor).not.toBeNull();
  expect(
    toFilters({ cursor: cursor!, limit: 1, includePending: true, channelKey: "global" }),
  ).toEqual({
    limit: 1,
    channelKey: "global",
    cursor: {
      occurredAtMs: record.occurredAtMs,
      ingestStreamId: null,
      id: record.id,
      tieBreaker: record.id,
    },
  });
  expect(getNextCursor([], 1)).toBeNull();
  expect(getNextCursor([record], 2)).toBeNull();
});
