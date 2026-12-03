import type { RedisClient } from "@/redis/index.js";
import type { DirectRoute } from "./direct-message.repository.js";

export const directMessageEventChannel = "direct-message.events";
const deliveryTtl = 30;
const receiptTtl = 300;
const replyTtl = 86_400;
export type DirectDelivery = DirectRoute & { messageId: string; senderPlayerId: string };
const key = (id: string) => `direct-message:delivery:${id}`;
const claimKey = (id: string) => `direct-message:claim:${id}`;
const receiptKey = (id: string) => `direct-message:receipt:${id}`;
const replyKey = (id: string) => `direct-message:reply:${id}`;

export class DirectMessageRedisDelivery {
  constructor(private readonly redis: RedisClient) {}

  private client() {
    if (!this.redis.isReady) throw new Error("Direct message delivery unavailable");
    return this.redis.withAbortSignal(AbortSignal.timeout(500));
  }

  async publish(delivery: DirectDelivery): Promise<void> {
    await this.client().set(key(delivery.messageId), JSON.stringify(delivery), { EX: deliveryTtl });
    // Notification contains no message text. The recipient's authenticated session must claim it.
    await this.client().publish(
      directMessageEventChannel,
      JSON.stringify({
        event: "direct-message.created",
        messageId: delivery.messageId,
        recipientMojangId: delivery.mojangId,
        proxyServerId: delivery.proxyServerId,
      }),
    );
  }

  async lookup(id: string): Promise<DirectDelivery | null> {
    const raw = await this.client().get(key(id));
    return raw ? (JSON.parse(raw) as DirectDelivery) : null;
  }

  async claim(delivery: DirectDelivery): Promise<boolean> {
    return (
      (await this.client().set(claimKey(delivery.messageId), delivery.networkSessionId, {
        NX: true,
        EX: deliveryTtl,
      })) === "OK"
    );
  }

  async acknowledge(delivery: DirectDelivery): Promise<boolean> {
    if ((await this.client().get(claimKey(delivery.messageId))) !== delivery.networkSessionId)
      return false;
    // One acknowledgement updates reply state for both participants. Repeated acknowledgements are idempotent.
    const result = await this.client().sendCommand([
      "EVAL",
      `
      if redis.call('EXISTS', KEYS[1]) == 1 then return 1 end
      redis.call('SET', KEYS[1], '1', 'EX', ARGV[1])
      redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[4])
      redis.call('SET', KEYS[3], ARGV[3], 'EX', ARGV[4])
      return 1
    `,
      "3",
      receiptKey(delivery.messageId),
      replyKey(delivery.senderPlayerId),
      replyKey(delivery.playerId),
      String(receiptTtl),
      delivery.playerId,
      delivery.senderPlayerId,
      String(replyTtl),
    ]);
    return Number(result) === 1;
  }

  async delivered(id: string): Promise<boolean> {
    return (await this.client().get(receiptKey(id))) === "1";
  }
  async lastCorrespondent(playerId: string): Promise<string | null> {
    return this.client().get(replyKey(playerId));
  }
}
