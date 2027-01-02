/**
 * Delivery v2 execution API (delivery plan part 3ج — التنفيذ والإغلاق
 * والمال): the driver's four execution sheets + objection + money hand-over
 * + after-confirm cancellation (D-10/D-09), the owner's decision sheets and
 * completion (O-11/ص11) plus the G-06 report for both sides, the money
 * settlement reads and confirmations (O-15/O-11.6) and the settlement
 * preview line, and the administration's case queue + detail + close sheets
 * (A-08/A-09/A-10-no-show) + the notify sheet (A-16) + the queue counts
 * A-01 reads.
 *
 * Postures (the 2أ/3أ/3ب inheritance; the admin line updated by أ.9):
 *  - Every route is fail-closed behind the `delivery_v2` flag AND a real
 *    session; driver routes additionally require the caller's approved
 *    driver profile; admin routes sit behind the ONE admin checkpoint
 *    `requireAdmin` alone (أ.1/أ.9 — لوحة الإدارة): the admin account
 *    passes through no user feature flag.
 *  - Writes run as plain audited routes; the money preview is a plain
 *    authed read. G-07's device time rides the request body and is
 *    validated in the application layer.
 */

import { nowMs } from "../clock.ts";
import { enforceDeliveryWriteLimit } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import type { ApiRouter } from "../router.ts";
import { authedRoute } from "../routes.ts";
import { audit, DELIVERY_ADMIN_RECIPIENT_READ_ACTION } from "../audit.ts";
import type { Db } from "../db/db.ts";
import { deliveryClosedError } from "../application/controlCenter/closedErrors.ts";
import { deliveryV2Access } from "../application/delivery/settings.ts";
import { requireAdmin } from "../auth/admin.ts";
import { requireExecutionDriverProfileId } from "../application/delivery/driverStateViews.ts";
import { findOwnProject } from "../application/delivery/projects.ts";
import {
  driverCancelAfterConfirm,
  driverObjectNoShow,
  driverRecordDelivery,
  driverRecordFailure,
  driverRecordPickup,
  driverRecordReturn,
  driverHandOverMoney,
} from "../application/delivery/executionSheets.ts";
import {
  fileReport,
  ownerConfirmArrival,
  ownerConfirmCompletion,
  ownerConfirmMoneyReceipt,
  ownerRecordNoShow,
  ownerReportNotArrived,
  ownerReportProblem,
} from "../application/delivery/ownerDecisions.ts";
import {
  codNetMinor,
  getDriverBalanceDetail,
  listOwnerDriverBalances,
} from "../application/delivery/executionMoney.ts";
import {
  adminCaseQueueSummary,
  adminCloseBooking,
  getAdminProject,
  adminCloseReport,
  adminNotifyDriver,
  adminNotifyProject,
  adminResolveNoShowObjection,
  getAdminCase,
  listAdminCases,
  type AdminCaseFilter,
} from "../application/delivery/adminCases.ts";

async function readBody(ctx: RouteContext): Promise<Record<string, unknown>> {
  return (await readJsonBody(ctx.request)) as Record<string, unknown>;
}

function pathId(ctx: RouteContext, key: string): string {
  const value = ctx.params[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, "bad_request", { field: key });
  }
  return value;
}

/** Session + flag (the 2أ party posture). */
function ownerGated(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return authedRoute(async (ctx, auth) => {
    if (!(await deliveryV2Access(ctx.env.DB, auth.email, auth.identityId)).enabled) {
      throw await deliveryClosedError(ctx.env.DB, nowMs());
    }
    return handler(ctx, auth);
  });
}

/** أمر ما قبل الإطلاق 3.4 (SYS-13): كتابة توصيل — البوابة نفسها ثم حد
 * كتابات التوصيل لكل هوية (30/10 دقائق افتراضيًا عبر rate.limits)؛
 * القراءات والإدارة بلا حد جديد. */
function ownerWrite(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return ownerGated(async (ctx, auth) => {
    await enforceDeliveryWriteLimit(ctx.env.DB, auth, nowMs());
    return handler(ctx, auth);
  });
}

/** Session + the ONE admin checkpoint (أ.1/أ.9 — لوحة الإدارة): فحص المدير
 * وحده؛ الإدارة لا تمر على مفاتيح ميزات المستخدمين. */
function adminDeliveryGated(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return authedRoute(async (ctx, auth) => {
    requireAdmin(auth);
    return handler(ctx, auth);
  });
}

async function resolveProject(ctx: RouteContext, auth: AuthenticatedContext, body: Record<string, unknown>) {
  const raw = typeof body.projectId === "string" ? body.projectId : null;
  if (raw === null) throw new HttpError(400, "bad_request", { field: "projectId" });
  return findOwnProject(ctx.env.DB, auth.identityId, raw);
}

async function auditWrite(
  db: Db,
  auth: AuthenticatedContext,
  action: string,
  objectId: string,
  meta: Record<string, unknown>,
): Promise<void> {
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action,
      objectType: "delivery_booking",
      objectId,
      result: "success",
      meta,
    },
    nowMs(),
  );
}

/* ─── D-10: أوراق تنفيذ السائق (بوقت الجهاز G-07) ─────────────────────── */

async function postPickup(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  const result = await driverRecordPickup(
    ctx.env.DB,
    driverProfileId,
    pathId(ctx, "id"),
    Number(body.occurredAt),
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_pickup_recorded", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postDeliver(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  const result = await driverRecordDelivery(
    ctx.env.DB,
    driverProfileId,
    pathId(ctx, "id"),
    {
      receivedMinor: typeof body.receivedMinor === "string" ? body.receivedMinor : undefined,
      notReceivedReasonKey:
        typeof body.notReceivedReasonKey === "string" ? body.notReceivedReasonKey : undefined,
    },
    Number(body.occurredAt),
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_delivered", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postFail(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  const result = await driverRecordFailure(
    ctx.env.DB,
    driverProfileId,
    pathId(ctx, "id"),
    typeof body.reasonKey === "string" ? body.reasonKey : "",
    Number(body.occurredAt),
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_delivery_failed", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postReturn(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  const result = await driverRecordReturn(
    ctx.env.DB,
    driverProfileId,
    pathId(ctx, "id"),
    Number(body.occurredAt),
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_returned", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postObjectNoShow(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  const result = await driverObjectNoShow(ctx.env.DB, driverProfileId, pathId(ctx, "id"), nowMs());
  await auditWrite(ctx.env.DB, auth, "delivery_v2_no_show_objection", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postHandOverMoney(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  const result = await driverHandOverMoney(ctx.env.DB, driverProfileId, pathId(ctx, "id"), nowMs());
  await auditWrite(ctx.env.DB, auth, "delivery_v2_money_handed", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postDriverCancel(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  await driverCancelAfterConfirm(
    ctx.env.DB,
    driverProfileId,
    pathId(ctx, "id"),
    typeof body.reasonKey === "string" ? body.reasonKey : "",
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_driver_cancelled", pathId(ctx, "id"), {
    reasonKey: body.reasonKey ?? null,
  });
  return jsonResponse({ ok: true });
}

/* ─── O-11/ص11: أوراق قرار صاحب المشروع + G-06 ────────────────────────── */

async function postNoShow(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  await ownerRecordNoShow(ctx.env.DB, project.id, pathId(ctx, "id"), nowMs());
  await auditWrite(ctx.env.DB, auth, "delivery_v2_owner_no_show", pathId(ctx, "id"), {});
  return jsonResponse({ ok: true });
}

async function postArrived(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  const result = await ownerConfirmArrival(
    ctx.env.DB,
    project.id,
    pathId(ctx, "id"),
    typeof body.amountMinor === "string" ? body.amountMinor : null,
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_owner_arrived", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postNotArrived(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  const result = await ownerReportNotArrived(
    ctx.env.DB,
    project.id,
    pathId(ctx, "id"),
    typeof body.reasonKey === "string" ? body.reasonKey : "",
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_owner_not_arrived", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postProblem(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  const result = await ownerReportProblem(
    ctx.env.DB,
    project.id,
    pathId(ctx, "id"),
    typeof body.reasonKey === "string" ? body.reasonKey : "",
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_owner_problem", pathId(ctx, "id"), { ...result });
  return jsonResponse({ ...result });
}

async function postConfirm(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  await ownerConfirmCompletion(ctx.env.DB, project.id, pathId(ctx, "id"), nowMs());
  await auditWrite(ctx.env.DB, auth, "delivery_v2_owner_confirmed", pathId(ctx, "id"), {});
  return jsonResponse({ ok: true });
}

/** G-06 «بلّغ الإدارة» — الطرف بحسب من يملك الحجز (المشروع أو ملف السائق). */
async function postReport(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const bookingId = pathId(ctx, "id");
  const note = typeof body.note === "string" ? body.note : null;
  const reasonKey = typeof body.reasonKey === "string" ? body.reasonKey : "";
  let viewer:
    | { kind: "owner"; projectId: string; identityId: string }
    | { kind: "driver"; driverProfileId: string; identityId: string };
  if (typeof body.projectId === "string" && body.projectId.length > 0) {
    const project = await findOwnProject(ctx.env.DB, auth.identityId, body.projectId);
    viewer = { kind: "owner", projectId: project.id, identityId: auth.identityId };
  } else {
    viewer = {
      kind: "driver",
      driverProfileId: await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId),
      identityId: auth.identityId,
    };
  }
  const result = await fileReport(ctx.env.DB, viewer, bookingId, reasonKey, note, nowMs());
  await auditWrite(ctx.env.DB, auth, "delivery_v2_report_filed", bookingId, {
    side: viewer.kind,
    reasonKey,
    caseId: result.caseId,
  });
  return jsonResponse({ ...result });
}

/* ─── O-15/O-11.6: المبالغ لدى السائقين والتسوية ──────────────────────── */

async function getBalances(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const projectId = ctx.url.searchParams.get("projectId") ?? "";
  if (projectId.length === 0) throw new HttpError(400, "bad_request", { field: "projectId" });
  const project = await findOwnProject(ctx.env.DB, auth.identityId, projectId);
  const view = await listOwnerDriverBalances(ctx.env.DB, project.id);
  return jsonResponse({ ...view });
}

async function getDriverBalance(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const projectId = ctx.url.searchParams.get("projectId") ?? "";
  if (projectId.length === 0) throw new HttpError(400, "bad_request", { field: "projectId" });
  const project = await findOwnProject(ctx.env.DB, auth.identityId, projectId);
  const view = await getDriverBalanceDetail(ctx.env.DB, project.id, pathId(ctx, "driverProfileId"));
  return jsonResponse({ ...view });
}

async function postMoneyReceived(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  const bookingIds = Array.isArray(body.bookingIds)
    ? body.bookingIds.filter((id): id is string => typeof id === "string")
    : [];
  // السائق يُستنتج من الحجوزات في الخادم (O-11.6 من صفحة سائق واحد).
  const result = await ownerConfirmMoneyReceipt(ctx.env.DB, project.id, bookingIds, nowMs());
  await auditWrite(ctx.env.DB, auth, "delivery_v2_money_receipt_confirmed", bookingIds[0] ?? "", {
    ...result,
  });
  return jsonResponse({ ...result });
}

/** سطر النتيجة من الخادم (D-10.2/O-11.3): صافي مبلغ مقترح قبل تسجيله. */
async function getMoneyPreview(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const bookingId = pathId(ctx, "id");
  const row = await ctx.env.DB.prepare(
    "SELECT requester_identity_id, driver_profile_id, payload_json, agreed_fare_minor FROM delivery_booking WHERE id = ?",
  )
    .bind(bookingId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "booking_not_found" });
  const selfDriver = await ctx.env.DB.prepare(
    "SELECT id FROM driver_profile WHERE identity_id = ? ORDER BY created_at DESC LIMIT 1",
  )
    .bind(auth.identityId)
    .first<{ id: string }>();
  const isOwner = String(row.requester_identity_id ?? "") === auth.identityId;
  const isDriver = selfDriver !== null && String(selfDriver.id) === String(row.driver_profile_id ?? "");
  if (!isOwner && !isDriver) throw new HttpError(404, "not_found", { reason: "booking_not_found" });
  const amountRaw = ctx.url.searchParams.get("amountMinor");
  if (amountRaw === null || !/^\d+$/.test(amountRaw)) {
    throw new HttpError(400, "bad_request", { field: "amountMinor" });
  }
  let fareMode = "owner_pays";
  try {
    const payload = JSON.parse(String(row.payload_json ?? "{}")) as {
      draft?: { cod?: { fareMode?: string } | null };
    };
    if (payload.draft?.cod?.fareMode === "driver_deducts") fareMode = "driver_deducts";
  } catch {
    fareMode = "owner_pays";
  }
  const fareMinor =
    row.agreed_fare_minor === null || row.agreed_fare_minor === undefined
      ? "0"
      : String(row.agreed_fare_minor);
  return jsonResponse({ netMinor: codNetMinor(amountRaw, fareMode, fareMinor) });
}

/* ─── A-08/A-09/A-10/A-16 + عدادات A-01: طابور الإدارة ─────────────────── */

async function getCases(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const kind = ctx.url.searchParams.get("kind");
  const allowed: readonly string[] = [
    "all",
    "problem",
    "not_arrived",
    "stuck",
    "no_show_objection",
    "report",
  ];
  const filter: AdminCaseFilter = kind !== null && allowed.includes(kind) ? (kind as AdminCaseFilter) : "all";
  const rows = await listAdminCases(ctx.env.DB, filter);
  const summary = await adminCaseQueueSummary(ctx.env.DB);
  return jsonResponse({ cases: rows, summary });
}

async function getCaseDetail(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const detail = await getAdminCase(ctx.env.DB, pathId(ctx, "caseId"));
  /* أمر ما قبل الإطلاق 3.5 (SYS-70/D-012): عرض A-09 يقرأ بيانات المستلم
   * — تُسجَّل القراءة قبل الرد: الفاعل والوقت ومعرف الحجز والسطح حصرًا،
   * لا محتوى أبدًا. */
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: DELIVERY_ADMIN_RECIPIENT_READ_ACTION,
      objectType: "delivery_booking",
      objectId: detail.booking.id,
      result: "success",
      meta: { surface: "admin_case" },
    },
    nowMs(),
  );
  return jsonResponse({ ...detail });
}

async function postCloseCase(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const { note } = await adminCloseReport(
    ctx.env.DB,
    auth.identityId,
    pathId(ctx, "caseId"),
    typeof body.note === "string" ? body.note : "",
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_case_closed",
      objectType: "delivery_admin_case",
      objectId: pathId(ctx, "caseId"),
      result: "success",
      meta: { reason: note },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

async function postNoShowDecision(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const decision = body.decision === "cancel" ? "cancel" : body.decision === "uphold" ? "uphold" : null;
  if (decision === null) throw new HttpError(400, "bad_request", { field: "decision" });
  const { note } = await adminResolveNoShowObjection(
    ctx.env.DB,
    auth.identityId,
    pathId(ctx, "caseId"),
    decision,
    typeof body.note === "string" ? body.note : "",
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_no_show_decision",
      objectType: "delivery_admin_case",
      objectId: pathId(ctx, "caseId"),
      result: "success",
      meta: { decision, reason: note },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

async function postAdminCloseBooking(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const result = body.result === "not_completed" ? "not_completed" : "completed";
  const countedOn =
    body.countedOn === "driver" ? "driver" : body.countedOn === "project" ? "project" : "none";
  /* أ.7 (لوحة الإدارة): الملاحظة المتحقق منها تكتب في السجل (meta.reason)
   * مع النتيجة وعلى من تُحتسب؛ استجابة الأثر كما كانت تماماً. */
  const { note, ...impact } = await adminCloseBooking(
    ctx.env.DB,
    auth.identityId,
    pathId(ctx, "bookingId"),
    {
      result,
      countedOn,
      note: typeof body.note === "string" ? body.note : "",
    },
    nowMs(),
  );
  await auditWrite(ctx.env.DB, auth, "delivery_v2_admin_closed_booking", pathId(ctx, "bookingId"), {
    reason: note,
    result,
    countedOn,
    ...impact,
  });
  return jsonResponse({ ...impact });
}

async function postAdminNotify(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  if (typeof body.targetId !== "string") throw new HttpError(400, "bad_request", { field: "targetId" });
  if (typeof body.text !== "string") throw new HttpError(400, "bad_request", { field: "text" });
  let alertText: string;
  if (body.target === "driver") {
    ({ text: alertText } = await adminNotifyDriver(
      ctx.env.DB,
      auth.identityId,
      body.targetId,
      body.text,
      nowMs(),
    ));
  } else if (body.target === "project") {
    ({ text: alertText } = await adminNotifyProject(
      ctx.env.DB,
      auth.identityId,
      body.targetId,
      body.text,
      nowMs(),
    ));
  } else {
    throw new HttpError(400, "bad_request", { field: "target" });
  }
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_admin_alert",
      objectType: body.target === "driver" ? "driver_profile" : "network_project",
      objectId: body.targetId,
      result: "success",
      meta: { reason: alertText },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

async function getAdminProjectView(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const view = await getAdminProject(ctx.env.DB, pathId(ctx, "projectId"));
  return jsonResponse({ ...view });
}

export function registerDeliveryV2ExecutionRoutes(router: ApiRouter): void {
  // أوراق تنفيذ السائق (D-10/D-09) — خلف الجلسة والمفتاح وملف السائق.
  router.post("api/delivery-v2/driver/bookings/:id/pickup", ownerWrite(postPickup));
  router.post("api/delivery-v2/driver/bookings/:id/deliver", ownerWrite(postDeliver));
  router.post("api/delivery-v2/driver/bookings/:id/fail", ownerWrite(postFail));
  router.post("api/delivery-v2/driver/bookings/:id/return", ownerWrite(postReturn));
  router.post("api/delivery-v2/driver/bookings/:id/object-no-show", ownerWrite(postObjectNoShow));
  router.post("api/delivery-v2/driver/bookings/:id/hand-over-money", ownerWrite(postHandOverMoney));
  router.post("api/delivery-v2/driver/bookings/:id/cancel", ownerWrite(postDriverCancel));
  // أوراق قرار صاحب المشروع (O-11/ص11) والبلاغ المشترك (G-06).
  router.post("api/delivery-v2/bookings/:id/no-show", ownerWrite(postNoShow));
  router.post("api/delivery-v2/bookings/:id/arrived", ownerWrite(postArrived));
  router.post("api/delivery-v2/bookings/:id/not-arrived", ownerWrite(postNotArrived));
  router.post("api/delivery-v2/bookings/:id/problem", ownerWrite(postProblem));
  router.post("api/delivery-v2/bookings/:id/confirm", ownerWrite(postConfirm));
  router.post("api/delivery-v2/bookings/:id/report", ownerWrite(postReport));
  router.get("api/delivery-v2/bookings/:id/money-preview", ownerGated(getMoneyPreview));
  // المبالغ لدى السائقين (O-15/O-11.6).
  router.get("api/delivery-v2/money/balances", ownerGated(getBalances));
  router.get("api/delivery-v2/money/balances/:driverProfileId", ownerGated(getDriverBalance));
  router.post("api/delivery-v2/money/received", ownerWrite(postMoneyReceived));
  // طابور الإدارة (A-08/A-09/A-10/A-16 وعدادات A-01) — خلف admin أيضًا.
  router.get("api/admin/delivery-v2/cases", adminDeliveryGated(getCases));
  router.get("api/admin/delivery-v2/cases/:caseId", adminDeliveryGated(getCaseDetail));
  router.post("api/admin/delivery-v2/cases/:caseId/close", adminDeliveryGated(postCloseCase));
  router.post("api/admin/delivery-v2/cases/:caseId/no-show-decision", adminDeliveryGated(postNoShowDecision));
  router.post("api/admin/delivery-v2/bookings/:bookingId/close", adminDeliveryGated(postAdminCloseBooking));
  router.post("api/admin/delivery-v2/notify", adminDeliveryGated(postAdminNotify));
  router.get("api/admin/delivery-v2/projects/:projectId", adminDeliveryGated(getAdminProjectView));
}
