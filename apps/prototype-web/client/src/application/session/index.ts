/**
 * المرحلة 1 (خ2 — أمر المالك 25/12/2026): باب بيت جلسة الحساب — خدمات
 * دورة الخروج (تحذير الخطوات غير المرسلة ومسح نسخ بيانات الحساب المحفوظة
 * على الخادم من الهاتف). الواجهة تستورد من هنا حصراً (STR-615).
 */
export {
  UNSSENT_STEPS_SIGNOUT_WARNING,
  countUnsentDeliverySteps,
  confirmSignoutWithUnsentSteps,
  clearServerBackedAccountDataAfterSignout,
  SIGNOUT_KEPT_STORES,
  type SignoutClearanceReport,
} from "./accountSignoutClearance";
