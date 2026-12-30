/**
 * Market v2 browse queries (سوق Micro — الموجة 1، أمر
 * docs/market/orders/wave-1.md الخطوة 3؛ والموجة 2 أمر wave-2.md الخطوة 2):
 * طبقة المجال لنطاق القراءة العام على جداول الموجة 0 (mk_*) — الشبكة
 * والعدد وترقيم الصفحات بالمفتاح (keyset) بلا تكرار وبلا فقدان، وشجرة
 * الأقسام بعدد المنشور لكل قسم وفرع، وبيت الرئيسية (أول 7 أقسام + أحدث
 * 20 إعلاناً + إحصاء البداية).
 *
 * الموجة 2 (الفلاتر والترتيب — §10.3/§10.4): الفلاتر الموسعة («أو» داخل
 * الفلتر و«و» بين الفلاتر): الأقسام المتعددة والموقع (مدن كاملة أو مناطق
 * — «أو» داخل بعد الموقع) ويوصّل إلى (deliver_city_ids أو serves_city_ids —
 * النوع لا يملأ إلا مصفوفته فالتطابق بالاثنين يضبط نفسه، وM-04 يطابق
 * الاثنين) وطرق الدفع والتسعير والحالة والتوفر ووقت النشر وخصائص القسم
 * (قيمة «أو» داخل الخاصية، «و» بين الخصائص) والمفتاحان (موثّق، صنع في
 * الأردن). الترتيب: «الأحدث» (الافتراضي)، و«الأقرب» (منطقة «منطقتي» ثم
 * مدينتها ثم من يوصّل إليها أو يخدم فيها ثم البقية — MK-13)، و«الأكثر
 * تواصلاً» (عدد أحداث التواصل في آخر 30 يوماً من mk_contact_event الموحد
 * — MK-14/MK-15). المؤشر v:2 يحمل (رتبة التوفر، مفتاح الترتيب، تاريخ النشر،
 * المعرّف) فلا تكرار ولا فقدان في أي ترتيب.
 *
 * القواعد الملزمة (أمر الموجتين): المنشور و«يحتاج تأكيد التوفر» فقط؛
 * «غير متوفر» و«مشغول» في آخر النتائج في كل ترتيب؛ المخفي والمحذوف
 * والموقوف لا يظهر أبداً؛ الأسعار NUMERIC(14,3) بثلاث منازل نصاً؛ البحث
 * بتطبيع marketText؛ كل عدد يأتي من الخادم. مدخل نقي بلا HTTP — الاستدعاء
 * والتحقق في api/marketBrowseV2.ts؛ وبناء شروط الفلاتر يُصدَّر لـ
 * marketFacets.ts (الأعداد لكل قيمة بعد بقية الفلاتر — لا اختيارات البعد
 * نفسه §10.2).
 */

import type { Db } from "../db/db.ts";
import { areaNameMatches, normalizeArabicText } from "./marketText.ts";

/** القيم الظاهرة للعمامة (المنشور + يحتاج تأكيد التوفر وحدهما). */
const PUBLIC_STATUSES = "published', 'needs_confirm" as const;

/** وسم الحالة الواحد على البطاقة — أولوية §9: التوفر ثم «مستعمل» ثم الأردن. */
export type ListingBadge = "unavailable" | "busy" | "used" | "made_in_jordan" | null;

/** بطاقة الإعلان كما تستهلكها الواجهة (حقول العرض وحدها — لا هاتف ولا بريد). */
export interface BrowseListingCard {
  id: string;
  listingNo: number;
  title: string;
  priceMode: "fixed" | "tiered" | "from" | "contact";
  /** المبلغ بثلاث منازل نصاً («12.500») — null عند التواصل. */
  price: string | null;
  /** بادئة «من»: حسب الكمية أو أقل سعر بين الخيارات (يحسمه الخادم). */
  showFrom: boolean;
  unitId: string | null;
  unitOther: string | null;
  /** أقل طلب بالوحدة نصاً بلا منازل إن كان صحيحاً («10») — المنتجات وحدها. */
  minQty: string | null;
  areaName: string | null;
  cityName: string;
  publishedAt: number;
  verified: boolean;
  badge: ListingBadge;
  /** «يحتاج تأكيد التوفر» — سطر «قد لا يكون محدّثاً». */
  stale: boolean;
  hasImage: boolean;
  /** مسار صورة الغلاف (/api/media/:id) — بديل القسم عند الفشل في الواجهة. */
  coverUrl: string | null;
  delivers: boolean;
  /** سوق-34: محفوظ للمشاهد المسجل — غائب كلياً عن رد الزائر (بلا جلسة
   * لا يخرج الحقل أصلاً، ومع سوق-49 الرد الخاص غير مخزّن أصلاً). */
  saved?: boolean;
  /** سوق-50: أيقونة القسم الرئيسي — بديل الصورة عند فشلها أو غيابها. */
  categoryIcon: string | null;
  /** سوق-50: إعلان المشاهد نفسه — «إعلانك» بلا زر حفظ. */
  own?: boolean;
}

/** الفلاتر المطبقة (§10.3) — القيم مُتحقَّقة في طبقة API قبل الوصول هنا. */
export interface BrowseFilters {
  /** البحث الخام (§10.1) — يُطبَّع هنا (خلدا/خلدة تجد؛ khalda لا تعمل بعد — MK-06). */
  /** سوق-47: معرفات «شاهدتها مؤخراً» (حتى 10) — تمر على شرط الظهور نفسه. */
  ids: string[] | null;
  q: string | null;
  /** القسم الواحد (M-03 من المسار، أو سياق بحث داخل قسم) — بعد «الأقسام». */
  categoryId: number | null;
  subcategoryId: number | null;
  /** أقسام رئيسية متعددة (M-04) — مع categoryId في البعد نفسه. */
  categoryIds: number[] | null;
  /** مدينة كاملة (كل مناطقها) — القديم الأحادي مع cityIds في بعد الموقع. */
  cityId: number | null;
  cityIds: number[] | null;
  /** مناطق محددة — «أو» داخل بعد الموقع مع المدن. */
  areaIds: number[] | null;
  /** «يوصّل إلى»/«يخدم في» — يطابق deliver_city_ids أو serves_city_ids. */
  deliverCityIds: number[] | null;
  paymentMethods: string[] | null;
  priceModes: string[] | null;
  conditions: string[] | null;
  availabilities: string[] | null;
  postedWithin: "24h" | "week" | "month" | null;
  /** معرّفات قيم الخصائص («أو» داخل الخاصية، «و» بين الخصائص — القسم المعني). */
  propertyValueIds: number[] | null;
  verifiedOnly: boolean;
  madeInJordan: boolean;
  /** سوق-30 (أمر market-part1): إعلانات مورد واحد (معرّف mk_vendor نصي) —
   * «إعلانات أخرى من المورد» شاشة النتائج نفسها بفلتر خفي. */
  vendorId: string | null;
}

export const EMPTY_FILTERS: BrowseFilters = {
  q: null,
  /* سوق-47: معرفات «شاهدتها مؤخراً» من الجهاز (حتى 10). */
  ids: null,
  /* سوق-30: بلا مورد افتراضياً. */
  vendorId: null,
  categoryId: null,
  subcategoryId: null,
  categoryIds: null,
  cityId: null,
  cityIds: null,
  areaIds: null,
  deliverCityIds: null,
  paymentMethods: null,
  priceModes: null,
  conditions: null,
  availabilities: null,
  postedWithin: null,
  propertyValueIds: null,
  verifiedOnly: false,
  madeInJordan: false,
};

/** أبعاد الفلترة — يُستثنى البعد نفسه عند حساب أعداده (§10.2: لا تُحتسب
 * اختيارات الورقة نفسها). البحث والبحث داخل قسم ليسا بعدَي أعداد. */
export type BrowseFilterDimension =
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

/** «منطقتي» (MK-13) — مسجّل في الخادم للمسجل، وفي رابط الصفحة للزائر. */
export interface BrowseMyLocation {
  cityId: number;
  areaId: number | null;
}

/** الترتيب (§10.4): الأحدث (الافتراضي) · الأقرب · الأكثر تواصلاً. */
export type BrowseSort = "newest" | "nearest" | "most_contacted";

/** مؤشر الصفحة v:2 — (رتبة التوفر، مفتاح الترتيب، تاريخ النشر، المعرّف). */
export interface BrowseCursor {
  rank: number;
  sortKey: number;
  publishedAt: number;
  id: string;
}

/** عقد الاستعلام للشبكة (M-03/M-04/M-16) مع الفلاتر والترتيب. */
export interface BrowseListingsQuery {
  filters: BrowseFilters;
  sort: BrowseSort;
  /** مطلوب لـnearest — من الطلب للزائر أو من mk_user_location للمسجل. */
  myLocation: BrowseMyLocation | null;
  cursor: BrowseCursor | null;
  limit: number;
  /** الآن (ms) — نافذتا postedWithin والأكثر تواصلاً تُحسبان منه. */
  now: number;
  /** سوق-34: هوية المشاهد المسجل — null للزائر (لا يخرج saved في الرد). */
  viewerIdentityId: string | null;
}

/** نتيجة الشبكة مع العدد الكلي وترقيم المفتاح. */
export interface BrowseListingsResult {
  items: BrowseListingCard[];
  total: number;
  hasMore: boolean;
  nextCursor: BrowseCursor | null;
}

/** نوع القسم (سوق-38): منتج أو خدمة أو كلاهما (قيد 0029) — القيمة
 * «service» لا «services». */
export type MarketCategoryKind = "product" | "service" | "both";

/** قسم في شجرة الأقسام مع عدد المنشور فيه. */
export interface CategoryNodeWithCount {
  id: number;
  parentId: number | null;
  nameFull: string;
  nameShort: string | null;
  icon: string | null;
  /* سوق-38: النوع اتحاد محدد — «service» لا «services» — حتى يكشف
   * TypeScript أي مقارنة خاطئة بالقيمة المهجورة. */
  kind: MarketCategoryKind | null;
  sort: number;
  listingCount: number;
}

/** بيت الرئيسية (M-01): أول 7 أقسام + أحدث 20 + إحصاء البداية. */
export interface HomeResult {
  categories: CategoryNodeWithCount[];
  latest: BrowseListingCard[];
  totalPublished: number;
  /** صفر إعلانات منشورة — حالة «السوق في بدايته» (لا رسالة فلاتر). */
  emptyHome: boolean;
  /** مؤشر الصفحة التالية لأحدث الإعلانات (التحميل التدريجي من M-01). */
  latestNextCursor: BrowseListingsResult["nextCursor"];
}

interface ListingRow {
  id: string;
  listing_no: number;
  title: string;
  price_mode: string;
  price: string | null;
  unit: string | null;
  unit_other: string | null;
  min_qty: string | null;
  availability: string | null;
  condition: string | null;
  made_in_jordan: boolean;
  delivery_mode: string | null;
  city_name: string;
  area_name: string | null;
  published_at: number;
  status: string;
  verified: boolean;
  tier_price: string | null;
  option_min_price: string | null;
  cover_media_id: string | null;
  vendor_id: string;
  category_icon: string | null;
  /** مفتاح الترتيب الحالي: القرب أو عدد أحداث التواصل — أو صفر للأحدث. */
  sort_key: number | null;
}

const LISTING_SELECT =
  "SELECT l.id, l.listing_no, l.title, l.price_mode, l.price::text AS price, l.unit, l.unit_other, " +
  "l.min_qty::text AS min_qty, l.availability, l.condition, l.made_in_jordan, l.delivery_mode, " +
  "l.vendor_id, " +
  /* سوق-50: أيقونة القسم الرئيسي بديل الصورة في البطاقات (3.7). */
  "(SELECT m2.icon FROM mk_category s2 LEFT JOIN mk_category m2 ON m2.id = COALESCE(s2.parent_id, s2.id) " +
  "WHERE s2.id = COALESCE(l.subcategory_id, l.category_id)) AS category_icon, " +
  "l.published_at, l.status, c.name_ar AS city_name, a.name_ar AS area_name, " +
  "(v.verified_status = 'verified') AS verified, " +
  "(SELECT t.unit_price::text FROM mk_listing_tier t WHERE t.listing_id = l.id ORDER BY t.from_qty DESC LIMIT 1) AS tier_price, " +
  "(SELECT o.price::text FROM mk_listing_option o WHERE o.listing_id = l.id ORDER BY o.price ASC LIMIT 1) AS option_min_price, " +
  "(SELECT m.id FROM mk_listing_media lm JOIN media_object m ON m.id = lm.media_id " +
  "WHERE lm.listing_id = l.id ORDER BY (lm.kind = 'cover') DESC, lm.sort ASC LIMIT 1) AS cover_media_id ";

const LISTING_FROM =
  "FROM mk_listing l " +
  "JOIN mk_city c ON c.id = l.city_id " +
  "LEFT JOIN mk_area a ON a.id = l.area_id " +
  "JOIN mk_vendor v ON v.id = l.vendor_id ";

/** رتبة «غير متوفر» و«مشغول» في آخر النتائج دائماً (§10.3) — في كل ترتيب. */
const BACK_ROW_RANK = "(CASE WHEN l.availability IN ('out_of_stock', 'busy') THEN 1 ELSE 0 END)";

/** الكمية: بلا منازل إن كانت صحيحة، وحتى ثلاث إن لم تكن (0.5(2)). */
export function quantityText(raw: string | null): string | null {
  if (raw === null) return null;
  if (raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  if (Number.isInteger(value)) return String(value);
  return String(value).replace(/0+$/, "").replace(/\.$/, "");
}

/** المبلغ: ثلاث منازل دائماً نصاً («12.500») — كما يعيده NUMERIC::text. */
export function priceText(raw: string | null): string | null {
  if (raw === null) return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  return value.toFixed(3);
}

/** يحسم وسم البطاقة الواحد بالأولوية (§9: توفر ثم مستعمل ثم الأردن). */
export function resolveBadge(
  row: Pick<ListingRow, "availability" | "condition" | "made_in_jordan">,
): ListingBadge {
  if (row.availability === "out_of_stock") return "unavailable";
  if (row.availability === "busy") return "busy";
  if (row.condition === "used") return "used";
  if (row.made_in_jordan) return "made_in_jordan";
  return null;
}

function toCard(row: ListingRow): BrowseListingCard {
  // السعر المعروض (3.4): الثابت/«يبدأ من» سعره؛ «حسب الكمية» سعر أكبر شريحة
  // (سعر الوحدة عند أكبر كمية)؛ والخيارات تسقط البطاقة إلى أقل سعر بـ«من».
  const base = row.price_mode === "tiered" ? row.tier_price : row.price_mode === "contact" ? null : row.price;
  const optionMin = row.option_min_price;
  let showFrom = row.price_mode === "tiered";
  let resolved = base;
  if (base !== null && optionMin !== null && Number(optionMin) < Number(base)) {
    resolved = optionMin;
    showFrom = true;
  }
  return {
    id: row.id,
    listingNo: Number(row.listing_no),
    title: row.title,
    priceMode: (row.price_mode as BrowseListingCard["priceMode"]) ?? "contact",
    price: resolved === null ? null : priceText(resolved),
    showFrom,
    unitId: row.unit,
    unitOther: row.unit_other,
    minQty: quantityText(row.min_qty),
    areaName: row.area_name,
    cityName: row.city_name,
    publishedAt: Number(row.published_at),
    verified: row.verified === true,
    badge: resolveBadge(row),
    stale: row.status === "needs_confirm",
    hasImage: row.cover_media_id !== null,
    coverUrl: row.cover_media_id === null ? null : `/api/media/${row.cover_media_id}`,
    categoryIcon: row.category_icon,
    delivers: row.delivery_mode === "deliver",
  };
}

/** يهرب محارف البدل في LIKE كي يبقى البحث حرفياً بلا مفاجآت.
 * سوق-18 (أمر market-part1): صار مشتركاً مع البحث الإداري. */
export function likePattern(normalized: string): string {
  const escaped = normalized.replace(/[%_\\]/g, "\\$&");
  return `%${escaped}%`;
}

/** الأقسام والمناطق وأسماء الموردين المطابقة نصياً بعد التطبيع (§10.1). */
async function matchedReferenceIds(
  db: Db,
  normalized: string,
): Promise<{ categoryIds: string; vendorIds: string; areaIds: string; cityIds: string }> {
  if (normalized === "") return { categoryIds: "", vendorIds: "", areaIds: "", cityIds: "" };
  // اسم القسم والفرع: مطابقة بالتطبيع على الاسم الكامل.
  const categories = await db
    .prepare("SELECT id, name_full FROM mk_category WHERE is_active")
    .all<{ id: number; name_full: string }>();
  const categoryIds = categories.results
    .filter(row => normalizeArabicText(row.name_full).includes(normalized))
    .map(row => String(row.id))
    .join(",");
  // اسم المورد المعروض — نفس القاعدة.
  const vendors = await db
    .prepare("SELECT id, display_name FROM mk_vendor")
    .all<{ id: string; display_name: string }>();
  const vendorIds = vendors.results
    .filter(row => normalizeArabicText(row.display_name).includes(normalized))
    .map(row => row.id)
    .join(",");
  // المنطقة بالعربية واللاتينية (الموجة 8 — MK-06 منفّذ: الاسم اللاتيني
  // يطابق بعد تطبيعه بلا مسافات ولا شرطات §7.2؛ العرض بالعربية وحدها).
  const areas = await db.prepare("SELECT id, city_id, name_ar, name_latin FROM mk_area").all<{
    id: number;
    city_id: number;
    name_ar: string;
    name_latin: string | null;
  }>();
  const areaIds = areas.results
    .filter(row => areaNameMatches(normalized, row.name_ar, row.name_latin))
    .map(row => String(row.id))
    .join(",");
  /* سوق-41 (أمر باقي السوق): اسم المنطقة يشمل اسم مدينتها — كلمة تطابق
   * مدينة تطابق مناطقها كلها، والمدينة نفسها تُطابق مباشرة (إعلان بلا
   * منطقة في عمّان تجده «كرتون عمان»). */
  const cities = await db.prepare("SELECT id, name_ar, name_latin FROM mk_city").all<{
    id: number;
    name_ar: string;
    name_latin: string | null;
  }>();
  const matchedCityIds = cities.results
    .filter(row => areaNameMatches(normalized, row.name_ar, row.name_latin))
    .map(row => row.id);
  const allAreaIds = new Set([
    ...areaIds.split(",").filter(id => id !== ""),
    ...areas.results.filter(row => matchedCityIds.includes(Number(row.city_id))).map(row => String(row.id)),
  ]);
  return {
    categoryIds,
    vendorIds,
    areaIds: [...allAreaIds].join(","),
    cityIds: matchedCityIds.map(id => String(id)).join(","),
  };
}

/** نافذتا وقت النشر والأكثر تواصلاً (§10.4: آخر 24 ساعة/أسبوع/شهر و30 يوماً). */
const WINDOW_MS = {
  "24h": 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
} as const;

const intList = (ids: readonly number[]): string[] => ids.map(String);

/** يجمع قيم الخصائص المختارة بحسب خاصيتها («و» بين الخصائص). */
async function propertyGroups(db: Db, valueIds: readonly number[]): Promise<number[][]> {
  if (valueIds.length === 0) return [];
  const rows = await db
    .prepare("SELECT id, property_id FROM mk_property_value WHERE id = ANY(?::int[])")
    .bind(intList(valueIds))
    .all<{ id: number; property_id: number }>();
  const byProperty = new Map<number, number[]>();
  for (const row of rows.results) {
    const group = byProperty.get(row.property_id) ?? [];
    group.push(row.id);
    byProperty.set(row.property_id, group);
  }
  return [...byProperty.values()];
}

/** شروط WHERE كاملة (بلا بحث — البحث «أو» بينه وبين الحقول يُبنى في
 * browseListings) بترتيب نصي ووسائطه بالضبط. exclude يُسقط بعداً واحداً
 * (للأعداد §10.2) — null يعني كل الفلاتر. */
async function filterConditions(
  db: Db,
  filters: BrowseFilters,
  now: number,
  exclude: BrowseFilterDimension | null,
): Promise<{ where: string; params: unknown[] }> {
  const params: unknown[] = [];
  const conditions: string[] = [`l.status IN ('${PUBLIC_STATUSES}')`, "l.published_at IS NOT NULL"];
  /* سوق-30: يضيّق كل شيء (القائمة والعدد والأعداد الجانبية) لإعلانات
   * المورد وحده. */
  if (filters.vendorId !== null) (conditions.push("l.vendor_id = ?"), params.push(filters.vendorId));
  const add = (sql: string, ...bind: unknown[]) => {
    conditions.push(sql);
    params.push(...bind);
  };
  if (exclude !== "category") {
    const categoryIds = [
      ...(filters.categoryId !== null ? [filters.categoryId] : []),
      ...(filters.categoryIds ?? []),
    ];
    if (categoryIds.length > 0) add("l.category_id = ANY(?::int[])", intList(categoryIds));
  }
  if (exclude !== "subcategory" && filters.subcategoryId !== null) {
    add("l.subcategory_id = ?", filters.subcategoryId);
  }
  // الموقع: مدينة كاملة (كل مناطقها) أو منطقة محددة — «أو» داخل البعد.
  if (exclude !== "location") {
    const cityIds = [...(filters.cityId !== null ? [filters.cityId] : []), ...(filters.cityIds ?? [])];
    const areaIds = filters.areaIds ?? [];
    if (cityIds.length > 0 && areaIds.length > 0) {
      add("(l.city_id = ANY(?::int[]) OR l.area_id = ANY(?::int[]))", intList(cityIds), intList(areaIds));
    } else if (cityIds.length > 0) {
      add("l.city_id = ANY(?::int[])", intList(cityIds));
    } else if (areaIds.length > 0) {
      add("l.area_id = ANY(?::int[])", intList(areaIds));
    }
  }
  // يوصّل إلى / يخدم في: deliver_city_ids للمنتجات وserves_city_ids للخدمات —
  // النوع لا يملأ إلا مصفوفته فالتطابق بالاثنين يضبط نفسه (وM-04 يطابق الاثنين).
  if (exclude !== "deliver" && filters.deliverCityIds !== null && filters.deliverCityIds.length > 0) {
    add(
      "(l.deliver_city_ids && ?::int[] OR l.serves_city_ids && ?::int[])",
      intList(filters.deliverCityIds),
      intList(filters.deliverCityIds),
    );
  }
  if (exclude !== "payment" && filters.paymentMethods !== null && filters.paymentMethods.length > 0) {
    add("l.payment_methods && ?::text[]", filters.paymentMethods);
  }
  if (exclude !== "price" && filters.priceModes !== null && filters.priceModes.length > 0) {
    add("l.price_mode = ANY(?::text[])", filters.priceModes);
  }
  if (exclude !== "condition" && filters.conditions !== null && filters.conditions.length > 0) {
    add("l.condition = ANY(?::text[])", filters.conditions);
  }
  if (exclude !== "availability" && filters.availabilities !== null && filters.availabilities.length > 0) {
    add("l.availability = ANY(?::text[])", filters.availabilities);
  }
  if (exclude !== "postedWithin" && filters.postedWithin !== null) {
    add("l.published_at >= ?", now - WINDOW_MS[filters.postedWithin]);
  }
  // خصائص القسم: لكل خاصية مختارة قيمة منها على الأقل — «و» بين الخصائص.
  if (exclude !== "properties" && filters.propertyValueIds !== null && filters.propertyValueIds.length > 0) {
    const groups = await propertyGroups(db, filters.propertyValueIds);
    for (const group of groups) {
      add(
        "EXISTS (SELECT 1 FROM mk_listing_property_value lpv WHERE lpv.listing_id = l.id AND lpv.property_value_id = ANY(?::int[]))",
        intList(group),
      );
    }
  }
  if (filters.ids !== null && filters.ids.length > 0) {
    add("l.id = ANY(?)", filters.ids);
  }
  if (exclude !== "verified" && filters.verifiedOnly) {
    add("v.verified_status = 'verified'");
  }
  if (exclude !== "jordan" && filters.madeInJordan) {
    add("l.made_in_jordan = true");
  }
  return { where: conditions.join(" AND "), params };
}

/** ترويسة FROM الموحدة لكل استعلامات الفلاتر — الشرط الموثّق يحتاج v. */
const FILTER_FROM = "FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id ";

/** جزء البحث (§10.1) — يُبنى فوق شروط الفلاتر في الشبكة وحدها.
 *
 * سوق-41 (أمر باقي السوق): النص المطبّع يُقسَّم إلى كلمات (حتى 6 — الزائد
 * يُتجاهل بلا خطأ)، وكل كلمة تأخذ شرط «أو» الموجود نفسه (العنوان،
 * والوصف، والقسم، والمورد، والمنطقة ومدينتها)، وتربط الكلمات بـ«و» —
 * فـ«كرتون مقاس» و«مقاس كرتون» يجدان «كرتون شحن مضلع مقاس»، وكلمة
 * موجودة وأخرى غائبة لا تعيدان شيئاً. الدالة نفسها تخدم الشبكة والعدد
 * والأعداد الجانبية فتتطابق دائماً. كلمة واحدة: كما كانت حرفياً. */
async function searchCondition(
  db: Db,
  filters: BrowseFilters,
): Promise<{ where: string; params: unknown[] } | null> {
  const normalized = filters.q === null ? "" : normalizeArabicText(filters.q);
  if (normalized === "") return null;
  const words = normalized
    .split(/\s+/)
    .filter(word => word !== "")
    .slice(0, 6);
  if (words.length === 0) return null;
  const wordClauses: string[] = [];
  const params: unknown[] = [];
  for (const word of words) {
    const refs = await matchedReferenceIds(db, word);
    const pattern = likePattern(word);
    const clauses: string[] = ["l.title_norm LIKE ? ESCAPE '\\'", "l.description_norm LIKE ? ESCAPE '\\'"];
    params.push(pattern, pattern);
    if (refs.categoryIds !== "") {
      clauses.push("l.category_id = ANY(?::int[])", "l.subcategory_id = ANY(?::int[])");
      params.push(refs.categoryIds.split(","), refs.categoryIds.split(","));
    }
    if (refs.vendorIds !== "") {
      clauses.push("l.vendor_id = ANY(?)");
      params.push(refs.vendorIds.split(","));
    }
    if (refs.areaIds !== "") {
      clauses.push("l.area_id = ANY(?::int[])");
      params.push(refs.areaIds.split(","));
    }
    if (refs.cityIds !== "") {
      clauses.push("l.city_id = ANY(?::int[])");
      params.push(refs.cityIds.split(","));
    }
    wordClauses.push(`(${clauses.join(" OR ")})`);
  }
  return { where: wordClauses.join(" AND "), params };
}

/** مفتاح الترتيب لكل صف بحسب الترتيب الحالي — أصفر ثابت للأحدث. */
function sortKeyExpr(
  sort: BrowseSort,
  myLocation: BrowseMyLocation | null,
  now: number,
): { expr: string; params: unknown[]; dir: "asc" | "desc"; constant: boolean } {
  if (sort === "nearest" && myLocation !== null) {
    // «الأقرب»: منطقة «منطقتي» ثم مدينتها ثم من يوصّل إليها أو يخدم فيها ثم البقية.
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (myLocation.areaId !== null) {
      clauses.push("WHEN l.area_id = ? THEN 0");
      params.push(myLocation.areaId);
    }
    clauses.push("WHEN l.city_id = ? THEN 1");
    params.push(myLocation.cityId);
    clauses.push("WHEN l.deliver_city_ids && ?::int[] OR l.serves_city_ids && ?::int[] THEN 2");
    params.push([String(myLocation.cityId)], [String(myLocation.cityId)]);
    return { expr: `(CASE ${clauses.join(" ")} ELSE 3 END)`, params, dir: "asc", constant: false };
  }
  if (sort === "most_contacted") {
    /* أمر دفعة السيرفر 30/12/2026 — س3 (SYS-07، قرار المالك): «الأكثر
     * تواصلاً» بعدد **الأشخاص** لا بعدد الأحداث — كل شخص يُعدّ مرة واحدة
     * لكل إعلان في نافذة الثلاثين يوماً نفسها (mk_contact_event الموحد —
     * MK-15/0033؛ أصفار اليوم). والمؤشر يستعمل القيمة نفسها. */
    return {
      expr: "(SELECT COUNT(DISTINCT ce.identity_id)::int FROM mk_contact_event ce WHERE ce.listing_id = l.id AND ce.created_at >= ?)",
      params: [now - WINDOW_MS.month],
      dir: "desc",
      constant: false,
    };
  }
  return { expr: "0", params: [], dir: "asc", constant: true };
}

/** جزء الترتيب الكامل: الرتبة ثم مفتاح الترتيب (إن لم يكن ثابت «الأحدث»)
 * ثم الأحدث (تعادل MK-14 يسقط إليه). المفتاح الثابت 0 لا يدخل ORDER BY
 * لأن PostgreSQL يقرأ العدد موضعَ عمود. */
function orderClause(key: { expr: string; dir: "asc" | "desc"; constant: boolean }): string {
  const keyPart = key.constant ? "" : `, ${key.expr} ${key.dir === "asc" ? "ASC" : "DESC"}`;
  return `ORDER BY ${BACK_ROW_RANK} ASC${keyPart}, l.published_at DESC, l.id DESC`;
}

/** شرط المفتاح v:2 — موقف الصف بعد المؤشر بترتيب الترتيب نفسه فلا تكرار
 * ولا فقدان: سلسلة (رتبة التوفر، مفتاح الترتيب، published_at، المعرّف). */
function keysetPredicate(
  key: { expr: string; params: unknown[]; dir: "asc" | "desc"; constant: boolean },
  cursor: BrowseCursor,
): { sql: string; params: unknown[] } {
  const op = key.dir === "asc" ? ">" : "<";
  if (key.constant) {
    const inner = "(l.published_at < ? OR (l.published_at = ? AND l.id < ?))";
    const sql = `(${BACK_ROW_RANK} > ? OR (${BACK_ROW_RANK} = ? AND ${inner}))`;
    return { sql, params: [cursor.rank, cursor.rank, cursor.publishedAt, cursor.publishedAt, cursor.id] };
  }
  const withKey = `(${key.expr} ${op} ? OR (${key.expr} = ? AND (l.published_at < ? OR (l.published_at = ? AND l.id < ?))))`;
  const sql = `(${BACK_ROW_RANK} > ? OR (${BACK_ROW_RANK} = ? AND ${withKey}))`;
  return {
    sql,
    params: [
      cursor.rank,
      cursor.rank,
      ...key.params,
      cursor.sortKey,
      ...key.params,
      cursor.sortKey,
      cursor.publishedAt,
      cursor.publishedAt,
      cursor.id,
    ],
  };
}

/**
 * شبكة الإعلانات العامة: المنشور و«يحتاج تأكيد التوفر» فقط، «غير متوفر»
 * و«مشغول» آخر النتائج في كل ترتيب، والترقيم بمفتاح v:2 (الرتبة، مفتاح
 * الترتيب، التاريخ، المعرّف) فلا تكرار ولا فقدان بين الصفحات.
 */
export async function browseListings(db: Db, query: BrowseListingsQuery): Promise<BrowseListingsResult> {
  const { filters, sort, myLocation, cursor, limit, now } = query;
  if (sort === "nearest" && myLocation === null) {
    // «الأقرب» بلا «منطقتي» معامل رديء — الواجهة تسأل أولاً ثم ترسل (§10.4).
    throw new Error("nearest_without_location");
  }
  const filter = await filterConditions(db, filters, now, null);
  const search = await searchCondition(db, filters);
  const whereParts = [filter.where, ...(search !== null ? [search.where] : [])];
  const whereParams = [...filter.params, ...(search !== null ? search.params : [])];
  const where = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";

  const countRow = await db
    .prepare(`SELECT COUNT(*)::int AS total ${FILTER_FROM}${where}`)
    .bind(...whereParams)
    .first<{ total: number }>();
  const total = countRow?.total ?? 0;

  const key = sortKeyExpr(sort, myLocation, now);
  const cursorPredicate = cursor !== null ? keysetPredicate(key, cursor) : null;
  const whereWithCursor =
    cursorPredicate !== null ? `${where}${where === "" ? "WHERE" : " AND"} ${cursorPredicate.sql}` : where;
  // ترتيب الوسائط بترتيب النص: مفتاح الترتيب في SELECT أولاً، ثم شروط
  // الفلاتر والبحث (WHERE)، ثم المؤشر، ثم مفتاح الترتيب في ORDER BY، ثم الحد.
  const select = `${LISTING_SELECT}, ${key.constant ? "0 AS sort_key" : `${key.expr} AS sort_key`} `;
  const rows = await db
    .prepare(`${select}${LISTING_FROM}${whereWithCursor} ${orderClause(key)} LIMIT ?`)
    .bind(
      ...key.params,
      ...whereParams,
      ...(cursorPredicate !== null ? cursorPredicate.params : []),
      ...key.params,
      limit + 1,
    )
    .all<ListingRow>();
  const hasMore = rows.results.length > query.limit;
  const page = rows.results.slice(0, query.limit);
  const last = page.length > 0 ? page[page.length - 1] : null;
  const nextCursor =
    hasMore && last !== null
      ? {
          rank: last.availability === "out_of_stock" || last.availability === "busy" ? 1 : 0,
          sortKey: Number(last.sort_key ?? 0),
          publishedAt: Number(last.published_at),
          id: last.id,
        }
      : null;
  const cards = page.map(toCard);
  const cardVendorIds = new Map(page.map(row => [row.id, row.vendor_id]));
  /* سوق-34: حالة الحفظ للمشاهد المسجل في الاستعلام نفسه — طلب واحد
   * لكل صفحة (لا طلب لكل بطاقة)، ولا يخرج الحقل للزائر إطلاقاً. */
  if (query.viewerIdentityId !== null && cards.length > 0) {
    /* سوق-34/سوق-50: طلب واحد للحفظ وآخر لمورد المشاهد — إعلانه يوسم own
     * («إعلانك» بلا زر حفظ في الواجهة). */
    const [savedRows, viewerVendor] = await Promise.all([
      db
        .prepare(
          `SELECT listing_id FROM mk_saved WHERE identity_id = ? AND listing_id IN (${cards
            .map(() => "?")
            .join(", ")})`,
        )
        .bind(query.viewerIdentityId, ...cards.map(card => card.id))
        .all<{ listing_id: string }>(),
      db
        .prepare("SELECT id FROM mk_vendor WHERE identity_id = ?")
        .bind(query.viewerIdentityId)
        .first<{ id: string }>(),
    ]);
    const savedSet = new Set(savedRows.results.map(row => row.listing_id));
    for (const card of cards) {
      card.saved = savedSet.has(card.id);
      if (viewerVendor !== null && cardVendorIds.get(card.id) === viewerVendor.id) {
        card.own = true;
      }
    }
  }
  return { items: cards, total, hasMore, nextCursor };
}

/** يجمع شروط الفلاتر (بلا بعد واحد) مع البحث — للاستعلامات المجمّعة
 * (الأعداد في marketFacets.ts) بترتيب نصي ووسائطه. */
export async function facetBaseConditions(
  db: Db,
  filters: BrowseFilters,
  now: number,
  /* سوق-46: null يعني كل الفلاتر (عدد الأساس لمخرج النتيجة الفارغة). */
  exclude: BrowseFilterDimension | null,
): Promise<{ where: string; params: unknown[] }> {
  // البحث ليس بعدَ أعداد ويُطبَّق دائماً في الأعداد (البحث لا يُفتح من ورقة
  // فلتر) — يُبنى فوق شروط الفلاتر المستثنى منها بعد واحد.
  const filter = await filterConditions(db, filters, now, exclude);
  const search = await searchCondition(db, filters);
  if (search === null) return filter;
  return {
    where: `${filter.where} AND ${search.where}`,
    params: [...filter.params, ...search.params],
  };
}

/** شجرة الأقسام النشطة مع عدد المنشور لكل قسم رئيسي وفرع. */
export async function browseCategories(db: Db): Promise<CategoryNodeWithCount[]> {
  const rows = await db
    .prepare(
      "SELECT c.id, c.parent_id, c.name_full, c.name_short, c.icon, c.kind, c.sort, " +
        "CASE WHEN c.parent_id IS NULL THEN " +
        "  (SELECT COUNT(*)::int FROM mk_listing l WHERE l.category_id = c.id AND l.status IN ('" +
        PUBLIC_STATUSES +
        "') AND l.published_at IS NOT NULL) " +
        "ELSE " +
        "  (SELECT COUNT(*)::int FROM mk_listing l WHERE l.subcategory_id = c.id AND l.status IN ('" +
        PUBLIC_STATUSES +
        "') AND l.published_at IS NOT NULL) " +
        "END AS listing_count " +
        "FROM mk_category c WHERE c.is_active ORDER BY c.sort, c.id",
    )
    .all<{
      id: number;
      parent_id: number | null;
      name_full: string;
      name_short: string | null;
      icon: string | null;
      kind: MarketCategoryKind | null;
      sort: number;
      listing_count: number;
    }>();
  return rows.results.map(row => ({
    id: row.id,
    parentId: row.parent_id,
    nameFull: row.name_full,
    nameShort: row.name_short,
    icon: row.icon,
    kind: row.kind,
    sort: row.sort,
    listingCount: Number(row.listing_count),
  }));
}

/** بيت الرئيسية (M-01): أول 7 أقسام بترتيب الإدارة، وأحدث 20 إعلاناً،
 * وإحصاء «السوق في بدايته» عند صفر منشور (لا رسالة فلاتر §20). */
export async function browseHome(db: Db, now: number, viewerIdentityId: string | null): Promise<HomeResult> {
  const categories = await browseCategories(db);
  const mains = categories.filter(node => node.parentId === null);
  const firstSeven = mains.slice(0, 7);
  const latest = await browseListings(db, {
    filters: EMPTY_FILTERS,
    sort: "newest",
    myLocation: null,
    cursor: null,
    limit: 20,
    now,
    viewerIdentityId,
  });
  return {
    categories: firstSeven,
    latest: latest.items,
    totalPublished: latest.total,
    emptyHome: latest.total === 0,
    latestNextCursor: latest.nextCursor,
  };
}
