/**
 * باب شبكة التوسعة (EX-D18 — 2026-11-12): عميل API نفس الأصل وجلسة هوية
 * Micro. هذا الباب هو الواجهة القانونية لكل استهلاك الشبكة من الواجهة
 * (صفحات السوق/التوصيل/بوابة السائق)؛ توسيع سطحه تعديل مقصود بنفس الـPR
 * (PC-3). لا يكتب هذا البيت في أي تخزين محلي — Manage محلي أولًا محفوظ.
 *
 * توسيع مقصود مؤرخ (EX-D21 — Phase B 2026-11-14): خدمة Ask Micro
 * (قراءة حد الحالة/السياق وإرسال سؤال) — نفس باب API نفس الأصل، بلا
 * أي كتابة محلية، وبالحدود الخادمية نفسها لكل الأدوار بما فيه السائق.
 */

export { ApiError, apiFetch, apiUpload, apiDownload, newIdempotencyKey } from "./apiClient";
export type { ApiCallOptions, ApiErrorShape } from "./apiClient";
export {
  fetchSession,
  signOut,
  startGoogleSignIn,
  fetchDeviceSessions,
  revokeDeviceSession,
  fetchSecurityLog,
  signOutAllDevices,
  signOutOtherDevices,
  createWorkspace,
  registerPushSubscription,
  removePushSubscription,
  fetchPushConfig,
  subscribeDeviceForPush,
  base64UrlToBytes,
} from "./sessionService";
export type {
  NetworkSession,
  NetworkWorkspace,
  DeviceSession,
  PushConfig,
  SecurityLogEvent,
} from "./sessionService";
/* توسيع مقصود مؤرخ (أمر ما قبل الإطلاق 4.6 — SYS-22/23/82، نفس-الـPR
 * 22/12/2026): سحب جلسة جهاز واحد والسجل الأمني الشخصي — قراءة وأوامر
 * خادمية موثقة فقط، بلا أي كتابة محلية (PC-3). */
export { fetchAskStatus, askQuestion, grantAskConsent, revokeAskConsent } from "./askMicroService";
export type {
  AskStatus,
  AskStatusContext,
  AskGovernance,
  AskAnswer,
  AskDraftField,
  AskDraftProposal,
} from "./askMicroService";
/* توسيع مقصود مؤرخ (الاستكمال المستمر — DOC-041/WS-251، أمر المالك 7593b9c4
 * §5.3، نفس-الـPR 2026-11-22): نوعا مسودة Ask القابلة للتحرير
 * (AskDraftField وAskDraftProposal) يُصدَّران عبر الباب — المسودة بطاقة
 * عرض/تحرير فقط لا معاملة محفوظة؛ لا كتابة قبل تأكيد المستخدم الصريح عبر
 * المسار الكنسي. تصحيح ما فات توصيل النوعين إلى مستهلكيهما (AskDraftCard
 * وAskMicro) في الالتزام الأصلي — PC-3. */

/*
 * توسيع مقصود مؤرخ (Post-Group 6 continuous completion — 2026-11-22 /
 * EX-D24 §4 G01): دورة الأدوار من «حسابي» (إلغاء المسودة الفوري وإزالة
 * الدور المفعّل بطلبه — قرارات المالك النهائية ب/Q5) — أوامر خادمية
 * موثقة فقط، بلا أي كتابة محلية.
 */
export {
  cancelSupplierDraft,
  cancelDriverDraft,
  removeSupplierRole,
  removeDriverRole,
} from "./accountRolesService";
export type { RoleDraftCancelled, RoleRemoved } from "./accountRolesService";

/*
 * توسيع مقصود مؤرخ (الجزء 4ج — شرط الإطلاق، 2026-12-08): وجه الخادم
 * لبوابة «ابدأ من جديد» — تصدير بيانات مانج الخادمية للحساب ثم مسحها
 * بكلمة التأكيد المكتوبة وهضم التصدير (التصدير أولاً). قراءة وأمر
 * خادمي موثق فقط — بلا أي كتابة محلية (PC-3). ومعه حذف الحساب (شرط
 * الإطلاق الثاني): كلمة «حذف حسابي» + هضم تصدير مانج إن وُجدت بيانات
 * خادمية — النمط الصادق نفسه.
 */
export { exportAccountMange, resetAccountMange, deleteAccount } from "./accountMangeService";
export type { AccountMangeExport, AccountMangeReset, AccountDeleteResult } from "./accountMangeService";

/*
 * توسيع مقصود مؤرخ (Post-Group 6 W1 — 2026-11-21 / EX-D24): جلسات
 * الأجهزة وإبطالها الخادمي (قرار أ-7) وإنشاء المشروع الواحد الصريح
 * (قرار أ-3/أ-4) — نفس باب API نفس الأصل بلا أي كتابة محلية، والسياق
 * النشط (workspaceId) يرسل صريحًا مع كل طلب عمل والخادم يتحقق منه.
 */

/*
 * توسيع مقصود مؤرخ (EX-D23 — M3 2026-11-14): خدمة Manage المتصلة (حالة
 * الربط والقدرة والوضع المحروس + مسار الربط المزدوج) — قراءة خادمية صرفة
 * عبر العامل نفسه، بلا أي كتابة محلية، والربط بإثبات ملكية موثق لا بمطابقة
 * البريد أبدًا.
 *
 * المرحلة ٦ (M6.5 — قرار المالك ٣/D-8، نفس-الـPR): قراءات السجلات
 * والعائلات ومسار الترحيل القديم غادرت مع مخزن manage_record وخادمها؛
 * سطح الباب تقلص إلى حالة الربط والوضع فقط.
 */

export {
  fetchManageOnlineState,
  startManageLink,
  confirmManageLink,
  unlinkManage,
  generateManageProofSecret,
  fetchManageMode,
} from "./manageOnlineService";
export type {
  ManageOnlineState,
  ManageWorkspaceOnlineState,
  ManageLinkStartResult,
} from "./manageOnlineService";

/*
 * توسيع مقصود مؤرخ (أمر phase3-general — 27/12/2026، DOC-054): خدمات
 * الحساب الثلاث من بنود الأمر نفسها — قراءة وأوامر خادمية موثقة فقط عبر
 * باب API نفس الأصل، بلا أي كتابة محلية (PC-3):
 *  - M-12/د3 «الإعداد مرة واحدة»: إعداد الحساب الواحد (جلسة الأدوار
 *    والبيانات الأساسية والخطوة المحفوظة).
 *  - د4: صورتا المشروع والشخص (رفع/استبدال/حذف بفحص ملكية خادمي).
 *  - د5: تفضيلات إشعارات الهاتف لكل نوع.
 */
export { fetchAccountSetup, saveAccountSetup } from "./accountSetupService";
export type { AccountSetup, AccountSetupBasics, AccountSetupRoles } from "./accountSetupService";
export { fetchAccountPhotos, setAccountPhoto, removeAccountPhoto } from "./accountPhotoService";
export type { AccountPhotos } from "./accountPhotoService";
export { fetchNotificationPreferences, saveNotificationPreference } from "./notificationPreferenceService";
export type { NotificationPreference, PreferenceCategory } from "./notificationPreferenceService";
export {
  previewProjectRestore,
  restoreProject,
  restoreRefusalMessage,
  restoreRefusalOf,
  isWithinRestoreFileBytes,
} from "./projectRestoreService";
export type {
  ProjectRestorePreview,
  ProjectRestoreResult,
  ProjectRestoreRefusal,
} from "./projectRestoreService";
