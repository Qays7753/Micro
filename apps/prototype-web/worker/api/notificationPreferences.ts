/**
 * د5 (أمر phase3-general — 27/12/2026 — DOC-054): تفضيلات الإشعارات لكل
 * نوع — الطلبات، والمالية، والتوصيل، والسوق. تُخزَّن الأنواع الأربعة
 * (notification_preference — الترحيل 0049) وتُطبَّق عند الإرسال من الخادم
 * (webPush). القاعدة الصلبة خادمياً: طلب إطفاء «التوصيل» من حساب له دور
 * سائق يُرفض برسالة (لا الواجهة وحدها). حساب بلا صف تفضيل: كل شيء مفعّل.
 * إشعارات أمان الحساب بلا تصنيف تصل دائماً — لا مفتاح لها أصلاً. التفضيل
 * للحساب لا للجهاز (يظهر نفسه على جهاز ثانٍ) ويُحذف مع حذف الحساب.
 */
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import type { Db } from "../db/db.ts";
import { nowMs } from "../clock.ts";
import { audit } from "../audit.ts";

/** الأنواع الأربعة المخزنة — يُعرض في الواجهة منها اليوم ما يُرسل إلى الهاتف
 * فعلاً (السوق حصراً الآن؛ الطلبات والمالية بلا إشعار هاتف بعد، والتوصيل
 * داخل التطبيق — لا مفتاح لنوع لا يُرسل شيئاً بعد). */
export const NOTIFICATION_CATEGORIES = ["orders", "finance", "delivery", "market"] as const;
export type PreferenceCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface NotificationPreferenceView {
  category: PreferenceCategory;
  pushEnabled: boolean;
}

async function driverRoleActive(db: Db, identityId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT COUNT(*)::int AS n FROM driver_profile WHERE identity_id = ? AND status != 'removed'")
    .bind(identityId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0) > 0;
}

/** GET /api/notification-preferences — الأنواع الأربعة بقيمها (بلا صف = مفعّل). */
export async function getNotificationPreferences(db: Db, auth: AuthenticatedContext): Promise<Response> {
  const rows = await db
    .prepare("SELECT category, push_enabled FROM notification_preference WHERE identity_id = ?")
    .bind(auth.identityId)
    .all<Record<string, unknown>>();
  const saved = new Map<string, boolean>();
  for (const row of rows.results) {
    saved.set(String(row.category), Boolean(row.push_enabled));
  }
  const preferences: NotificationPreferenceView[] = NOTIFICATION_CATEGORIES.map(category => ({
    category,
    pushEnabled: saved.get(category) ?? true,
  }));
  return jsonResponse({ preferences });
}

/** POST /api/notification-preferences {category, pushEnabled} — حفظ التفضيل. */
export async function saveNotificationPreference(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as { category?: unknown; pushEnabled?: unknown };
  if (
    typeof body.category !== "string" ||
    !(NOTIFICATION_CATEGORIES as readonly string[]).includes(body.category)
  ) {
    throw new HttpError(400, "bad_request", { field: "category" });
  }
  if (typeof body.pushEnabled !== "boolean") {
    throw new HttpError(400, "bad_request", { field: "pushEnabled" });
  }
  const category = body.category as PreferenceCategory;
  const pushEnabled = body.pushEnabled;
  /* «التوصيل» لا يُطفأ لمن هو سائق — الرفض خادمي برسالة لا واجهة وحدها. */
  if (category === "delivery" && !pushEnabled) {
    const isDriver = await driverRoleActive(ctx.env.DB, auth.identityId);
    if (isDriver) {
      throw new HttpError(403, "forbidden", {
        reason: "driver_delivery_push_required",
        message: "إشعارات التوصيل أساسية لدور السائق — تبقى مفعّلة ولا تُطفأ.",
      });
    }
  }
  const now = nowMs();
  await ctx.env.DB
    .prepare(
      "INSERT INTO notification_preference (identity_id, category, push_enabled, updated_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT (identity_id, category) DO UPDATE SET push_enabled = excluded.push_enabled, updated_at = excluded.updated_at",
    )
    .bind(auth.identityId, category, pushEnabled, now)
    .run();
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "notification_preference_saved",
      objectType: "network_identity",
      objectId: auth.identityId,
      result: "success",
      meta: { category, pushEnabled },
    },
    now,
  );
  return jsonResponse({ ok: true, preferences: [{ category, pushEnabled }] });
}
