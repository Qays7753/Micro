/**
 * Market v2 browse services (سوق Micro — الموجة 1، أمر
 * docs/market/orders/wave-1.md الخطوتان 3-4؛ والموجة 2 أمر wave-2.md
 * الخطوة 3): خدمات القراءة العامة للعميل فوق نقاط /api/market/v2/* — بيت
 * الرئيسية، وشجرة الأقسام، وشبكة الإعلانات بترقيم الصفحات، وبكل معاملات
 * الفلاتر §10.3، ونقطة الأعداد (facets)، وزوج «منطقتي» (MK-13)، وقائمة
 * المدن والمناطق الكاملة (تحمَّل مرة وتُحفظ في الذاكرة — M-08 الأداء).
 * تقرأ ما يعيده الخادم حصراً ولا تكتب في أي تخزين محلي ولا تنشئ أي أثر
 * مالي (OD-13/OD-14) — عمليات البحث الأخيرة على الجهاز في وحدة مستقلة
 * (marketRecentSearches.ts) بنطاق موثق، و«منطقتي» للزائر في رابط الصفحة
 * وحده (لا تخزين) وللمسجل في الخادم.
 */

import { apiFetch, newIdempotencyKey } from "@/application/network";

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
  /** سوق-34: محفوظ للمشاهد المسجل — غائب عن رد الزائر. */
  saved?: boolean;
  /** سوق-50: أيقونة القسم الرئيسي — بديل الصورة. */
  categoryIcon: string | null;
  /** سوق-50: إعلان المشاهد نفسه — «إعلانك» بلا زر حفظ. */
  own?: boolean;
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
  /** سوق-38: اتحاد محدد — «service» لا «services»، و«both» لقسمي النوعين. */
  kind: "product" | "service" | "both" | null;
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

/** الترتيب (§10.4) كما يُرسل للشبكة. */
export type MarketSortParam = "newest" | "nearest" | "most_contacted";

/** معاملات الشبكة الكاملة — الفلاتر §10.3 كاملة كما تُحمل في النداء. */
export interface BrowseListingsParams {
  categoryId?: number | null;
  subcategoryId?: number | null;
  categoryIds?: number[] | null;
  cityId?: number | null;
  cityIds?: number[] | null;
  areaIds?: number[] | null;
  deliverCityIds?: number[] | null;
  paymentMethods?: string[] | null;
  priceModes?: string[] | null;
  conditions?: string[] | null;
  availabilities?: string[] | null;
  postedWithin?: string | null;
  propertyValueIds?: number[] | null;
  verifiedOnly?: boolean;
  madeInJordan?: boolean;
  /** سوق-47: معرفات «شاهدتها مؤخراً» (حتى 10). */
  ids?: string[] | null;
  q?: string | null;
  sort?: MarketSortParam | null;
  /** «منطقتي» للزائر من الرابط (للمسجل يحسمه الخادم) — لترتيب الأقرب. */
  myCity?: number | null;
  myArea?: number | null;
  cursor?: string | null;
  limit?: number;
  /** سوق-30: إعلانات مورد واحد — معرّف نصي (?vendorId=). */
  vendorId?: string | null;
}

function appendList(
  search: URLSearchParams,
  name: string,
  values: number[] | string[] | null | undefined,
): void {
  if (values != null && values.length > 0) search.set(name, values.join(","));
}

/** يبني نص الاستعلام من معاملات الشبكة كاملة — نفس مفاتيح نقاط الخادم. */
function listingsQuery(params: BrowseListingsParams): string {
  const search = new URLSearchParams();
  if (params.ids != null && params.ids.length > 0) search.set("ids", params.ids.join(","));
  if (params.categoryId != null) search.set("categoryId", String(params.categoryId));
  if (params.subcategoryId != null) search.set("subcategoryId", String(params.subcategoryId));
  appendList(search, "categoryIds", params.categoryIds);
  if (params.cityId != null) search.set("cityId", String(params.cityId));
  appendList(search, "cityIds", params.cityIds);
  appendList(search, "areaIds", params.areaIds);
  appendList(search, "deliverCityIds", params.deliverCityIds);
  appendList(search, "paymentMethods", params.paymentMethods);
  appendList(search, "priceModes", params.priceModes);
  appendList(search, "conditions", params.conditions);
  appendList(search, "availabilities", params.availabilities);
  if (params.postedWithin != null && params.postedWithin !== "")
    search.set("postedWithin", params.postedWithin);
  appendList(search, "propertyValueIds", params.propertyValueIds);
  if (params.verifiedOnly === true) search.set("verifiedOnly", "1");
  if (params.madeInJordan === true) search.set("madeInJordan", "1");
  if (params.q != null && params.q.trim() !== "") search.set("q", params.q.trim());
  if (params.sort != null && params.sort !== "newest") search.set("sort", params.sort);
  /* سوق-30: إعلانات مورد واحد. */
  if (params.vendorId != null) search.set("vendorId", String(params.vendorId));
  if (params.myCity != null) search.set("myCity", String(params.myCity));
  if (params.myArea != null) search.set("myArea", String(params.myArea));
  if (params.cursor != null && params.cursor !== "") search.set("cursor", params.cursor);
  if (params.limit != null) search.set("limit", String(params.limit));
  const query = search.toString();
  return query === "" ? "" : `?${query}`;
}

/** GET /api/market/v2/listings — شبكة الإعلانات العامة بكل الفلاتر. */
export async function browseV2Listings(params: BrowseListingsParams): Promise<BrowseListingsResponse> {
  return apiFetch<BrowseListingsResponse>(`/api/market/v2/listings${listingsQuery(params)}`);
}

/** GET /api/market/v2/categories — شجرة الأقسام بأعداد المنشور. */
export async function browseV2Categories(): Promise<BrowseCategoriesResponse> {
  return apiFetch<BrowseCategoriesResponse>("/api/market/v2/categories");
}

/** GET /api/market/v2/home — بيت الرئيسية (أول 7 أقسام + أحدث 20 + الإحصاء). */
export async function browseV2Home(): Promise<BrowseHomeResponse> {
  return apiFetch<BrowseHomeResponse>("/api/market/v2/home");
}

/** نقطة الأعداد (الموجة 2 — §10.2): أعداد كل قيمة بعد بقية الفلاتر. */
export interface BrowseFacetsResponse {
  cities: { id: number; count: number }[];
  areas: { id: number; cityId: number; count: number }[];
  deliverCities: { id: number; count: number }[];
  paymentMethods: { id: string; count: number }[];
  priceModes: { id: string; count: number }[];
  conditions: { id: string; count: number }[];
  availabilities: { id: string; count: number }[];
  postedWithin: { id: "24h" | "week" | "month"; count: number }[];
  categories: { id: number; count: number }[];
  propertyValues: { id: number; count: number }[];
  verified: number;
  madeInJordan: number;
  /** سوق-46: عند نتيجة فارغة بفلاتر — البعد الذي تعيد إزالته وحده أكبر عدد. */
  noResultsExit: {
    dimension:
      | "category"
      | "subcategory"
      | "location"
      | "deliver"
      | "payment"
      | "price"
      | "condition"
      | "availability"
      | "postedWithin"
      | "properties"
      | "verified"
      | "jordan";
    count: number;
  } | null;
}

/** GET /api/market/v2/facets — أعداد كل قيمة فلتر (M-05/M-06/M-08). */
export async function browseV2Facets(params: BrowseListingsParams): Promise<BrowseFacetsResponse> {
  return apiFetch<BrowseFacetsResponse>(`/api/market/v2/facets${listingsQuery(params)}`);
}

/** «منطقتي» كما يرجعه الخادم (null حين لم يُسأل بعد — MK-13). */
export interface MyLocationDto {
  cityId: number | null;
  areaId: number | null;
}

/** GET /api/market/v2/my-location — موقع الحساب المسجل (مسجل فقط). */
export async function getMyLocation(): Promise<MyLocationDto> {
  return apiFetch<MyLocationDto>("/api/market/v2/my-location");
}

/** PUT /api/market/v2/my-location — كتابة الموقع (الجسم {cityId, areaId?}). */
export async function putMyLocation(input: {
  cityId: number;
  areaId: number | null;
}): Promise<MyLocationDto> {
  return apiFetch<MyLocationDto>(
    "/api/market/v2/my-location",
    {
      method: "PUT",
      body: JSON.stringify({ cityId: input.cityId, areaId: input.areaId }),
    },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** منطقة من قائمة المدن والمناطق (M-08). */
export interface MarketAreaDto {
  id: number;
  nameAr: string;
  nameLatin: string | null;
}

/** مدينة ومناطقها كما تعيدها /api/market/ref/cities. */
export interface MarketCityDto {
  id: number;
  nameAr: string;
  nameLatin: string | null;
  areas: MarketAreaDto[];
}

interface MarketCitiesResponse {
  cities: MarketCityDto[];
}

/* القائمة الكاملة (14 مدينة و707 مناطق) تُحمَّل مرة وتُحفظ في الذاكرة
 * (M-08 «الأداء») — وعدٌ واحد مشترك لكل طلباتها فلا تكرار ولا سباق. */
let citiesCache: MarketCityDto[] | null = null;
let citiesPromise: Promise<MarketCityDto[]> | null = null;

/** قائمة المدن والمناطق كاملة — تُحمَّل مرة لكل جلسة وتُحفظ في الذاكرة. */
export async function marketCities(): Promise<MarketCityDto[]> {
  if (citiesCache !== null) return citiesCache;
  if (citiesPromise === null) {
    citiesPromise = apiFetch<MarketCitiesResponse>("/api/market/ref/cities")
      .then(response => {
        citiesCache = response.cities;
        return response.cities;
      })
      .catch(error => {
        citiesPromise = null;
        throw error;
      });
  }
  return citiesPromise;
}

/** خصائص قسم رئيسي (§6.3) — من نقطة المراجع القائمة للقراءة فقط. */
export interface MarketPropertyRefDto {
  id: number;
  name: string;
  values: { id: number; value: string }[];
}

const propertiesCache = new Map<number, MarketPropertyRefDto[]>();

/* M-51 (أمر باقي السوق): الوعد نفسه يُحفظ لا نتيجته — المحرر يطلب الخصائص
 * لكل الأقسام معاً فكان الطلب يتكرر نحو عشرين مرة قبل وصول أول نتيجة؛
 * وعند الفشل يُمسح المحفوظ لتُعاد المحاولة (نمط citiesPromise نفسه). */
let categoriesRefPromise: Promise<Map<number, MarketPropertyRefDto[]>> | null = null;

function categoriesRef(): Promise<Map<number, MarketPropertyRefDto[]>> {
  if (categoriesRefPromise === null) {
    categoriesRefPromise = apiFetch<{
      categories: { id: number; properties: MarketPropertyRefDto[] }[];
    }>("/api/market/ref/categories")
      .then(response => {
        const byId = new Map(response.categories.map(main => [main.id, main.properties] as const));
        for (const [id, properties] of byId) propertiesCache.set(id, properties);
        return byId;
      })
      .catch(error => {
        categoriesRefPromise = null;
        throw error;
      });
  }
  return categoriesRefPromise;
}

/** خصائص القسم المعني (M-03/M-04 بفلتر قسم) — طلب واحد لكل الجلسة. */
export async function marketCategoryProperties(categoryId: number): Promise<MarketPropertyRefDto[]> {
  const cached = propertiesCache.get(categoryId);
  if (cached !== undefined) return cached;
  const byId = await categoriesRef();
  return byId.get(categoryId) ?? [];
}
