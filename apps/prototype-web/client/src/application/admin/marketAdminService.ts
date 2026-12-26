/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوتان 2 و3): خدمة شاشة مراجعة السوق العميلية — كل نقاط
 * /api/admin/market-v2/* (العدّادات الثلاثة، والقوائم الثلاث وقرار الإعلان
 * والإيقاف وفكّه، والبلاغات وقرارها، والتوثيق وقراره ووثيقته بالرابط
 * الموقّع القصير، والأقسام وخصائصها بحدود §6.1) عبر باب الشبكة حصراً؛
 * لا كتابة تخزين محلي إطلاقاً. وحدة في بيت application/admin (قارئة +
 * أوامر HTTP مدققة — نمط أختيها القائمات نفسه). معاينة الإعلان كما
 * يراها المشتري هي ListingDetailDto نفسها من الموجة 3 (الخادم يعيد
 * منشئ تفاصيل الموجة 3 حرفياً — لا تُكرر هنا بل تُستورد).
 */

import { apiFetch, newIdempotencyKey } from "@/application/network";
import type { ListingDetailDto } from "@/application/market";

export type AdminListingPreview = ListingDetailDto;

/** عدّادات GET /queue — قسم «السوق» في صفحة «بانتظارك». */
export interface MarketAdminQueueCounts {
  listings: number;
  reports: number;
  verification: number;
}

/** البطاقة المصغرة لقوائم الإعلانات الثلاث (الخطوة 1). */
export interface AdminListingCard {
  id: string;
  listingNo: number;
  title: string;
  vendorId: string;
  vendorName: string;
  vendorVerified: boolean;
  categoryName: string | null;
  areaName: string | null;
  cityName: string | null;
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  showFrom: boolean;
  hasImage: boolean;
  coverUrl: string | null;
  submittedAt: number | null;
  status: string;
  revisionStatus: "none" | "pending";
}

/** بطاقة المورد في التفاصيل الإدارية. */
export interface AdminVendorCard {
  id: string;
  displayName: string;
  vendorType: string;
  trustLevel: "new" | "trusted";
  verifiedStatus: "none" | "pending" | "verified" | "rejected";
  acceptedListings: number;
  memberSince: number;
}

/** رقم مع وسم «رقم جديد لم يُتحقق» (§14.3). */
export interface AdminListingPhone {
  phone: string;
  newUnverified: boolean;
}

/** تغيير واحد في نسخة معدلة (سوق-12): حقل مختلف بين المنشور والنسخة. */
export interface AdminListingChange {
  field: string;
  before: string | null;
  after: string | null;
}

/** التفاصيل الإدارية الكاملة (GET /listings/:id). */
export interface AdminListingDetail {
  /** الإعلان كما سيراه المشتري — عند نسخة معلّقة يُبنى من المحتوى
   * المدمج (سوق-12) فتراجع الإدارة التعديل المرسَل لا النص القديم. */
  listing: AdminListingPreview;
  vendor: AdminVendorCard;
  contactPhone: AdminListingPhone | null;
  whatsappPhone: AdminListingPhone | null;
  status: string;
  revisionStatus: "none" | "pending";
  /** فروق النسخة المعلّقة — null حين لا نسخة معلّقة (سوق-12). */
  changes: AdminListingChange[] | null;
  statusReason: string | null;
  publishedAt: number | null;
  submittedAt: number;
}

/** نتيجة قرار الإعلان. */
export interface AdminDecisionResult {
  status: string;
  revisionStatus: "none" | "pending";
  notified: boolean;
  trust: "new" | "trusted";
  phonesVerified: number;
}

/** صف بلاغ في القائمة. */
export interface AdminReportRow {
  id: number;
  reason: string;
  listingId: string;
  listingTitle: string;
  listingNo: number;
  listingStatus: string;
  /** سوق-20: null للبلاغ الآلي (بلا مبلّغ). سوق-23: الاسم لا البريد. */
  reporterIdentityId: string | null;
  reporterName: string | null;
  createdAt: number;
  status: string;
}

/** تفاصيل البلاغ. */
export interface AdminReportDetail extends AdminReportRow {
  details: string | null;
  decidedAt: number | null;
  decisionNote: string | null;
}

/** صف توثيق في القائمة. */
export interface AdminVerificationRow {
  vendorId: string;
  displayName: string;
  vendorType: string;
  docType: "commercial_registry" | "trade_license" | null;
  submittedAt: number;
  status: "none" | "pending" | "verified" | "rejected";
}

/** تفاصيل توثيق المورد مع الرابط الموقّع القصير للوثيقة. */
export interface AdminVerificationDetail extends AdminVerificationRow {
  identityId: string;
  memberSince: number;
  trustLevel: "new" | "trusted";
  verifiedReason: string | null;
  documentUrl: string | null;
}

/** قسم في الشجرة (رئيسي أو فرعي) مع خصائصه. */
export interface AdminCategoryNode {
  id: number;
  parentId: number | null;
  nameFull: string;
  nameShort: string | null;
  icon: string | null;
  kind: "product" | "service" | "both" | null;
  sort: number;
  isActive: boolean;
  subcategories: AdminCategoryNode[];
  properties: {
    id: number;
    name: string;
    sort: number;
    values: { id: number; value: string; sort: number }[];
  }[];
}

/** GET /api/admin/market-v2/queue — العدّادات الثلاثة. */
export function fetchMarketAdminQueue(): Promise<MarketAdminQueueCounts> {
  return apiFetch<MarketAdminQueueCounts>("/api/admin/market-v2/queue");
}

/** GET /listings?tab=…&q= — القوائم الثلاث. */
export function fetchAdminListings(
  tab: "pending" | "revisions" | "published",
  q: string | null,
  page = 0,
): Promise<{ items: AdminListingCard[] }> {
  const search = new URLSearchParams({ tab });
  if (q !== null && q.trim() !== "") search.set("q", q.trim());
  /* سوق-23 (أمر market-part1): صفحة الترقيم كالتصفح. */
  if (page > 0) search.set("page", String(page));
  return apiFetch<{ items: AdminListingCard[] }>(`/api/admin/market-v2/listings?${search.toString()}`);
}

/** GET /listings/:id — التفاصيل الإدارية. */
export function fetchAdminListingDetail(id: string): Promise<AdminListingDetail> {
  return apiFetch<AdminListingDetail>(`/api/admin/market-v2/listings/${encodeURIComponent(id)}`);
}

/** POST /listings/:id/decision — القرار (accept | needs_edit | reject). */
export function postAdminListingDecision(
  id: string,
  body: {
    decision: "accept" | "needs_edit" | "reject";
    reason?: string;
    phoneVerified?: boolean;
    /** سوق-21: نضارة القرار — updated_at من تفاصيل المراجعة. */
    updatedAt?: number | null;
  },
): Promise<AdminDecisionResult> {
  return apiFetch<AdminDecisionResult>(
    `/api/admin/market-v2/listings/${encodeURIComponent(id)}/decision`,
    { method: "POST", body: JSON.stringify(body) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** POST /listings/:id/suspend — الإيقاف الإداري (سبب إلزامي). */
export function postAdminListingSuspend(
  id: string,
  reason: string,
): Promise<{ status: string; notified: boolean; trust: string }> {
  return apiFetch(
    `/api/admin/market-v2/listings/${encodeURIComponent(id)}/suspend`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** POST /listings/:id/unsuspend — فك الإيقاف (بلا تنبيه جديد). */
export function postAdminListingUnsuspend(id: string): Promise<{ status: string }> {
  return apiFetch(
    `/api/admin/market-v2/listings/${encodeURIComponent(id)}/unsuspend`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** GET /reports — قائمة البلاغات (?all=1 للمحسومة أيضاً). */
export function fetchAdminReports(all = false): Promise<{ items: AdminReportRow[] }> {
  return apiFetch<{ items: AdminReportRow[] }>(`/api/admin/market-v2/reports${all ? "?all=1" : ""}`);
}

/** GET /reports/:id — تفاصيل البلاغ. */
export function fetchAdminReportDetail(id: number): Promise<AdminReportDetail> {
  return apiFetch<AdminReportDetail>(`/api/admin/market-v2/reports/${id}`);
}

/** POST /reports/:id/decision — قرار البلاغ. */
export function postAdminReportDecision(
  id: number,
  body: { result: "action_taken" | "no_violation"; note?: string },
): Promise<{ status: string; notified: boolean }> {
  return apiFetch(
    `/api/admin/market-v2/reports/${id}/decision`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** GET /verification — قائمة التوثيق. */
export function fetchAdminVerification(): Promise<{ items: AdminVerificationRow[] }> {
  return apiFetch<{ items: AdminVerificationRow[] }>("/api/admin/market-v2/verification");
}

/** GET /verification/:vendorId — التفاصيل مع الرابط الموقّع. */
export function fetchAdminVerificationDetail(vendorId: string): Promise<AdminVerificationDetail> {
  return apiFetch<AdminVerificationDetail>(
    `/api/admin/market-v2/verification/${encodeURIComponent(vendorId)}`,
  );
}

/** POST /verification/:vendorId/decision — قرار التوثيق. */
export function postAdminVerificationDecision(
  vendorId: string,
  body: { decision: "verify" | "reject"; reason?: string },
): Promise<{ status: string; notified: boolean }> {
  return apiFetch(
    `/api/admin/market-v2/verification/${encodeURIComponent(vendorId)}/decision`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** GET /categories — الشجرة الكاملة. */
export function fetchAdminCategories(): Promise<{ items: AdminCategoryNode[] }> {
  return apiFetch<{ items: AdminCategoryNode[] }>("/api/admin/market-v2/categories");
}

/** POST /categories — قسم جديد (رئيسي أو فرعي). */
export function postAdminCategory(body: {
  parentId?: number;
  nameFull: string;
  nameShort?: string;
  icon?: string;
  kind?: string;
  sort?: number;
}): Promise<AdminCategoryNode> {
  return apiFetch(
    "/api/admin/market-v2/categories",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** PATCH /categories/:id — تحرير القسم. */
export function patchAdminCategory(
  id: number,
  body: {
    nameFull?: string;
    nameShort?: string;
    icon?: string;
    kind?: string;
    sort?: number;
    isActive?: boolean;
  },
): Promise<{ updated: boolean }> {
  return apiFetch(
    `/api/admin/market-v2/categories/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** POST /categories/:id/properties — خاصية جديدة (حتى 3 لكل رئيسي). */
export function postAdminCategoryProperty(
  categoryId: number,
  body: { name: string; values: string[] },
): Promise<{ propertyId: number }> {
  return apiFetch(
    `/api/admin/market-v2/categories/${categoryId}/properties`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** PATCH /properties/:id — تحرير الاسم والقيم. */
export function patchAdminCategoryProperty(
  propertyId: number,
  body: { name: string; values: string[] },
): Promise<{ updated: boolean }> {
  return apiFetch(
    `/api/admin/market-v2/properties/${propertyId}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}
