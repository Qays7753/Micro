/**
 * System API: in-app notifications list + read marking (contract 19).
 * Opening a notification never mutates any other state.
 */

import { audit, listNotifications, notify, isNotificationType } from "../audit.ts";
import { nowMs } from "../clock.ts";
import { getSetting, putSetting, type Db } from "../db/db.ts";
import { validateDeliveryV2SettingValue } from "../application/delivery/settings.ts";
import { validateCategoryTree } from "../domain/market.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { ADMIN_REASON_MIN, requireAdmin } from "../auth/admin.ts";

/** GET /api/notifications — the recipient's in-app inbox (bounded). */
export async function listMyNotifications(db: Db, auth: AuthenticatedContext): Promise<Response> {
  const items = await listNotifications(db, auth.identityId, 100);
  return jsonResponse({ notifications: items });
}

/** POST /api/notifications/read — mark specific notifications read. */
export async function markNotificationsRead(
  db: Db,
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as { ids?: unknown };
  if (!Array.isArray(body.ids) || body.ids.length === 0 || body.ids.length > 100) {
    throw new HttpError(400, "bad_request", { field: "ids" });
  }
  const ids = body.ids.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0);
  const now = nowMs();
  for (const id of ids) {
    await db
      .prepare(
        "UPDATE network_notification SET read_at = ? WHERE id = ? AND identity_id = ? AND read_at IS NULL",
      )
      .bind(now, id, auth.identityId)
      .run();
  }
  return jsonResponse({ ok: true, updated: ids.length });
}

/** Development/test helper used by the harness to seed a notification. */
export async function seedNotificationForTests(
  db: Db,
  entry: { identityId: string; type: string; targetPath: string; idempotencyKey: string },
): Promise<void> {
  if (!isNotificationType(entry.type)) throw new HttpError(400, "bad_request", { field: "type" });
  await notify(db, { ...entry, type: entry.type as never, payload: { seeded: true } }, nowMs());
}

/** Settings the admin may flip in-product (documented owner actions).
 * EX-O14: recipient disclosure stays "blocked" until the owner/legal consent
 * decision; rate limits are engineering references (EX-O16) — final pilot
 * values remain an owner action. Anything outside this allowlist is not
 * settable through the API. */
const ADMIN_SETTINGS_ALLOWLIST: Record<string, (value: unknown) => unknown> = {
  "disclosure.recipient": value => {
    if (value !== "blocked" && value !== "allowed_after_acceptance") {
      throw new HttpError(400, "bad_request", { field: "value", reason: "invalid_disclosure_value" });
    }
    return { recipient_details_to_driver: value };
  },
  "rate.limits": value => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new HttpError(400, "bad_request", { field: "value", reason: "invalid_rate_limits" });
    }
    const parsed = value as Record<string, unknown>;
    const out: Record<string, number> = {};
    /* M1b (05/12/2026): quantityChecksPerMinute يقبل هنا الآن — الحد
     * موجود في RateLimits ويقرأه فرض API-01 (worker/ratelimit.ts) لكن
     * لم يكن مقبولاً في سطح الإعداد الإداري أبدًا؛ إضافته تكمل التصميم
     * القائم (إشارة هندسية قابلة لضبط المشرف كالحدود الأخرى، EX-O16)
     * وتحسم رشّة API-01 الموثقة (AUDIT-REPORT.md §18.5: نافذة الدقيقة
     * الثابتة 60/دقيقة تتصرّف عند كل دقيقة جديدة فتوزّع الطلبات على
     * دقيقتين على مشغّل بطيء ولا يرفض أحدها). */
    for (const key of [
      "submissionsPerDay",
      "imagesPerDay",
      "reportsPerDay",
      "guestReadsPerMinute",
      "authStartsPerMinute",
      "quantityChecksPerMinute",
    ]) {
      const raw = parsed[key];
      if (raw === undefined) continue;
      if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 1_000_000) {
        throw new HttpError(400, "bad_request", { field: `value.${key}` });
      }
      out[key] = raw;
    }
    if (Object.keys(out).length === 0) {
      throw new HttpError(400, "bad_request", { field: "value", reason: "no_valid_limits" });
    }
    return out;
  },
  /* F-25 (S12 scan): global module kill-switches — business actions only.
   * Setting "disabled" fails the module's business writes closed server-side
   * (503 module_globally_disabled) while the shared shell entry points stay
   * visible with an honest state (EX-D19). Absence of the key = enabled. */
  "market.enabled": value => {
    if (value !== "enabled" && value !== "disabled") {
      throw new HttpError(400, "bad_request", { field: "value", reason: "invalid_module_flag" });
    }
    return { market_enabled: value === "enabled" };
  },
  "delivery.enabled": value => {
    if (value !== "enabled" && value !== "disabled") {
      throw new HttpError(400, "bad_request", { field: "value", reason: "invalid_module_flag" });
    }
    return { delivery_enabled: value === "enabled" };
  },
  /* Wave 2 (final decision Q49/Q146 — شاشة إدارة التصنيفات للمشرف): the
   * admin-managed two-level category tree. The validated canonical shape is
   * stored under 'market.categories' and read by /api/market/meta and every
   * category validation path. */
  "market.categories": value => {
    return validateCategoryTree(value);
  },
  /* Delivery v2 (plan part 2أ — خطة التنفيذ §المرحلة 2): the feature flag
   * plus the [اقتراح] settings of data-model.md §4. The flag stays CLOSED
   * until the owner opens it in part 4ج (plan §3.2); validation is the one
   * shared coercer in application/delivery/settings.ts so the allowlist and
   * the reader can never drift apart. 3ج أضاف مفاتيح §3.2 الأربعة: مهلة
   * تذكير الإغلاق التلقائي وأوقات تذكيرات السائق الثلاثة (دقائق عمّان). */
  ...Object.fromEntries(
    [
      "delivery_v2",
      "delivery.evidence_expiry_warn_days",
      "delivery.max_fare_minor",
      "delivery.notify_no_reply_hours",
      "delivery.notifications_retention_days",
      "delivery.auto_close_reminder_hours",
      "delivery.pickup_reminder_minutes",
      "delivery.delivery_day_reminder_minutes",
      "delivery.evening_reminder_minutes",
      "delivery.repeat_flags_threshold",
      "delivery.route_request_duplicate_days",
      "delivery_v2_testers",
    ].map(key => [
      key,
      (value: unknown) => {
        const coerced = validateDeliveryV2SettingValue(key, value);
        if (coerced === null) {
          throw new HttpError(400, "bad_request", {
            field: "value",
            reason: `invalid_${key.replace(/\./g, "_")}`,
          });
        }
        return coerced;
      },
    ]),
  ),
};

/** GET /api/admin/settings/:key — admin-only read of an allowlisted setting. */
export async function getAdminSetting(
  db: Db,
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  const key = ctx.params.key!;
  if (!Object.prototype.hasOwnProperty.call(ADMIN_SETTINGS_ALLOWLIST, key)) {
    throw new HttpError(404, "not_found");
  }
  const value = await getSetting<unknown>(db, key, null);
  return jsonResponse({ key, value });
}

/** PUT /api/admin/settings/:key — admin-only, allowlisted network settings.
 * أ.7/أ.12.10/أ.14.4 (لوحة الإدارة — الخطوة 3): السبب إلزامي بعد التقليم،
 * والسجل يكتب القيمة قبل وبعد وبالسبب. الحد الأدنى ADMIN_REASON_MIN
 * الموحّد في نقطة فحص المدير (3 أحرف — القيمة الأكثر استعمالاً في شاشات
 * الإدارة وخادم الخطوة 2: reason_required 3–300)؛ والمواصفة (أ.5) تذكر
 * 10 للحقول الجديدة — موثّق الفرق في تقرير الخطوة 3. */
export async function putAdminSetting(
  db: Db,
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  const key = ctx.params.key!;
  const transform = ADMIN_SETTINGS_ALLOWLIST[key];
  if (transform === undefined) throw new HttpError(404, "not_found");
  const body = (await readJsonBody(ctx.request)) as { value?: unknown; reason?: unknown };
  const value = transform(body.value);
  const trimmedReason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (trimmedReason.length < ADMIN_REASON_MIN) throw new HttpError(400, "bad_request", { field: "reason" });
  const reason = trimmedReason.slice(0, 500);
  const before = await getSetting<unknown>(db, key, null);
  const now = nowMs();
  await putSetting(db, key, value, auth.identityId, now);
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action: "admin_setting_update",
      objectType: "network_settings",
      objectId: key,
      result: "success",
      meta: { key, before, after: value, reason },
    },
    now,
  );
  return jsonResponse({ ok: true, key, value });
}
