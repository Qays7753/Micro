/**
 * Market v2 browse queries (سوق Micro — الموجة 1، أمر
 * docs/market/orders/wave-1.md الخطوة 3): طبقة المجال لنطاق القراءة العام
 * على جداول الموجة 0 (mk_*) — الشبكة والعدد وترقيم الصفحات بالمفتاح
 * (keyset) بلا تكرار وبلا فقدان، وشجرة الأقسام بعدد المنشور لكل قسم
 * وفرع، وبيت الرئيسية (أول 7 أقسام + أحدث 20 إعلاناً + إحصاء البداية).
 *
 * القواعد الملزمة (أمر الموجة 1): المنشور و«يحتاج تأكيد التوفر» فقط؛
 * «غير متوفر» و«مشغول» في آخر النتائج؛ المخفي والمحذوف والموقوف لا
 * يظهر أبداً؛ الترتيب «الأحدث» بتاريخ النشر وحده (التأكيد لا يرفع)؛
 * الأسعار NUMERIC(14,3) بثلاث منازل نصاً («12.500») والكميات بلا منازل
 * إن كانت صحيحة؛ البحث بتطبيع marketText في العنوان والوصف واسم القسم
 * واسم المورد والمنطقة؛ كل عدد يأتي من الخادم. مدخل نقي بلا HTTP —
 * الاستدعاء والتحقق في api/marketBrowseV2.ts.
 */

import type { Db } from "../db/db.ts";
import { normalizeArabicText } from "./marketText.ts";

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
}

/** عقد الاستعلام للشبكة (M-03/M-04/M-16). */
export interface BrowseListingsQuery {
  categoryId: number | null;
  subcategoryId: number | null;
  cityId: number | null;
  /** البحث الخام — يُطبَّع هنا (خلدا/خلدة تجد؛ khalda لا تعمل بعد — MK-06). */
  q: string | null;
  cursor: { rank: number; publishedAt: number; id: string } | null;
  limit: number;
}

/** نتيجة الشبكة مع العدد الكلي وترقيم المفتاح. */
export interface BrowseListingsResult {
  items: BrowseListingCard[];
  total: number;
  hasMore: boolean;
  nextCursor: { rank: number; publishedAt: number; id: string } | null;
}

/** قسم في شجرة الأقسام مع عدد المنشور فيه. */
export interface CategoryNodeWithCount {
  id: number;
  parentId: number | null;
  nameFull: string;
  nameShort: string | null;
  icon: string | null;
  kind: string | null;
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
}

const LISTING_SELECT =
  "SELECT l.id, l.listing_no, l.title, l.price_mode, l.price::text AS price, l.unit, l.unit_other, " +
  "l.min_qty::text AS min_qty, l.availability, l.condition, l.made_in_jordan, l.delivery_mode, " +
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

/** رتبة «غير متوفر» و«مشغول» في آخر النتائج دائماً (§10.3). */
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

/** يحسم وسم البطاقة الواحد بالأولوية (§9: التوفر ثم مستعمل ثم الأردن). */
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
    delivers: row.delivery_mode === "deliver",
  };
}

/** يهرب محارف البدل في LIKE كي يبقى البحث حرفياً بلا مفاجآت. */
function likePattern(normalized: string): string {
  const escaped = normalized.replace(/[%_\\]/g, "\\$&");
  return `%${escaped}%`;
}

/** الأقسام والمناطق وأسماء الموردين المطابقة نصياً بعد التطبيع (§10.1). */
async function matchedReferenceIds(
  db: Db,
  normalized: string,
): Promise<{ categoryIds: string; vendorIds: string; areaIds: string }> {
  if (normalized === "") return { categoryIds: "", vendorIds: "", areaIds: "" };
  const pattern = likePattern(normalized);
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
  // المنطقة بالعربية (الاسم اللاتيني فارغ حتى مراجعة البيانات — MK-06).
  const areas = await db.prepare("SELECT id, name_ar, name_latin FROM mk_area").all<{
    id: number;
    name_ar: string;
    name_latin: string | null;
  }>();
  const areaIds = areas.results
    .filter(
      row =>
        normalizeArabicText(row.name_ar).includes(normalized) ||
        (row.name_latin !== null &&
          row.name_latin.trim() !== "" &&
          normalizeArabicText(row.name_latin).includes(normalized)),
    )
    .map(row => String(row.id))
    .join(",");
  return { categoryIds, vendorIds, areaIds };
}

/**
 * شبكة الإعلانات العامة: المنشور و«يحتاج تأكيد التوفر» فقط، «غير متوفر»
 * و«مشغول» آخر النتائج، الأحدث بتاريخ النشر، والترقيم بمفتاح
 * (الرتبة، التاريخ، المعرّف) فلا تكرار ولا فقدان بين الصفحات.
 */
export async function browseListings(db: Db, query: BrowseListingsQuery): Promise<BrowseListingsResult> {
  const normalized = query.q === null ? "" : normalizeArabicText(query.q);
  const hasSearch = normalized !== "";
  const refs = hasSearch ? await matchedReferenceIds(db, normalized) : null;
  const pattern = hasSearch ? likePattern(normalized) : null;

  const params: unknown[] = [];
  const conditions: string[] = [`l.status IN ('${PUBLIC_STATUSES}')`, "l.published_at IS NOT NULL"];
  if (query.subcategoryId !== null) {
    params.push(query.subcategoryId);
    conditions.push("l.subcategory_id = ?");
  }
  if (query.categoryId !== null) {
    params.push(query.categoryId);
    conditions.push("l.category_id = ?");
  }
  if (query.cityId !== null) {
    params.push(query.cityId);
    conditions.push("l.city_id = ?");
  }
  if (hasSearch && refs !== null) {
    // حقول البحث «أو» بينها (§10.1): العنوان أو الوصف أو اسم القسم (رئيسي
    // أو فرعي) أو اسم المورد أو المنطقة — مجموعة واحدة موصولة بـOR.
    const searchClauses: string[] = [
      "l.title_norm LIKE ? ESCAPE '\\'",
      "l.description_norm LIKE ? ESCAPE '\\'",
    ];
    params.push(pattern, pattern);
    if (refs.categoryIds !== "") {
      searchClauses.push("l.category_id = ANY(?::int[])", "l.subcategory_id = ANY(?::int[])");
      params.push(refs.categoryIds.split(","), refs.categoryIds.split(","));
    }
    if (refs.vendorIds !== "") {
      searchClauses.push("l.vendor_id = ANY(?)");
      params.push(refs.vendorIds.split(","));
    }
    if (refs.areaIds !== "") {
      searchClauses.push("l.area_id = ANY(?::int[])");
      params.push(refs.areaIds.split(","));
    }
    conditions.push(`(${searchClauses.join(" OR ")})`);
  }
  if (query.cursor !== null) {
    params.push(
      query.cursor.rank,
      query.cursor.rank,
      query.cursor.publishedAt,
      query.cursor.publishedAt,
      query.cursor.id,
    );
    conditions.push(
      `(${BACK_ROW_RANK} > ? OR (${BACK_ROW_RANK} = ? AND (l.published_at < ? OR (l.published_at = ? AND l.id < ?))))`,
    );
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const countRow = await db
    .prepare(`SELECT COUNT(*)::int AS total FROM mk_listing l ${where}`)
    .bind(...params)
    .first<{ total: number }>();
  const total = countRow?.total ?? 0;

  // صفحة إضافية واحدة تكشف وجود المزيد بلا كذب.
  const rows = await db
    .prepare(
      `${LISTING_SELECT}${LISTING_FROM}${where} ORDER BY ${BACK_ROW_RANK} ASC, l.published_at DESC, l.id DESC LIMIT ?`,
    )
    .bind(...params, query.limit + 1)
    .all<ListingRow>();
  const hasMore = rows.results.length > query.limit;
  const page = rows.results.slice(0, query.limit);
  const last = page.length > 0 ? page[page.length - 1] : null;
  const nextCursor =
    hasMore && last !== null
      ? {
          rank: last.availability === "out_of_stock" || last.availability === "busy" ? 1 : 0,
          publishedAt: Number(last.published_at),
          id: last.id,
        }
      : null;
  return { items: page.map(toCard), total, hasMore, nextCursor };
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
      kind: string | null;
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
export async function browseHome(db: Db): Promise<HomeResult> {
  const categories = await browseCategories(db);
  const mains = categories.filter(node => node.parentId === null);
  const firstSeven = mains.slice(0, 7);
  const latest = await browseListings(db, {
    categoryId: null,
    subcategoryId: null,
    cityId: null,
    q: null,
    cursor: null,
    limit: 20,
  });
  return {
    categories: firstSeven,
    latest: latest.items,
    totalPublished: latest.total,
    emptyHome: latest.total === 0,
    latestNextCursor: latest.nextCursor,
  };
}
