/**
 * Market v2 reference endpoints (سوق Micro — الموجة 0، أمر
 * docs/market/orders/wave-0.md الخطوة 4): ثلاث نقاط عامة بلا دخول —
 * GET /api/market/ref/cities وGET /api/market/ref/categories و
 * GET /api/market/ref/meta — بحد طلبات الضيف نفسه الذي يحمي بقية السوق،
 * وبكاش قصير (5 دقائق) لأن المراجع لا تتغير إلا بقرار الإدارة.
 * الجداول مصدرها ترحيلا الموجة 0 (0029 + بذرة 0030)؛ لا تُلمس أي نقطة
 * قائمة، وهذه نقاط مضافة فقط (القاعدة الحاكمة).
 */

import { nowMs } from "../clock.ts";
import { enforceGuestReadLimit } from "../ratelimit.ts";
import { MARKET_PAYMENT_METHODS, MARKET_UNITS, MARKET_VENDOR_TYPES } from "../domain/marketRef.ts";
import { jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";

const REF_CACHE_HEADERS: Record<string, string> = { "Cache-Control": "public, max-age=300" };

function db(ctx: RouteContext) {
  return ctx.env.DB;
}

interface CityRow {
  id: number;
  name_ar: string;
  name_latin: string | null;
  sort: number;
}

interface AreaRow {
  id: number;
  city_id: number;
  name_ar: string;
  name_latin: string | null;
  sort: number;
}

/** GET /api/market/ref/cities — المدن الربع عشرة ومناطقها، للورقة M-08 والبحث. */
export async function refCities(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const cities = await db(ctx)
    .prepare("SELECT id, name_ar, name_latin, sort FROM mk_city ORDER BY sort, id")
    .all<CityRow>();
  const areas = await db(ctx)
    .prepare("SELECT id, city_id, name_ar, name_latin, sort FROM mk_area ORDER BY city_id, sort, id")
    .all<AreaRow>();
  const areasByCity = new Map<number, { id: number; nameAr: string; nameLatin: string | null }[]>();
  for (const area of areas.results) {
    const bucket = areasByCity.get(area.city_id) ?? [];
    bucket.push({ id: area.id, nameAr: area.name_ar, nameLatin: area.name_latin });
    areasByCity.set(area.city_id, bucket);
  }
  return jsonResponse(
    {
      cities: cities.results.map(city => ({
        id: city.id,
        nameAr: city.name_ar,
        nameLatin: city.name_latin,
        areas: areasByCity.get(city.id) ?? [],
      })),
    },
    200,
    REF_CACHE_HEADERS,
  );
}

interface CategoryRow {
  id: number;
  parent_id: number | null;
  name_full: string;
  name_short: string | null;
  icon: string | null;
  kind: string | null;
  sort: number;
}

interface PropertyRow {
  id: number;
  category_id: number;
  name: string;
  sort: number;
}

interface PropertyValueRow {
  id: number;
  property_id: number;
  value: string;
  sort: number;
}

/** GET /api/market/ref/categories — شجرة الأقسام النشطة وخصائص الأقسام (§6.3). */
export async function refCategories(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const categories = await db(ctx)
    .prepare(
      "SELECT id, parent_id, name_full, name_short, icon, kind, sort FROM mk_category " +
        "WHERE is_active ORDER BY sort, id",
    )
    .all<CategoryRow>();
  const properties = await db(ctx)
    .prepare("SELECT id, category_id, name, sort FROM mk_property ORDER BY sort, id")
    .all<PropertyRow>();
  const propertyValues = await db(ctx)
    .prepare("SELECT id, property_id, value, sort FROM mk_property_value ORDER BY sort, id")
    .all<PropertyValueRow>();
  const subsByParent = new Map<number, typeof categories.results>();
  const mains: typeof categories.results = [];
  for (const category of categories.results) {
    if (category.parent_id === null) {
      mains.push(category);
    } else {
      const bucket = subsByParent.get(category.parent_id) ?? [];
      bucket.push(category);
      subsByParent.set(category.parent_id, bucket);
    }
  }
  const valuesByProperty = new Map<number, { id: number; value: string }[]>();
  for (const valueRow of propertyValues.results) {
    const bucket = valuesByProperty.get(valueRow.property_id) ?? [];
    bucket.push({ id: valueRow.id, value: valueRow.value });
    valuesByProperty.set(valueRow.property_id, bucket);
  }
  const propertiesByCategory = new Map<
    number,
    { id: number; name: string; values: { id: number; value: string }[] }[]
  >();
  for (const property of properties.results) {
    const bucket = propertiesByCategory.get(property.category_id) ?? [];
    bucket.push({
      id: property.id,
      name: property.name,
      values: valuesByProperty.get(property.id) ?? [],
    });
    propertiesByCategory.set(property.category_id, bucket);
  }
  return jsonResponse(
    {
      categories: mains.map(main => ({
        id: main.id,
        nameFull: main.name_full,
        nameShort: main.name_short,
        icon: main.icon,
        kind: main.kind,
        subs: (subsByParent.get(main.id) ?? []).map(sub => ({
          id: sub.id,
          nameFull: sub.name_full,
        })),
        properties: propertiesByCategory.get(main.id) ?? [],
      })),
    },
    200,
    REF_CACHE_HEADERS,
  );
}

/** GET /api/market/ref/meta — الوحدات وطرق الدفع وأنواع المورد (مراجع الكود). */
export async function refMeta(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  return jsonResponse(
    {
      units: MARKET_UNITS,
      paymentMethods: MARKET_PAYMENT_METHODS,
      vendorTypes: MARKET_VENDOR_TYPES,
    },
    200,
    REF_CACHE_HEADERS,
  );
}
