/**
 * Market v2 install-invite endpoints (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 1؛ المواصفة S-10 والكونسبت §19.1):
 * دعوة الشاشة الرئيسية —
 * - GET /api/market/v2/vendor/install-invite: هل يجب عرض S-10 (أول إعلان
 *   منشور + لم يُعرض/يُرفض — install_invite_state IS NULL بترحيل 0036).
 * - POST /api/market/v2/vendor/install-invite: تسجيل «عُرض/ليس الآن/أضيف» —
 *   القيم الثلاث كلها تسدّ إعادة العرض أبداً (idempotent).
 * المورد حصراً (409 بلا ملف مورد — الصفحة لا تستدعيها إلا بعد قراءة S-01
 * الناجحة). authedRoute + moduleGated؛ الكتابة command + حارس
 * refuseAdminBusinessAction. القواعد في domain/marketInstallInvite.ts.
 */

import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { enforceMarketWriteLimit } from "../ratelimit.ts";
import { requireVendorRow } from "./marketVendorV2.ts";
import { readInstallInvite, recordInstallInviteOutcome } from "../domain/marketInstallInvite.ts";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** GET /api/market/v2/vendor/install-invite — هل يجب عرض الدعوة (S-10). */
export async function installInviteGetV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const vendor = await requireVendorRow(ctx, auth);
  const state = await readInstallInvite(db(ctx), vendor.id);
  return jsonResponse(state);
}

const OUTCOMES = ["shown", "not_now", "added"] as const;

/** POST /api/market/v2/vendor/install-invite — تسجيل نتيجة الدعوة.
 * الإصلاح الأمني MK-36 (أمر security-fix.md الخطوة 2): حد كتابات
 * المستخدم المسجل بعد الحارس القائم — الحارس قبل الحد. */
export async function installInvitePostV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "vendor_install_invite",
      objectType: "mk_user_market_state",
      route: "/api/market/v2/vendor/install-invite",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const vendor = await requireVendorRow(ctx, auth);
  const body = (await readJsonBody(ctx.request)) as { outcome?: unknown };
  if (typeof body?.outcome !== "string" || !(OUTCOMES as readonly string[]).includes(body.outcome)) {
    throw new HttpError(400, "install_invite_invalid", { field: "outcome", code: "invalid" });
  }
  const result = await recordInstallInviteOutcome(
    db(ctx),
    auth.identityId,
    body.outcome as (typeof OUTCOMES)[number],
  );
  return jsonResponse(result);
}
