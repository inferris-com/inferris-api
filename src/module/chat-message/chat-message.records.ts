export type BufferedChatMessage = {
  id: string;
  producerMessageId: string;
  actorId: string;
  recipientActorId?: string | null;
  playerId: string | null;
  originServerId: string;
  channelKey: string;
  message: string;
  verdict: "allow" | "warn" | "deny";
  moderationReason: string | null;
  moderationMetadata: unknown;
  isFlagged: boolean;
  occurredAtMs: string;
  ingestStreamId: string | null;
};

export type ChatMessageRecord = BufferedChatMessage & { persistenceState: "pending" | "persisted" };
