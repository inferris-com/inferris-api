import { randomUUID } from "node:crypto";
import { ConflictError, ForbiddenError, ValidationError } from "@/error/app-error.js";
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
    if (input.channelKey === "direct" || input.producerMessageId.startsWith("direct:")) {
      throw new ValidationError({
        code: "DIRECT_CHAT_RESERVED",
        message: "Use the direct messaging endpoint.",
      });
    }
    const duplicate = await this.repo.findByProducerMessageId(
      input.originServerId,
      input.producerMessageId,
    );

    if (duplicate) {
      this.assertPublic(duplicate);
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
    if (query.channelKey === "direct")
      throw new ForbiddenError({
        code: "DIRECT_CHAT_PRIVATE",
        message: "Private message history requires its dedicated endpoint.",
      });
    return this.listVisibleMessages(query);
  }

  async listDirectMessages(query: ListChatMessagesInput): Promise<ChatMessageListResponse> {
    return this.listVisibleMessages({ ...query, channelKey: "direct", includePending: false });
  }

  private async listVisibleMessages(
    query: ListChatMessagesInput,
  ): Promise<ChatMessageListResponse> {
    const filters = toFilters(query);
    const persisted = await this.repo.listMessages(filters);
    const pending = query.includePending ? await this.safeListPending(filters) : [];
    const visible = (message: ChatMessageRecord) =>
      query.channelKey === "direct"
        ? message.channelKey === "direct"
        : message.channelKey !== "direct";
    const merged = mergeChatMessages(
      persisted.filter(visible),
      pending.filter(visible),
      filters.limit,
    );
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
      this.assertPublic(pending);
      return toChatMessageResponse(pending);
    }

    const persisted = await this.repo.findByProducerMessageId(originServerId, producerMessageId);

    if (persisted) {
      this.assertPublic(persisted);
      return toChatMessageResponse(persisted);
    }

    throw new ChatRedisUnavailableError();
  }

  private assertPublic(message: ChatMessageRecord): void {
    if (message.channelKey === "direct")
      throw new ConflictError({
        code: "CHAT_PRODUCER_CONFLICT",
        message: "Message identifier already in use.",
      });
  }

  private async safeListPending(filters: ChatMessageListFilters): Promise<ChatMessageRecord[]> {
    try {
      return await this.buffer.listPendingMessages(filters);
    } catch (error) {
      throw new ChatRedisUnavailableError(error);
    }
  }
}
