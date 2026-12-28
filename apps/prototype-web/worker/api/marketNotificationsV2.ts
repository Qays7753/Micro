/**
 * Market v2 notifications endpoints (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 1؛ المواصفة الجزء 9 والكونسبت §19):
 * نقاط مركز تنبيهات السوق —
 * - GET /api/market/v2/notifications: قائمة تنبيهات المستخدم (الأحدث
 *   أولاً) مع عدد غير المقروء (شارة الجرس) وعدد «تحتاج إجراء» لشارة
 *   «إعلاناتي» (§19.1 — مستقل عن قراءة التنبيه) — المالك حصراً (من حسابه:
 *   هوية الطالب وحدها).
 * - POST /api/market/v2/notifications/read: تعليم الكل أو المعرّفات المحددة
 *   idempotent.
 * كلها authedRoute + moduleGated("market") (بأمر الخطوة 1)؛ القراءة بلا
 * command والكتابة command. المصدر mk_notification وحده (لا Toast ولا
 * إشعارات الهاتف هنا — §19.1). القواعد في domain/marketNotifications.ts.
 */

import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { enforceMarketWriteLimit } from "../ratelimit.ts";
import {
  markMarketNotificationsRead,
  parseMarketNotificationCursor,
  readMarketNotifications,
} from "../domain/marketNotifications.ts";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** GET /api/market/v2/notifications — القائمة والعددان (شارة الجرس وإعلاناتي). */
export async function notificationsGetV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  /* سوق-77 (أمر phase4-final): مؤشر الصفحة (createdAt:id) — الفاسد 400. */
  const cursor = parseMarketNotificationCursor(ctx.url.searchParams.get("cursor"));
  const view = await readMarketNotifications(db(ctx), auth.identityId, nowMs(), cursor);
  return jsonResponse(view);
}

/** POST /api/market/v2/notifications/read — الكل أو المعرّفات المحددة.
 * كتابة: حارس الإدارة أولاً (أمر الخطوة 1 — أصلحه اختبار الخطوة 4)، ثم حد
 * كتابات المستخدم المسجل (الإصلاح الأمني MK-36 — أمر security-fix.md
 * الخطوة 2: الحارس قبل الحد).
 */
export async function notificationsReadV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "notifications_read",
      objectType: "mk_notification",
      route: "/api/market/v2/notifications/read",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const body = (await readJsonBody(ctx.request)) as { ids?: unknown };
  let ids: number[] | null = null;
  if (Array.isArray(body?.ids)) {
    const parsed = body.ids.map((id: unknown) =>
      typeof id === "number" && Number.isSafeInteger(id) ? id : NaN,
    );
    if (parsed.some(id => !Number.isInteger(id)) || parsed.some(id => id <= 0)) {
      throw new HttpError(400, "notifications_read_invalid", { field: "ids", code: "invalid" });
    }
    ids = parsed;
  }
  const result = await markMarketNotificationsRead(db(ctx), auth.identityId, ids, nowMs());
  return jsonResponse(result);
}
