/**
 * Market v2 saved endpoints (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 1): نقطة قراءة قائمة المحفوظة
 * M-11 وإزالة الحفظ الصريحة —
 * - GET /api/market/v2/saved: محفوظات الحساب (الأحدث حفظاً أولاً) بالبطاقة
 *   المصغرة وحالة unavailable ووسم «تغيّر السعر» والعدد.
 * - DELETE /api/market/v2/listing/:id/saved: الإزالة idempotent (لا شيء إن
 *   لم يكن محفوظاً) — «أزل» في M-11 وإلغاء الحفظ من البطاقة.
 * كلها authedRoute + moduleGated("market") (بأمر الخطوة 1)؛ القراءة بلا
 * command، والحذف command + حارس refuseAdminBusinessAction (كتابة).
 * الإضافة الصريحة POST?{saved} تبقى في نقطة الموجة 3 نفسها
 * (api/marketDetailV2.ts — الجسم الفارغ تبديل والجسم الصريح تعيين
 * idempotent). القواعد الملزمة في domain/{marketSavedList,marketViewSaved}.ts.
 */

import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { enforceMarketWriteLimit } from "../ratelimit.ts";
import { readSavedListings } from "../domain/marketSavedList.ts";
import { setSavedListingState } from "../domain/marketViewSaved.ts";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** GET /api/market/v2/saved — قائمة المحفوظة (M-11). */
export async function savedListGetV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const view = await readSavedListings(db(ctx), auth.identityId, nowMs());
  return jsonResponse(view);
}

/** معرّف الإعلان من المسار — نص غير فارغ وإلا 404. */
function listingIdParam(ctx: RouteContext): string {
  const id = ctx.params.id;
  if (typeof id !== "string" || id.trim() === "") {
    throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  }
  return id;
}

/** DELETE /api/market/v2/listing/:id/saved — الإزالة idempotent (لا
 * إعادة تفعيل الجلسة المقروءة: بلا صف = لا تغيير).
 * الإصلاح الأمني MK-36 (أمر security-fix.md الخطوة 2): حد كتابات
 * المستخدم المسجل على الكتابة — الحارس موجود قبله من الموجة 6. */
export async function savedRemoveV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    { action: "saved_listing", objectType: "mk_saved", route: "/api/market/v2/listing/:id/saved" },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const state = await setSavedListingState(db(ctx), auth.identityId, listingIdParam(ctx), false, nowMs());
  return jsonResponse(state);
}
