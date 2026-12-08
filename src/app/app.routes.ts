import { createAnnouncementsRouter } from "@/module/announcements/http/announcements.route.js";
import { createPlayerSocialRouter } from "@/module/player/visibility/http/player-social.route.js";
import { createDirectMessageRouter } from "@/module/chat-message/http/direct-message.route.js";
import { createFriendshipRouter } from "@/module/friendship/http/friendship.route.js";
import { createIssuesRouter } from "@/module/issues/issues.route.js";
import type { Express, RequestHandler } from "express";

import { createAccountRouter } from "@/module/argus/account/account.route.js";
import { createActorRouter } from "@/module/actor/http/actor.route.js";
import { createArgusAlertRouter } from "@/module/argus/alert/argus-alert.route.js";
import { createArgusDmRouter } from "@/module/argus/direct-messages/argus-dm.route.js";
import { createArgusUserRouter } from "@/module/argus/argus-user/argus-user.route.js";
import { createAuthRouter } from "@/module/auth/auth.route.js";
import { createAuditLogRouter } from "@/module/audit-log/audit-log.route.js";
import { createBadgeRouter } from "@/module/badge/badge.route.js";
import { createChatMessageRouter } from "@/module/chat-message/http/chat-message.route.js";
import { createGroupRouter } from "@/module/group/group.route.js";
import { createMetricsRouter } from "@/module/metrics/metrics.route.js";
import { createModCaseRouter } from "@/module/mod-case/mod-case.route.js";
import { createPermissionRouter } from "@/module/permission/permission.route.js";
import { createPlayerSessionRouter } from "@/module/player-session/player-session.route.js";
import { createPlayerRouter } from "@/module/player/http/player.route.js";
import { createPunishmentRouter } from "@/module/punishment/http/punishment.route.js";
import { createRankRouter } from "@/module/rank/rank.route.js";
import { createReportRouter } from "@/module/report/report.route.js";
import { createServerInstanceRouter } from "@/module/server-instance/http/server-instance.route.js";
import { createServerRouter } from "@/module/server/http/server.route.js";
import { createStaffPrivilegeRouter } from "@/module/staff-privilege/staff-privilege.route.js";
import { createWatchlistRouter } from "@/module/watchlist/watchlist.route.js";
import type { AppDependencies } from "@/app/app.dependencies.js";

export function registerAppRoutes(app: Express, dependencies: AppDependencies): void {
  const { authRepository, rateLimit, services } = dependencies;

  app.use(
    "/auth/login",
    rateLimit({ name: "auth-login", subject: "ip", maxRequests: 10, windowMs: 60_000 }),
  );
  app.use(
    "/auth/refresh",
    rateLimit({ name: "auth-refresh", subject: "ip", maxRequests: 30, windowMs: 60_000 }),
  );
  app.use(
    "/auth/logout",
    rateLimit({ name: "auth-logout", subject: "ip", maxRequests: 30, windowMs: 60_000 }),
  );

  const generalRateLimit = rateLimit({
    name: "api-general",
    subject: "principal",
    // Servers may multiplex requests for many players under one credential.
    maxRequests: 12_000,
    windowMs: 60_000,
  });
  const authenticateRequest: RequestHandler = (req, res, next) => {
    return dependencies.authenticateRequest(req, res, (error?: unknown) => {
      if (error) {
        next(error);
        return;
      }
      void generalRateLimit(req, res, next);
    });
  };

  app.use("/auth", createAuthRouter(services.auth, authenticateRequest));
  app.use("/account", authenticateRequest, createAccountRouter(services.account));
  app.use(
    "/friends",
    authenticateRequest,
    createFriendshipRouter(services.friendship, authRepository),
  );
  app.use(
    "/social",
    authenticateRequest,
    createPlayerSocialRouter(services.playerSocial, authRepository, rateLimit),
  );
  app.use("/players", authenticateRequest, createPlayerRouter(services.player, authRepository));
  app.use("/groups", authenticateRequest, createGroupRouter(services.group, authRepository));
  app.use("/ranks", authenticateRequest, createRankRouter(services.rank, authRepository));
  app.use("/badges", authenticateRequest, createBadgeRouter(services.badge, authRepository));
  app.use(
    "/staff-privileges",
    authenticateRequest,
    createStaffPrivilegeRouter(services.staffPrivilege, authRepository),
  );
  app.use(
    "/argus-users",
    authenticateRequest,
    createArgusUserRouter(services.argusUser, authRepository),
  );
  app.use(
    "/argus-alerts",
    authenticateRequest,
    createArgusAlertRouter(services.argusAlert, authRepository),
  );
  app.use("/argus-dms", authenticateRequest, createArgusDmRouter(services.argusDm, authRepository));
  app.use(
    "/audit-logs",
    authenticateRequest,
    createAuditLogRouter(services.auditLog, authRepository),
  );
  app.use(
    "/network-sessions",
    authenticateRequest,
    createPlayerSessionRouter(services.playerSession, authRepository),
  );
  app.use("/actors", authenticateRequest, createActorRouter(services.actor, authRepository));
  app.use("/servers", authenticateRequest, createServerRouter(services.server, authRepository));
  app.use(
    "/server-instances",
    authenticateRequest,
    createServerInstanceRouter(services.serverInstance, authRepository),
  );
  app.use(
    "/permissions",
    authenticateRequest,
    createPermissionRouter(services.permission, authRepository),
  );
  app.use(
    "/punishments",
    authenticateRequest,
    createPunishmentRouter(services.punishment, authRepository),
  );
  app.use("/issues", authenticateRequest, createIssuesRouter(services.issues, authRepository));
  app.use(
    "/announcements",
    authenticateRequest,
    createAnnouncementsRouter(services.announcements, authRepository, rateLimit),
  );
  app.use("/reports", authenticateRequest, createReportRouter(services.report, authRepository));
  app.use(
    "/watchlist",
    authenticateRequest,
    createWatchlistRouter(services.watchlist, authRepository),
  );
  app.use("/mod-cases", authenticateRequest, createModCaseRouter(services.modCase, authRepository));
  app.use(
    "/chat-messages/direct",
    authenticateRequest,
    createDirectMessageRouter(
      services.directMessage,
      services.chatMessage,
      authRepository,
      rateLimit,
    ),
  );
  app.use(
    "/chat-messages",
    authenticateRequest,
    createChatMessageRouter(services.chatMessage, authRepository),
  );
  app.use("/metrics", authenticateRequest, createMetricsRouter(services.metrics, authRepository));
}
