import { type RequestHandler, Router } from "express";
import type { ParamsDictionary } from "express-serve-static-core";

import { validateRequest } from "@/middleware/validation.js";
import { authorizeListIdentities } from "@/module/actor/http/actor-summary.middleware.js";
import type { ApiListSuccess, ApiSuccess } from "@/shared/http/api-response.types.js";
import { argusRoleRank, privilegedRoleRank } from "@/module/auth/auth.types.js";
import {
  auditMutation,
  authorize,
  getRequestActorId,
  requireActor,
} from "@/module/auth/auth.middleware.js";
import type { AuthRepository } from "@/module/auth/auth.repository.js";
import type {
  ReportCommentResponse,
  ReportResponse,
} from "@/module/report/report.response-types.js";
import {
  type CreateReportBody,
  createReportBodySchema,
  type CreateReportCommentBody,
  createReportCommentBodySchema,
  type ListReportsQuery,
  listReportsQuerySchema,
  type ReportCodeParams,
  reportCodeParamsSchema,
  type ReportCommentIdParams,
  type ReportIdParams,
  reportCommentIdParamsSchema,
  reportIdParamsSchema,
  type UpdateReportCommentBody,
  updateReportCommentBodySchema,
  type UpdateReportBody,
  updateReportBodySchema,
} from "@/module/report/report.schemas.js";
import type { ReportListResponse, ReportService } from "@/module/report/report.service.js";

export function createReportRouter(service: ReportService, authRepository: AuthRepository): Router {
  const router = Router();

  const submitReports = authorize(authRepository, {
    apiScopes: ["moderation:write"],
  });
  const readReports = authorize(authRepository, {
    apiScopes: ["moderation:read"],
    argusRole: "moderator",
    privilegedRole: "moderator",
  });
  const manageReports = authorize(authRepository, {
    apiScopes: ["moderation:write"],
    argusRole: "moderator",
    privilegedRole: "moderator",
  });

  const listReports: RequestHandler = async (req, res) => {
    const result = await service.listReports(req.query as unknown as ListReportsQuery);
    res.json(result satisfies ReportListResponse);
  };

  const getReport: RequestHandler<ReportIdParams> = async (req, res) => {
    const report = await service.getReport(req.params.reportId);
    const body: ApiSuccess<ReportResponse> = { data: report };

    res.json(body);
  };

  const getReportByCode: RequestHandler<ReportCodeParams> = async (req, res) => {
    const report = await service.getReportByCode(req.params.code);
    const body: ApiSuccess<ReportResponse> = { data: report };

    res.json(body);
  };

  const createReport: RequestHandler<ParamsDictionary, unknown, CreateReportBody> = async (
    req,
    res,
  ) => {
    const report = await service.createReport(req.body);
    const body: ApiSuccess<ReportResponse> = { data: report };

    res.status(201).json(body);
  };

  const updateReport: RequestHandler<ReportIdParams, unknown, UpdateReportBody> = async (
    req,
    res,
  ) => {
    const report = await service.updateReport(
      req.params.reportId,
      req.body,
      getRequestActorId(req) ?? "",
    );
    const body: ApiSuccess<ReportResponse> = { data: report };

    res.json(body);
  };

  const listComments: RequestHandler<ReportIdParams> = async (req, res) => {
    const comments = await service.listComments(req.params.reportId);
    const body: ApiListSuccess<ReportCommentResponse> = {
      data: comments,
      meta: { count: comments.length },
    };

    res.json(body);
  };

  const createComment: RequestHandler<ReportIdParams, unknown, CreateReportCommentBody> = async (
    req,
    res,
  ) => {
    const comment = await service.createComment(
      req.params.reportId,
      req.body,
      getRequestActorId(req) ?? "",
      req.auth?.argus?.userId,
    );
    const body: ApiSuccess<ReportCommentResponse> = { data: comment };

    res.status(201).json(body);
  };

  const updateComment: RequestHandler<
    ReportCommentIdParams,
    unknown,
    UpdateReportCommentBody
  > = async (req, res) => {
    const comment = await service.updateComment(
      req.params.reportId,
      req.params.commentId,
      req.body,
      getRequestActorId(req) ?? "",
      canManageOtherReportComments(req),
    );
    const body: ApiSuccess<ReportCommentResponse> = { data: comment };

    res.json(body);
  };

  const deleteComment: RequestHandler<ReportCommentIdParams> = async (req, res) => {
    await service.deleteComment(
      req.params.reportId,
      req.params.commentId,
      getRequestActorId(req) ?? "",
      req.auth?.argus?.userId,
      canManageOtherReportComments(req),
    );

    res.status(204).send();
  };

  router.post(
    "/",
    submitReports,
    auditMutation(authRepository, "reports.create"),
    validateRequest({ body: createReportBodySchema }),
    createReport,
  );
  router.get(
    "/",
    readReports,
    validateRequest({ query: listReportsQuerySchema }) as unknown as RequestHandler,
    authorizeListIdentities(authRepository),
    listReports,
  );
  router.get(
    "/code/:code",
    readReports,
    validateRequest({ params: reportCodeParamsSchema }),
    getReportByCode,
  );
  router.get(
    "/:reportId",
    readReports,
    validateRequest({ params: reportIdParamsSchema }),
    getReport,
  );
  router.patch(
    "/:reportId",
    manageReports,
    requireActor(),
    auditMutation(authRepository, "reports.update"),
    validateRequest({ params: reportIdParamsSchema, body: updateReportBodySchema }),
    updateReport,
  );
  router.get(
    "/:reportId/comments",
    readReports,
    validateRequest({ params: reportIdParamsSchema }),
    listComments,
  );
  router.post(
    "/:reportId/comments",
    manageReports,
    requireActor(),
    auditMutation(authRepository, "reports.comments.create"),
    validateRequest({ params: reportIdParamsSchema, body: createReportCommentBodySchema }),
    createComment,
  );
  router.patch(
    "/:reportId/comments/:commentId",
    manageReports,
    requireActor(),
    auditMutation(authRepository, "reports.comments.update"),
    validateRequest({ params: reportCommentIdParamsSchema, body: updateReportCommentBodySchema }),
    updateComment,
  );
  router.delete(
    "/:reportId/comments/:commentId",
    manageReports,
    requireActor(),
    auditMutation(authRepository, "reports.comments.delete"),
    validateRequest({ params: reportCommentIdParamsSchema }),
    deleteComment,
  );

  return router;
}

function canManageOtherReportComments(req: Parameters<RequestHandler>[0]): boolean {
  const argusRole = req.auth?.argus?.role;
  const privilegedRole = req.auth?.privileged?.role;

  return (
    (argusRole !== undefined && argusRoleRank[argusRole] >= argusRoleRank.admin) ||
    (privilegedRole !== undefined &&
      privilegedRoleRank[privilegedRole] >= privilegedRoleRank.administrator) ||
    req.auth?.apiKey?.isSuperKey === true
  );
}
