/**
 * Delivery v2 settings (delivery plan part 2أ item 3 — خطة التنفيذ §المرحلة 2):
 * every [اقتراح] value and every deadline that the spec marks as a setting is
 * read from `network_settings` through this module ALONE — no delivery v2
 * number is hard-coded anywhere else in the worker. Defaults are the
 * documented suggestions (docs/delivery/data-model.md §4); the admin
 * allowlist (worker/api/system.ts) lets the owner/admin flip each key
 * in-product without a deploy.
 *
 * The feature flag `delivery_v2` (plan §3.2) is CLOSED by default and stays
 * closed until the owner approves opening it in part 4ج — every v2
 * party-facing route is fail-closed behind it (`deliveryV2Gated`).
 */

import { getSetting, type Db } from "../../db/db.ts";

export interface DeliveryV2Settings {
  /** delivery_v2 — the feature flag (plan §3.2): closed until 4ج. */
  enabled: boolean;
  /** delivery.evidence_expiry_warn_days — A-12 warning lead [اقتراح 7]. */
  evidenceExpiryWarnDays: number;
  /** delivery.max_fare_minor — the fare ceiling (0.5; carried from the
   * existing limit; money is TEXT minor units everywhere in delivery v2). */
  maxFareMinor: number;
  /** delivery.notify_no_reply_hours — the no-reply reminder before the
   * earlier of جاهز_من/بداية_الوصول (3.2 [اقتراح 24]). */
  notifyNoReplyHours: number;
  /** delivery.notifications_retention_days — G-03 notification box
   * retention [اقتراح 30]. The permanent booking/driver event logs are NOT
   * covered by this: they are never deleted (2أ item 4). */
  notificationsRetentionDays: number;
  /** delivery.auto_close_reminder_hours — 3ج §3.2 [اقتراح 4]: the reminder
   * before «وصل ← مكتمل تلقائياً» («سيصير الحجز مكتملًا بعد 4 ساعات»). */
  autoCloseReminderHours: number;
  /** delivery.pickup_reminder_minutes — 3ج §3.2 [اقتراح 20:00]: تذكير
   * السائق بالجلب مساء اليوم السابق — دقائق من منتصف الليل بتوقيت عمّان. */
  pickupReminderMinutes: number;
  /** delivery.delivery_day_reminder_minutes — 3ج §3.2 [اقتراح 7:30]:
   * تذكير السائق بيوم التوصيل صباحًا (دقائق من منتصف الليل بتوقيت عمّان). */
  deliveryDayReminderMinutes: number;
  /** delivery.evening_reminder_minutes — 3ج §3.2 [اقتراح 21:00]: تذكير
   * المساء «حجوزات تحتاج تحديثاً» (دقائق من منتصف الليل بتوقيت عمّان). */
  eveningReminderMinutes: number;
  /** delivery.repeat_flags_threshold — 4أ A-11 [الكونسبت §5.3]: عدد
   * الإشارات خلال 30 يومًا الذي يظهر به الطرف في قائمة الإشارات المتكررة
   * ويخطر الإدارة (3 مثالاً في المواصفة — قابل للتعديل). */
  repeatFlagsThreshold: number;
  /** delivery.route_request_duplicate_days — 4أ O-03 [اقتراح]: نافذة
   * «سبق أن طلبت هذا الطريق» بالنسبة للمشروع الواحد (7 أيام مثالاً). */
  routeRequestDuplicateDays: number;
}

const DEFAULTS: DeliveryV2Settings = {
  enabled: false,
  evidenceExpiryWarnDays: 7,
  maxFareMinor: 10_000_000,
  notifyNoReplyHours: 24,
  notificationsRetentionDays: 30,
  autoCloseReminderHours: 4,
  pickupReminderMinutes: 20 * 60,
  deliveryDayReminderMinutes: 7 * 60 + 30,
  eveningReminderMinutes: 21 * 60,
  repeatFlagsThreshold: 3,
  routeRequestDuplicateDays: 7,
};

/** The closed default set, exposed for the settings-shape test. */
export function deliveryV2SettingsDefaults(): DeliveryV2Settings {
  return { ...DEFAULTS };
}

/** Read the whole delivery v2 settings block in one round trip of reads. */
export async function readDeliveryV2Settings(db: Db): Promise<DeliveryV2Settings> {
  const [
    enabled,
    evidenceExpiryWarnDays,
    maxFareMinor,
    notifyNoReplyHours,
    retentionDays,
    autoCloseReminderHours,
    pickupReminderMinutes,
    deliveryDayReminderMinutes,
    eveningReminderMinutes,
    repeatFlagsThreshold,
    routeRequestDuplicateDays,
  ] = await Promise.all([
    getSetting<boolean>(db, "delivery_v2", DEFAULTS.enabled),
    getSetting<number>(db, "delivery.evidence_expiry_warn_days", DEFAULTS.evidenceExpiryWarnDays),
    getSetting<number>(db, "delivery.max_fare_minor", DEFAULTS.maxFareMinor),
    getSetting<number>(db, "delivery.notify_no_reply_hours", DEFAULTS.notifyNoReplyHours),
    getSetting<number>(db, "delivery.notifications_retention_days", DEFAULTS.notificationsRetentionDays),
    getSetting<number>(db, "delivery.auto_close_reminder_hours", DEFAULTS.autoCloseReminderHours),
    getSetting<number>(db, "delivery.pickup_reminder_minutes", DEFAULTS.pickupReminderMinutes),
    getSetting<number>(db, "delivery.delivery_day_reminder_minutes", DEFAULTS.deliveryDayReminderMinutes),
    getSetting<number>(db, "delivery.evening_reminder_minutes", DEFAULTS.eveningReminderMinutes),
    getSetting<number>(db, "delivery.repeat_flags_threshold", DEFAULTS.repeatFlagsThreshold),
    getSetting<number>(db, "delivery.route_request_duplicate_days", DEFAULTS.routeRequestDuplicateDays),
  ]);
  return {
    enabled,
    evidenceExpiryWarnDays,
    maxFareMinor,
    notifyNoReplyHours,
    notificationsRetentionDays: retentionDays,
    autoCloseReminderHours,
    pickupReminderMinutes,
    deliveryDayReminderMinutes,
    eveningReminderMinutes,
    repeatFlagsThreshold,
    routeRequestDuplicateDays,
  };
}

/** The feature flag alone (fail-closed default) for cheap route gating. */
export async function deliveryV2Enabled(db: Db): Promise<boolean> {
  return getSetting<boolean>(db, "delivery_v2", DEFAULTS.enabled);
}

/** Coerce a raw admin-provided value for a delivery v2 settings key — the
 * shared validation used by the allowlist entries in api/system.ts. */
export function validateDeliveryV2SettingValue(key: string, value: unknown): unknown | null {
  switch (key) {
    case "delivery_v2":
      return typeof value === "boolean" ? value : null;
    case "delivery.evidence_expiry_warn_days":
      return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 90 ? value : null;
    case "delivery.max_fare_minor":
      return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10_000_000
        ? value
        : null;
    case "delivery.notify_no_reply_hours":
      return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 72 ? value : null;
    case "delivery.notifications_retention_days":
      return typeof value === "number" && Number.isInteger(value) && value >= 7 && value <= 365
        ? value
        : null;
    case "delivery.auto_close_reminder_hours":
      return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 12 ? value : null;
    case "delivery.pickup_reminder_minutes":
    case "delivery.delivery_day_reminder_minutes":
    case "delivery.evening_reminder_minutes":
      return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 23 * 60 + 59
        ? value
        : null;
    case "delivery.repeat_flags_threshold":
      return typeof value === "number" && Number.isInteger(value) && value >= 2 && value <= 20 ? value : null;
    case "delivery.route_request_duplicate_days":
      return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 30 ? value : null;
    default:
      return null;
  }
}
