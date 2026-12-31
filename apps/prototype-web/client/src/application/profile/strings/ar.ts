/**
 * نصوص ملف الحساب العربية (كتالوج pf.*) — إصلاح ما قبل الإطلاق 4.6
 * (أمر المالك 23/12/2026 — انظر keys.ts للتوثيق الكامل): النصوص الجديدة
 * للجلسات والأمان الشخصي (عناوين القسمين وتسميات أنواع السجل وأزرار
 * السحب لكل جهاز) تُقرأ من هنا حصرًا — لا نص عربي حرفي لها في ملفات
 * الواجهة. نصوص الأقسام الأقدم تبقى كما وثّقها تاريخها (سقوف CAPS).
 */
import type { ProfileStringKey } from "./keys";

export const PF_STRINGS_AR: Record<ProfileStringKey, string> = {
  // ─── قسم جلسات الأجهزة (أمر 4.6 — SYS-22/82) ───
  "pf.sessions.title": "جلسات الأجهزة",
  /* سحب الجلسة الحالية يخلي الخادم كوكيها فهذا خروج كامل من هذا الجهاز —
   * نفس سلوك سحب الكل (توثيق 4.6 في DeviceSessionsSection). */
  "pf.sessions.revoke_current": "اخرج من هذا الجهاز",
  "pf.sessions.revoke_other": "اسحب هذا الجهاز",
  /* أمر دفعة السيرفر 30/12/2026 (س2): زر «أخرج الأجهزة الأخرى كلها» — يُبقي هذا الهاتف داخلاً. */
  "pf.sessions.signout_others": "أخرج الأجهزة الأخرى كلها",
  // ─── قسم السجل الأمني (أمر 4.6 — SYS-23) ───
  "pf.security.log_title": "سجل الأمان",
  // تسميات أنواع الأحداث الشخصية — حقول آمنة حصرًا (نوع مشتق ووقت ووصف جهاز)
  "pf.security.kind.signin": "دخول",
  "pf.security.kind.signout": "خروج",
  "pf.security.kind.new_device": "جهاز جديد",
  "pf.security.kind.deleted": "حذف الحساب",

  // ─── قسم الصور (د4 — أمر phase3-general، 27/12/2026) ───
  "pf.photos.title": "الصور",
  "pf.photos.note":
    "صورة لمشروعك وصورة شخصية، وكلتاهما اختيارية. يمكنك رفعهما أو استبدالهما أو حذفهما متى شئت.",
  "pf.photos.aria": "صور الحساب",
  "pf.photos.project_label": "صورة المشروع",
  "pf.photos.identity_label": "صورتك الشخصية",
  "pf.photos.upload": "ارفع صورة",
  "pf.photos.replace": "استبدل الصورة",
  // ─── قسم تفضيلات الإشعارات (د5 — أمر phase3-general، 27/12/2026) ───
  "pf.notification_prefs.title": "تفضيلات الإشعارات",
  "pf.notification_prefs.note":
    "إشعارات أمان الحساب مفعّلة دائماً ولا يمكن إيقافها. وتبقى جميع التنبيهات محفوظة داخل التطبيق.",
  "pf.notification_prefs.market_off": "إيقاف إشعارات السوق",
  "pf.notification_prefs.market_on": "تفعيل إشعارات السوق",
};
