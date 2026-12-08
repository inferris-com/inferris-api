import { ForbiddenError, NotFoundError } from "@/error/app-error.js";
import type { FriendshipService } from "@/module/friendship/friendship.service.js";
import type { ListFriendshipsInput } from "@/module/friendship/friendship.operations.js";
import type { FriendshipAction } from "@/module/friendship/friendship.records.js";
import type { FriendshipResponse } from "@/module/friendship/friendship.response-types.js";
import type { PlayerVisibilityService, Viewer } from "./player-visibility.service.js";

const notFound = () =>
  new NotFoundError({ code: "SOCIAL_PLAYER_NOT_FOUND", message: "Player not found." });
const notAccepting = () =>
  new ForbiddenError({
    code: "FRIEND_REQUEST_NOT_ACCEPTED",
    message: "This player is not accepting friend requests.",
  });

export class PlayerSocialService {
  constructor(
    private readonly visibility: PlayerVisibilityService,
    private readonly friends: FriendshipService,
  ) {}

  async complete(viewer: Viewer, prefix: string, limit: number) {
    return this.visibility.complete(await this.visibility.policy(viewer), prefix, limit);
  }

  async list(viewer: Viewer, query: ListFriendshipsInput) {
    const [policy, page] = await Promise.all([
      this.visibility.policy(viewer),
      this.friends.list(viewer.playerId, query),
    ]);
    const subjects = new Map(
      (await this.visibility.subjects(page.data.map((row) => row.otherPlayerId))).map((subject) => [
        subject.id,
        subject,
      ]),
    );
    return {
      ...page,
      data: page.data.map((row) => {
        const subject = subjects.get(row.otherPlayerId);
        return {
          ...row,
          username: subject?.username ?? "Unknown player",
          online: !!subject && this.visibility.visibleOnline(policy, subject, "actual"),
        };
      }),
    };
  }

  async request(viewer: Viewer, name: string): Promise<FriendshipResponse | null> {
    const policy = await this.visibility.policy(viewer);
    const target = await this.visibility.resolve(policy, name, false);
    if (!target) throw notFound();
    // A persistent relationship must never associate a public alias with its underlying identity.
    if (!this.visibility.canSeeRealIdentity(policy, target.subject)) throw notAccepting();
    const sender = await this.visibility.subject(viewer.playerId);
    if (!sender) throw notFound();
    if (sender.nickname) {
      const recipientPolicy = await this.visibility.policy({
        playerId: target.subject.id,
        actorId: target.subject.actorId,
      });
      if (!this.visibility.canSeeRealIdentity(recipientPolicy, sender)) throw notAccepting();
    }
    if (!(await this.visibility.acceptsRequests(target.subject.id)) && !policy.bypassFriendRequests)
      throw notAccepting();
    return this.friends.mutate(viewer.playerId, target.subject.id, "request");
  }

  mutate(viewer: Viewer, otherId: string, action: Exclude<FriendshipAction, "request">) {
    return this.friends.mutate(viewer.playerId, otherId, action);
  }

  async preferences(viewer: Viewer) {
    return { acceptsRequests: await this.visibility.acceptsRequests(viewer.playerId) };
  }

  async setPreferences(viewer: Viewer, acceptsRequests: boolean) {
    await this.visibility.setAcceptsRequests(viewer.playerId, acceptsRequests);
    return { acceptsRequests };
  }
}
