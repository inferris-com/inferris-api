import type { AuthRepository } from "@/module/auth/auth.repository.js";
import type {
  PlayerVisibilityRepository,
  VisibilitySubject,
} from "./player-visibility.repository.js";

export const visibilityPermissions = {
  vanish: "inferris.vanish.see",
  nickname: "inferris.nickname.see",
  friendBypass: "inferris.friends.bypass",
} as const;
export type Viewer = { playerId: string; actorId: string };
export type ViewerPolicy = Viewer & {
  revealVanish: boolean;
  revealNick: boolean;
  bypassFriendRequests: boolean;
};
export type PresentedPlayer = { username: string; actualUsername?: string; playerId?: string };
export type VisibleTarget = { subject: VisibilitySubject; presented: PresentedPlayer };

export class PlayerVisibilityService {
  constructor(
    private readonly repository: PlayerVisibilityRepository,
    private readonly auth: Pick<AuthRepository, "actorHasMinecraftPermission">,
  ) {}

  async policy(viewer: Viewer): Promise<ViewerPolicy> {
    const [revealVanish, revealNick, bypassFriendRequests] = await Promise.all([
      this.auth.actorHasMinecraftPermission(viewer.actorId, visibilityPermissions.vanish),
      this.auth.actorHasMinecraftPermission(viewer.actorId, visibilityPermissions.nickname),
      this.auth.actorHasMinecraftPermission(viewer.actorId, visibilityPermissions.friendBypass),
    ]);
    return { ...viewer, revealVanish, revealNick, bypassFriendRequests };
  }

  async subject(id: string) {
    return (await this.repository.byIds([id]))[0];
  }
  subjects(ids: string[]) {
    return this.repository.byIds(ids);
  }
  route(id: string) {
    return this.repository.route(id);
  }

  canSeeRealIdentity(viewer: ViewerPolicy, subject: VisibilitySubject): boolean {
    return !subject.nickname || viewer.revealNick || viewer.playerId === subject.id;
  }

  visibleOnline(
    viewer: ViewerPolicy,
    subject: VisibilitySubject,
    identity: "presented" | "actual" = "presented",
  ): boolean {
    return (
      subject.online &&
      (!subject.vanished || viewer.revealVanish || viewer.playerId === subject.id) &&
      (identity === "presented" || this.canSeeRealIdentity(viewer, subject))
    );
  }

  present(viewer: ViewerPolicy, subject: VisibilitySubject): PresentedPlayer {
    const reveal = this.canSeeRealIdentity(viewer, subject);
    return {
      username: subject.nickname ?? subject.username,
      ...(reveal ? { playerId: subject.id } : {}),
      ...(subject.nickname && reveal ? { actualUsername: subject.username } : {}),
    };
  }

  async resolve(
    viewer: ViewerPolicy,
    name: string,
    onlineOnly = true,
  ): Promise<VisibleTarget | undefined> {
    return this.selectTarget(viewer, await this.repository.byNames([name]), name, onlineOnly);
  }

  private selectTarget(
    viewer: ViewerPolicy,
    rows: VisibilitySubject[],
    name: string,
    onlineOnly: boolean,
  ): VisibleTarget | undefined {
    const normalized = name.toLowerCase();
    const candidates = rows.filter(
      (subject) =>
        (subject.nickname?.toLowerCase() === normalized ||
          (subject.username.toLowerCase() === normalized &&
            this.canSeeRealIdentity(viewer, subject))) &&
        (!subject.vanished || viewer.revealVanish || viewer.playerId === subject.id) &&
        (!onlineOnly || subject.online),
    );
    if (candidates.length !== 1) return undefined;
    const subject = candidates[0]!;
    return { subject, presented: this.present(viewer, subject) };
  }

  async resolveId(viewer: ViewerPolicy, id: string): Promise<VisibleTarget | undefined> {
    const subject = await this.subject(id);
    if (!subject || !this.visibleOnline(viewer, subject, "actual")) return undefined;
    return { subject, presented: this.present(viewer, subject) };
  }

  async complete(viewer: ViewerPolicy, prefix: string, limit: number): Promise<string[]> {
    const subjects = await this.repository.onlineMatches(
      prefix,
      viewer.revealVanish,
      viewer.revealNick,
      limit * 2,
    );
    const names = new Map<string, { name: string; ids: Set<string> }>();
    for (const subject of subjects) {
      if (subject.id === viewer.playerId || !this.visibleOnline(viewer, subject)) continue;
      for (const name of [
        subject.nickname ?? subject.username,
        ...(subject.nickname && viewer.revealNick ? [subject.username] : []),
      ]) {
        if (!name.toLowerCase().startsWith(prefix.toLowerCase())) continue;
        const entry = names.get(name.toLowerCase()) ?? { name, ids: new Set() };
        entry.ids.add(subject.id);
        names.set(name.toLowerCase(), entry);
      }
    }
    // Verify full resolution even if the initial search page omitted a collision.
    const candidates = [...names.values()]
      .filter((entry) => entry.ids.size === 1)
      .map((entry) => entry.name);
    const matches = await this.repository.byNames(candidates);
    return candidates
      .filter((name) => this.selectTarget(viewer, matches, name, true))
      .slice(0, limit);
  }

  acceptsRequests(id: string) {
    return this.repository.acceptsRequests(id);
  }
  setAcceptsRequests(id: string, accepts: boolean) {
    return this.repository.setAcceptsRequests(id, accepts);
  }
}
