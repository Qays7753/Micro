/**
 * Market v2 verification endpoints (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 1؛ المواصفة S-04 والكونسبت §14.4):
 * إرسال وثيقة التوثيق — POST /api/market/v2/vendor/verification (نوع
 * الوثيقة + صورة مرفوعة بقواعد الرفع — mediaId بغرض market_vendor_document)
 * والحالة verified_status=pending، لا يُعاد رابط الوثيقة أبداً (§23.14 —
 * القراءة «نوع الوثيقة والحالة والسبب» ضمن GET .../vendor/profile).
 * القرار (القبول/الرفض) لمسار الإدارة في الموجة 7. المورد حصراً (409 بلا
 * ملف مورد)، ومورد موثّق/قيد المراجعة لا يعيد الإرسال (409) إلا بعد رفض.
 * authedRoute + moduleGated + command + حارس refuseAdminBusinessAction.
 */

import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { enforceMarketWriteLimit } from "../ratelimit.ts";
import { requireVendorRow } from "./marketVendorV2.ts";
import { submitVendorVerification, type VendorVerificationInput } from "../domain/marketVerification.ts";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** POST /api/market/v2/vendor/verification — إرسال وثيقة التوثيق (S-04).
 * الإصلاح الأمني MK-36 (أمر security-fix.md الخطوة 2): حد كتابات
 * المستخدم المسجل بعد الحارس القائم — الحارس قبل الحد. */
export async function vendorVerificationPostV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "vendor_verification",
      objectType: "mk_vendor",
      route: "/api/market/v2/vendor/verification",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const vendor = await requireVendorRow(ctx, auth);
  const body = (await readJsonBody(ctx.request)) as VendorVerificationInput;
  const verification = await submitVendorVerification(db(ctx), vendor.id, body ?? {}, nowMs());
  /* لا رابط للوثيقة في أي استجابة (§23.14) — النوع والحالة والسبب حصراً. */
  return jsonResponse({ verification });
}
