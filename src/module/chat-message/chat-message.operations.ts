import type { BufferedChatMessage } from "./chat-message.records.js";
// Application inputs are independent of HTTP validation and storage implementations.
export type CreateChatMessageInput = {
  producerMessageId: string;
  originServerId: string;
  channelKey: string;
  message: string;
  verdict: "allow" | "warn" | "deny";
  moderationMetadata: Record<string, unknown>;
  isFlagged: boolean;
  actorId?: string | undefined;
  playerId?: string | undefined;
  occurredAtMs?: string | undefined;
  moderationReason?: string | null | undefined;
};

export type CreateChatMessageBatchInput = { messages: CreateChatMessageInput[] };

export type ListChatMessagesInput = {
  limit: number;
  includePending: boolean;
  include?: "identities" | undefined;
  cursor?: string | undefined;
  beforeMs?: string | undefined;
  afterMs?: string | undefined;
  channelKey?: string | undefined;
  originServerId?: string | undefined;
  actorId?: string | undefined;
  playerId?: string | undefined;
  verdict?: "allow" | "warn" | "deny" | undefined;
};

export type ChatMessageCursor = {
  occurredAtMs: string;
  ingestStreamId: string | null;
  id: string;
  tieBreaker: string;
};

export type ChatMessageWriteInput = Omit<BufferedChatMessage, "ingestStreamId">;

export type ChatMessageListFilters = {
  limit: number;
  cursor?: ChatMessageCursor;
  beforeMs?: string;
  afterMs?: string;
  channelKey?: string;
  originServerId?: string;
  actorId?: string;
  playerId?: string;
  verdict?: "allow" | "warn" | "deny";
};
