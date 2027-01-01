/**
 * عارض نصوص إشعارات ديليفري v2 (خطة التسليم 3ج — المواصفة §12): يركّب نص
 * صف الإشعار من نوعه وحمولته عبر مفاتيح الكتالوج n.* الحرفية — لا نص
 * عربي هنا، ولا نص مُخترع: النوع الذي تنقص حمولته متغيراته المطلوبة
 * يُعرض بنوعه الخام الصادق (fallback) بدل نص أعمى.
 */
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import { formatDeliveryMinor } from "@/components/delivery/Money";
import { businessDateFromTimestamp, formatLocalDate, formatTimestampTime } from "@/presentation/formatters";

export interface DeliveryNotificationPayloadView {
  driver?: string;
  project?: string;
  bookingNo?: number;
  reason?: string;
  reasonKey?: string;
  priceMinor?: string;
  amountMinor?: string;
  note?: string;
  text?: string;
  count?: number;
  pickupAt?: number;
  dayText?: string;
  route?: string;
  /* 4ج (الجزء 15 «النصوص»): حقل «التغيير» في حمولة اقتراح G-08 من
   * الخادم (worker/delivery/proposals.ts يكتب الاسم نفسه بقيم «السعر»
   * و«الموعد» و«السعر والموعد») — مُعلن هنا فيكفّ الوصول بالسلسلة
   * الحرفية p["التغيير"] (حارس النص الحرفي) ويعطي النوع الصادق. */
  التغيير?: string;
  /* ش3 (أمر مركز إشعارات واحد 29/12/2026): اسم السائق ورقمه في حمولات
   * الإشارات الإدارية الثلاث (dv2_a_driver_application وreapplication
   * وprofile_edit) — يُضاف displayName عند الإرسال في driverSelfService.ts. */
  displayName?: string;
  driverNo?: number;
  [key: string]: unknown;
}

export interface RenderedNotification {
  title: string;
}

/* 4ج (الجزء 15 «النصوص»/§0.5): {الوقت} و{اليوم} عبر النواة الكنونية لا
 * toLocale المحلية — 12 ساعة بص/م وأرقام ASCII، والتاريخ dd/mm/yyyy بتاريخ
 * الأعمال الكنوني بتوقيت عمّان (نمط D-05 نفسه). */
function timeOf(at: number | undefined): string {
  if (at === undefined) return "";
  return formatTimestampTime(new Date(at).toISOString()) ?? "";
}

function dateOf(at: number | undefined): string {
  if (at === undefined) return "";
  return formatLocalDate(businessDateFromTimestamp(new Date(at).toISOString())) ?? "";
}

function moneyOf(minor: string | number | undefined): string {
  if (minor === undefined) return "";
  return formatDeliveryMinor(String(minor), "compact") ?? "";
}

interface Rule {
  key: DeliveryStringKey;
  vars: (payload: DeliveryNotificationPayloadView) => Record<string, string>;
}

/** §12.2 — صاحب المشروع. */
const OWNER_RULES: Record<string, Rule> = {
  dv2_o_driver_confirmed: {
    key: "n.o_driver_confirmed",
    vars: p => ({ السائق: p.driver ?? "", اليوم: dateOf(p.pickupAt), الوقت: timeOf(p.pickupAt) }),
  },
  dv2_o_driver_offered_other_price: {
    key: "n.o_driver_offered_other_price",
    vars: p => ({ السائق: p.driver ?? "", السعر: moneyOf(p.priceMinor) }),
  },
  dv2_o_driver_declined: {
    key: "n.o_driver_declined",
    vars: p => ({ السائق: p.driver ?? "", السبب: p.reason ?? "" }),
  },
  dv2_o_driver_cancelled_after_confirm: {
    key: "n.o_driver_cancelled_after_confirm",
    vars: p => ({ السائق: p.driver ?? "", السبب: p.reason ?? p.reasonKey ?? "" }),
  },
  dv2_o_pickup_recorded: { key: "n.o_pickup_recorded", vars: p => ({ السائق: p.driver ?? "" }) },
  dv2_o_delivered_recorded: {
    key: "n.o_delivered_recorded",
    vars: p => ({ السائق: p.driver ?? "", المستلم: String(p.recipient ?? p.project ?? "") }),
  },
  dv2_o_delivery_failed_recorded: {
    key: "n.o_delivery_failed_recorded",
    vars: p => ({ السائق: p.driver ?? "", السبب: p.reason ?? p.reasonKey ?? "" }),
  },
  dv2_o_return_recorded: { key: "n.o_return_recorded", vars: p => ({ السائق: p.driver ?? "" }) },
  dv2_o_pickup_after_no_show: { key: "n.o_pickup_after_no_show", vars: p => ({ السائق: p.driver ?? "" }) },
  dv2_o_money_handed: {
    key: "n.o_money_handed",
    vars: p => ({ السائق: p.driver ?? "", المبلغ: moneyOf(p.amountMinor) }),
  },
  dv2_o_moved_to_admin: { key: "n.o_moved_to_admin", vars: p => ({ السائق: p.driver ?? "" }) },
  dv2_o_admin_decision: {
    key: "n.o_admin_decision",
    vars: p => ({ السائق: p.driver ?? "", الملاحظة: p.note ?? "" }),
  },
  dv2_o_admin_alert: { key: "n.o_admin_alert", vars: p => ({ النص: p.text ?? "" }) },
  dv2_o_auto_close_reminder: { key: "n.o_auto_close_reminder", vars: p => ({ السائق: p.driver ?? "" }) },
  /* 3د — التقييم (§12.2/§12.3): التذكير بعد 24 ساعة والإشعار للسائق. */
  dv2_o_rate_reminder: {
    key: "n.o_rate_reminder",
    vars: p => ({ السائق: p.driver ?? "", الوقت: String(p.time ?? "") }),
  },
  dv2_o_project_delivery_suspended: {
    key: "n.o_project_delivery_suspended",
    vars: p => ({ المشروع: p.project ?? "", السبب: p.reason ?? "" }),
  },
  dv2_o_project_delivery_restored: {
    key: "n.o_project_delivery_restored",
    vars: p => ({ المشروع: p.project ?? "" }),
  },
  dv2_o_no_reply_reminder: {
    key: "n.o_no_reply_reminder",
    vars: p => ({ السائق: p.driver ?? "", الوقت: dateOf(p.pickupAt) }),
  },
  dv2_o_request_expired: { key: "n.o_request_expired", vars: p => ({ السائق: p.driver ?? "" }) },
  /* 4أ — G-08 (§12.2): «اقترح {السائق} تغيير {التغيير}.» والرد عليه. */
  /* ش3 (أمر مركز إشعارات واحد 29/12/2026): إيقاف السائق يلغي حجز صاحب
   * المشروع أو يُبقيه — الاسم يُضاف عند الإرسال في driverAdminDrivers.ts
   * والوجهة الحجز نفسه بدل صفحة الإشعارات. */
  dv2_o_driver_suspended_booking_cancelled: {
    key: "n.o_driver_suspended_booking_cancelled",
    vars: p => ({ السائق: p.driver ?? "" }),
  },
  dv2_o_driver_suspended_goods_with_driver: {
    key: "n.o_driver_suspended_goods_with_driver",
    vars: p => ({ السائق: p.driver ?? "" }),
  },
  dv2_o_proposal_received: {
    key: "n.o_proposal_received",
    vars: p => ({ السائق: p.driver ?? "", التغيير: p.التغيير ?? "" }),
  },
  dv2_o_proposal_answered_yes: { key: "n.o_proposal_answered_yes", vars: p => ({ السائق: p.driver ?? "" }) },
  dv2_o_proposal_answered_no: {
    key: "n.o_proposal_answered_no",
    vars: p => ({ السائق: p.driver ?? "" }),
  },
};

/** §12.3 — السائق. */
const DRIVER_RULES: Record<string, Rule> = {
  dv2_d_new_request: {
    key: "n.d_new_request",
    vars: p => ({
      المشروع: p.project ?? "",
      التاريخ: dateOf(p.pickupAt),
      من: String(p.from ?? ""),
      إلى: String(p.to ?? ""),
    }),
  },
  dv2_d_new_requests_batch: { key: "n.d_new_requests_batch", vars: p => ({ العدد: String(p.count ?? 0) }) },
  dv2_d_request_modified: {
    key: "n.d_request_modified",
    vars: p => ({ المشروع: p.project ?? "", التاريخ: dateOf(p.pickupAt) }),
  },
  dv2_d_request_cancelled_before_reply: {
    key: "n.d_request_cancelled_before_reply",
    vars: p => ({ المشروع: p.project ?? "", التاريخ: dateOf(p.pickupAt) }),
  },
  dv2_d_booking_cancelled_after_reply: {
    key: "n.d_booking_cancelled_after_reply",
    vars: p => ({ المشروع: p.project ?? "", السبب: p.reason ?? p.reasonKey ?? "" }),
  },
  dv2_d_price_approved: {
    key: "n.d_price_approved",
    vars: p => ({
      المشروع: p.project ?? "",
      السعر: moneyOf(p.priceMinor),
      اليوم: dateOf(p.pickupAt),
      الوقت: timeOf(p.pickupAt),
    }),
  },
  dv2_d_price_rejected: { key: "n.d_price_rejected", vars: p => ({ المشروع: p.project ?? "" }) },
  dv2_d_request_expired: {
    key: "n.d_request_expired",
    vars: p => ({ المشروع: p.project ?? "", التاريخ: dateOf(p.pickupAt) }),
  },
  dv2_d_completion_confirmed: { key: "n.d_completion_confirmed", vars: p => ({ المشروع: p.project ?? "" }) },
  dv2_d_owner_recorded_delivery_and_payment: {
    key: "n.d_owner_recorded_delivery_and_payment",
    vars: p => ({ المشروع: p.project ?? "", المبلغ: moneyOf(p.amountMinor) }),
  },
  dv2_d_no_show_recorded: { key: "n.d_no_show_recorded", vars: p => ({ المشروع: p.project ?? "" }) },
  dv2_d_money_receipt_confirmed: {
    key: "n.d_money_receipt_confirmed",
    vars: p => ({ المشروع: p.project ?? "", المبلغ: moneyOf(p.amountMinor) }),
  },
  dv2_d_pickup_reminder: {
    key: "n.d_pickup_reminder",
    vars: p => ({ العدد: String(p.count ?? 1), الوقت: timeOf(p.pickupAt), المنطقة: String(p.from ?? "") }),
  },
  dv2_d_delivery_day_reminder: {
    key: "n.d_delivery_day_reminder",
    vars: p => ({ العدد: String(p.count ?? 0) }),
  },
  dv2_d_evening_reminder: { key: "n.d_evening_reminder", vars: p => ({ العدد: String(p.count ?? 0) }) },
  dv2_d_new_rating: {
    key: "n.d_new_rating",
    vars: p => ({ المشروع: p.project ?? "", النجوم: String(p.stars ?? "") }),
  },
  dv2_d_moved_to_admin: { key: "n.d_moved_to_admin", vars: p => ({ المشروع: p.project ?? "" }) },
  dv2_d_admin_decision: {
    key: "n.d_admin_decision",
    vars: p => ({ المشروع: p.project ?? "", الملاحظة: p.note ?? "" }),
  },
  dv2_d_admin_alert: { key: "n.d_admin_alert", vars: p => ({ النص: p.text ?? "" }) },
  dv2_d_application_accepted: { key: "n.d_application_accepted", vars: () => ({}) },
  dv2_d_application_rejected: { key: "n.d_application_rejected", vars: p => ({ السبب: p.reason ?? "" }) },
  dv2_d_profile_edit_accepted: { key: "n.d_profile_edit_accepted", vars: () => ({}) },
  dv2_d_profile_edit_rejected: { key: "n.d_profile_edit_rejected", vars: p => ({ السبب: p.reason ?? "" }) },
  dv2_d_suspended: { key: "n.d_suspended", vars: p => ({ السبب: p.reason ?? "" }) },
  dv2_d_reactivated: { key: "n.d_reactivated", vars: () => ({}) },
  dv2_d_project_suspended_impact: {
    key: "n.d_project_suspended_impact",
    vars: p => ({ المشروع: p.project ?? "" }),
  },
  /* 4أ — G-08 (§12.3): «اقترح {المشروع} تغيير {التغيير}.» والرد عليه. */
  dv2_d_proposal_received: {
    key: "n.d_proposal_received",
    vars: p => ({ المشروع: p.project ?? "", التغيير: p.التغيير ?? "" }),
  },
  dv2_d_proposal_answered_yes: {
    key: "n.d_proposal_answered_yes",
    vars: p => ({ المشروع: p.project ?? "" }),
  },
  dv2_d_proposal_answered_no: {
    key: "n.d_proposal_answered_no",
    vars: p => ({ المشروع: p.project ?? "" }),
  },
};

/** §12.4 — الإدارة. */
const ADMIN_RULES: Record<string, Rule> = {
  dv2_a_booking_moved_to_admin: {
    key: "n.a_booking_moved_to_admin",
    vars: p => ({ رقم: String(p.bookingNo ?? ""), السبب: p.reason ?? String(p.kind ?? "") }),
  },
  dv2_a_objection: { key: "n.a_objection", vars: p => ({ رقم: String(p.bookingNo ?? "") }) },
  dv2_a_report: {
    key: "n.a_report",
    vars: p => ({ رقم: String(p.bookingNo ?? ""), السبب: p.reason ?? p.reasonKey ?? "" }),
  },
  /* 4أ — A-11/A-13 (§12.4): الإشارات المتكررة وطلب سائق لطريق. */
  dv2_a_repeat_signals: {
    key: "n.a_repeat_signals",
    vars: p => ({ الاسم: p.driver ?? "", N: String(p.count ?? "") }),
  },
  dv2_a_route_request: {
    key: "n.a_route_request",
    vars: p => ({ من: String(p.from ?? ""), إلى: String(p.to ?? "") }),
  },
  /* ش3 (أمر مركز إشعارات واحد 29/12/2026): إشارات التقديم وتعديل الملف —
   * الاسم يُضاف عند الإرسال (driverSelfService.ts) ويُقرأ من الحمولة. */
  dv2_a_driver_application: {
    key: "n.a_driver_application",
    vars: p => ({ الاسم: p.displayName ?? "", الرقم: String(p.driverNo ?? "") }),
  },
  dv2_a_driver_reapplication: {
    key: "n.a_driver_reapplication",
    vars: p => ({ الاسم: p.displayName ?? "" }),
  },
  dv2_a_driver_profile_edit: {
    key: "n.a_driver_profile_edit",
    vars: p => ({ الاسم: p.displayName ?? "" }),
  },
};

const RULES: Record<string, Rule> = { ...OWNER_RULES, ...DRIVER_RULES, ...ADMIN_RULES };

/** نص صف الإشعار — كل نوع مُرسل له نص: جملة الكتالوج بحمولة كاملة،
 * والجملة البديلة الصادقة للنوع بلا نص أو الحمولة الناقصة (ش3). */
export function renderDeliveryNotification(
  type: string,
  payload: DeliveryNotificationPayloadView | null,
): RenderedNotification | null {
  if (type === "dv2_test") return { title: t("notify.test.title") };
  /* أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 5): تحذير الإدارة من
   * غياب نسخة جيدة — جملة الكتالوج بلا متغيرات. */
  if (type === "ops_backup_stale") return { title: t("notify.ops.backup_stale") };
  /* أمر ما قبل الإطلاق 4.6 (SYS-23): إشعار الأمان الشخصي «دخول من جهاز
   * جديد» — نفس الصندوق المشترك؛ الجهاز ناقص = جملة الحساب البديلة. */
  if (type === "security_new_device_signin") {
    const device = typeof payload?.device === "string" ? payload.device : "";
    if (device === "") return { title: t("n.fallback_account") };
    return { title: tf("notify.security.new_device", { الجهاز: device }) };
  }
  if (type === "ask_capacity_warning") return { title: t("notify.admin.ask_capacity") };
  const rule = RULES[type];
  if (rule === undefined) return { title: fallbackTitle(type) };
  const vars = rule.vars(payload ?? {});
  // أي متغير فارغ = حمولة ناقصة — الجملة البديلة الصادقة لا الرمز الخام
  // (ش3: النوع بلا نص أو الحمولة الناقصة — ومنها الإشعارات القديمة).
  if (Object.values(vars).some(value => value === "")) return { title: fallbackTitle(type) };
  try {
    return { title: tf(rule.key, vars) };
  } catch {
    return { title: fallbackTitle(type) };
  }
}

/** الجملة البديلة الصادقة (ش3): «لديك تحديث من التوصيل. افتحه لترى
 * التفاصيل.» لأنواع dv2_، و«لديك تحديث على حسابك.» لغيرها — لا رمز خام
 * يصل القائمة أبدًا. */
function fallbackTitle(type: string): string {
  return type.startsWith("dv2_") ? t("n.fallback_delivery") : t("n.fallback_account");
}

/** سطر الواجهة فوق النص (§12.1): اسم المشروع من الحمولة (ifc أو project)،
 * و«كسائق في Micro» للسائق، و«إدارة التوصيل» للإدارة — أو لا سطر. */
export function deliveryNotificationInterfaceLine(
  type: string,
  payload: { ifc?: unknown; project?: unknown } | null,
): string | null {
  const ifc = payload?.ifc;
  if (typeof ifc === "string" && ifc.length > 0) return ifc;
  if (type.startsWith("dv2_d_")) return t("n.ifc_driver");
  if (type.startsWith("dv2_a_")) return t("n.ifc_admin");
  const project = payload?.project;
  return typeof project === "string" && project.length > 0 ? project : null;
}
