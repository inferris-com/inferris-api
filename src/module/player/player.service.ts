import { BadgeNotFoundError } from "@/module/badge/badge.errors.js";
import { RankNotFoundError } from "@/module/rank/rank.errors.js";
import {
  PlayerAlreadyExistsError,
  PlayerNicknameConflictError,
  PlayerNicknameNotFoundError,
  PlayerNotFoundError,
} from "./player.errors.js";
import {
  encodePlayerFlags,
  toBitmaskResponse,
  toPlayerFlagDefinitionResponse,
  UnknownPlayerFlagError,
} from "./player-flags.js";
import {
  toPlayerBadgeAssignmentResponse,
  toPlayerNicknameResponse,
  toPlayerProfileResponse,
  toPlayerRankAssignmentResponse,
  toPlayerResponse,
  toPlayerSearchResultResponse,
  toPlayerSummaryResponse,
  toVanishedPlayerResponse,
} from "./player.mapper.js";
import type {
  PlayerBadgeAssignmentResponse,
  PlayerFlagBitmaskResponse,
  PlayerFlagDefinitionResponse,
  PlayerNicknameResponse,
  PlayerProfileResponse,
  PlayerRankAssignmentResponse,
  PlayerResponse,
  PlayerSearchResultResponse,
  PlayerSummaryResponse,
  VanishedPlayerResponse,
} from "./player.response-types.js";
import type {
  CreatePlayerInput,
  AssignNicknameInput,
  ProfilePatch,
  AssignBadgeInput,
  ListPlayersInput,
  MinecraftPlayerIdentityInput,
  ReplaceRankAssignmentInput,
  SearchPlayersInput,
  PlayerPatch,
} from "./player.operations.js";
import type { PlayerEventPublisher } from "./player.publisher.js";
import type { PlayerRepository } from "./player.repository.js";
import { NotFoundError, ValidationError } from "@/error/app-error.js";

export class PlayerService {
  constructor(
    private readonly repository: PlayerRepository,
    private readonly publisher: PlayerEventPublisher,
  ) {}

  // Player identity
  async ensureMinecraftPlayerIdentity(input: MinecraftPlayerIdentityInput) {
    return this.repository.ensureMinecraftPlayerIdentity(input);
  }

  async getPlayerIdentityByMojangId(mojangId: string) {
    return this.repository.getPlayerIdentityByMojangId(mojangId);
  }

  // Player management
  async listPlayers(query: ListPlayersInput): Promise<PlayerSummaryResponse[]> {
    const players = await this.repository.listPlayers(query);
    return players.map(toPlayerSummaryResponse);
  }

  async searchPlayers(query: SearchPlayersInput): Promise<PlayerSearchResultResponse[]> {
    const players = await this.repository.searchPlayers(query);
    return players.map(toPlayerSearchResultResponse);
  }

  async getPlayer(id: string): Promise<PlayerResponse> {
    const player = await this.repository.findPlayerById(id);

    if (!player) {
      throw new PlayerNotFoundError(id);
    }

    return toPlayerResponse(player);
  }

  async getPlayerByMojangId(mojangId: string): Promise<PlayerResponse> {
    const identity = await this.repository.getPlayerIdentityByMojangId(mojangId);

    if (!identity) {
      throw new PlayerNotFoundError(mojangId);
    }

    return this.getPlayer(identity.id);
  }

  async createPlayer(input: CreatePlayerInput): Promise<PlayerResponse> {
    const result = await this.repository.createPlayer(input);

    if (result.status === "player_exists") {
      throw new PlayerAlreadyExistsError(input.mojangId);
    }

    return toPlayerResponse(result.player);
  }

  async updatePlayer(id: string, input: PlayerPatch): Promise<PlayerResponse> {
    const player = await this.repository.updatePlayer(id, input);

    if (!player) {
      throw new PlayerNotFoundError(id);
    }

    return toPlayerResponse(player);
  }

  async deletePlayer(id: string): Promise<void> {
    const deleted = await this.repository.deletePlayer(id);

    if (deleted === "player_not_found") {
      throw new PlayerNotFoundError(id);
    }
    if (deleted === "deleted_vanished") {
      await this.publisher.publish({ event: "vanish.changed", playerId: id, vanished: false });
    }
  }

  // Vanish state
  async listVanishedPlayers(): Promise<VanishedPlayerResponse[]> {
    const players = await this.repository.listVanishedPlayers();
    return players.map(toVanishedPlayerResponse);
  }

  async setPlayerVanished(playerId: string, vanished: boolean): Promise<void> {
    const result = await this.repository.setPlayerVanished(playerId, vanished);
    if (result === "player_not_found") {
      throw new PlayerNotFoundError(playerId);
    }
    if (result === "changed") {
      await this.publisher.publish({ event: "vanish.changed", playerId, vanished });
    }
  }

  // Player profiles
  async getProfile(playerId: string): Promise<PlayerProfileResponse> {
    const player = await this.repository.profiles.find(playerId);

    if (!player) {
      throw new PlayerNotFoundError(playerId);
    }

    return toPlayerProfileResponse(player);
  }

  async updateProfile(id: string, input: ProfilePatch): Promise<PlayerProfileResponse> {
    const player = await this.repository.profiles.update(id, input);

    if (!player) {
      throw new PlayerNotFoundError(id);
    }
    return toPlayerProfileResponse(player);
  }

  // Player flags
  async listFlagDefinitions(query: {
    includeInactive: boolean;
  }): Promise<PlayerFlagDefinitionResponse[]> {
    const definitions = await this.repository.listFlagDefinitions(query.includeInactive);

    return definitions.map(toPlayerFlagDefinitionResponse);
  }

  async setFlagAssignment(playerId: string, flagKey: string, assigned: boolean): Promise<void> {
    const key = flagKey.trim().toUpperCase();
    const result = await this.repository.setFlagAssignment(playerId, key, assigned);
    if (result === "player_not_found") throw new PlayerNotFoundError(playerId);
    if (result === "flag_not_found") {
      throw new NotFoundError({
        code: "PLAYER_FLAG_NOT_FOUND",
        message: "Player flag definition not found.",
        details: { flagKey: key },
      });
    }
    if (result === "flag_derived" || result === "flag_inactive") {
      throw new ValidationError({
        code: result === "flag_derived" ? "PLAYER_FLAG_DERIVED" : "PLAYER_FLAG_INACTIVE",
        message:
          result === "flag_derived"
            ? "Derived flags cannot be explicitly assigned or removed."
            : "Inactive flags cannot be assigned.",
        details: { flagKey: key },
      });
    }
  }

  async encodeFlags(query: {
    includeInactive: boolean;
    flags: string[];
  }): Promise<PlayerFlagBitmaskResponse> {
    const definitions = await this.repository.listFlagDefinitions(query.includeInactive);

    try {
      return toBitmaskResponse(definitions, encodePlayerFlags(definitions, query.flags));
    } catch (error) {
      if (error instanceof UnknownPlayerFlagError) {
        throw new ValidationError({
          code: "UNKNOWN_PLAYER_FLAG",
          message: error.message,
          details: {
            flagKey: error.flagKey,
            knownFlags: error.knownFlags,
          },
        });
      }

      throw error;
    }
  }

  async decodeFlags(query: {
    includeInactive: boolean;
    value: string;
  }): Promise<PlayerFlagBitmaskResponse> {
    const definitions = await this.repository.listFlagDefinitions(query.includeInactive);

    return toBitmaskResponse(definitions, BigInt(query.value));
  }

  // Rank assignments
  async updateRankAssignment(
    playerId: string,
    groupKey: string,
    rankKey: string,
    input: ReplaceRankAssignmentInput,
  ): Promise<PlayerRankAssignmentResponse> {
    const assignment = await this.repository.assignments.replaceRank(
      playerId,
      groupKey,
      rankKey,
      input,
    );

    if (!assignment) {
      throw new PlayerNotFoundError(playerId);
    }

    return toPlayerRankAssignmentResponse(assignment);
  }

  async deleteRankAssignment(playerId: string, groupKey: string, rankKey: string): Promise<void> {
    const result = await this.repository.assignments.deleteRank(playerId, groupKey, rankKey);

    if (result === "player_not_found") {
      throw new PlayerNotFoundError(playerId);
    }
    if (result === "assignment_not_found") {
      throw new NotFoundError({
        code: "PLAYER_RANK_ASSIGNMENT_NOT_FOUND",
        message: "Player rank assignment not found.",
        details: { playerId, groupKey, rankKey },
      });
    }
  }

  // Badge assignments
  async listBadgeAssignments(playerId: string): Promise<PlayerBadgeAssignmentResponse[]> {
    const badges = await this.repository.assignments.listBadges(playerId);

    if (!badges) {
      throw new PlayerNotFoundError(playerId);
    }

    return badges.map(toPlayerBadgeAssignmentResponse);
  }

  async createBadgeAssignment(
    playerId: string,
    input: AssignBadgeInput,
  ): Promise<PlayerBadgeAssignmentResponse> {
    const result = await this.repository.assignments.assignBadge(playerId, input);

    if (result.status === "player_not_found") {
      throw new PlayerNotFoundError(playerId);
    }

    if (result.status === "badge_not_found") {
      throw new BadgeNotFoundError(input.badgeId);
    }

    return toPlayerBadgeAssignmentResponse(result.badge);
  }

  async deleteBadgeAssignment(playerId: string, badgeId: number): Promise<void> {
    const result = await this.repository.assignments.deleteBadge(playerId, badgeId);

    if (result.status === "player_not_found") {
      throw new PlayerNotFoundError(playerId);
    }

    if (result.status === "badge_not_found") {
      throw new BadgeNotFoundError(badgeId);
    }
  }

  // Nicknames
  async listNicknames(playerId: string): Promise<PlayerNicknameResponse[]> {
    const nicknames = await this.repository.nicknames.list(playerId);

    if (!nicknames) {
      throw new PlayerNotFoundError(playerId);
    }

    return nicknames.map(toPlayerNicknameResponse);
  }

  async assignNickname(
    playerId: string,
    input: AssignNicknameInput,
  ): Promise<PlayerNicknameResponse> {
    const result = await this.repository.nicknames.assign(playerId, input);

    if (result.status === "player_not_found") {
      throw new PlayerNotFoundError(playerId);
    }

    if (result.status === "rank_not_found") {
      throw new RankNotFoundError(input.coverRankKey ?? "");
    }

    if (result.status === "nickname_conflict") {
      throw new PlayerNicknameConflictError(input.nickname);
    }

    return toPlayerNicknameResponse(result.nickname);
  }

  async revokeActiveNickname(
    playerId: string,
    revokedByActorId: string,
  ): Promise<PlayerNicknameResponse> {
    const result = await this.repository.nicknames.revoke(playerId, revokedByActorId);

    if (result.status === "player_not_found") {
      throw new PlayerNotFoundError(playerId);
    }

    if (result.status === "nickname_not_found") {
      throw new PlayerNicknameNotFoundError(playerId);
    }

    return toPlayerNicknameResponse(result.nickname);
  }
}
