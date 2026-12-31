/**
 * نقاط إدارة السوق v2 — التوثيق (سوق Micro — الموجة 7، أمر
 * docs/market/orders/wave-7.md الخطوة 1؛ الكونسبت §14.4 و§23.14): قائمة
 * التوثيق قيد المراجعة، وتفاصيل المورد ونوع وثيقته مع صورة الوثيقة
 * بالرابط الموقّع القصير (5 دقائق — يُنشأ عند الطلب للمدير وحده ولا
 * يُحفظ ولا يُسجل في السجلات: قراءة الوثيقة أدناه بلا أي سطر تدقيق)،
 * وقرار التوثيق (verify | reject — السبب إلزامي في الرفض) الذي يكتب
 * verified_status ثم notifyVendorFileDecision بنصّي 9.1 الحرفيين.
 * القواعد في domain/marketAdminVerification.ts.
 */

import { nowMs } from "../clock.ts";
import { audit } from "../audit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin } from "../auth/admin.ts";
import { findMedia, readMediaBody } from "../media.ts";
import {
  adminVerificationDetail,
  adminVerificationList,
  decideVendorVerification,
  verifyDocumentLink,
} from "../domain/marketAdminVerification.ts";
import { pushMarketNoticeAfterInsert } from "../application/market/noticePush.ts";
import { db, pathId, readBody } from "./marketAdminShared.ts";
import { documentSigningKey } from "../domain/docSigningKey.ts";

/** GET /verification — قائمة التوثيق (قيد المراجعة أولاً). */
export async function adminMarketVerification(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  return jsonResponse({ items: await adminVerificationList(db(ctx)) });
}

/** GET /verification/:vendorId — التفاصيل مع الرابط الموقّع القصير. */
export async function adminMarketVerificationDetail(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  return jsonResponse(
    await adminVerificationDetail(
      db(ctx),
      pathId(ctx, "vendorId"),
      nowMs(),
      /* س4 (SYS-08): مفتاح التوقيع المستقل إن وُجد — لا قيمة تُطبع. */
      documentSigningKey(ctx.env),
    ),
  );
}

/**
 * GET /verification/document/:mediaId?exp=&sig= — الوثيقة بالرابط الموقّع
 * القصير (5 دقائق): المدير وحده + توقيع صحيح غير منتهٍ — ولا سطر تدقيق
 * على القراءة (لا يُحفظ ولا يُسجل — أمر الخطوة 1 حرفياً).
 */
export async function adminMarketVerificationDocument(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  const mediaId = pathId(ctx, "mediaId");
  const exp = Number(ctx.url.searchParams.get("exp") ?? "");
  const sig = ctx.url.searchParams.get("sig") ?? "";
  const valid = await verifyDocumentLink(db(ctx), mediaId, exp, sig, nowMs(), documentSigningKey(ctx.env));
  if (!valid) throw new HttpError(404, "not_found");
  const media = await findMedia(db(ctx), mediaId);
  if (media === null) throw new HttpError(404, "not_found");
  const body = await readMediaBody(ctx.env, media);
  if (body === null) throw new HttpError(404, "not_found");
  return new Response(body.body, {
    status: 200,
    headers: {
      "content-type": body.contentType,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

/** POST /verification/:vendorId/decision — {decision: verify | reject, reason?}. */
export async function adminMarketVerificationDecision(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = await readBody(ctx);
  const decision: "verify" | "reject" | null =
    body.decision === "verify" || body.decision === "reject" ? body.decision : null;
  if (decision === null) {
    throw new HttpError(400, "bad_request", { field: "decision", code: "invalid" });
  }
  const vendorId = pathId(ctx, "vendorId");
  /* أمر ما قبل الإطلاق (امتداد SYS-02): بعد كل إدراج فعلي محاولة دفع
   * أفضل-جهد — فشل الإرسال لا يفشل القرار الإداري أبدًا. */
  const result = await decideVendorVerification(
    db(ctx),
    vendorId,
    decision,
    typeof body.reason === "string" ? body.reason : null,
    nowMs(),
    notice => pushMarketNoticeAfterInsert(db(ctx), ctx.env, notice),
  );
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_vendor_verification",
      objectType: "mk_vendor",
      objectId: vendorId,
      result: "success",
      /* أمر تصحيحات الإدارة 31/12/2026 (إ5): سبب الرفض كما حُفظ؛ القبول بلا سبب. */
      meta: {
        decision,
        route: "/api/admin/market-v2/verification/:vendorId/decision",
        ...(result.reason !== null ? { reason: result.reason } : {}),
      },
    },
    nowMs(),
  );
  return jsonResponse(result);
}
