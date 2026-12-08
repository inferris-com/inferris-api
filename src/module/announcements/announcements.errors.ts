import { NotFoundError, ServiceUnavailableError, ValidationError } from "@/error/app-error.js";

export class NoticeNotFoundError extends NotFoundError {
  constructor(id: string) {
    super({ code: "NOTICE_NOT_FOUND", message: "Notice not found.", details: { id } });
  }
}

export class NoticeActorNotFoundError extends ValidationError {
  constructor() {
    super({ code: "NOTICE_ACTOR_NOT_FOUND", message: "The notice creator no longer exists." });
  }
}

export class AlertDeliveryUnavailableError extends ServiceUnavailableError {
  constructor(cause: unknown) {
    super({
      code: "ALERT_DELIVERY_UNAVAILABLE",
      message: "Network alert publication could not be confirmed.",
      cause,
    });
  }
}
