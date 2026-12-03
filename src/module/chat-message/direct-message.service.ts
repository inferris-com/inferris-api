import { setTimeout as sleep } from "node:timers/promises";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/error/app-error.js";
import { moderateDirectMessage } from "./direct-message.moderation.js";
import { logger } from "@/logger.js";
import type { AuthContext } from "@/module/auth/auth.types.js";
import type { MessagePolicy, SendDirectMessageInput } from "./http/direct-message.schemas.js";
import type { DirectMessageRepository } from "./direct-message.repository.js";
import type {
  DirectDelivery,
  DirectMessageRedisDelivery,
} from "./direct-message.redis-delivery.js";

export type DirectSession = NonNullable<AuthContext["minecraftSession"]> & { actorId: string };
const unavailable = () =>
  new NotFoundError({
    code: "DIRECT_RECIPIENT_UNAVAILABLE",
    message: "That player is unavailable for direct messages.",
  });
const invalidDelivery = () =>
  new NotFoundError({
    code: "DIRECT_DELIVERY_UNAVAILABLE",
    message: "This delivery is unavailable.",
  });

export class DirectMessageService {
  constructor(
    private readonly repo: DirectMessageRepository,
    private readonly delivery: DirectMessageRedisDelivery,
  ) {}

  async send(session: DirectSession, input: SendDirectMessageInput) {
    const viewer = await this.repo.visibility.policy(session);
    const reply =
      !input.recipientName && !input.recipientPlayerId
        ? await this.delivery.lastCorrespondent(session.playerId)
        : null;
    if (!input.recipientName && !input.recipientPlayerId && !reply)
      throw new ValidationError({
        code: "DIRECT_NO_CORRESPONDENT",
        message: "You have nobody to reply to yet.",
      });
    const target = input.recipientPlayerId
      ? await this.repo.visibility.resolveId(viewer, input.recipientPlayerId.toLowerCase())
      : await this.repo.visibility.resolve(viewer, input.recipientName ?? reply!.name);
    if (!target || (reply && target.subject.id !== reply.playerId)) throw unavailable();
    const otherId = target.subject.id;
    if (otherId === session.playerId)
      throw new ValidationError({ code: "DIRECT_SELF", message: "You cannot message yourself." });
    const [sender, senderRoute] = await Promise.all([
      this.repo.player(session.playerId),
      this.repo.route(session.playerId),
    ]);
    if (
      !sender ||
      sender.actorId !== session.actorId ||
      senderRoute?.networkSessionId !== session.networkSessionId ||
      senderRoute.proxyServerId !== session.proxyServerId
    ) {
      throw new ForbiddenError({
        code: "DIRECT_SESSION_UNAVAILABLE",
        message: "Your network session is unavailable. Please reconnect.",
      });
    }
    if (await this.repo.muted(session.actorId))
      throw new ForbiddenError({
        code: "DIRECT_MUTED",
        message: "You cannot send messages while muted or banned.",
      });
    const [recipient, route, allowed] = await Promise.all([
      this.repo.player(otherId),
      this.repo.route(otherId),
      this.repo.mayContact(session.playerId, otherId),
    ]);
    if (!recipient || !route || !allowed) throw unavailable();
    const saved = await this.repo.persist({
      actorId: session.actorId,
      recipientActorId: recipient.actorId,
      originServerId: session.proxyServerId,
      producerMessageId: input.producerMessageId.toLowerCase(),
      message: input.message,
      moderation: moderateDirectMessage(input.message),
    });
    if (!saved)
      throw new ConflictError({
        code: "DIRECT_PRODUCER_CONFLICT",
        message: "Message identifier already in use.",
      });
    if (saved.verdict === "deny")
      return {
        messageId: saved.id,
        recipientPlayerId: target.presented.playerId,
        recipientUsername: target.presented.username,
        recipientActualUsername: target.presented.actualUsername,
        delivery: "blocked" as const,
      };
    let confirmed = false;
    try {
      if (saved.created)
        await this.delivery.publish({
          ...route,
          messageId: saved.id,
          senderPlayerId: session.playerId,
          recipientName: target.presented.username,
        });
      // Bound the wait: a missing subscriber/disconnect must never be represented as successful delivery.
      const deadline = Date.now() + 2000;
      confirmed = await this.delivery.delivered(saved.id);
      while (!confirmed && saved.created && Date.now() < deadline) {
        await sleep(100);
        confirmed = await this.delivery.delivered(saved.id);
      }
    } catch (error) {
      logger.warn({ err: error, messageId: saved.id }, "Direct message delivery unconfirmed");
    }
    return {
      messageId: saved.id,
      recipientPlayerId: target.presented.playerId,
      recipientUsername: target.presented.username,
      recipientActualUsername: target.presented.actualUsername,
      delivery: confirmed ? ("delivered" as const) : ("unconfirmed" as const),
    };
  }

  private async deliveryFor(session: DirectSession, messageId: string): Promise<DirectDelivery> {
    const delivery = await this.delivery.lookup(messageId);
    if (
      !delivery ||
      delivery.playerId !== session.playerId ||
      delivery.proxyServerId !== session.proxyServerId ||
      delivery.networkSessionId !== session.networkSessionId
    )
      throw invalidDelivery();
    return delivery;
  }

  async claim(session: DirectSession, messageId: string) {
    const delivery = await this.deliveryFor(session, messageId);
    const row = await this.repo.message(messageId);
    if (
      !row ||
      row.recipientActorId !== session.actorId ||
      row.senderPlayerId !== delivery.senderPlayerId ||
      (await this.repo.muted(row.senderActorId)) ||
      !(await this.repo.mayContact(row.senderPlayerId, session.playerId))
    )
      throw invalidDelivery();
    const sender = await this.repo.visibility.subject(row.senderPlayerId);
    if (!sender) throw invalidDelivery();
    const senderPolicy = await this.repo.visibility.policy({
      playerId: sender.id,
      actorId: sender.actorId,
    });
    const recipient = await this.repo.visibility.resolve(senderPolicy, delivery.recipientName);
    if (recipient?.subject.id !== session.playerId) throw invalidDelivery();
    const presented = this.repo.visibility.present(
      await this.repo.visibility.policy(session),
      sender,
    );
    if (!(await this.delivery.claim(delivery, presented.username))) throw invalidDelivery();
    return {
      messageId: row.id,
      senderPlayerId: presented.playerId,
      senderUsername: presented.username,
      senderActualUsername: presented.actualUsername,
      message: row.message,
    };
  }

  async acknowledge(session: DirectSession, messageId: string): Promise<void> {
    const delivery = await this.deliveryFor(session, messageId);
    if (!(await this.delivery.acknowledge(delivery))) throw invalidDelivery();
  }

  async preferences(playerId: string) {
    return { policy: await this.repo.policy(playerId) };
  }
  async setPreferences(playerId: string, policy: MessagePolicy) {
    await this.repo.setPolicy(playerId, policy);
    return { policy };
  }
  async ignores(playerId: string, limit: number, offset: number) {
    return this.repo.ignores(playerId, limit, offset);
  }
  async setIgnore(playerId: string, otherId: string, enabled: boolean) {
    otherId = otherId.toLowerCase();
    if (playerId === otherId)
      throw new ValidationError({ code: "DIRECT_SELF", message: "You cannot ignore yourself." });
    if (enabled && !(await this.repo.player(otherId))) throw unavailable();
    await this.repo.ignore(playerId, otherId, enabled);
  }
}
