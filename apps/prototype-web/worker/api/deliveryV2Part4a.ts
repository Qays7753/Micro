/**
 * Delivery v2 part 4أ API (delivery plan part 4أ — الدفعة الثانية): G-08
 * proposal create/answer (owner or driver), the driver's D-07 approve-all,
 * the owner's O-03 route request and O-14 driver pick list, and the
 * administration's rating-objection decision (A-10), repeat-flags list +
 * ignore (A-11), documents (A-12), and route requests (A-13).
 *
 * Postures (the 2أ/3أ/3ب/3ج/3د inheritance; the admin line updated by أ.9):
 *  - Every route is fail-closed behind the `delivery_v2` flag AND a real
 *    session; driver routes additionally require the caller's approved
 *    driver profile; admin routes sit behind the ONE admin checkpoint
 *    `requireAdmin` alone (أ.1/أ.9 — لوحة الإدارة): the admin account
 *    passes through no user feature flag.
 *  - Writes run as plain audited routes; the lists are plain authed reads.
 */

import { nowMs } from "../clock.ts";
import { enforceDeliveryWriteLimit } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { ApiRouter } from "../router.ts";
import { authedRoute } from "../routes.ts";
import { audit } from "../audit.ts";
import { deliveryClosedError } from "../application/controlCenter/closedErrors.ts";
import { deliveryV2Access } from "../application/delivery/settings.ts";
import { requireAdmin } from "../auth/admin.ts";
import { requireDriverProfileId } from "../application/delivery/driverStateViews.ts";
import { answerProposal, createProposal } from "../application/delivery/proposals.ts";
import { driverApproveAll } from "../application/delivery/bookingRespond.ts";
import { ownerDriverPickList, submitRouteRequest } from "../application/delivery/routeRequests.ts";
import { adminDecideRatingObjection } from "../application/delivery/adminCases.ts";
import {
  adminIgnoreFlags,
  listDriverDocuments,
  listRepeatFlags,
  listRouteRequests,
} from "../application/delivery/adminLists.ts";
import type { AuthenticatedContext } from "../auth/session.ts";

async function readBody(ctx: RouteContext): Promise<Record<string, unknown>> {
  const { readJsonBody } = await import("../router.ts");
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

/** Session + flag + approved driver profile (the 3أ driver posture). */
function driverGated(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return authedRoute(async (ctx, auth) => {
    if (!(await deliveryV2Access(ctx.env.DB, auth.email, auth.identityId)).enabled) {
      throw await deliveryClosedError(ctx.env.DB, nowMs());
    }
    await requireDriverProfileId(ctx.env.DB, auth.identityId);
    return handler(ctx, auth);
  });
}

/** أمر ما قبل الإطلاق 3.4 (SYS-13): كتابة توصيل السائق — البوابة نفسها ثم
 * حد كتابات التوصيل لكل هوية (30/10 دقائق افتراضيًا عبر rate.limits)؛
 * القراءات والإدارة بلا حد جديد. */
function driverWrite(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return driverGated(async (ctx, auth) => {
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

/** G-08: أرسل الاقتراح (الطرفان — الملكية داخل الخدمة نفسها). */
async function postProposal(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const receipt = await createProposal(
    ctx.env.DB,
    auth.identityId,
    pathId(ctx, "id"),
    {
      fareMinor: typeof body.fareMinor === "string" ? body.fareMinor : undefined,
      arrivalStart: typeof body.arrivalStart === "number" ? body.arrivalStart : undefined,
      arrivalEnd: typeof body.arrivalEnd === "number" ? body.arrivalEnd : undefined,
      pickupAt: typeof body.pickupAt === "number" ? body.pickupAt : undefined,
      returnFare: body.returnFare === true,
    },
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_proposal_created",
      objectType: "delivery_booking",
      objectId: receipt.bookingId,
      result: "success",
      meta: { kind: receipt.kind, fromSide: receipt.fromSide },
    },
    nowMs(),
  );
  return jsonResponse({ proposal: receipt });
}

/** G-08: الرد على الاقتراح («وافق» يطبّق فورًا / «ارفض» يبقي الأول). */
async function postProposalAnswer(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const decision = body.decision === "accept" ? "accept" : body.decision === "reject" ? "reject" : null;
  if (decision === null) throw new HttpError(400, "bad_request", { field: "decision" });
  const bookingId = pathId(ctx, "id");
  const result = await answerProposal(ctx.env.DB, auth.identityId, bookingId, decision, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_proposal_answered",
      objectType: "delivery_booking",
      objectId: bookingId,
      result: "success",
      meta: { decision, kind: result.kind },
    },
    nowMs(),
  );
  return jsonResponse({ answered: true });
}

/** D-07: «وافق على الكل» — وقت جلب واحد داخل التقاطع وكل طلب بسعره. */
async function postApproveAll(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  if (typeof body.pickupAt !== "number" || !Array.isArray(body.items)) {
    throw new HttpError(400, "bad_request", { fields: "pickupAt,items" });
  }
  const items = body.items.map(item => {
    if (typeof item !== "object" || item === null) {
      throw new HttpError(400, "bad_request", { field: "items" });
    }
    return {
      bookingId:
        typeof (item as Record<string, unknown>).bookingId === "string"
          ? ((item as Record<string, unknown>).bookingId as string)
          : "",
      priceMinor:
        typeof (item as Record<string, unknown>).priceMinor === "string"
          ? ((item as Record<string, unknown>).priceMinor as string)
          : "",
    };
  });
  const driverProfileId = await requireDriverProfileId(ctx.env.DB, auth.identityId);
  const result = await driverApproveAll(
    ctx.env.DB,
    driverProfileId,
    { items, pickupAt: body.pickupAt },
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_driver_approved_all",
      objectType: "delivery_booking",
      objectId: items.map(item => item.bookingId).join(","),
      result: "success",
      meta: { count: result.results.length },
    },
    nowMs(),
  );
  return jsonResponse(result);
}

/** O-03: «أريد سائقاً لهذا الطريق» — يسجَّل دائمًا ويخطر الإدارة. */
async function postRouteRequest(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const receipt = await submitRouteRequest(
    ctx.env.DB,
    auth.identityId,
    {
      projectId: typeof body.projectId === "string" ? body.projectId : "",
      fromGovernorate: typeof body.fromGovernorate === "string" ? body.fromGovernorate : "",
      toGovernorate: typeof body.toGovernorate === "string" ? body.toGovernorate : "",
      dayOfWeek: typeof body.dayOfWeek === "string" ? body.dayOfWeek : null,
    },
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_route_request_submitted",
      objectType: "delivery_route_request",
      objectId: body.projectId as string,
      result: "success",
      meta: { duplicate: receipt.duplicate },
    },
    nowMs(),
  );
  return jsonResponse({ ...receipt });
}

/** O-14: «من يوصّل الطلب؟» — المفضلون واستعملتهم مؤخرًا. */
async function getDriverPicker(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const projectId = ctx.url.searchParams.get("projectId") ?? "";
  const from = ctx.url.searchParams.get("from") ?? "";
  const to = ctx.url.searchParams.get("to") ?? "";
  const list = await ownerDriverPickList(ctx.env.DB, auth.identityId, projectId, {
    fromGovernorate: from,
    toGovernorate: to,
  });
  return jsonResponse({ ...list });
}

/** A-10: قرار الإدارة على اعتراض التقييم (إزالة/إبقاء + ملاحظة إلزامية).
 * أ.7 (لوحة الإدارة): الملاحظة المتحقق منها تكتب في السجل (meta.reason)؛
 * استجابة المسار كما كانت تماماً. */
async function postRatingDecision(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const decision = body.decision === "remove" ? "remove" : body.decision === "keep" ? "keep" : null;
  if (decision === null) throw new HttpError(400, "bad_request", { field: "decision" });
  if (typeof body.note !== "string") throw new HttpError(400, "bad_request", { field: "note" });
  const caseId = pathId(ctx, "caseId");
  const { note, ...result } = await adminDecideRatingObjection(
    ctx.env.DB,
    auth.identityId,
    caseId,
    decision,
    body.note,
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_admin_rating_decision",
      objectType: "delivery_admin_case",
      objectId: caseId,
      result: "success",
      meta: { decision, bookingNo: result.bookingNo, removed: result.removed, reason: note },
    },
    nowMs(),
  );
  return jsonResponse({ ...result });
}

/** A-11: قائمة الإشارات المتكررة (السائقون والمشاريع). */
async function getFlags(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const rows = await listRepeatFlags(ctx.env.DB);
  return jsonResponse({ flags: rows });
}

/** A-11 «⋯» → «تجاهل»: يخفي حتى إشارة جديدة. أ.7 (لوحة الإدارة): يقبل
 * سبباً اختيارياً (3-300) ويكتبه في السجل إن أُرسل — الحقل الإلزامي ليس
 * من تعديلات أ.14 الثلاثة فيبقى اختيارياً هنا حتى قرار المالك. */
async function postFlagsIgnore(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const side = body.side === "driver" ? "driver" : body.side === "project" ? "project" : null;
  if (side === null) throw new HttpError(400, "bad_request", { field: "side" });
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length > 0 && (reason.length < 3 || reason.length > 300)) {
    throw new HttpError(400, "bad_request", { field: "reason", rule: "reason_required_3_300" });
  }
  const result = await adminIgnoreFlags(
    ctx.env.DB,
    auth.identityId,
    {
      side,
      driverProfileId: typeof body.driverProfileId === "string" ? body.driverProfileId : null,
      projectId: typeof body.projectId === "string" ? body.projectId : null,
    },
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_admin_flags_ignored",
      objectType: "delivery_flag",
      objectId: side === "driver" ? String(body.driverProfileId) : String(body.projectId),
      result: "success",
      meta: reason.length > 0 ? { ignored: result.ignored, side, reason } : { ignored: result.ignored, side },
    },
    nowMs(),
  );
  return jsonResponse({ ...result });
}

/** A-12: الوثائق (المنتهية وتنتهي خلال 30 يومًا). */
async function getDocuments(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const rows = await listDriverDocuments(ctx.env.DB, nowMs());
  return jsonResponse({ documents: rows });
}

/** A-13: طلبات سائق لطريق. */
async function getRouteRequests(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const rows = await listRouteRequests(ctx.env.DB);
  return jsonResponse({ routeRequests: rows });
}

export function registerDeliveryV2Part4aRoutes(router: ApiRouter): void {
  // G-08 (الطرفان) — الملكية داخل الخدمة (findOwnProject / هوية السائق).
  router.post("api/delivery-v2/bookings/:id/proposal", ownerWrite(postProposal));
  router.post("api/delivery-v2/bookings/:id/proposal-answer", ownerWrite(postProposalAnswer));
  // D-07 — خلف ملف السائق.
  router.post("api/delivery-v2/driver/requests/approve-all", driverWrite(postApproveAll));
  // O-03/O-14 — صاحب المشروع.
  router.post("api/delivery-v2/route-request", ownerWrite(postRouteRequest));
  router.get("api/delivery-v2/driver-picker", ownerGated(getDriverPicker));
  // الإدارة — خلف admin أيضًا.
  router.post("api/admin/delivery-v2/cases/:caseId/rating-decision", adminDeliveryGated(postRatingDecision));
  router.get("api/admin/delivery-v2/flags", adminDeliveryGated(getFlags));
  router.post("api/admin/delivery-v2/flags/ignore", adminDeliveryGated(postFlagsIgnore));
  router.get("api/admin/delivery-v2/documents", adminDeliveryGated(getDocuments));
  router.get("api/admin/delivery-v2/route-requests", adminDeliveryGated(getRouteRequests));
}
