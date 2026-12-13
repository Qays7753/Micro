/**
 * Market v2 browse services (سوق Micro — الموجة 1، أمر
 * docs/market/orders/wave-1.md الخطوتان 3-4): خدمات القراءة العامة للعميل
 * فوق نقاط /api/market/v2/* — بيت الرئيسية، وشجرة الأقسام، وشبكة الإعلانات
 * بترقيم الصفحات. تقرأ ما يعيده الخادم حصراً ولا تكتب في أي تخزين محلي
 * ولا تنشئ أي أثر مالي (OD-13/OD-14) — عمليات البحث الأخيرة على الجهاز
 * في وحدة مستقلة (marketRecentSearches.ts) بنطاق موثق.
 */

import { apiFetch } from "@/application/network";

/** وسم الحالة الواحد — أولوية §9 كما يحسمها الخادم. */
export type BrowseListingBadge = "unavailable" | "busy" | "used" | "made_in_jordan" | null;

/** بطاقة الإعلان كما تعيدها /api/market/v2/listings (حقول العرض وحدها). */
export interface BrowseListingCardDto {
  id: string;
  listingNo: number;
  title: string;
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  showFrom: boolean;
  unitId: string | null;
  unitOther: string | null;
  minQty: string | null;
  areaName: string | null;
  cityName: string;
  publishedAt: number;
  verified: boolean;
  badge: BrowseListingBadge;
  stale: boolean;
  hasImage: boolean;
  coverUrl: string | null;
  delivers: boolean;
}

export interface BrowseListingsResponse {
  items: BrowseListingCardDto[];
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export interface BrowseCategoryNodeDto {
  id: number;
  parentId: number | null;
  nameFull: string;
  nameShort: string | null;
  icon: string | null;
  kind: string | null;
  sort: number;
  listingCount: number;
}

export interface BrowseCategoriesResponse {
  categories: BrowseCategoryNodeDto[];
}

export interface BrowseHomeResponse {
  categories: BrowseCategoryNodeDto[];
  latest: BrowseListingCardDto[];
  totalPublished: number;
  emptyHome: boolean;
  /** مؤشر «أحدث الإعلانات» التالي — التحميل التدريجي من M-01. */
  latestNextCursor: string | null;
}

export interface BrowseListingsParams {
  categoryId?: number | null;
  subcategoryId?: number | null;
  cityId?: number | null;
  q?: string | null;
  cursor?: string | null;
  limit?: number;
}

/** GET /api/market/v2/listings — شبكة الإعلانات العامة. */
export async function browseV2Listings(params: BrowseListingsParams): Promise<BrowseListingsResponse> {
  const search = new URLSearchParams();
  if (params.categoryId != null) search.set("categoryId", String(params.categoryId));
  if (params.subcategoryId != null) search.set("subcategoryId", String(params.subcategoryId));
  if (params.cityId != null) search.set("cityId", String(params.cityId));
  if (params.q != null && params.q.trim() !== "") search.set("q", params.q.trim());
  if (params.cursor != null && params.cursor !== "") search.set("cursor", params.cursor);
  if (params.limit != null) search.set("limit", String(params.limit));
  const query = search.toString();
  return apiFetch<BrowseListingsResponse>(`/api/market/v2/listings${query === "" ? "" : `?${query}`}`);
}

/** GET /api/market/v2/categories — شجرة الأقسام بأعداد المنشور. */
export async function browseV2Categories(): Promise<BrowseCategoriesResponse> {
  return apiFetch<BrowseCategoriesResponse>("/api/market/v2/categories");
}

/** GET /api/market/v2/home — بيت الرئيسية (أول 7 أقسام + أحدث 20 + الإحصاء). */
export async function browseV2Home(): Promise<BrowseHomeResponse> {
  return apiFetch<BrowseHomeResponse>("/api/market/v2/home");
}
