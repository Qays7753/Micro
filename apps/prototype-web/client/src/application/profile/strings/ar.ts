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
  // ─── قسم السجل الأمني (أمر 4.6 — SYS-23) ───
  "pf.security.log_title": "سجل الأمان",
  // تسميات أنواع الأحداث الشخصية — حقول آمنة حصرًا (نوع مشتق ووقت ووصف جهاز)
  "pf.security.kind.signin": "دخول",
  "pf.security.kind.signout": "خروج",
  "pf.security.kind.new_device": "جهاز جديد",
  "pf.security.kind.deleted": "حذف الحساب",
};
