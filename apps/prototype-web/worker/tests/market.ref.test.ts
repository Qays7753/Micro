/**
 * Market v2 wave-0 acceptance (سوق Micro — أمر docs/market/orders/wave-0.md
 * الخطوة 5): قبول أساس البيانات والمراجع كاملاً —
 * - التطبيع العربي (marketText.ts): أ إ آ ا واحدة، ة/ه، ى/ي، بلا تشكيل،
 *   أرقام عربية-لاتينية، توحيد المسافات — 10 حالات على الأقل، مع الخمول
 *   (idempotency).
 * - بذرة 0030 تُطبَّق مرتين متتاليتين فتثبت أنها متكررة الآمن
 *   (ON CONFLICT DO NOTHING) — 14 مدينة و707 منطقة (شاملة «أخرى» لكل
 *   مدينة بأعداد الملف — بعد دمج MK-08)، 20 قسماً رئيسياً بـ96 فرعاً
 *   (كل قسم ≤ 8 فروع)، وخصائص الأقسام الأربعة كما في الكونسبت §6.3.
 * - كل مفاتيح mk_settings من جدول 3.2 في مواصفة الشاشات موجودة بقيمها.
 * - الموجة 8 (الخطوة 0 — MK-06 منفّذ): التطبيع اللاتيني بلا مسافات ولا
 *   شرطات ومطابقة اسم المنطقة عبره، والبذرة تحمل الاسم اللاتيني لكل
 *   منطقة (name_latin بلا NULL — والعرض بالعربية وحدها).
 * - النقاط الثلاث /api/market/ref/* : 200 للزائر بلا دخول (مع حد الضيف
 *   نفسه وكاش قصير)، و405 لـPOST.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { apiGet, apiPost, rawDb, startWorker, type WorkerInstance } from "./harness.ts";
import { areaNameMatches, normalizeArabicText, normalizeLatinText } from "../domain/marketText.ts";

const migrationsDir = path.join(import.meta.dirname, "..", "db", "migrations-pg");

let worker: WorkerInstance;

/** The seed statements, split exactly like the harness migration applier. */
function seedStatements(): string[] {
  const sql = readFileSync(path.join(migrationsDir, "0030_market_v2_seed.sql"), "utf8");
  return sql
    .split("\n")
    .filter(line => !line.trimStart().startsWith("--"))
    .join("\n")
    .split(";")
    .map(statement => statement.trim())
    .filter(statement => statement.length > 0);
}

beforeAll(async () => {
  worker = await startWorker();
  // Applied TWICE on purpose: idempotency is part of the acceptance.
  for (let round = 0; round < 2; round += 1) {
    const db = await rawDb(worker);
    for (const statement of seedStatements()) {
      await db.prepare(statement).run();
    }
  }
  /* سوق-73 (أمر phase4-final): إعادة تطبيق البذرة بعد الترحيلات تُعيد
   * إدراج المفاتيح الأربعة غير المقروءة (ON CONFLICT DO NOTHING لا يمنع
   * صفاً محذوفاً) — إعادة ترحيل الحذف 0053 بعدها ترجع الحالة الكنونية
   * (والحذف متكرر الآمن بطبيعته). */
  const dedupeSql = readFileSync(path.join(migrationsDir, "0053_market_settings_dedupe.sql"), "utf8");
  const db = await rawDb(worker);
  for (const statement of dedupeSql
    .split("\n")
    .filter(line => !line.trimStart().startsWith("--"))
    .join("\n")
    .split(";")
    .map(statement => statement.trim())
    .filter(statement => statement.length > 0)) {
    await db.prepare(statement).run();
  }
});

afterAll(async () => {
  await worker.close();
});

describe("marketText — Arabic normalization (wave-0 step 4)", () => {
  const cases: ReadonlyArray<[string, string]> = [
    ["أحمد", "احمد"],
    ["إبراهيم", "ابراهيم"],
    ["آدم", "ادم"],
    ["حمزة", "حمزه"],
    ["على", "علي"],
    ["مُصَنِّع", "مصنع"],
    ["الـكرتون", "الكرتون"],
    ["١٢.٥٠٠", "12.500"],
    ["۲۰۲۶", "2026"],
    ["  كرتونة   شحن\t", "كرتونه شحن"],
    ["Khalda", "khalda"],
    ["شاهين عبدالله", "شاهين عبدالله"],
  ];

  it("normalizes each documented case exactly", () => {
    for (const [input, expected] of cases) {
      expect(normalizeArabicText(input)).toBe(expected);
    }
    expect(cases.length).toBeGreaterThanOrEqual(10);
  });

  it("makes hamza/ta-marbuta/alef-maqsura forms search-equal", () => {
    expect(normalizeArabicText("أحمد")).toBe(normalizeArabicText("احمد"));
    expect(normalizeArabicText("حمزة")).toBe(normalizeArabicText("حمزه"));
    expect(normalizeArabicText("على")).toBe(normalizeArabicText("علي"));
  });

  it("is idempotent and empty-safe", () => {
    const once = normalizeArabicText("مُصَنِّع الـكرتون ١٢.٥");
    expect(normalizeArabicText(once)).toBe(once);
    expect(normalizeArabicText("")).toBe("");
  });

  it("keeps digits, dots and latin letters working together", () => {
    expect(normalizeArabicText("Snickers ٤٠ x ٢")).toBe("snickers 40 x 2");
  });
});

describe("marketText — Latin matching normalization (wave-8 step 0, MK-06 executed)", () => {
  it("lowercases and strips spaces and hyphens for the Latin path (§7.2)", () => {
    expect(normalizeLatinText("Khalda")).toBe("khalda");
    expect(normalizeLatinText("Abdallah Ghosheh Street")).toBe("abdallahghoshehstreet");
    expect(normalizeLatinText("Al-Dabousiyeh")).toBe("aldabousiyeh");
    expect(normalizeLatinText("  Khal- da ")).toBe("khalda");
    expect(normalizeLatinText("عبدون")).toBe("عبدون"); /* العربية كما هي بلا مسافات */
  });

  it("is idempotent and does not touch the Arabic normalization (wave-2 source intact)", () => {
    const once = normalizeLatinText("Abdallah Ghosheh Street");
    expect(normalizeLatinText(once)).toBe(once);
    expect(normalizeLatinText("")).toBe("");
    /* تطبيع العربية نفسه لم يتغير — المصدر كما في الموجة 2. */
    expect(normalizeArabicText("  كرتونة   شحن\t")).toBe("كرتونه شحن");
  });

  it("areaNameMatches: «khalda» finds «خلدا» and «abdoun» finds «عبدون» (§7.2)", () => {
    expect(areaNameMatches("khalda", "خلدا", "Khalda")).toBe(true);
    expect(areaNameMatches("abdoun", "عبدون", "Abdoun")).toBe(true);
    expect(areaNameMatches("عبدون", "عبدون", "Abdoun")).toBe(true); /* العربية كما هي */
    expect(areaNameMatches("dabousiyeh", "الدبوسية", "Al-Dabousiyeh")).toBe(true);
    /* بلا مسافات ولا شرطات على الطرفين: الاستعلام الملتحم يجد الاسم المفصول. */
    expect(areaNameMatches("abdallahghosheh", "شارع عبدالله غوشة", "Abdallah Ghosheh Street")).toBe(true);
    expect(areaNameMatches("عمان", "خلدا", "Khalda")).toBe(false); /* العربية لا تطابق اللاتيني */
    expect(areaNameMatches("khalda", "خلدا", null)).toBe(false); /* بلا اسم لاتيني */
    expect(areaNameMatches("", "خلدا", null)).toBe(true); /* الاستعلام الفارغ يطابق الكل */
    /* العربية المعرضة لا تتغير — المطابقة وحدها تستعمل اللاتيني. */
    expect(areaNameMatches("خلده", "خلدة", "Khalda")).toBe(true); /* ة→ه كالمصدر */
  });
});

interface CityApiShape {
  id: number;
  nameAr: string;
  nameLatin: string | null;
  areas: { id: number; nameAr: string; nameLatin: string | null }[];
}

describe("GET /api/market/ref/cities — 14 cities, 707 areas (wave-0 step 5; wave-8 step 0)", () => {
  it("returns 200 for a visitor with a short cache header", async () => {
    const response = await apiGet(worker, null, "/api/market/ref/cities");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("max-age");
    const body = (await response.json()) as { cities: CityApiShape[] };
    expect(body.cities).toHaveLength(14);
    const totalAreas = body.cities.reduce((sum, city) => sum + city.areas.length, 0);
    expect(totalAreas).toBe(707);
  });

  it("matches the source file per-city counts, each ending with «أخرى»", async () => {
    const response = await apiGet(worker, null, "/api/market/ref/cities");
    const body = (await response.json()) as { cities: CityApiShape[] };
    // The declared counts of docs/market/data/locations-index-opensooq.md.
    const expected: ReadonlyArray<[string, number]> = [
      ["عمان", 222],
      ["إربد", 167],
      ["الزرقاء", 73],
      ["السلط", 37],
      ["مادبا", 21],
      ["العقبة", 32],
      ["المفرق", 64],
      ["جرش", 23],
      ["الكرك", 19],
      ["عجلون", 11],
      ["معان", 16],
      ["الرمثا", 8],
      ["الطفيلة", 9],
      ["الغور", 5],
    ];
    expect(body.cities.map(city => city.nameAr)).toEqual(expected.map(([name]) => name));
    for (const [name, count] of expected) {
      const city = body.cities.find(entry => entry.nameAr === name);
      expect(city?.areas.length).toBe(count);
      // «أخرى» is the last area of every city (the file already carries it).
      expect(city?.areas.at(-1)?.nameAr).toBe("أخرى");
    }
  });

  it("carries the latin city name for search (concept §7.2)", async () => {
    const response = await apiGet(worker, null, "/api/market/ref/cities");
    const body = (await response.json()) as { cities: CityApiShape[] };
    expect(body.cities[0]?.nameAr).toBe("عمان");
    expect(body.cities[0]?.nameLatin).toBe("Amman");
  });

  it("wave-8 step 0 (MK-06 executed): every seeded area carries its latin name, and the display stays Arabic", async () => {
    /* البذرة الحقيقية: الاسم اللاتيني لكل المناطق الـ707 بلا NULL — والاسم
     * العربي للعرض كما هو؛ أمثلة أمر الموجة 8 حرفياً: «khalda» تجد «خلدا»
     * و«abdoun» تجد «عبدون» عبر name_latin لا غير. */
    const db = await rawDb(worker);
    const nulls = await db
      .prepare("SELECT count(*)::int AS n FROM mk_area WHERE name_latin IS NULL OR trim(name_latin) = ''")
      .all<{ n: number }>();
    expect(nulls.results[0]?.n).toBe(0);
    const amman = await db
      .prepare("SELECT name_latin FROM mk_area WHERE name_ar = 'خلدا' AND city_id = 1")
      .all<{ name_latin: string }>();
    expect(amman.results[0]?.name_latin).toBe("Khalda");
    const abdoun = await db
      .prepare("SELECT name_latin FROM mk_area WHERE name_ar = 'عبدون' AND city_id = 1")
      .all<{ name_latin: string }>();
    expect(abdoun.results[0]?.name_latin).toBe("Abdoun");
    const merged = await db
      .prepare("SELECT count(*)::int AS n FROM mk_area WHERE name_ar IN ('الدمينا', 'الدمينه')")
      .all<{ n: number }>();
    expect(merged.results[0]?.n).toBe(0); /* دمج MK-08: الصيغتان ذهبتا */
    const response = await apiGet(worker, null, "/api/market/ref/cities");
    const body = (await response.json()) as { cities: CityApiShape[] };
    const ammanApi = body.cities.find(city => city.nameAr === "عمان");
    const khalda = ammanApi?.areas.find(area => area.nameAr === "خلدا");
    expect(khalda?.nameLatin).toBe("Khalda");
    /* العرض بالعربية وحدها: الاسم العربي كما هو واللاتيني للمطابقة لا للعرض. */
    expect(khalda?.nameAr).toBe("خلدا");
    expect(areaNameMatches("khalda", khalda?.nameAr ?? "", khalda?.nameLatin ?? null)).toBe(true);
    expect(areaNameMatches("abdoun", "عبدون", "Abdoun")).toBe(true);
  });

  it("rejects POST with 405 (registered as GET only)", async () => {
    const response = await apiPost(worker, null, "/api/market/ref/cities", {});
    expect(response.status).toBe(405);
  });
});

interface CategoryApiShape {
  id: number;
  nameFull: string;
  nameShort: string | null;
  icon: string | null;
  kind: string | null;
  subs: { id: number; nameFull: string }[];
  properties: { id: number; name: string; values: { id: number; value: string }[] }[];
}

describe("GET /api/market/ref/categories — 20 mains, ≤8 subs, 4 properties (wave-0 step 5)", () => {
  it("returns 200 for a visitor with the twenty mains in order", async () => {
    const response = await apiGet(worker, null, "/api/market/ref/categories");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("max-age");
    const body = (await response.json()) as { categories: CategoryApiShape[] };
    expect(body.categories).toHaveLength(20);
    expect(body.categories[0]?.nameFull).toBe("التغليف والتعبئة");
    expect(body.categories.at(-1)?.nameFull).toBe("أخرى");
    expect(body.categories.at(-1)?.kind).toBe("both");
  });

  it("keeps every main at ≤ 8 subs with 96 subs in total", async () => {
    const response = await apiGet(worker, null, "/api/market/ref/categories");
    const body = (await response.json()) as { categories: CategoryApiShape[] };
    const totalSubs = body.categories.reduce((sum, category) => sum + category.subs.length, 0);
    expect(totalSubs).toBe(96);
    for (const category of body.categories) {
      expect(category.subs.length).toBeLessThanOrEqual(8);
    }
  });

  it("carries the four section properties of concept §6.3 with their values", async () => {
    const response = await apiGet(worker, null, "/api/market/ref/categories");
    const body = (await response.json()) as { categories: CategoryApiShape[] };
    const withProperties = body.categories.filter(category => category.properties.length > 0);
    expect(withProperties.map(category => category.nameFull)).toEqual([
      "التغليف والتعبئة",
      "المواد الغذائية والمشروبات",
      "الأقمشة والجلود والخياطة",
      "معدات المطاعم والمقاهي",
    ]);
    const byName = new Map(withProperties.map(category => [category.nameFull, category]));
    expect(byName.get("التغليف والتعبئة")?.properties[0]?.name).toBe("المادة");
    expect(byName.get("التغليف والتعبئة")?.properties[0]?.values.map(v => v.value)).toEqual([
      "كرتون",
      "بلاستيك",
      "ورق",
      "ألمنيوم",
      "زجاج",
      "قابل للتحلل",
    ]);
    expect(byName.get("الأقمشة والجلود والخياطة")?.properties[0]?.values.map(v => v.value)).toEqual([
      "قطن",
      "بوليستر",
      "كتان",
      "حرير",
      "جلد",
      "مخلوط",
    ]);
    expect(byName.get("المواد الغذائية والمشروبات")?.properties[0]?.values.map(v => v.value)).toEqual([
      "جاف",
      "مبرّد",
      "مجمّد",
    ]);
    expect(byName.get("معدات المطاعم والمقاهي")?.properties[0]?.values.map(v => v.value)).toEqual([
      "يوجد ضمان",
      "بلا ضمان",
    ]);
  });

  it("rejects POST with 405 (registered as GET only)", async () => {
    const response = await apiPost(worker, null, "/api/market/ref/categories", {});
    expect(response.status).toBe(405);
  });
});

describe("mk_settings — every table-3.2 key exists with its value (wave-0 step 5)", () => {
  it("holds the full settings set (seeded idempotently twice)", async () => {
    const db = await rawDb(worker);
    const rows = await db
      .prepare("SELECT key, value FROM mk_settings ORDER BY key")
      .all<{ key: string; value: unknown }>();
    const settings = new Map(rows.results.map(row => [row.key, row.value]));
    expect(settings.size).toBe(
      16,
    ); /* سوق-73 (أمر phase4-final): 20→16 — الترحيل 0053 حذف المفاتيح الأربعة غير المقروءة. */
    expect(settings.get("market.freshness.reminder_day")).toBe(25);
    expect(settings.get("market.freshness.needs_confirm_day")).toBe(30);
    expect(settings.get("market.freshness.last_warning_day")).toBe(55);
    expect(settings.get("market.freshness.hide_day")).toBe(60);
    expect(settings.get("market.reachability.per_listing_per_day")).toBe(1);
    expect(settings.get("market.report.auto_phone_dead_accounts")).toBe(3);
    expect(settings.get("market.saved.price_change_days")).toBe(7);
    expect(settings.get("market.search.recent_max")).toBe(8);
    expect(settings.get("market.recently_seen.max")).toBe(10);
    expect(settings.get("market.grid.batch_size")).toBe(20);
    expect(settings.get("market.filter.count_debounce_ms")).toBe(300);
    expect(settings.get("market.filter.preview_values")).toBe(6);
    expect(settings.get("market.location.top_areas")).toBe(8);
    expect(settings.get("market.stats.windows_days")).toEqual([7, 30]);
    expect(settings.get("market.trust.accepted_listings")).toBe(3);
    expect(settings.get("market.trust.no_proven_report_days")).toBe(90);
  });
});

describe("GET /api/market/ref/meta — units, payment methods, vendor types (wave-0 step 5)", () => {
  it("returns 200 for a visitor with 17 units, 4 payments, 7 vendor types", async () => {
    const response = await apiGet(worker, null, "/api/market/ref/meta");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("max-age");
    const body = (await response.json()) as {
      units: { id: string; singular: string; plural: string; definite: string }[];
      paymentMethods: { id: string; label: string }[];
      vendorTypes: { id: string; label: string }[];
    };
    expect(body.units).toHaveLength(17);
    expect(body.units[0]).toEqual({ id: "piece", singular: "حبة", plural: "حبات", definite: "الحبة" });
    expect(body.paymentMethods.map(method => method.label)).toEqual([
      "نقداً",
      "CliQ أو تحويل",
      "آجل",
      "شيكات",
    ]);
    expect(body.vendorTypes.map(type => type.label)).toEqual([
      "مصنّع",
      "مستورد",
      "موزّع",
      "تاجر جملة",
      "محل",
      "منتج محلي",
      "مقدم خدمة",
    ]);
  });

  it("rejects POST with 405 (registered as GET only)", async () => {
    const response = await apiPost(worker, null, "/api/market/ref/meta", {});
    expect(response.status).toBe(405);
  });
});
