import type { Selectable } from "kysely";

import type {
  PlayerBadges,
  PlayerNicknames,
  PlayerProfiles,
  PlayerRanks,
  Players,
} from "@/db/types.js";
import type { PlayerFlagDefinition } from "@/module/player/player-flags.js";
import type {
  CreatePlayerBody,
  CreatePlayerBadgeAssignmentBody,
  ListPlayersQuery,
  ReplaceRankAssignmentInput,
  SearchPlayersQuery,
  UpdatePlayerBody,
  UpdateProfileBody,
} from "@/module/player/player.schemas.js";

export type PlayerIdentityRecord = Pick<
  Selectable<Players>,
  "id" | "mojang_id" | "actor_id" | "username"
>;

export type MinecraftPlayerIdentityInput = {
  mojangId: string;
  username: string;
  serverId: string;
};

export type AssignNicknameInput = {
  nickname: string;
  coverRankKey: string | null;
  meta?: unknown;
};

export type PlayerSummaryRecord = Pick<
  Selectable<Players>,
  "id" | "mojang_id" | "actor_id" | "username" | "flags" | "orbs" | "active_channel_key"
>;

export type PlayerSearchRecord = Pick<
  Selectable<Players>,
  "id" | "mojang_id" | "actor_id" | "username" | "deleted_at_ms"
> & {
  active_nickname: string | null;
  active_nickname_cover_rank_key: string | null;
};

export type PlayerRecord = Pick<
  Selectable<Players>,
  | "id"
  | "mojang_id"
  | "actor_id"
  | "username"
  | "flags"
  | "orbs"
  | "active_channel_key"
  | "last_server_id"
  | "created_at_ms"
  | "last_seen_at_ms"
> & {
  active_nickname: string | null;
  active_nickname_cover_rank_key: string | null;
};

export type PlayerProfileRecord = Pick<
  Selectable<PlayerProfiles>,
  "bio" | "pronouns" | "featured_badge_id" | "locale" | "preferences"
>;

export type PlayerRankAssignmentRecord = Pick<Selectable<PlayerRanks>, "group_key" | "rank_key">;

export type PlayerBadgeAssignmentRecord = Pick<Selectable<PlayerBadges>, "badge_id">;
export type PlayerNicknameRecord = Selectable<PlayerNicknames>;

export type PlayerDetailsRecord = {
  player: PlayerRecord;
  profile: PlayerProfileRecord | null;
  rankAssignments: PlayerRankAssignmentRecord[];
  badgeAssignments: PlayerBadgeAssignmentRecord[];
};

export type CreatePlayerResult =
  | { status: "created"; player: PlayerDetailsRecord }
  | { status: "player_exists" };

export type PlayerRankRow = Selectable<PlayerRanks>;
export type PlayerBadgeRow = Selectable<PlayerBadges>;
export type PlayerProfileRow = Selectable<PlayerProfiles>;

export type CreateBadgeAssignmentResult =
  | { status: "player_not_found" }
  | { status: "badge_not_found" }
  | { status: "assigned"; badge: PlayerBadgeRow };

export type DeleteBadgeAssignmentResult =
  | { status: "player_not_found" }
  | { status: "badge_not_found" }
  | { status: "deleted" };

export type AssignNicknameResult =
  | { status: "player_not_found" }
  | { status: "rank_not_found" }
  | { status: "nickname_conflict" }
  | { status: "assigned"; nickname: PlayerNicknameRecord };

export type RevokeNicknameResult =
  | { status: "player_not_found" }
  | { status: "nickname_not_found" }
  | { status: "revoked"; nickname: PlayerNicknameRecord };

export interface PlayerRepository {
  // Player identity
  ensureMinecraftPlayerIdentity(input: MinecraftPlayerIdentityInput): Promise<PlayerIdentityRecord>;
  getPlayerIdentityByMojangId(mojangId: string): Promise<PlayerIdentityRecord | undefined>;

  // Player management
  listPlayers(query: ListPlayersQuery): Promise<PlayerSummaryRecord[]>;
  searchPlayers(query: SearchPlayersQuery): Promise<PlayerSearchRecord[]>;
  findPlayerById(id: string): Promise<PlayerDetailsRecord | null>;
  createPlayer(input: CreatePlayerBody): Promise<CreatePlayerResult>;
  updatePlayer(id: string, input: UpdatePlayerBody): Promise<PlayerDetailsRecord | null>;
  deletePlayer(id: string): Promise<boolean>;

  // Player profiles
  findProfileByPlayerId(id: string): Promise<PlayerProfileRow | null>;
  updateProfile(id: string, input: UpdateProfileBody): Promise<PlayerProfileRow>;

  // Player flags
  listFlagDefinitions(includeInactive: boolean): Promise<PlayerFlagDefinition[]>;

  // Rank assignments
  replaceRankAssignment(
    playerId: string,
    groupKey: string,
    rankKey: string,
    input: ReplaceRankAssignmentInput,
  ): Promise<PlayerRankRow | null | undefined>;
  deleteRankAssignment(playerId: string, groupKey: string, rankKey: string): Promise<boolean>;

  // Badge assignments
  listBadgeAssignments(playerId: string): Promise<PlayerBadgeRow[] | null>;
  createBadgeAssignment(
    playerId: string,
    input: CreatePlayerBadgeAssignmentBody,
  ): Promise<CreateBadgeAssignmentResult>;
  deleteBadgeAssignment(playerId: string, badgeId: number): Promise<DeleteBadgeAssignmentResult>;

  // Nicknames
  listNicknames(playerId: string): Promise<PlayerNicknameRecord[] | null>;
  assignNickname(playerId: string, input: AssignNicknameInput): Promise<AssignNicknameResult>;
  revokeActiveNickname(playerId: string, revokedByActorId: string): Promise<RevokeNicknameResult>;
}
