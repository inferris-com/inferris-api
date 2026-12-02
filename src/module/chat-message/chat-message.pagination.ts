import { ValidationError } from "@/error/app-error.js";
import type {
  ChatMessageCursor,
  ChatMessageListFilters,
  ListChatMessagesInput,
} from "./chat-message.operations.js";
import type { ChatMessageRecord } from "./chat-message.records.js";

export function mergeChatMessages(
  persisted: ChatMessageRecord[],
  pending: ChatMessageRecord[],
  limit: number,
): ChatMessageRecord[] {
  const byId = new Map<string, ChatMessageRecord>();

  for (const message of [...persisted, ...pending]) {
    byId.set(message.id, message);
  }

  return [...byId.values()].sort((left, right) => compareChatMessages(left, right)).slice(0, limit);
}

function compareChatMessages(left: ChatMessageRecord, right: ChatMessageRecord): number {
  const occurredDiff = BigInt(right.occurredAtMs) - BigInt(left.occurredAtMs);

  if (occurredDiff !== 0n) {
    return occurredDiff > 0n ? 1 : -1;
  }

  const leftTieBreaker = left.ingestStreamId ?? left.id;
  const rightTieBreaker = right.ingestStreamId ?? right.id;

  return rightTieBreaker.localeCompare(leftTieBreaker);
}

export function toFilters(query: ListChatMessagesInput): ChatMessageListFilters {
  const filters: ChatMessageListFilters = {
    limit: query.limit,
  };

  if (query.cursor !== undefined) {
    filters.cursor = decodeChatMessageCursor(query.cursor);
  }

  if (query.beforeMs !== undefined) {
    filters.beforeMs = query.beforeMs;
  }

  if (query.afterMs !== undefined) {
    filters.afterMs = query.afterMs;
  }

  if (query.channelKey !== undefined) {
    filters.channelKey = query.channelKey;
  }

  if (query.originServerId !== undefined) {
    filters.originServerId = query.originServerId;
  }

  if (query.actorId !== undefined) {
    filters.actorId = query.actorId;
  }

  if (query.playerId !== undefined) {
    filters.playerId = query.playerId;
  }
  if (query.verdict !== undefined) {
    filters.verdict = query.verdict;
  }

  return filters;
}

export function getNextCursor(messages: ChatMessageRecord[], limit: number): string | null {
  if (messages.length < limit) {
    return null;
  }

  const last = messages.at(-1);

  return last ? encodeChatMessageCursor(last) : null;
}

function encodeChatMessageCursor(message: ChatMessageRecord): string {
  return Buffer.from(
    JSON.stringify({
      occurredAtMs: message.occurredAtMs,
      ingestStreamId: message.ingestStreamId,
      id: message.id,
    }),
    "utf8",
  ).toString("base64url");
}

function decodeChatMessageCursor(cursor: string): ChatMessageCursor {
  try {
    const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      occurredAtMs?: unknown;
      ingestStreamId?: unknown;
      id?: unknown;
    };

    if (
      typeof decoded.occurredAtMs !== "string" ||
      !/^\d+$/.test(decoded.occurredAtMs) ||
      !(typeof decoded.ingestStreamId === "string" || decoded.ingestStreamId === null) ||
      typeof decoded.id !== "string"
    ) {
      throw new Error("Invalid cursor payload.");
    }

    return {
      occurredAtMs: decoded.occurredAtMs,
      ingestStreamId: decoded.ingestStreamId,
      id: decoded.id,
      tieBreaker: decoded.ingestStreamId ?? decoded.id,
    };
  } catch (error) {
    throw new ValidationError({
      code: "INVALID_CHAT_CURSOR",
      message: "Invalid chat message cursor.",
      cause: error,
    });
  }
}
