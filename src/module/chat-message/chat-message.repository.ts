import type { ActorSummaryResponse } from "@/module/actor/actor.response-types.js";
import type { ChatMessageListFilters } from "./chat-message.operations.js";
import type { BufferedChatMessage, ChatMessageRecord } from "./chat-message.records.js";

export interface ChatMessageRepository {
  actorExists(actorId: string): Promise<boolean>;
  serverExists(serverId: string): Promise<boolean>;
  channelExists(channelKey: string): Promise<boolean>;
  findActorIdByPlayerId(playerId: string): Promise<string | null>;
  findByProducerMessageId(
    originServerId: string,
    producerMessageId: string,
  ): Promise<ChatMessageRecord | null>;
  listMessages(filters: ChatMessageListFilters): Promise<ChatMessageRecord[]>;
  loadActorSummaries(actorIds: string[]): Promise<Map<string, ActorSummaryResponse>>;
  insertMany(messages: BufferedChatMessage[]): Promise<void>;
}
