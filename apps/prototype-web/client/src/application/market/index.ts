/**
 * باب السوق (EX-D18 — 2026-11-12): خدمات السوق للعميل. توسيع سطحه تعديل
 * مقصود بنفس الـPR (PC-3). لا كتابة تخزين محلي ولا أي أثر مالي من هذا
 * البيت (OD-13/OD-14).
 */

/*
 * توسيع مقصود مؤرخ (Post-Group 6 Wave 2 — 2026-11-21، أمر المالك
 * POST-GROUP6-REMEDIATION @ ab08ec74): كشف رقم المورد المدقق، الأعداد
 * التشغيلية للمشرف، إدارة التصنيفات الهرمية، ونوع المورد/التوصيل في ملف
 * المورد — كلها كانت تصديرات خدمة السوق القديم للعميل (marketService).
 */

/* الموجة 8 (سوق Micro — أمر docs/market/orders/wave-8.md الخطوة 3): خدمة
 * السوق القديم للعميل (marketService.ts وmarketEstimate.ts ومسارات
 * /api/market/* القديمة التي كانت تناديه) حُذفت مع السوق القديم — صفر
 * مستهلك حي في العميل بعد الحذف (البحث بعد الحذف يعيد الصفر). الباب يصدّر
 * الآن نصوص السوق وصيغ الوحدات والتطبيع العربي/اللاتيني (موجتا 1-2)،
 * وخدمات التصفح v2 والعمليات الأخيرة على الجهاز (بواباتها أدناه). */
export { MK_STRING_KEYS, MK_STRINGS_AR, t, tf } from "./strings";
export type { MkStringKey } from "./strings";
export { marketUnitForms, quantityWithUnit, unitFormsFor } from "./marketUnits";
export type { MarketUnitForms } from "./marketUnits";
export { areaNameMatches, normalizeArabicText, normalizeLatinText } from "./marketText";

/* الموجة 1 (أمر wave-1.md الخطوتان 3-4): باب السوق يصدّر أيضاً خدمات
 * التصفح v2 والعمليات الأخيرة على الجهاز — الشاشات تستورد من الباب وحده
 * (R6/STR-615) وتوسيع السطح موثق في أساس الأبواب بنفس الـPR. */
/* الموجة 2 (أمر wave-2.md الخطوة 3): بيت التصفح نفسه يتوسع بالفلاتر —
 * كل معاملات §10.3 في نداء الشبكة، ونقطة الأعداد (facets)، وزوج «منطقتي»
 * (MK-13)، وقائمة المدن والمناطق الكاملة (تحمَّل مرة)، ووحدة حالة الفلاتر
 * في الرابط (marketFilters.ts) — توسيع مقصود بنفس الـPR (PC-3). */
export {
  browseV2Categories,
  browseV2Facets,
  browseV2Home,
  browseV2Listings,
  getMyLocation,
  marketCategoryProperties,
  marketCities,
  putMyLocation,
} from "./marketBrowseV2";
export type {
  BrowseCategoryNodeDto,
  BrowseFacetsResponse,
  BrowseHomeResponse,
  BrowseListingsParams,
  BrowseListingsResponse,
  BrowseListingBadge,
  BrowseListingCardDto,
  MarketAreaDto,
  MarketCityDto,
  MarketPropertyRefDto,
  MarketSortParam,
  MyLocationDto,
} from "./marketBrowseV2";
export {
  appliedFilterEntries,
  countAppliedFilters,
  EMPTY_MARKET_FILTERS,
  readMarketFilters,
  removeFilterValue,
  removeToSeeLabel,
  resetAllFilters,
  resetFilterDimension,
  writeMarketFilters,
} from "./marketFilters";
export type {
  AppliedFilterEntry,
  AppliedMarketFilters,
  MarketFilterDimension,
  MarketFilterRefs,
  MarketPostedWithin,
  MarketSort,
} from "./marketFilters";
export {
  dismissRecentSearch,
  listRecentSearches,
  rememberRecentSearch,
  RECENT_SEARCHES_MAX,
} from "./marketRecentSearches";
/* الموجة 3 (أمر docs/market/orders/wave-3.md الخطوتان 1 و3): خدمات
 * التفاصيل والتواصل v2 — التفاصيل العامة والمشابهة وعرض المالك والحفظ
 * والمشاهدات والتواصل والبلاغ والنصيحة والوصول، والرقم المحفوظ على
 * الجهاز (MK-17). */
export {
  acknowledgeSafetyV2,
  contactListingVendor,
  fetchListingDetail,
  fetchOwnerListingDetail,
  fetchSafetyState,
  fetchSavedState,
  fetchSimilarListings,
  registerListingView,
  reportListingV2,
  submitReachabilityV2,
  toggleListingSaved,
} from "./marketDetailV2";
export type {
  ContactHoursDto,
  ContactResultDto,
  ListingDetailDto,
  OwnerListingDetailDto,
  ReachabilityReasonDto,
  ReportReasonDto,
} from "./marketDetailV2";
export { readListingPhone, writeListingPhone } from "./marketContactPhone";
/* علامة المشاهدات لكل جلسة (الخطوة 3) — POST /view مرة لكل جلسة لكل إعلان. */
export { hasViewedThisSession, markViewedThisSession } from "./marketListingViews";
/* الخطوة 4 — المسارات الأربعة: الفعل المعلّق بعد الدخول (M-12) وعلامة
 * «هل وصلت للمورد؟» لليوم (M-15). */
export {
  dismissPendingAction,
  readPendingAction,
  writePendingAction,
  type PendingMarketAction,
} from "./marketPendingAction";
export { hasAskedReachabilityToday, markAskedReachabilityToday } from "./marketReachability";
/* الموجة 4 — النشر (أمر wave-4.md الخطوة 2): خدمة المحرر وقواعد التحقق
 * والتصغير على الجهاز ومسودة الانقطاع (S-06). */
export {
  MarketEditorApiError,
  attachListingPhoto,
  createEditorDraft,
  fetchListingDraft,
  fetchVendorProfile,
  putVendorProfile,
  putListingDraft,
  removeListingPhoto,
  reorderListingPhotos,
  submitListingEditor,
  uploadEditorImage,
  withdrawListingEditor,
} from "./marketEditor";
export type {
  EditorContactHours,
  EditorDraftResponse,
  EditorGalleryItem,
  EditorListingDraft,
  FieldErrorDto,
  ListingEditorInput,
  VendorProfileDto,
  VendorProfileViewDto,
} from "./marketEditor";
export {
  buildEditorCategoryRefs,
  isJordanianMobileNumber,
  isJordanianPhoneNumber,
  validateListingEditorStep,
  validateListingForSubmitClient,
  validateVendorProfileInputClient,
} from "./marketValidation";
export { validateQuickUpdateClient } from "./marketValidationQuick";
export type { EditorCategoryRefClient, EditorFieldError } from "./marketValidation";
export type { QuickUpdateInput } from "./marketValidationQuick";
export { resizeImageForUpload } from "./marketImageResize";
export type { ResizedImage } from "./marketImageResize";
export { eraseLocalEditorDraft, readLocalEditorDraft, writeLocalEditorDraft } from "./marketEditorDraftLocal";
export type { LocalEditorDraft } from "./marketEditorDraftLocal";
/* الموجة 5 — إعلاناتي (أمر wave-5.md الخطوة 3): خدمة القائمة والتحويلات
 * والتحديث السريع S-02، ومشتقات العرض النقية (التبويب والمجموعة والـmeta
 * وجدول أزرار الصف 3.1). */
export {
  MyListingsApiError,
  confirmListing,
  deleteListing,
  fetchMyListings,
  pauseListing,
  quickUpdateListing,
  republishListing,
  restoreListing,
} from "./marketMyListings";
export type {
  LifecycleResultDto,
  MyListingRowDto,
  MyListingsTabId,
  MyListingsViewDto,
  QuickUpdateBody,
} from "./marketMyListings";
export {
  ACTION_KEYS,
  TAB_EMPTY_KEYS,
  TAB_KEYS,
  defaultTab,
  metaLinesOf,
  moreActionsOf,
  quickActionOf,
  rowOpensEditor,
  statusKeyOf,
  statusToneOf,
  tabOfStatus,
} from "./marketMyListingsView";
export type { MetaLine, MyListingsAction } from "./marketMyListingsView";

/* الموجة 6 — المحفوظة والتنبيهات والتوثيق والدعوة (أمر wave-6.md الخطوة
 * 2): خدمات الخطوة 1 (المحفوظة والتنبيهات والتوثيق والدعوة) ومشتقات عرض
 * التنبيهات النقية (التجميع والنصوص الحرفية من الجزء 9). */
export { fetchSavedListings, removeSavedListing, setSavedListingState } from "./marketSaved";
export { listRecentlyViewed, rememberViewedListing } from "./marketRecentViewed";
export { marketTabTarget, rememberMarketLocation, takeMarketScrollRestore } from "./marketTabReturn";
export type { SavedListingDto, SavedListDto } from "./marketSaved";
/* ش5 (أمر مركز إشعارات واحد 29/12/2026): markMarketNotificationsRead
 * غادرت مع صفحة /market/notifications الإحالية — التعليم عبر المركز
 * الواحد (ش2)؛ وقراءة السوق تبقى لشارة «إعلاناتي» في MarketHome. */
export { fetchMarketNotifications } from "./marketNotifications";
export type {
  MarketNotificationDto,
  MarketNotificationKindDto,
  MarketNotificationsDto,
} from "./marketNotifications";
export {
  groupLabelKeyOf,
  groupMarketNotifications,
  marketNotificationTarget,
  renderMarketNotification,
} from "./marketNotificationsView";
export type { MarketNotificationGroups } from "./marketNotificationsView";
export { submitVendorVerification, uploadVendorDocument } from "./marketVerification";
export type { VerificationDocType } from "./marketVerification";
export { fetchInstallInvite, recordInstallInviteOutcome } from "./marketInstallInvite";
export type { InstallInviteOutcome } from "./marketInstallInvite";
/* الموجة 8 (أمر wave-8.md الخطوة 5 — §19.1/G-05): إذن الإشعارات بعد
 * الإضافة — وحدة نقية فوق دوال باب الشبكة القائمة (لا بنية جديدة). */
export {
  askInstallNotificationPermissionOnce,
  currentNotificationPermission,
  resetInstallNotificationAskForTest,
  shouldAskInstallNotificationPermission,
} from "./marketInstallNotifications";
export type { InstallNotificationDecision } from "./marketInstallNotifications";

export { formatMarketDays, formatMarketQuantity } from "./marketMyListingsView";
