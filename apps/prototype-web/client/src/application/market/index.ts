/**
 * باب السوق (EX-D18 — 2026-11-12): خدمات السوق للعميل — التصفح العام
 * ومساحة المورد والتقدير الصافي. توسيع سطحه تعديل مقصود بنفس الـPR
 * (PC-3). لا كتابة تخزين محلي ولا أي أثر مالي من هذا البيت (OD-13/OD-14).
 */

/*
 * توسيع مقصود مؤرخ (Post-Group 6 Wave 2 — 2026-11-21، أمر المالك
 * POST-GROUP6-REMEDIATION @ ab08ec74): كشف رقم المورد المدقق
 * (revealSupplierPhone — قرار د-1/§8-3)، الأعداد التشغيلية للمشرف
 * (fetchMarketOpsCounts — Q154)، إدارة التصنيفات الهرمية
 * (putMarketCategories — Q49/Q146)، ونوع المورد/التوصيل والمصطلحات في ملف
 * المورد مع إلغاء مسار «إرسال الملف للمراجعة» (submitVendorProfile حُذف —
 * قرار المالك النهائي Q4/Q28: التفعيل بإكمال الملف وقَبول الشروط بلا
 * مراجعة ملف) — نفس باب API نفس الأصل بلا أي كتابة محلية.
 */

export {
  attachListingMedia,
  confirmListingAvailability,
  createListingDraft,
  directUpdateListing,
  fetchListingDetail,
  fetchMarketMeta,
  fetchMarketOpsCounts,
  fetchVendorListingDraft,
  fetchVendorOverview,
  listingLifecycleAction,
  putMarketCategories,
  reportListing,
  revealSupplierPhone,
  updateListingDraft,
  upsertVendorProfile,
  submitListing,
  toggleSavedListing,
  uploadListingImage,
} from "./marketService";
export type {
  ListingDraftInput,
  ListingVariant,
  MarketCategoryNode,
  MarketMeta,
  PublicListingDetail,
  VendorListingDraft,
  VendorOverview,
} from "./marketService";
export { estimateMaterialValue, formatMicroJodAsJod } from "./marketEstimate";
export type { EstimateInput, EstimateResult } from "./marketEstimate";

/*
 * الموجة 1 (سوق Micro — docs/market/orders/wave-1.md، 14/12/2026): توسيع
 * مقصود مؤرخ — باب نصوص السوق (strings بيت فرعي ببابه المستقل) وصيغ
 * الوحدات (3.6) والتطبيع العربي (مطابقة M-16 على الجهاز) تُصدَّر من باب
 * السوق كي تستوردها مكوّنات التصفح من الباب وحده (R6/STR-615)، والبيت
 * الفرعي strings له سطحه المسجل في أساس الأبواب. لا كتابة تخزين محلي
 * هنا؛ عمليات البحث الأخيرة (M-16) على الجهاز في وحدة مستقلة لاحقة.
 */
export { MK_STRING_KEYS, MK_STRINGS_AR, t, tf } from "./strings";
export type { MkStringKey } from "./strings";
export { marketUnitForms, quantityWithUnit, unitFormsFor } from "./marketUnits";
export type { MarketUnitForms } from "./marketUnits";
export { normalizeArabicText } from "./marketText";

/* الموجة 1 (أمر wave-1.md الخطوتان 3-4): باب السوق يصدّر أيضاً خدمات
 * التصفح v2 والعمليات الأخيرة على الجهاز — الشاشات تستورد من الباب وحده
 * (R6/STR-615) وتوسيع السطح موثق في أساس الأبواب بنفس الـPR. */
export { browseV2Categories, browseV2Home, browseV2Listings } from "./marketBrowseV2";
export type {
  BrowseCategoryNodeDto,
  BrowseHomeResponse,
  BrowseListingsParams,
  BrowseListingsResponse,
  BrowseListingBadge,
  BrowseListingCardDto,
} from "./marketBrowseV2";
export {
  dismissRecentSearch,
  listRecentSearches,
  rememberRecentSearch,
  RECENT_SEARCHES_MAX,
} from "./marketRecentSearches";
