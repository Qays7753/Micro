/**
 * Market v2 facets (سوق Micro — الموجة 2، أمر docs/market/orders/wave-2.md
 * الخطوة 2): الأعداد لكل قيمة فلتر «بعد بقية الفلاتر ولا تحتسب اختيارات
 * الورقة نفسها» (§10.2) — لكل بعد يُبنى شرط الفلاتر مستثنى منه البعد،
 * ويُجمَّع عدد كل قيمة فوقه. القيم الكانونية المغلقة (طرق الدفع الأربع
 * والتسعير الأربع والحالة والتوفر) تعاد كلها بصفرٍ لمن لا نتائج له —
 * الواجهة تُظهر الصفر معطلاً آخر القائمة (§10.2). البحث يُطبَّق في الأعداد
 * كلها (البحث لا يُفتح من ورقة فلتر). مدخل نقي بلا HTTP — الاستدعاء
 * والتحقق في api/marketFiltersV2.ts؛ بناء الشروط من marketQuery.ts.
 */

import type { Db } from "../db/db.ts";
import { MARKET_PAYMENT_METHODS } from "./marketRef.ts";
import { facetBaseConditions, type BrowseFilters, type BrowseFilterDimension } from "./marketQuery.ts";

const WINDOW_MS = {
  "24h": 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
} as const;

const PRICE_MODES = ["fixed", "tiered", "from", "contact"] as const;
const CONDITIONS = ["new", "used"] as const;
const AVAILABILITIES = ["available", "on_order", "busy"] as const;

/** عقد الأعداد: قائمة {id, count} لكل بعد، والقيم الكانونية كاملة. */
export interface BrowseFacetsResult {
  /** الموقع: عدد لكل مدينة. */
  cities: { id: number; count: number }[];
  /** الموقع: عدد لكل منطقة (مع مدينتها — تحت مدينتها في الورقة). */
  areas: { id: number; cityId: number; count: number }[];
  /** «يوصّل إلى»: عدد لكل مدينة (deliver أو serves — بحسب kind). */
  deliverCities: { id: number; count: number }[];
  paymentMethods: { id: string; count: number }[];
  priceModes: { id: string; count: number }[];
  conditions: { id: string; count: number }[];
  availabilities: { id: string; count: number }[];
  /** وقت النشر: النوافذ تراكمية (شهر ⊇ أسبوع ⊇ 24 ساعة). */
  postedWithin: { id: "24h" | "week" | "month"; count: number }[];
  /** الأقسام الرئيسية (فلتر M-04). */
  categories: { id: number; count: number }[];
  /** خصائص القسم المعني (قيمة قيمة). */
  propertyValues: { id: number; count: number }[];
  verified: number;
  madeInJordan: number;
  /** سوق-46 (أمر باقي السوق): عند نتيجة فارغة بفلاتر مطبقة — البعد الذي
   * إزالته وحده تعيد أكبر عدد؛ الخادم هو من يختار (المواصفة 1157). */
  noResultsExit: { dimension: BrowseFilterDimension; count: number } | null;
}

const FROM = "FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id ";

async function base(db: Db, filters: BrowseFilters, now: number, exclude: BrowseFilterDimension | null) {
  return facetBaseConditions(db, filters, now, exclude);
}

async function groupedIntCounts(
  db: Db,
  where: string,
  params: unknown[],
  select: string,
  groupBy: string,
  extraJoins = "",
): Promise<{ id: number; count: number }[]> {
  const rows = await db
    .prepare(`SELECT ${select} ${FROM}${extraJoins}${where ? `WHERE ${where}` : ""} ${groupBy}`)
    .bind(...params)
    .all<{ id: number | null; n: number }>();
  return rows.results
    .filter(row => row.id !== null)
    .map(row => ({ id: Number(row.id), count: Number(row.n) }));
}

/** الأعداد لكل قيمة فلتر — معاملات مطبقة نفسها (بلا اختيار البعد نفسه). */
export async function browseFacets(db: Db, filters: BrowseFilters, now: number): Promise<BrowseFacetsResult> {
  // الموقع: مدينة كاملة (كل مناطقها) وعدد كل منطقة تحتها.
  const location = await base(db, filters, now, "location");
  const cities = await groupedIntCounts(
    db,
    location.where,
    location.params,
    "l.city_id AS id, COUNT(*)::int AS n",
    "GROUP BY l.city_id",
  );
  const areasRows = await db
    .prepare(
      `SELECT l.area_id AS id, a.city_id AS city_id, COUNT(*)::int AS n ${FROM}` +
        `LEFT JOIN mk_area a ON a.id = l.area_id ${location.where ? `WHERE ${location.where}` : ""} ` +
        `GROUP BY l.area_id, a.city_id`,
    )
    .bind(...location.params)
    .all<{ id: number | null; city_id: number | null; n: number }>();
  const areas = areasRows.results
    .filter(row => row.id !== null && row.city_id !== null)
    .map(row => ({ id: Number(row.id), cityId: Number(row.city_id), count: Number(row.n) }));
  // «يوصّل إلى»: مدن التوصيل/الخدمة — join على المدن بتقاطع المصفوفتين.
  const deliver = await base(db, filters, now, "deliver");
  const deliverCities = await groupedIntCounts(
    db,
    deliver.where,
    deliver.params,
    "c.id AS id, COUNT(*)::int AS n",
    "GROUP BY c.id",
    "JOIN mk_city c ON (l.deliver_city_ids && ARRAY[c.id]::int[] OR l.serves_city_ids && ARRAY[c.id]::int[]) ",
  );
  // طرق الدفع: القيم الكانونية الأربع كاملة (الصفر صفر — §10.2).
  const payment = await base(db, filters, now, "payment");
  const paymentRows = await db
    .prepare(
      `SELECT m AS id, COUNT(*)::int AS n ${FROM}CROSS JOIN LATERAL unnest(l.payment_methods) AS m ${payment.where ? `WHERE ${payment.where}` : ""} GROUP BY m`,
    )
    .bind(...payment.params)
    .all<{ id: string; n: number }>();
  const paymentMap = new Map(paymentRows.results.map(row => [row.id, Number(row.n)]));
  const paymentMethods = MARKET_PAYMENT_METHODS.map(method => ({
    id: method.id,
    count: paymentMap.get(method.id) ?? 0,
  }));
  // التسعير: القيم الكانونية الأربع كاملة.
  const price = await base(db, filters, now, "price");
  const priceRows = await db
    .prepare(
      `SELECT l.price_mode AS id, COUNT(*)::int AS n ${FROM}${price.where ? `WHERE ${price.where}` : ""} GROUP BY l.price_mode`,
    )
    .bind(...price.params)
    .all<{ id: string; n: number }>();
  const priceMap = new Map(priceRows.results.map(row => [row.id, Number(row.n)]));
  const priceModes = PRICE_MODES.map(mode => ({ id: mode, count: priceMap.get(mode) ?? 0 }));
  // الحالة: جديد/مستعمل (أقسام المنتجات — الخدمات بلا قيمة فتسقط طبيعياً).
  const condition = await base(db, filters, now, "condition");
  const conditionRows = await db
    .prepare(
      `SELECT l.condition AS id, COUNT(*)::int AS n ${FROM}${condition.where ? `WHERE ${condition.where}` : ""} GROUP BY l.condition`,
    )
    .bind(...condition.params)
    .all<{ id: string; n: number }>();
  const conditionMap = new Map(conditionRows.results.map(row => [row.id, Number(row.n)]));
  const conditions = CONDITIONS.map(value => ({ id: value, count: conditionMap.get(value) ?? 0 }));
  // التوفر: ثلاث قيم كاملة.
  const availability = await base(db, filters, now, "availability");
  const availabilityRows = await db
    .prepare(
      `SELECT l.availability AS id, COUNT(*)::int AS n ${FROM}${availability.where ? `WHERE ${availability.where}` : ""} GROUP BY l.availability`,
    )
    .bind(...availability.params)
    .all<{ id: string; n: number }>();
  const availabilityMap = new Map(availabilityRows.results.map(row => [row.id, Number(row.n)]));
  const availabilities = AVAILABILITIES.map(value => ({ id: value, count: availabilityMap.get(value) ?? 0 }));
  // وقت النشر: ثلاث نوافذ تراكمية بعد بقية الفلاتر.
  const posted = await base(db, filters, now, "postedWithin");
  const postedRow = await db
    .prepare(
      `SELECT COUNT(*) FILTER (WHERE l.published_at >= ?)::int AS h24, ` +
        `COUNT(*) FILTER (WHERE l.published_at >= ?)::int AS week, ` +
        `COUNT(*) FILTER (WHERE l.published_at >= ?)::int AS month ` +
        `${FROM}${posted.where ? `WHERE ${posted.where}` : ""}`,
    )
    .bind(now - WINDOW_MS["24h"], now - WINDOW_MS.week, now - WINDOW_MS.month, ...posted.params)
    .first<{ h24: number; week: number; month: number }>();
  const postedWithin = [
    { id: "24h" as const, count: Number(postedRow?.h24 ?? 0) },
    { id: "week" as const, count: Number(postedRow?.week ?? 0) },
    { id: "month" as const, count: Number(postedRow?.month ?? 0) },
  ];
  // الأقسام الرئيسية (فلتر M-04) — بلا فلتر الأقسام.
  const category = await base(db, filters, now, "category");
  const categories = await groupedIntCounts(
    db,
    category.where,
    category.params,
    "l.category_id AS id, COUNT(*)::int AS n",
    "GROUP BY l.category_id",
  );
  // خصائص القسم: قيمة قيمة (على القسم المعني إن حُدّد).
  const properties = await base(db, filters, now, "properties");
  const propertyRows = await db
    .prepare(
      `SELECT lpv.property_value_id AS id, COUNT(DISTINCT l.id)::int AS n ${FROM}` +
        `JOIN mk_listing_property_value lpv ON lpv.listing_id = l.id ` +
        `${properties.where ? `WHERE ${properties.where}` : ""} GROUP BY lpv.property_value_id`,
    )
    .bind(...properties.params)
    .all<{ id: number; n: number }>();
  const propertyValues = propertyRows.results.map(row => ({ id: Number(row.id), count: Number(row.n) }));
  // المفتاحان: موثّق فقط، وصنع في الأردن.
  const verified = await base(db, filters, now, "verified");
  const verifiedRow = await db
    .prepare(
      `SELECT COUNT(*)::int AS n ${FROM}${verified.where ? `WHERE ${verified.where} AND v.verified_status = 'verified'` : "WHERE v.verified_status = 'verified'"}`,
    )
    .bind(...verified.params)
    .first<{ n: number }>();
  const jordan = await base(db, filters, now, "jordan");
  const jordanRow = await db
    .prepare(
      `SELECT COUNT(*)::int AS n ${FROM}${jordan.where ? `WHERE ${jordan.where} AND l.made_in_jordan = true` : "WHERE l.made_in_jordan = true"}`,
    )
    .bind(...jordan.params)
    .first<{ n: number }>();
  /* سوق-46 (أمر باقي السوق): الخادم يختار الفلتر الذي تعيد إزالته وحده
   * أكبر عدد — يُحسب فقط عند نتيجة فارغة بفلاتر مطبقة (طلب العد الأساسي
   * واحد ثم عدد لكل بعد مطبق بلا البعد نفسه). */
  const appliedDimensions: BrowseFilterDimension[] = [];
  if ((filters.categoryIds ?? []).length > 0) appliedDimensions.push("category");
  if (filters.subcategoryId !== null) appliedDimensions.push("subcategory");
  if ((filters.cityIds ?? []).length > 0 || (filters.areaIds ?? []).length > 0)
    appliedDimensions.push("location");
  if ((filters.deliverCityIds ?? []).length > 0) appliedDimensions.push("deliver");
  if ((filters.paymentMethods ?? []).length > 0) appliedDimensions.push("payment");
  if ((filters.priceModes ?? []).length > 0) appliedDimensions.push("price");
  if ((filters.conditions ?? []).length > 0) appliedDimensions.push("condition");
  if ((filters.availabilities ?? []).length > 0) appliedDimensions.push("availability");
  if (filters.postedWithin !== null) appliedDimensions.push("postedWithin");
  if ((filters.propertyValueIds ?? []).length > 0) appliedDimensions.push("properties");
  if (filters.verifiedOnly) appliedDimensions.push("verified");
  if (filters.madeInJordan) appliedDimensions.push("jordan");
  let noResultsExit: { dimension: BrowseFilterDimension; count: number } | null = null;
  if (appliedDimensions.length > 0) {
    const all = await base(db, filters, now, null);
    const baseRow = await db
      .prepare(`SELECT COUNT(*)::int AS n ${FROM}${all.where ? `WHERE ${all.where}` : ""}`)
      .bind(...all.params)
      .first<{ n: number }>();
    if (Number(baseRow?.n ?? 0) === 0) {
      for (const dimension of appliedDimensions) {
        const without = await base(db, filters, now, dimension);
        const row = await db
          .prepare(`SELECT COUNT(*)::int AS n ${FROM}${without.where ? `WHERE ${without.where}` : ""}`)
          .bind(...without.params)
          .first<{ n: number }>();
        const count = Number(row?.n ?? 0);
        if (count > 0 && (noResultsExit === null || count > noResultsExit.count)) {
          noResultsExit = { dimension, count };
        }
      }
    }
  }
  return {
    cities,
    areas,
    deliverCities,
    paymentMethods,
    priceModes,
    conditions,
    availabilities,
    postedWithin,
    categories,
    propertyValues,
    verified: Number(verifiedRow?.n ?? 0),
    madeInJordan: Number(jordanRow?.n ?? 0),
    noResultsExit,
  };
}
