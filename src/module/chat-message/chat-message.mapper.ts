import type { ChatMessageRecord } from "./chat-message.records.js";
import type { ChatMessageResponse } from "./chat-message.response-types.js";

export function toChatMessageResponse(row: ChatMessageRecord): ChatMessageResponse {
  return {
    id: row.id,
    producerMessageId: row.producerMessageId,
    ingestStreamId: row.ingestStreamId,
    actorId: row.actorId,
    ...(row.recipientActorId ? { recipientActorId: row.recipientActorId } : {}),
    playerId: row.playerId,
    originServerId: row.originServerId,
    channelKey: row.channelKey,
    message: row.message,
    verdict: row.verdict,
    moderationReason: row.moderationReason,
    moderationMetadata: row.moderationMetadata,
    isFlagged: row.isFlagged,
    occurredAtMs: row.occurredAtMs,
    persistenceState: row.persistenceState,
  };
}
