/**
 * Market v2 contact endpoints (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 1): نقاط التواصل والبلاغ والنصيحة
 * والوصول — كلها كتابات مسجلة (authedRoute + command).
 *
 * - POST /api/market/v2/listing/:id/contact بالجسم {channel: 'call' |
 *   'whatsapp', qty?}: يسجّل الحدث في mk_contact_event ويحترم حد الموردين
 *   المختلفين اليوم (429 عند تجاوزه برسالة الحد §12.5) ويعيد الرقم ورقم
 *   واتساب والقناة المفضلة والرسالة الجاهزة (10.1) مع جملة الكمية إن
 *   أُرسلت — الرقم من هذه النقطة وحدها وبعد الضغط (MK-17).
 * - POST /api/market/v2/listing/:id/report بالجسم {reason, details?}:
 *   الأسباب الستة المغلقة و«سبب آخر» يُلزم التفاصيل، ومرة واحدة لكل
 *   حساب لكل إعلان (409 بلطف).
 * - GET /api/market/v2/safety وPOST /api/market/v2/safety/ack: حالة قراءة
 *   نصيحة الأمان (M-13) وتسجيلها في mk_user_market_state.
 * - POST /api/market/v2/listing/:id/reachability بالجسم {answer: 'yes' |
 *   'no', reason?}: «لا» تُلزم سبباً من الأربعة، وصف واحد لكل حساب لكل
 *   إعلان في اليوم في mk_reachability (409 بلطف عند التكرار).
 *
 * كل قيمة تُتحقق هنا قبل المجال — والقواعد الملزمة في
 * worker/domain/{marketContact,marketReport,marketSafetyReach}.ts.
 */

import { nowMs } from "../clock.ts";
import { enforceMarketWriteLimit } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { readMarketSettings } from "../domain/marketSettings.ts";
import { contactVendor } from "../domain/marketContact.ts";
import { parseReportSubmission, submitListingReport } from "../domain/marketReport.ts";
import {
  acknowledgeSafety,
  getSafetyAck,
  parseReachabilitySubmission,
  submitReachability,
} from "../domain/marketSafetyReach.ts";

function db(ctx: RouteContext) {
  return ctx.env.DB;
}

/** معرّف الإعلان من المسار — نص غير فارغ وإلا 404. */
function listingIdParam(ctx: RouteContext): string {
  const id = ctx.params.id;
  if (typeof id !== "string" || id.trim() === "") {
    throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  }
  return id;
}

/** الكمية الاختيارية — رقم موجب بثلاث منازل كحد أقصى وإلا 400 بالحقل. */
function parseOptionalQty(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw >= 1e9) {
    throw new HttpError(400, "bad_request", { field: "qty" });
  }
  if (!Number.isInteger(Math.round(raw * 1000))) {
    throw new HttpError(400, "bad_request", { field: "qty", reason: "too_many_decimals" });
  }
  return raw;
}

/** POST /api/market/v2/listing/:id/contact — الحدث والحد والرقم والرسالة.
 * الإصلاح الأمني MK-36 (أمر security-fix.md الخطوتان 1 و2): حارس العمل
 * التجاري أ.2.1 قبل أي قراءة للجسم أو كتابة (نقطة أ.2.1 الثالثة من فحص
 * الموجة 8 الخطوة 6) ثم حد كتابات المستخدم المسجل — الحارس قبل الحد. */
export async function contactV2Listing(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    { action: "contact_vendor", objectType: "mk_contact_event", route: "/api/market/v2/listing/:id/contact" },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const id = listingIdParam(ctx);
  const body = (await readJsonBody(ctx.request)) as { channel?: unknown; qty?: unknown };
  if (body.channel !== "call" && body.channel !== "whatsapp") {
    throw new HttpError(400, "bad_request", { field: "channel" });
  }
  const qty = parseOptionalQty(body.qty);
  const settings = await readMarketSettings(db(ctx));
  const listingUrl = `${ctx.url.origin}/market/listing/${id}`;
  const result = await contactVendor(
    db(ctx),
    auth.identityId,
    id,
    body.channel,
    qty,
    nowMs(),
    settings.contactDailyDistinctVendors,
    listingUrl,
  );
  /* مهلة «هل وصلت للمورد؟» (M-15 — §12.7): من الإعدادات وحدها لتعرف
   * الواجهة متى تظهر الورقة بعد التواصل — لا ثابت في الكود (MK-16). */
  return jsonResponse({ ...result, reachabilityAfterMs: settings.reachabilityAfterMs });
}

/** POST /api/market/v2/listing/:id/report — البلاغ مرة واحدة لكل حساب.
 * الإصلاح الأمني MK-36 (الخطوتان 1 و2): الحارس قبل أي قراءة للجسم أو
 * كتابة (نقطة أ.2.1 الرابعة) ثم الحد المعدل — الحارس قبل الحد. */
export async function reportV2Listing(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    { action: "listing_report", objectType: "mk_report", route: "/api/market/v2/listing/:id/report" },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const id = listingIdParam(ctx);
  const body = (await readJsonBody(ctx.request)) as { reason?: unknown; details?: unknown };
  const submission = parseReportSubmission(body);
  await submitListingReport(db(ctx), auth.identityId, id, submission, nowMs());
  return jsonResponse({ submitted: true }, 201);
}

/** GET /api/market/v2/safety — حالة قراءة النصيحة للحساب (M-13). */
export async function safetyV2Get(_ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const acknowledgedAt = await getSafetyAck(db(_ctx), auth.identityId);
  return jsonResponse({ acknowledgedAt });
}

/** POST /api/market/v2/safety/ack — تسجيل القراءة (أولها يبقى).
 * الإصلاح الأمني MK-36 (الخطوتان 1 و2): الحارس قبل أي كتابة (نقطة
 * أ.2.1 الخامسة) ثم الحد المعدل — الحارس قبل الحد. */
export async function safetyV2Ack(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    { action: "safety_ack", objectType: "mk_user_market_state", route: "/api/market/v2/safety/ack" },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const acknowledgedAt = await acknowledgeSafety(db(ctx), auth.identityId, nowMs());
  return jsonResponse({ acknowledgedAt });
}

/** POST /api/market/v2/listing/:id/reachability — «هل وصلت للمورد؟» (M-15).
 * الإصلاح الأمني MK-36 (الخطوتان 1 و2): الحارس قبل أي قراءة للجسم أو
 * كتابة (نقطة أ.2.1 السادسة) ثم الحد المعدل — الحارس قبل الحد. */
export async function reachabilityV2Listing(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "reachability",
      objectType: "mk_reachability",
      route: "/api/market/v2/listing/:id/reachability",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const id = listingIdParam(ctx);
  const body = (await readJsonBody(ctx.request)) as { answer?: unknown; reason?: unknown };
  const submission = parseReachabilitySubmission(body);
  await submitReachability(db(ctx), auth.identityId, id, submission, nowMs());
  return jsonResponse({ submitted: true }, 201);
}
