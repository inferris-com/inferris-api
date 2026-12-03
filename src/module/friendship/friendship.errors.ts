import { ConflictError, NotFoundError, ValidationError } from "@/error/app-error.js";

export class FriendshipSelfError extends ValidationError {
  constructor() {
    super({ code: "FRIENDSHIP_SELF", message: "A player cannot befriend themselves." });
  }
}

export class FriendshipNotFoundError extends NotFoundError {
  constructor() {
    super({ code: "FRIENDSHIP_NOT_FOUND", message: "Friendship or request not found." });
  }
}

export class FriendshipTransitionError extends ConflictError {
  constructor(message: string) {
    super({ code: "FRIENDSHIP_TRANSITION_CONFLICT", message });
  }
}
