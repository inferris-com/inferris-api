import type { PlayerFlagDefinition } from "./player-flags.js";
import type {
  AssignBadgeInput,
  AssignNicknameInput,
  CreatePlayerInput,
  ListPlayersInput,
  MinecraftPlayerIdentityInput,
  PlayerPatch,
  ProfilePatch,
  ReplaceRankAssignmentInput,
  SearchPlayersInput,
} from "./player.operations.js";
import type {
  PlayerBadgeRow,
  PlayerDetailsRecord,
  PlayerIdentityRecord,
  PlayerNicknameRecord,
  PlayerProfileRow,
  PlayerRankRow,
  PlayerSearchRecord,
  PlayerSummaryRecord,
  VanishedPlayerRecord,
} from "./player.records.js";

export type CreatePlayerResult =
  { status: "created"; player: PlayerDetailsRecord } | { status: "player_exists" };

export type CreateBadgeAssignmentResult =
  | { status: "player_not_found" }
  | { status: "badge_not_found" }
  | { status: "assigned"; badge: PlayerBadgeRow };

export type DeleteBadgeAssignmentResult =
  { status: "player_not_found" } | { status: "badge_not_found" } | { status: "deleted" };

export type AssignNicknameResult =
  | { status: "player_not_found" }
  | { status: "rank_not_found" }
  | { status: "nickname_conflict" }
  | { status: "assigned"; nickname: PlayerNicknameRecord };

export type RevokeNicknameResult =
  | { status: "player_not_found" }
  | { status: "nickname_not_found" }
  | { status: "revoked"; nickname: PlayerNicknameRecord };

export interface PlayerProfileRepository {
  find(playerId: string): Promise<PlayerProfileRow | null>;
  update(playerId: string, input: ProfilePatch): Promise<PlayerProfileRow | null>;
}

export interface PlayerAssignmentRepository {
  replaceRank(
    playerId: string,
    groupKey: string,
    rankKey: string,
    input: ReplaceRankAssignmentInput,
  ): Promise<PlayerRankRow | null>;
  deleteRank(
    playerId: string,
    groupKey: string,
    rankKey: string,
  ): Promise<"deleted" | "player_not_found" | "assignment_not_found">;
  listBadges(playerId: string): Promise<PlayerBadgeRow[] | null>;
  assignBadge(playerId: string, input: AssignBadgeInput): Promise<CreateBadgeAssignmentResult>;
  deleteBadge(playerId: string, badgeId: number): Promise<DeleteBadgeAssignmentResult>;
}

export interface PlayerNicknameRepository {
  list(playerId: string): Promise<PlayerNicknameRecord[] | null>;
  assign(playerId: string, input: AssignNicknameInput): Promise<AssignNicknameResult>;
  revoke(playerId: string, revokedByActorId: string): Promise<RevokeNicknameResult>;
}

export interface PlayerRepository {
  readonly profiles: PlayerProfileRepository;
  readonly assignments: PlayerAssignmentRepository;
  readonly nicknames: PlayerNicknameRepository;

  ensureMinecraftPlayerIdentity(input: MinecraftPlayerIdentityInput): Promise<PlayerIdentityRecord>;
  getPlayerIdentityByMojangId(mojangId: string): Promise<PlayerIdentityRecord | undefined>;
  listPlayers(query: ListPlayersInput): Promise<PlayerSummaryRecord[]>;
  searchPlayers(query: SearchPlayersInput): Promise<PlayerSearchRecord[]>;
  findPlayerById(id: string): Promise<PlayerDetailsRecord | null>;
  createPlayer(input: CreatePlayerInput): Promise<CreatePlayerResult>;
  updatePlayer(id: string, input: PlayerPatch): Promise<PlayerDetailsRecord | null>;
  deletePlayer(id: string): Promise<"deleted" | "deleted_vanished" | "player_not_found">;
  listVanishedPlayers(): Promise<VanishedPlayerRecord[]>;
  setPlayerVanished(
    playerId: string,
    vanished: boolean,
  ): Promise<"changed" | "unchanged" | "player_not_found">;
  listFlagDefinitions(includeInactive: boolean): Promise<PlayerFlagDefinition[]>;
  setFlagAssignment(
    playerId: string,
    flagKey: string,
    assigned: boolean,
  ): Promise<"updated" | "player_not_found" | "flag_not_found" | "flag_derived" | "flag_inactive">;
}
