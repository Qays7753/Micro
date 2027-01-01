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
  /** أمر ما قبل الإطلاق 3.6 (SYS-73): سقف نتائج الدليل بعد الفلترة
   * (delivery.directory_result_cap — افتراضي 100) — حد قابلية التوسع، لا
   * ترقيم قبل الفلترة. */
  directoryResultCap: number;
  /** delivery_v2_testers — المهمة 5 (10/12/2026): قائمة سماح بإيميلات
   * حسابات Google التي ترى ميزة ديليفري v2 قبل فتح المفتاح العام.
   * مقارنة غير حساسة لحالة الأحرف؛ القائمة فارغة افتراضيًا. */
  testers: string[];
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
  directoryResultCap: 100,
  testers: [],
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
    directoryResultCap,
    testers,
  ] = await Promise.all([
    getSetting<unknown>(db, "delivery_v2", DEFAULTS.enabled),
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
    getSetting<number>(db, "delivery.directory_result_cap", DEFAULTS.directoryResultCap),
    getSetting<unknown>(db, "delivery_v2_testers", DEFAULTS.testers),
  ]);
  return {
    enabled: deliveryModeOf(enabled) === "everyone",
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
    directoryResultCap,
    testers: readTesterEmails(testers),
  };
}

/** تطبيع قائمة إيميلات المختبِرين: نصوص صالحة فقط، صغيرة، بلا تكرار. */
export function readTesterEmails(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const email = value.trim().toLowerCase();
    if (email.length === 0 || email.length > 254 || !email.includes("@")) continue;
    if (!out.includes(email)) out.push(email);
    if (out.length >= 200) break;
  }
  return out;
}

/** The feature flag alone (fail-closed default) — kept for the state read. */
export async function deliveryV2Enabled(db: Db): Promise<boolean> {
  return deliveryModeOf(await getSetting<unknown>(db, "delivery_v2", DEFAULTS.enabled)) === "everyone";
}

export interface DeliveryV2Access {
  /** هل يرى هذا الحساب ميزة ديليفري v2؟ */
  enabled: boolean;
  /** المفتاح العام — يبقى false حتى يفتحه المالك. */
  publicEnabled: boolean;
  /** مصدر السماح: المفتاح العام، أو قائمة المختبِرين، أو لا شيء. */
  source: "flag" | "allowlist" | "none";
}

/**
 * THE ONE shared decision point for every delivery v2 route (المهمة 5):
 * the public flag OR the signed-in account in the tester allowlist. Guests
 * never pass the allowlist. All v2 gating wrappers call this function — there
 * is no second decision.
 *
 * أمر ما قبل الإطلاق 4.6 (SYS-27): القائمة تُطابق بالهوية لا بسلسلة
 * البريد وحدها — بريد المختبِر المُدرج يُحل إلى هوياته الحية (network_
 * identity)، والمُختبِر هو الهوية نفسها لا أي حساب يحمل البريد لاحقًا.
 * الحد الموثق (لا يُدَّعى غيره): الإدخال مفتاحه نص بريد يديره المالك؛
 * بريد المختبِر نفسه لو تغيّر (دخول Google ببريد جديد) خرج من القائمة
 * حتى يحدّثها المالك — لا تتبع لتاريخ البريد في هذه المرحلة التجريبية،
 * وإعادة إسناد مزوّد البريد لحساب آخر لا يمنح الوصول ما دام الحل يجري
 * على الصفوف الحية وقت الفحص.
 */
export async function deliveryV2Access(
  db: Db,
  email: string | null,
  identityId?: string,
): Promise<DeliveryV2Access> {
  const [rawFlag, rawTesters] = await Promise.all([
    getSetting<unknown>(db, "delivery_v2", DEFAULTS.enabled),
    getSetting<unknown>(db, "delivery_v2_testers", DEFAULTS.testers),
  ]);
  const mode = deliveryModeOf(rawFlag);
  if (mode === "closed") return { enabled: false, publicEnabled: false, source: "none" };
  if (mode === "everyone") return { enabled: true, publicEnabled: true, source: "flag" };
  const normalized = email === null ? null : email.trim().toLowerCase();
  if (normalized !== null && normalized.length > 0 && readTesterEmails(rawTesters).includes(normalized)) {
    if (identityId !== undefined && identityId.length > 0) {
      /* مطابقة الهوية: البريد المُدرج يجب أن يكون بريد هذه الهوية الحالي
       * فعلاً — سلسلة البريد وحدها ليست جواز مرور. */
      const identityRow = await db
        .prepare("SELECT COUNT(*) AS n FROM network_identity WHERE id = ? AND LOWER(email) = ?")
        .bind(identityId, normalized)
        .first<{ n: number }>();
      if (identityRow === null || Number(identityRow.n ?? 0) === 0) {
        return { enabled: false, publicEnabled: false, source: "none" };
      }
    }
    return { enabled: true, publicEnabled: false, source: "allowlist" };
  }
  return { enabled: false, publicEnabled: false, source: "none" };
}

/* مركز التحكم (أمر 2/1/2027 — البند 3ب): حالات التوصيل الثلاث كما تُخزَّن في
 * المفتاح delivery_v2. القيمة القديمة true تعني «للجميع» وfalse تعني
 * «للمختبرين» — سلوك اليوم كما هو، والقيمة "closed" جديدة وتعني أن لا أحد
 * يرى التوصيل (ولا المختبرون). */
export const DELIVERY_MODES = ["closed", "testers", "everyone"] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

export function deliveryModeOf(raw: unknown): DeliveryMode {
  if (raw === true || raw === "everyone") return "everyone";
  if (raw === "closed") return "closed";
  return "testers";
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
    case "delivery.directory_result_cap":
      /* أمر ما قبل الإطلاق 3.6 (SYS-73): سقف نتائج الدليل بعد الفلترة. */
      return typeof value === "number" && Number.isInteger(value) && value >= 10 && value <= 500
        ? value
        : null;
    case "delivery_v2_testers": {
      // قائمة إيميلات فقط — أي عنصر غير صالح يرفض القيمة كاملة (لا تصحيح صامت).
      if (!Array.isArray(value) || value.length > 200) return null;
      const emails = readTesterEmails(value);
      return emails.length === value.length ? emails : null;
    }
    default:
      return null;
  }
}
