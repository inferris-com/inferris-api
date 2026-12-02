import { ConflictError, NotFoundError } from "@/error/app-error.js";

export class PlayerUsernameConflictError extends ConflictError {
  constructor() {
    super({
      code: "PLAYER_USERNAME_CONFLICT",
      message: "That username is already associated with a different Minecraft identity.",
    });
  }
}

export class PlayerNotFoundError extends NotFoundError {
  readonly playerId: string;

  constructor(playerId: string) {
    super({
      code: "PLAYER_NOT_FOUND",
      message: "Player not found.",
    });

    this.playerId = playerId;
  }
}

export class PlayerNicknameNotFoundError extends NotFoundError {
  readonly playerId: string;

  constructor(playerId: string) {
    super({
      code: "PLAYER_NICKNAME_NOT_FOUND",
      message: "Active player nickname not found.",
    });

    this.playerId = playerId;
  }
}

export class PlayerAlreadyExistsError extends ConflictError {
  readonly playerId: string;

  constructor(playerId: string) {
    super({
      code: "PLAYER_ALREADY_EXISTS",
      message: "Player already exists.",
    });

    this.playerId = playerId;
  }
}

export class PlayerNicknameConflictError extends ConflictError {
  readonly nickname: string;

  constructor(nickname: string) {
    super({
      code: "PLAYER_NICKNAME_CONFLICT",
      message: "Player nickname is already active.",
    });

    this.nickname = nickname;
  }
}
