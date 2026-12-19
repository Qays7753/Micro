#!/usr/bin/env node
/**
 * مولّد بذرة مراجع السوق (الموجة 0 — أمر docs/market/orders/wave-0.md الخطوة 3).
 *
 * يقرأ ملفي JSON في apps/prototype-web/worker/domain/market-data/ (منقولان من
 * docs/market/data/): المدن الربع عشرة ومناطقها السبعمئة وسبع (شاملة «أخرى»
 * لكل مدينة) بأسمائها اللاتينية (areasLatin — الموجة 8/MK-06)، وشجرة
 * الأقسام العشرين بفروعها مع الاسم المختصر والأيقونة
 * والنوع (مواصفة 3.7)، وخصائص الأقسام الأربعة (الكونسبت §6.3) — ويولّد
 * ترحيل البذرة 0030_market_v2_foundation.sql المقابل: كل صف بمعرّف ثابت
 * مستمد من ترتيب الملف، وكل INSERT بـON CONFLICT DO NOTHING فالتطبيق
 * متكرر الآمن (idempotent) على أي قاعدة.
 *
 * مفاتيح mk_settings كلها من جدول 3.2 في مواصفة الشاشات (قيم «اقتراح» قابلة
 * للتغيير من الإدارة بلا أثر على التصميم) — تُكتب هنا مرة واحدة، ولا يثبت
 * أي منها رقماً في الكود بعدها.
 *
 * الاستعمال: node scripts/market-gen-seed.mjs
 * الخروج: 0 ويطبع الجرد؛ 1 عند أي خلل في بنية الملفات (fail-closed).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(REPO_ROOT, "apps/prototype-web/worker/domain/market-data");
const OUT_FILE = path.join(
  REPO_ROOT,
  "apps/prototype-web/worker/db/migrations-pg/0030_market_v2_seed.sql",
);

/** مفاتيح mk_settings من جدول 3.2 (مواصفة الشاشات) — القيم مقترحات قابلة للتغيير. */
export const MARKET_SETTINGS = {
  "market.freshness.reminder_day": 25,
  "market.freshness.needs_confirm_day": 30,
  "market.freshness.last_warning_day": 55,
  "market.freshness.hide_day": 60,
  "market.listing.active_limit": 50,
  "market.contact.daily_vendor_limit": 50,
  "market.reachability.min_seconds": 30,
  "market.reachability.per_listing_per_day": 1,
  "market.report.auto_phone_dead_accounts": 3,
  "market.saved.price_change_days": 7,
  "market.search.recent_max": 8,
  "market.recently_seen.max": 10,
  "market.similar.max": 10,
  "market.grid.batch_size": 20,
  "market.filter.count_debounce_ms": 300,
  "market.filter.preview_values": 6,
  "market.location.top_areas": 8,
  "market.stats.windows_days": [7, 30],
  "market.trust.accepted_listings": 3,
  "market.trust.no_proven_report_days": 90,
};

/** تهريب نص SQL: مضاعفة علامة الاقتباس المفردة فقط (لا فواصل منقوطة في البيانات). */
function sqlText(value) {
  return `'` + String(value).replace(/'/g, "''") + `'`;
}

function jsonText(value) {
  return sqlText(JSON.stringify(value));
}

function insert(table, columns, values) {
  return `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${values.join(", ")}) ON CONFLICT DO NOTHING;`;
}

export function generateSeed(locations, categories) {
  const lines = [];
  let cityCount = 0;
  let areaCount = 0;
  let mainCount = 0;
  let subCount = 0;
  let propertyCount = 0;
  let valueCount = 0;

  let areaId = 0;
  locations.cities.forEach((city, index) => {
    const cityId = index + 1;
    lines.push(
      insert("mk_city", ["id", "name_ar", "name_latin", "sort"], [
        String(cityId),
        sqlText(city.nameAr),
        sqlText(city.nameLatin),
        String(cityId),
      ]),
    );
    cityCount += 1;
    city.areas.forEach((areaName, sort) => {
      areaId += 1;
      /* الموجة 8 (الخطوة 0 — MK-06): الاسم اللاتيني للمنطقة من areasLatin
       * يُكتب في name_latin للبحث اللاتيني (§7.2)؛ العرض بالعربية وحدها. */
      const areaLatin = city.areasLatin[areaName] ?? null;
      lines.push(
        insert("mk_area", ["id", "city_id", "name_ar", "name_latin", "sort"], [
          String(areaId),
          String(cityId),
          sqlText(areaName),
          areaLatin === null ? "NULL" : sqlText(areaLatin),
          String(sort + 1),
        ]),
      );
      areaCount += 1;
    });
  });

  let categoryId = 0;
  const categoryIdByName = new Map();
  categories.categories.forEach((category, index) => {
    categoryId += 1;
    categoryIdByName.set(category.nameFull, categoryId);
    lines.push(
      insert(
        "mk_category",
        ["id", "parent_id", "name_full", "name_short", "icon", "kind", "sort", "is_active"],
        [
          String(categoryId),
          "NULL",
          sqlText(category.nameFull),
          sqlText(category.nameShort),
          sqlText(category.icon),
          sqlText(category.kind),
          String(index + 1),
          "TRUE",
        ],
      ),
    );
    mainCount += 1;
    category.subs.forEach((subName, subIndex) => {
      categoryId += 1;
      lines.push(
        insert(
          "mk_category",
          ["id", "parent_id", "name_full", "name_short", "icon", "kind", "sort", "is_active"],
          [
            String(categoryId),
            String(categoryIdByName.get(category.nameFull)),
            sqlText(subName),
            "NULL",
            "NULL",
            "NULL",
            String(subIndex + 1),
            "TRUE",
          ],
        ),
      );
      subCount += 1;
    });
  });

  let propertyValueId = 0;
  categories.properties.forEach((property, propertyIndex) => {
    const propertyId = propertyIndex + 1;
    const categoryId = categoryIdByName.get(property.categoryName);
    if (categoryId === undefined) {
      throw new Error(`property category not found: ${property.categoryName}`);
    }
    lines.push(
      insert("mk_property", ["id", "category_id", "name", "sort"], [
        String(propertyId),
        String(categoryId),
        sqlText(property.name),
        String(propertyId),
      ]),
    );
    propertyCount += 1;
    property.values.forEach((value, valueIndex) => {
      propertyValueId += 1;
      lines.push(
        insert("mk_property_value", ["id", "property_id", "value", "sort"], [
          String(propertyValueId),
          String(propertyId),
          sqlText(value),
          String(valueIndex + 1),
        ]),
      );
      valueCount += 1;
    });
  });

  for (const [key, value] of Object.entries(MARKET_SETTINGS)) {
    lines.push(insert("mk_settings", ["key", "value"], [sqlText(key), jsonText(value)]));
  }

  const header = [
    "-- 0030 — Market v2 reference seed (سوق Micro — الموجة 0، أمر",
    "-- docs/market/orders/wave-0.md الخطوة 3).",
    "--",
    "-- GENERATED by scripts/market-gen-seed.mjs — لا يُحرَّر يدوياً؛ حدّث ملفي JSON",
    "-- في apps/prototype-web/worker/domain/market-data/ ثم أعد توليده.",
    "-- المحتوى: 14 مدينة و707 مناطق (شاملة «أخرى» لكل مدينة) بأسمائها",
    "-- اللاتينية (areasLatin — الموجة 8/MK-06) من",
    "-- locations-index-opensooq.md، وشجرة الأقسام العشرين بفروعها مع الأسماء",
    "-- المختصرة والأيقونات (مواصفة 3.7)، وخصائص الأقسام الأربعة (الكونسبت §6.3)،",
    "-- وكل مفاتيح mk_settings من جدول 3.2 في مواصفة الشاشات.",
    "-- كل INSERT بـON CONFLICT DO NOTHING — التطبيق متكرر الآمن (idempotent).",
    "",
  ];

  return {
    sql: header.join("\n") + lines.join("\n") + "\n",
    counts: {
      cities: cityCount,
      areas: areaCount,
      mainCategories: mainCount,
      subCategories: subCount,
      properties: propertyCount,
      propertyValues: valueCount,
      settings: Object.keys(MARKET_SETTINGS).length,
    },
  };
}

function main() {
  const locations = JSON.parse(readFileSync(path.join(DATA_DIR, "locations.json"), "utf8"));
  const categories = JSON.parse(readFileSync(path.join(DATA_DIR, "categories.json"), "utf8"));
  if (!Array.isArray(locations.cities) || locations.cities.length !== 14) {
    console.error("locations.json: expected 14 cities");
    process.exitCode = 1;
    return;
  }
  /* الموجة 8 (الخطوة 0): كل منطقة تحتاج اسمها اللاتيني في areasLatin —
   * القائمة الكاملة شرط بيانات (MK-06 منفّذ)، والانقطاع خلل يوقف التوليد. */
  for (const city of locations.cities) {
    const latin = city.areasLatin;
    if (typeof latin !== "object" || latin === null || Array.isArray(latin)) {
      console.error(`locations.json: city '${city.nameAr}' missing areasLatin`);
      process.exitCode = 1;
      return;
    }
    for (const areaName of city.areas) {
      if (typeof latin[areaName] !== "string" || latin[areaName].trim() === "") {
        console.error(`locations.json: area '${areaName}' of '${city.nameAr}' has no latin name`);
        process.exitCode = 1;
        return;
      }
    }
  }
  if (!Array.isArray(categories.categories) || categories.categories.length !== 20) {
    console.error("categories.json: expected 20 main categories");
    process.exitCode = 1;
    return;
  }
  const { sql, counts } = generateSeed(locations, categories);
  writeFileSync(OUT_FILE, sql, "utf8");
  console.log(`0030_market_v2_seed.sql: ${JSON.stringify(counts)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
