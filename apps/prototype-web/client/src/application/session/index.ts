/**
 * المرحلة 1 (خ2/خ3 — أمر المالك 25/12/2026): باب بيت جلسة الحساب — خدمات
 * دورة الخروج (تحذير الخطوات غير المرسلة ومسح نسخ بيانات الحساب المحفوظة
 * على الخادم من الهاتف) ومراقبة انتقال الحساب عند الدخول بعد انتهاء جلسة
 * كتابة (علامة آخر حساب داخل: تُنسى عند الخروج، وتكشف الدخول بحساب آخر
 * فيمسح ما قبله أولاً على قواعد خ2). الواجهة تستورد من هنا حصراً (STR-615).
 */
export {
  UNSSENT_STEPS_SIGNOUT_WARNING,
  countUnsentDeliverySteps,
  confirmSignoutWithUnsentSteps,
  clearServerBackedAccountDataAfterSignout,
  SIGNOUT_KEPT_STORES,
} from "./accountSignoutClearance";
export { forgetLastSignedInAccount, observeSessionForAccountTransition } from "./accountIdentityTransition";
export type { SignoutClearanceReport } from "./accountSignoutClearance";
export type { ObservableSessionIdentity, AccountIdentityTransition } from "./accountIdentityTransition";
/* M-11 (أمر 26/12/2026): الواجهة النشطة وحلّها وحفظ آخر اختيار — بيت
 * الجلسة لأن التحقق ضد الجلسة عند كل فتح والمسح عند الخروج دوره. */
export {
  driverSurfaceAvailable,
  resolveActiveSurface,
  saveActiveSurface,
  clearSavedActiveSurface,
  readSavedActiveSurface,
  type ActiveSurface,
  type ActiveSurfaceInput,
  type SurfaceSessionShape,
} from "./activeSurface";
