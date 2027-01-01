/**
 * باب لوحة المشرف (Post-Group 6 continuous completion — G02/Q129،
 * 2026-11-22): وحدة منفصلة في الكود يسهل فصلها لاحقًا كما يفرض القرار.
 *
 * لوحة الإدارة — الخطوة 4 (أ.4/أ.13): لوحة /admin القديمة استُبدلت
 * بـ«بانتظارك» — طوابيرها في القراءة الموحدة (adminAwaitingService)،
 * وبحث المستخدمين وإيقافهم في البحث وصفحة الشخص (أ.6، الخطوة 5)،
 * وسجل القرارات في السجل (أ.7 — الخطوة 3). بقيت هنا قراءة الإعداد
 * وتحديثه (شاشة الإعدادات داخل الإطار) وخدمة «بانتظارك» الجديدة.
 */

export { fetchAdminSetting, updateAdminSetting } from "./adminPanelService";
/* مركز التحكم (أمر 2/1/2027 — الوكيل 2): القائمة الواحدة من الخادم والحفظ
 * الذي يحمل القيمة التي رآها المدير. */
export {
  changedValueOf,
  confirmationRequiredOf,
  controlValueText,
  fetchControlCenter,
  msToAmmanWallTime,
  ammanWallTimeToMs,
  saveControlSetting,
} from "./controlCenterService";
export type {
  ControlCenterResponse,
  ControlHistoryEntry,
  ControlSaveInput,
  ControlSettingView,
} from "./controlCenterService";
/* ح3 (أمر pre-trial-hardening — 28/12/2026): قائمة أعطال الشاشات لصفحة
 * «الأعطال» — قراءة واحدة من النقطة الخادمية الواحدة. */
export { fetchAdminCrashes } from "./adminErrorsService";
/* أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 5): حالة النسخ لبطاقة الإدارة. */
export { fetchAdminBackupStatus } from "./backupService";
export type { AdminBackupLastGood, AdminBackupStatus } from "./backupService";
export type { AdminCrashRow, AdminCrashesResponse } from "./adminErrorsService";
/* أمر «أبلغ عن مشكلة» (30/12/2026): قائمة بلاغات المستخدمين وتعليمها —
 * قراءة وإدارة عبر النقطة الخادمية الواحدة. */
export { fetchAdminProblemReports, setAdminProblemReportHandled } from "./problemReportsService";
export type {
  AdminProblemReportRow,
  AdminProblemReportsResponse,
  AdminProblemReportHandledResponse,
} from "./problemReportsService";
/* أمر خادم المساعد الذكي (31/12/2026) — ذ8: صفحة إدارة «المساعد الذكي» —
 * قراءة واحدة، وحفظ الإعدادات بالسبب، وتعليم أسئلة التحسين. */
export {
  fetchAdminAskOverview,
  updateAdminAskSettings,
  setAdminAskImprovementHandled,
} from "./askAdminService";
export type {
  AdminAskState,
  AdminAskSettings,
  AdminAskSettingsPatch,
  AdminAskUsage,
  AdminAskUsageDay,
  AdminAskImprovement,
  AdminAskOverview,
  AdminAskUpdateResponse,
  AdminAskImprovementHandledResponse,
} from "./askAdminService";
/* الخطوة 4 (أ.4): «بانتظارك» — الصفوف الموحدة من النقطة الخادمية الواحدة. */
export {
  fetchAdminAwaiting,
  failedSectionsOf,
  awaitingAgeLabel,
  isAwaitingAgeAlerted,
  AWAITING_AGE_ALERT_MS,
  AWAITING_CATEGORY_TITLES,
  AWAITING_SECTION_LABELS,
} from "./adminAwaitingService";
export type {
  AdminAwaitingRow,
  AdminAwaitingResponse,
  AdminAwaitingSectionFilter,
} from "./adminAwaitingService";
/* الخطوة 5 (أ.6): البحث وصفحة الشخص وعرض الحجز — وقرارات صفحة الشخص
 * (إيقاف الهوية ورفعه) عبر النقاط القائمة نفسها. الموجة 8 (سوق Micro —
 * أمر wave-8.md الخطوة 1): عرض الإعلان القديم وإيقاف المورد القديم زالا
 * مع شاشة المراجعة القديمة — قرار الإعلان من /admin/market الجديدة. */
export {
  ADMIN_LISTING_STATUS_LABELS,
  adminSearchKindOf,
  adminSearchReady,
  adminDeleteIdentity,
  ADMIN_DELETE_CONFIRM_WORDS,
  cancelAdminBooking,
  fetchAdminBookingView,
  fetchAdminPerson,
  fetchAdminSearch,
  liftAdminIdentitySuspension,
  suspendAdminIdentity,
} from "./adminSearchService";
export type {
  AdminBookingViewResponse,
  AdminPersonResponse,
  AdminSearchBookingRow,
  AdminSearchListingRow,
  AdminSearchPersonRow,
  AdminSearchResponse,
} from "./adminSearchService";

/* الموجة 7 (سوق Micro — أمر wave-7.md الخطوتان 2 و3): خدمة شاشة مراجعة
 * السوق العميلية — كل نقاط /api/admin/market-v2/* عبر باب الشبكة حصراً. */
export {
  fetchMarketAdminQueue,
  fetchAdminListings,
  fetchAdminListingDetail,
  postAdminListingDecision,
  postAdminListingSuspend,
  postAdminListingUnsuspend,
  fetchAdminReports,
  fetchAdminReportDetail,
  postAdminReportDecision,
  fetchAdminVerification,
  fetchAdminVerificationDetail,
  postAdminVerificationDecision,
  fetchAdminCategories,
  postAdminCategory,
  patchAdminCategory,
  postAdminCategoryProperty,
  patchAdminCategoryProperty,
} from "./marketAdminService";
export type {
  MarketAdminQueueCounts,
  AdminListingCard,
  AdminVendorCard,
  AdminListingPhone,
  AdminListingChange,
  AdminListingPreview,
  AdminListingDetail,
  AdminDecisionResult,
  AdminReportRow,
  AdminReportDetail,
  AdminVerificationRow,
  AdminVerificationDetail,
  AdminCategoryNode,
} from "./marketAdminService";
