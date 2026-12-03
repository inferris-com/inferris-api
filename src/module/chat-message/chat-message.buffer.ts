import type { ChatMessageListFilters, ChatMessageWriteInput } from "./chat-message.operations.js";
import type { BufferedChatMessage, ChatMessageRecord } from "./chat-message.records.js";

export type EnqueueResult = {
  status: "created" | "duplicate";
  messageId: string;
  ingestStreamId: string | null;
};

export interface ChatMessageBuffer {
  readonly streamKey: string;
  enqueue(input: ChatMessageWriteInput): Promise<EnqueueResult>;
  getPendingMessage(messageId: string): Promise<ChatMessageRecord | null>;
  listPendingMessages(filters: ChatMessageListFilters): Promise<ChatMessageRecord[]>;
  getBufferedMessages(messageIds: string[]): Promise<BufferedChatMessage[]>;
  cleanup(message: BufferedChatMessage): Promise<void>;
  ack(streamId: string): Promise<void>;
}
