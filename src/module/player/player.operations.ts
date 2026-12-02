// Transport-independent player operation inputs. HTTP schemas validate and normalize
// requests into these shapes; internal callers can use the same operations directly.
export type MinecraftPlayerIdentityInput = {
  mojangId: string;
  username: string;
  serverId: string;
};

export type ListPlayersInput = {
  limit: number;
  offset: number;
  username?: string | undefined;
};

export type SearchPlayersInput = {
  q: string;
  limit: number;
  sensitive: boolean;
};

export type CreatePlayerInput = {
  id?: string | undefined;
  mojangId: string;
  username: string;
  flags: string;
  orbs?: string | undefined;
  chatChannel: string;
};

export type PlayerPatch = {
  username?: string | undefined;
  flags?: string | undefined;
  orbs?: string | undefined;
  chatChannel?: string | undefined;
  lastSeenAtMs?: string | null | undefined;
  lastServerId?: string | null | undefined;
};

export type ProfilePatch = {
  bio?: string | null | undefined;
  pronouns?: string | null | undefined;
  featuredBadgeId?: number | null | undefined;
  locale?: string | undefined;
};

export type ReplaceRankAssignmentInput = {
  source?: string | null | undefined;
  assignedByActorId: string | null;
};

export type AssignBadgeInput = {
  badgeId: number;
  source?: string | null | undefined;
};

export type AssignNicknameInput = {
  nickname: string;
  coverRankKey: string | null;
  meta?: unknown;
};
