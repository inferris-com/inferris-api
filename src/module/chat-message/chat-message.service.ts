import { randomUUID } from "node:crypto";
import { getNextCursor, mergeChatMessages, toFilters } from "./chat-message.pagination.js";

import { config } from "@/config.js";
import type { ChatMessageBuffer } from "./chat-message.buffer.js";
import {
  ChatActorNotFoundError,
  ChatBatchTooLargeError,
  ChatChannelNotFoundError,
  ChatRedisUnavailableError,
  ChatServerNotFoundError,
} from "./chat-message.errors.js";
import { toChatMessageResponse } from "./chat-message.mapper.js";
import type {
  ChatMessageListFilters,
  ChatMessageWriteInput,
  CreateChatMessageBatchInput,
  CreateChatMessageInput,
  ListChatMessagesInput,
} from "./chat-message.operations.js";
import type { ChatMessageRecord } from "./chat-message.records.js";
import type { ChatMessageRepository } from "./chat-message.repository.js";
import type {
  ChatMessageListItemResponse,
  ChatMessageListResponse,
  ChatMessageResponse,
} from "./chat-message.response-types.js";

export class ChatMessageService {
  constructor(
    private readonly repo: ChatMessageRepository,
    private readonly buffer: ChatMessageBuffer,
  ) {}

  async createMessage(input: CreateChatMessageInput): Promise<ChatMessageResponse> {
    const duplicate = await this.repo.findByProducerMessageId(
      input.originServerId,
      input.producerMessageId,
    );

    if (duplicate) {
      return toChatMessageResponse(duplicate);
    }

    const writeInput = await this.toWriteInput(input);

    try {
      const result = await this.buffer.enqueue(writeInput);

      if (result.status === "duplicate") {
        return this.findDuplicate(input.originServerId, input.producerMessageId, result.messageId);
      }

      return toChatMessageResponse({
        ...writeInput,
        ingestStreamId: result.ingestStreamId,
        persistenceState: "pending",
      });
    } catch (error) {
      throw new ChatRedisUnavailableError(error);
    }
  }

  async createBatch(input: CreateChatMessageBatchInput): Promise<ChatMessageResponse[]> {
    if (input.messages.length > config.chat.maxBatchSize) {
      throw new ChatBatchTooLargeError(config.chat.maxBatchSize);
    }

    const responses: ChatMessageResponse[] = [];

    for (const message of input.messages) {
      responses.push(await this.createMessage(message));
    }

    return responses;
  }

  async listMessages(query: ListChatMessagesInput): Promise<ChatMessageListResponse> {
    const filters = toFilters(query);
    const persisted = await this.repo.listMessages(filters);
    const pending = query.includePending ? await this.safeListPending(filters) : [];
    const merged = mergeChatMessages(persisted, pending, filters.limit);
    const identities =
      query.include === "identities"
        ? await this.repo.loadActorSummaries(merged.map((message) => message.actorId))
        : null;
    const data: ChatMessageListItemResponse[] = merged.map((message) => ({
      ...toChatMessageResponse(message),
      ...(identities ? { actor: identities.get(message.actorId) ?? null } : {}),
    }));

    return {
      data,
      meta: {
        count: data.length,
        limit: filters.limit,
        includePending: query.includePending,
        nextCursor: getNextCursor(merged, filters.limit),
      },
    };
  }

  private async toWriteInput(input: CreateChatMessageInput): Promise<ChatMessageWriteInput> {
    const [actorId] = await Promise.all([
      this.resolveActorId(input.actorId, input.playerId),
      this.ensureServerExists(input.originServerId),
      this.ensureChannelExists(input.channelKey),
    ]);

    return {
      id: randomUUID(),
      producerMessageId: input.producerMessageId,
      actorId,
      playerId: input.playerId ?? null,
      originServerId: input.originServerId,
      channelKey: input.channelKey,
      message: input.message,
      verdict: input.verdict,
      moderationReason: input.moderationReason ?? null,
      moderationMetadata: input.moderationMetadata,
      isFlagged: input.isFlagged,
      occurredAtMs: String(input.occurredAtMs ?? Date.now()),
    };
  }

  private async resolveActorId(actorId: string | undefined, playerId: string | undefined) {
    if (actorId) {
      if (!(await this.repo.actorExists(actorId))) {
        throw new ChatActorNotFoundError(actorId);
      }

      return actorId;
    }

    if (!playerId) {
      throw new ChatActorNotFoundError("unknown");
    }

    const resolvedActorId = await this.repo.findActorIdByPlayerId(playerId);

    if (!resolvedActorId) {
      throw new ChatActorNotFoundError(playerId);
    }

    return resolvedActorId;
  }

  private async ensureServerExists(serverId: string): Promise<void> {
    if (!(await this.repo.serverExists(serverId))) {
      throw new ChatServerNotFoundError(serverId);
    }
  }

  private async ensureChannelExists(channelKey: string): Promise<void> {
    if (!(await this.repo.channelExists(channelKey))) {
      throw new ChatChannelNotFoundError(channelKey);
    }
  }

  private async findDuplicate(
    originServerId: string,
    producerMessageId: string,
    messageId: string,
  ): Promise<ChatMessageResponse> {
    const pending = await this.buffer.getPendingMessage(messageId);

    if (pending) {
      return toChatMessageResponse(pending);
    }

    const persisted = await this.repo.findByProducerMessageId(originServerId, producerMessageId);

    if (persisted) {
      return toChatMessageResponse(persisted);
    }

    throw new ChatRedisUnavailableError();
  }

  private async safeListPending(filters: ChatMessageListFilters): Promise<ChatMessageRecord[]> {
    try {
      return await this.buffer.listPendingMessages(filters);
    } catch (error) {
      throw new ChatRedisUnavailableError(error);
    }
  }
}
