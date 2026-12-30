/**
 * سوق Micro v2 — الموجة 2 (أمر docs/market/orders/wave-2.md الخطوة 7):
 * قبول الفلاتر والأعداد والترتيب و«منطقتي» كاملاً على العامل الحقيقي
 * (PostgreSQL) — بعد أن نُفِّذت الخطوات 1-6:
 * - «أو» داخل الفلتر الواحد و«و» بين الفلاتر (§10.3): كل فلتر منفرداً
 *   ومجتمعاً — الأقسام المتعددة والموقع (مدينة كاملة أو مناطق) ويوصّل إلى
 *   وطرق الدفع والتسعير والحالة والتوفر ووقت النشر وخصائص القسم (قيمة
 *   «أو» داخل الخاصية، «و» بين الخصائص) والمفتاحان.
 * - الأعداد (§10.2): لكل قيمة بعد بقية الفلاتر ولا تحتسب اختيارات الورقة
 *   نفسها؛ والقيم الكانونية المغلقة تعاد كاملة بصفرٍ صادق عند الفراغ.
 * - الترتيبات الثلاثة (§10.4): «الأحدث» الافتراضي (لا يتأثر بتأكيد التوفر)،
 *   «الأقرب» (منطقة ثم مدينتها ثم من يوصّل إليها أو يخدم فيها ثم البقية)،
 *   «الأكثر تواصلاً» (أحداث mk_contact_event الجدول الموحد — MK-15 في
 *   0033 — في آخر 30 يوماً، أصفار اليوم ثم
 *   الأحدث؛ وما خرج عن نافذة الثلاثين يوماً لا يُعدّ). «غير متوفر» و«مشغول»
 *   آخر النتائج في كل ترتيب.
 * - postedWithin بحدود نوافذه الزمنية الثلاث (24 ساعة/أسبوع/شهر).
 * - الترقيم بالمفتاح v:2 بلا تكرار ولا فقدان في الترتيبات الثلاثة؛ ومؤشر
 *   v:1 القديم مرفوض بـ400 — وكل معامل رديء 400 بحقل الخطأ.
 * - «منطقتي» (MK-13): مسجل فقط (الزائر 401)، والكتابة تتحقق من وجود
 *   المدينة وتبعية المنطقة، و«الأقرب» يقرؤها من الخادم للمسجل.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let locCookie: string;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

beforeAll(async () => {
  worker = await startWorker();
  locCookie = (await signInAs(worker, { sub: "w2f-loc", email: "w2f-loc@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  await db
    .prepare(
      /* أمر دفعة السيرفر 30/12/2026 (س3 — SYS-07): «الأكثر تواصلاً» صار بعدد
       * الأشخاص (COUNT(DISTINCT identity_id)) لا بعدد الأحداث، فالحدث في
       * هذا الاختبار صار لكل حدث هوية خاصة به (idt_ev_0…) ليبقى تثبيت
       * ترتيب «عدد الأحداث» القائم صحيحاً كما كان — والسلوك الجديد يُثبت
       * في market.mostContactedPeople.test.ts بلا خلط. */
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES " +
        "('idt_1','gs_1','a@b.c','مؤسسة الخالد',1,1), ('idt_2','gs_2','d@e.f','شركة الشرق',1,1), " +
        Array.from(
          { length: 16 },
          (_, index) => `('idt_ev_${index}','gs_ev_${index}','ev${index}@b.c','حدث ${index}',1,1)`,
        ).join(", "),
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1), (2, 'إربد', 'Irbid', 2)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_area (id, city_id, name_ar, name_latin, sort) VALUES " +
        "(101, 1, 'خلدا', NULL, 1), (102, 1, 'النهضة', NULL, 2), (103, 1, 'الدبوسية', NULL, 3), " +
        "(201, 2, 'الشط', NULL, 1), (202, 2, 'الهاشمية', NULL, 2)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'علب وصناديب كرتون', NULL, NULL, 'product', true, 1), " +
        "(20, NULL, 'النقل والشحن', 'النقل', 'TruckTrailer', 'service', true, 2), " +
        "(30, NULL, 'المواد الغذائية', 'الأغذية', 'Basket', 'product', true, 3)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_property (id, category_id, name, sort) VALUES (1, 10, 'المادة', 1), (2, 10, 'اللون', 2)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_property_value (id, property_id, value, sort) VALUES " +
        "(311, 1, 'كرتون', 1), (312, 1, 'بلاستيك', 2), (321, 2, 'أبيض', 1), (322, 2, 'بني', 2)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        "('vnd_1', 'idt_1', 'مؤسسة الخالد', 'manufacturer', 'verified', 'trusted', 1, 1), " +
        "('vnd_2', 'idt_2', 'شركة الشرق', 'distributor', 'none', 'new', 1, 1)",
    )
    .run();

  const now = Date.now();
  interface Seed {
    id: string;
    vendor: string;
    category: number;
    subcategory: number | null;
    kind: "product" | "service";
    city: number;
    area: number | null;
    availability: string;
    condition: string | null;
    jordan: boolean;
    payments: string[];
    priceMode: string;
    deliver: number[];
    serves: number[];
    propertyValues: number[];
    status: string;
    publishedAt: number;
  }
  const seeds: Seed[] = [
    /* a: موثّق، جوبا، نقداً+CliQ، قسم 10/فرع 11، عمان-خلدا، يوصّل لعمان. */
    {
      id: "lst_a",
      vendor: "vnd_1",
      category: 10,
      subcategory: 11,
      kind: "product",
      city: 1,
      area: 101,
      availability: "available",
      condition: "new",
      jordan: true,
      payments: ["cash", "cliq_transfer"],
      priceMode: "fixed",
      deliver: [1],
      serves: [],
      propertyValues: [311, 321],
      status: "published",
      publishedAt: now - 10 * HOUR,
    },
    /* b: غير موثّق، مستعمل، آجل، حسب الكمية، عمان-النهضة، يوصّل لإربد. */
    {
      id: "lst_b",
      vendor: "vnd_2",
      category: 30,
      subcategory: null,
      kind: "product",
      city: 1,
      area: 102,
      availability: "available",
      condition: "used",
      jordan: false,
      payments: ["deferred"],
      priceMode: "tiered",
      deliver: [2],
      serves: [],
      propertyValues: [312, 321],
      status: "published",
      publishedAt: now - 30 * HOUR,
    },
    /* c: موثّق، على الطلب، شيكات، «يبدأ من»، إربد-الشط، يوصّل لعمان. */
    {
      id: "lst_c",
      vendor: "vnd_1",
      category: 10,
      subcategory: null,
      kind: "product",
      city: 2,
      area: 201,
      availability: "on_order",
      condition: "new",
      jordan: false,
      payments: ["checks"],
      priceMode: "from",
      deliver: [1],
      serves: [],
      propertyValues: [311, 322],
      status: "published",
      publishedAt: now - 8 * DAY,
    },
    /* d: خدمة مشغولة، تخدم في إربد (serves). */
    {
      id: "lst_d",
      vendor: "vnd_2",
      category: 20,
      subcategory: null,
      kind: "service",
      city: 2,
      area: 201,
      availability: "busy",
      condition: null,
      jordan: false,
      payments: ["cash"],
      priceMode: "contact",
      deliver: [],
      serves: [2],
      propertyValues: [],
      status: "published",
      publishedAt: now - 3 * HOUR,
    },
    /* e: غير متوفر (آخر النتائج في كل ترتيب)، جوبا، عمان-الدبوسية. */
    {
      id: "lst_e",
      vendor: "vnd_1",
      category: 30,
      subcategory: null,
      kind: "product",
      city: 1,
      area: 103,
      availability: "out_of_stock",
      condition: "new",
      jordan: true,
      payments: ["cash"],
      priceMode: "fixed",
      deliver: [],
      serves: [],
      propertyValues: [],
      status: "published",
      publishedAt: now - 12 * DAY,
    },
    /* f: «يحتاج تأكيد التوفر» (needs_confirm) — لا يُدفع لآخر «الأحدث». */
    {
      id: "lst_f",
      vendor: "vnd_2",
      category: 10,
      subcategory: 11,
      kind: "product",
      city: 2,
      area: 202,
      availability: "available",
      condition: "new",
      jordan: false,
      payments: ["cash"],
      priceMode: "fixed",
      deliver: [],
      serves: [],
      propertyValues: [],
      status: "needs_confirm",
      publishedAt: now - 2 * HOUR,
    },
    /* g: أقدم من أسبوع وداخل شهر، مستعمل، عمان-خلدا. */
    {
      id: "lst_g",
      vendor: "vnd_1",
      category: 10,
      subcategory: null,
      kind: "product",
      city: 1,
      area: 101,
      availability: "available",
      condition: "used",
      jordan: false,
      payments: ["cash"],
      priceMode: "fixed",
      deliver: [],
      serves: [],
      propertyValues: [312],
      status: "published",
      publishedAt: now - 29 * DAY,
    },
    /* h: خارج نافذة الشهر (31 يوماً). */
    {
      id: "lst_h",
      vendor: "vnd_2",
      category: 30,
      subcategory: null,
      kind: "product",
      city: 1,
      area: 102,
      availability: "available",
      condition: "new",
      jordan: false,
      payments: ["cash"],
      priceMode: "fixed",
      deliver: [],
      serves: [],
      propertyValues: [],
      status: "published",
      publishedAt: now - 31 * DAY,
    },
    /* i: عمان كاملة بلا منطقة (منطقة فارغة). */
    {
      id: "lst_i",
      vendor: "vnd_1",
      category: 10,
      subcategory: null,
      kind: "product",
      city: 1,
      area: null,
      availability: "available",
      condition: "new",
      jordan: false,
      payments: ["cash"],
      priceMode: "fixed",
      deliver: [],
      serves: [],
      propertyValues: [],
      status: "published",
      publishedAt: now - 5 * HOUR,
    },
  ];
  for (const seed of seeds) {
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, price, " +
          "unit, min_qty, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, serves_city_ids, " +
          "payment_methods, city_id, area_id, status, published_at, created_at, updated_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, '12.500', 'carton', 10, ?, ?, ?, 'deliver', ?::int[], ?::int[], ?::text[], ?, ?, ?, ?, 1, 1)",
      )
      .bind(
        seed.id,
        seed.vendor,
        seed.kind,
        seed.category,
        seed.subcategory,
        seed.id,
        seed.id,
        seed.priceMode,
        seed.availability,
        seed.condition,
        seed.jordan,
        seed.deliver,
        seed.serves,
        seed.payments,
        seed.city,
        seed.area,
        seed.status,
        seed.publishedAt,
      )
      .run();
    for (const valueId of seed.propertyValues) {
      await db
        .prepare("INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES (?, ?)")
        .bind(seed.id, valueId)
        .run();
    }
  }
  /* أحداث التواصل (mk_contact_event الجدول الموحد — MK-15 في 0033؛ كانت
   * في جدول 0032 قبل التوحيد — MK-14): c خمسة (الأكثر)، a ثلاثة، b/d/e
   * واحد، وأحداث h الأربعة خارج نافذة الثلاثين يوماً فلا تُعدّ. */
  const events: [string, number][] = [
    ["lst_c", now - 1 * HOUR],
    ["lst_c", now - 2 * HOUR],
    ["lst_c", now - 3 * HOUR],
    ["lst_c", now - 4 * HOUR],
    ["lst_c", now - 5 * HOUR],
    ["lst_a", now - 1 * HOUR],
    ["lst_a", now - 2 * HOUR],
    ["lst_a", now - 3 * HOUR],
    ["lst_b", now - 10 * HOUR],
    ["lst_d", now - 20 * HOUR],
    ["lst_e", now - 5 * HOUR],
    ["lst_h", now - 31 * DAY],
    ["lst_h", now - 32 * DAY],
    ["lst_h", now - 33 * DAY],
    ["lst_h", now - 34 * DAY],
  ];
  for (const [index, [listingId, createdAt]] of events.entries()) {
    /* كل حدث بهوية خاصة (انظر الملاحظة أعلاه — تثبيت عدد الأحداث). */
    await db
      .prepare(
        "INSERT INTO mk_contact_event (identity_id, listing_id, channel, created_at) VALUES (?, ?, 'call', ?)",
      )
      .bind(`idt_ev_${index}`, listingId, createdAt)
      .run();
  }
}, 60_000);

afterAll(async () => {
  await worker.close();
});

interface CardDto {
  id: string;
  stale: boolean;
}

async function listings(
  query: string,
): Promise<{ ids: string[]; body: { items: CardDto[]; total: number } }> {
  const response = await apiGet(worker, null, `/api/market/v2/listings${query}`);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { items: CardDto[]; total: number };
  return { ids: body.items.map(item => item.id), body };
}

async function ids(query: string): Promise<string[]> {
  return (await listings(query)).ids;
}

const sortedIds = (query: string) => ids(query).then(list => [...list].sort());

/** أمر كتابة PUT بالرؤوس القياسية نفسها (idempotency-key + CSRF) — للزوج
 * المسجل MK-13 المسجل بطريقة PUT عبر command. */
async function apiPut(
  workerInstance: WorkerInstance,
  cookie: string | null,
  pathAndQuery: string,
  body: unknown,
): Promise<Response> {
  return workerInstance.fetch(pathAndQuery, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: workerInstance.origin,
      "x-micro-api": "1",
      ...(cookie ? { cookie } : {}),
      "idempotency-key": `test-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`,
    },
    body: JSON.stringify(body),
  });
}

describe("الموجة 2 — الفلاتر: «أو» داخل الفلتر و«و» بين الفلاتر", () => {
  it("كل فلتر منفرداً — الأقسام والفرع والموقع ويوصّل إلى والدفع والتسعير والحالة والتوفر والمفتاحان", async () => {
    /* الأقسام الرئيسية المتعددة: «أو» (20 ∪ 30). */
    expect(await sortedIds("?categoryIds=20,30")).toEqual(["lst_b", "lst_d", "lst_e", "lst_h"]);
    /* الفرع القائم: M-03. */
    expect(await sortedIds("?subcategoryId=11")).toEqual(["lst_a", "lst_f"]);
    /* الموقع: مدينة كاملة (كل مناطقها) ∪ مناطق محددة — «أو» داخل البعد. */
    expect(await sortedIds("?cityIds=2")).toEqual(["lst_c", "lst_d", "lst_f"]);
    expect(await sortedIds("?areaIds=101")).toEqual(["lst_a", "lst_g"]);
    expect(await sortedIds("?cityIds=2&areaIds=101")).toEqual(["lst_a", "lst_c", "lst_d", "lst_f", "lst_g"]);
    /* يوصّل إلى: deliver_city_ids للمنتجات وserves_city_ids للخدمات بحسب النوع
     * — a وc كلاهما يوصّل إلى عمان. */
    expect(await sortedIds("?deliverCityIds=1")).toEqual(["lst_a", "lst_c"]);
    expect(await sortedIds("?deliverCityIds=2")).toEqual(["lst_b", "lst_d"]);
    /* طرق الدفع: «أو» داخل الفلتر (a بشرط Cash أو CliQ). */
    expect(await sortedIds("?paymentMethods=cash,checks")).toEqual([
      "lst_a",
      "lst_c",
      "lst_d",
      "lst_e",
      "lst_f",
      "lst_g",
      "lst_h",
      "lst_i",
    ]);
    /* التسعير والحالة والتوفر — قيم مغلقة. */
    expect(await sortedIds("?priceModes=tiered,from")).toEqual(["lst_b", "lst_c"]);
    expect(await sortedIds("?conditions=used")).toEqual(["lst_b", "lst_g"]);
    expect(await sortedIds("?availabilities=on_order")).toEqual(["lst_c"]);
    expect(await sortedIds("?availabilities=busy")).toEqual(["lst_d"]);
    /* المفتاحان: موثّق (المورد) وصنع في الأردن. */
    expect(await sortedIds("?verifiedOnly=1")).toEqual(["lst_a", "lst_c", "lst_e", "lst_g", "lst_i"]);
    expect(await sortedIds("?madeInJordan=1")).toEqual(["lst_a", "lst_e"]);
  });

  it("«و» بين الفلاتر مجتمعة — التقاطع لا الاتحاد", async () => {
    expect(await sortedIds("?categoryIds=10&cityIds=1&paymentMethods=cash&verifiedOnly=1")).toEqual([
      "lst_a",
      "lst_g",
      "lst_i",
    ]);
    /* التقاطع الأخص: عمان-خلدا + جديد + موثّق = a وحدها. */
    expect(await sortedIds("?areaIds=101&conditions=new&verifiedOnly=1")).toEqual(["lst_a"]);
  });

  it("خصائص القسم: قيمة «أو» داخل الخاصية نفسها و«و» بين الخصائص", async () => {
    /* المادة وحدها: كرتون أو بلاستيك. */
    expect(await sortedIds("?propertyValueIds=311,312")).toEqual(["lst_a", "lst_b", "lst_c", "lst_g"]);
    /* المادة=كرتون «و» اللون=أبيض: a وحدها (b بلاستيك، c بني، g بلا لون). */
    expect(await sortedIds("?propertyValueIds=311,321")).toEqual(["lst_a"]);
    /* (كرتون أو بلاستيك) «و» (أبيض أو بني): a وb وc — g بلا لون تسقط. */
    expect(await sortedIds("?propertyValueIds=311,312,321,322")).toEqual(["lst_a", "lst_b", "lst_c"]);
  });

  it("postedWithin بحدود نوافذه: 24 ساعة ثم أسبوع ثم شهر (تراكمية على published_at)", async () => {
    /* a (10 ساعات) داخل 24h وb (30 ساعة) خارجها. */
    expect(await sortedIds("?postedWithin=24h")).toEqual(["lst_a", "lst_d", "lst_f", "lst_i"]);
    /* b (30 ساعة) داخل الأسبوع وc (8 أيام) خارجه. */
    expect(await sortedIds("?postedWithin=week")).toEqual(["lst_a", "lst_b", "lst_d", "lst_f", "lst_i"]);
    /* g (29 يوماً) داخل الشهر وh (31 يوماً) خارجه — وe (12 يوماً) داخل. */
    expect(await sortedIds("?postedWithin=month")).toEqual([
      "lst_a",
      "lst_b",
      "lst_c",
      "lst_d",
      "lst_e",
      "lst_f",
      "lst_g",
      "lst_i",
    ]);
  });
});

describe("الموجة 2 — الأعداد (facets، §10.2)", () => {
  it("لكل قيمة عددها بعد بقية الفلاتر — والقيم الكانونية كاملة", async () => {
    const response = await apiGet(worker, null, "/api/market/v2/facets");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      cities: { id: number; count: number }[];
      areas: { id: number; cityId: number; count: number }[];
      deliverCities: { id: number; count: number }[];
      paymentMethods: { id: string; count: number }[];
      priceModes: { id: string; count: number }[];
      conditions: { id: string; count: number }[];
      availabilities: { id: string; count: number }[];
      postedWithin: { id: string; count: number }[];
      categories: { id: number; count: number }[];
      propertyValues: { id: number; count: number }[];
      verified: number;
      madeInJordan: number;
    };
    const byId = (rows: { id: number }[]) => [...rows].sort((a, b) => a.id - b.id);
    expect(byId(body.cities)).toEqual([
      { id: 1, count: 6 },
      { id: 2, count: 3 },
    ]);
    expect(byId(body.areas)).toEqual([
      { id: 101, cityId: 1, count: 2 },
      { id: 102, cityId: 1, count: 2 },
      { id: 103, cityId: 1, count: 1 },
      { id: 201, cityId: 2, count: 2 },
      { id: 202, cityId: 2, count: 1 },
    ]);
    /* «يوصّل إلى»: a وc يوصّلان إلى عمان، وb يوصّل إلى إربد وd يخدم فيها. */
    expect(byId(body.deliverCities)).toEqual([
      { id: 1, count: 2 },
      { id: 2, count: 2 },
    ]);
    expect(body.paymentMethods).toEqual([
      { id: "cash", count: 7 },
      { id: "cliq_transfer", count: 1 },
      { id: "deferred", count: 1 },
      { id: "checks", count: 1 },
    ]);
    expect(body.priceModes).toEqual([
      { id: "fixed", count: 6 },
      { id: "tiered", count: 1 },
      { id: "from", count: 1 },
      { id: "contact", count: 1 },
    ]);
    expect(body.conditions).toEqual([
      { id: "new", count: 6 },
      { id: "used", count: 2 },
    ]);
    expect(body.availabilities).toEqual([
      { id: "available", count: 6 },
      { id: "on_order", count: 1 },
      { id: "busy", count: 1 },
    ]);
    expect(body.postedWithin).toEqual([
      { id: "24h", count: 4 },
      { id: "week", count: 5 },
      { id: "month", count: 8 },
    ]);
    expect(byId(body.categories)).toEqual([
      { id: 10, count: 5 },
      { id: 20, count: 1 },
      { id: 30, count: 3 },
    ]);
    expect(byId(body.propertyValues)).toEqual([
      { id: 311, count: 2 },
      { id: 312, count: 2 },
      { id: 321, count: 2 },
      { id: 322, count: 1 },
    ]);
    expect(body.verified).toBe(5);
    expect(body.madeInJordan).toBe(2);
  });

  it("لا تُحتسب اختيارات الورقة نفسها — والفلاتر الأخرى تُطبَّق في أعداد بقية الأبعاد", async () => {
    const byId = (rows: { id: number }[]) => [...rows].sort((a, b) => a.id - b.id);
    /* بفلتر الدفع (cash): أعداد الدفع نفسها بلا الفلتر (7/1/1/1) — بينما
     * أعداد الموقع تُطبَّق عليه. */
    const withPay = await apiGet(worker, null, "/api/market/v2/facets?paymentMethods=cash");
    const payBody = (await withPay.json()) as {
      cities: { id: number; count: number }[];
      paymentMethods: { id: string; count: number }[];
    };
    expect(payBody.paymentMethods).toEqual([
      { id: "cash", count: 7 },
      { id: "cliq_transfer", count: 1 },
      { id: "deferred", count: 1 },
      { id: "checks", count: 1 },
    ]);
    /* الموقع يطبّق فلتر الدفع: عمان = a,e,g,h,i (نقداً) = 5، وإربد = d,f = 2
     * (c شيكات تسقط) — «و» بين الفلاتر في أعداد الأبعاد الأخرى. */
    expect(byId(payBody.cities)).toEqual([
      { id: 1, count: 5 },
      { id: 2, count: 2 },
    ]);
    /* وبالعكس: بفلتر الموقع تُطبَّق الأعداد على الدفع. */
    const withCity = await apiGet(worker, null, "/api/market/v2/facets?cityIds=1");
    const cityBody = (await withCity.json()) as { paymentMethods: { id: string; count: number }[] };
    expect(cityBody.paymentMethods).toEqual([
      { id: "cash", count: 5 },
      { id: "cliq_transfer", count: 1 },
      { id: "deferred", count: 1 },
      { id: "checks", count: 0 },
    ]);
  });

  it("القيم الصفرية صفر صادق — بحث لا يطابق شيئاً: كل القيم الكانونية بصفر", async () => {
    const response = await apiGet(worker, null, "/api/market/v2/facets?q=لاشيءبهذاالاسم");
    const body = (await response.json()) as {
      paymentMethods: { id: string; count: number }[];
      priceModes: { id: string; count: number }[];
      conditions: { id: string; count: number }[];
      availabilities: { id: string; count: number }[];
      postedWithin: { id: string; count: number }[];
      cities: { id: number; count: number }[];
      verified: number;
      madeInJordan: number;
    };
    expect(body.paymentMethods).toHaveLength(4);
    for (const value of body.paymentMethods) expect(value.count).toBe(0);
    expect(body.priceModes).toHaveLength(4);
    for (const value of body.priceModes) expect(value.count).toBe(0);
    expect(body.conditions).toHaveLength(2);
    expect(body.availabilities).toHaveLength(3);
    expect(body.postedWithin).toHaveLength(3);
    expect(body.cities).toEqual([]);
    expect(body.verified).toBe(0);
    expect(body.madeInJordan).toBe(0);
  });
});

describe("الموجة 2 — الترتيبات الثلاثة (§10.4)", () => {
  it("«الأحدث» الافتراضي: لا يتأثر بتأكيد التوفر — «يحتاج تأكيداً» موضعه بتاريخه", async () => {
    const result = await listings("");
    /* f (needs_confirm، أحدث إعلان) أول النتائج لا آخرها. */
    expect(result.ids).toEqual([
      "lst_f",
      "lst_i",
      "lst_a",
      "lst_b",
      "lst_c",
      "lst_g",
      "lst_h",
      "lst_d",
      "lst_e",
    ]);
    expect(result.body.items[0]!.stale).toBe(true);
    expect(result.body.total).toBe(9);
  });

  it("«الأقرب»: منطقة «منطقتي» ثم مدينتها ثم من يوصّل إليها أو يخدم فيها ثم البقية", async () => {
    /* منطقتي: عمان-خلدا (myCity=1&myArea=101 من رابط الزائر §10.4). */
    const result = await ids("?sort=nearest&myCity=1&myArea=101");
    expect(result).toEqual(["lst_a", "lst_g", "lst_i", "lst_b", "lst_h", "lst_c", "lst_f", "lst_e", "lst_d"]);
    /* بلا منطقة (المدينة وحدها): رتبة المدينة تشمل مناطقها كلها. */
    const cityOnly = await ids("?sort=nearest&myCity=1");
    expect(cityOnly).toEqual([
      "lst_i",
      "lst_a",
      "lst_b",
      "lst_g",
      "lst_h",
      "lst_c",
      "lst_f",
      "lst_e",
      "lst_d",
    ]);
  });

  it("«الأكثر تواصلاً»: أحداث آخر 30 يوماً (mk_contact_event الجدول الموحد — MK-15)؛ أصفار اليوم ثم الأحدث — وما خرج عن النافذة لا يُعدّ", async () => {
    /* c خمسة أحداث فتتقدم على الأحدث f؛ وb حدث واحد يتقدم على أصفار اليوم
     * الأحدث منها؛ وh أحداثه خارج الثلاثين يوماً فتُعدّ صفراً (أقدم الجميع). */
    const result = await ids("?sort=most_contacted");
    expect(result).toEqual(["lst_c", "lst_a", "lst_b", "lst_f", "lst_i", "lst_g", "lst_h", "lst_d", "lst_e"]);
  });

  it("«غير متوفر» و«مشغول» آخر النتائج في كل ترتيب", async () => {
    for (const query of ["", "?sort=most_contacted", "?sort=nearest&myCity=2&myArea=201"]) {
      const order = await ids(query);
      const lastTwo = order.slice(-2).sort();
      expect(lastTwo).toEqual(["lst_d", "lst_e"]);
    }
  });
});

describe("الموجة 2 — الترقيم بالمفتاح v:2 بلا تكرار ولا فقدان", () => {
  async function paginate(query: string): Promise<string[]> {
    const collected: string[] = [];
    let cursor: string | null = null;
    let guard = 0;
    do {
      const page =
        cursor === null
          ? `${query}${query === "" ? "?" : "&"}limit=2`
          : `${query}${query === "" ? "?" : "&"}limit=2&cursor=${cursor}`;
      const response = await apiGet(worker, null, `/api/market/v2/listings${page}`);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { items: { id: string }[]; nextCursor: string | null };
      collected.push(...body.items.map(item => item.id));
      cursor = body.nextCursor;
      guard += 1;
      expect(guard).toBeLessThan(10);
    } while (cursor !== null);
    return collected;
  }

  it("«الأحدث»: كل الصفحات بلا تكرار وبلا فقدان وبنفس ترتيب الطلب الواحد", async () => {
    const paged = await paginate("");
    expect(new Set(paged).size).toBe(paged.length);
    expect(paged).toEqual(await ids(""));
  });

  it("«الأكثر تواصلاً»: كذلك", async () => {
    const paged = await paginate("?sort=most_contacted");
    expect(new Set(paged).size).toBe(paged.length);
    expect(paged).toEqual(await ids("?sort=most_contacted"));
  });

  it("«الأقرب»: كذلك", async () => {
    const paged = await paginate("?sort=nearest&myCity=1&myArea=101");
    expect(new Set(paged).size).toBe(paged.length);
    expect(paged).toEqual(await ids("?sort=nearest&myCity=1&myArea=101"));
  }, 30_000);
});

describe("الموجة 2 — كل معامل رديء 400 بحقل الخطأ (ومؤشر v:1 مرفوض)", () => {
  const badParams: [string, string][] = [
    ["categoryIds", "abc"],
    ["categoryIds", "1,0"],
    ["cityIds", "-3"],
    ["areaIds", "x,y"],
    ["deliverCityIds", "1.5"],
    ["paymentMethods", "gold"],
    ["priceModes", "huge"],
    ["conditions", "refurbished"],
    ["availabilities", "lost"],
    ["postedWithin", "year"],
    ["verifiedOnly", "maybe"],
    ["madeInJordan", "2"],
    ["sort", "popular"],
    ["limit", "0"],
    ["limit", "999"],
  ];
  it("كل معامل رديء 400 بحقل الخطأ", async () => {
    for (const [name, value] of badParams) {
      const response = await apiGet(
        worker,
        null,
        `/api/market/v2/listings?${name}=${encodeURIComponent(value)}`,
      );
      expect(response.status, `${name}=${value}`).toBe(400);
      const body = (await response.json()) as { error: { details: { field: string } } };
      expect(body.error.details.field).toBe(name);
    }
    /* نقطة الأعداد بالمعامل نفسه: التحقق نفسه. */
    const facetsBad = await apiGet(worker, null, "/api/market/v2/facets?paymentMethods=gold");
    expect(facetsBad.status).toBe(400);
  });

  it("«الأقرب» بلا «منطقتي» 400 — ومنطقة بلا مدينة 400", async () => {
    const withoutLocation = await apiGet(worker, null, "/api/market/v2/listings?sort=nearest");
    expect(withoutLocation.status).toBe(400);
    const withoutCity = await apiGet(worker, null, "/api/market/v2/listings?sort=nearest&myArea=101");
    expect(withoutCity.status).toBe(400);
    const body = (await withoutCity.json()) as { error: { details: { field: string } } };
    expect(body.error.details.field).toBe("myCity");
  });

  it("مؤشر v:1 القديم مرفوض بـ400 (لا مستخدمين لهذه الصفحات العامة)", async () => {
    const v1 = encodeURIComponent(btoa(JSON.stringify({ v: 1, rank: 0, publishedAt: 1, id: "lst_a" })));
    const response = await apiGet(worker, null, `/api/market/v2/listings?cursor=${v1}`);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details: { field: string } } };
    expect(body.error.details.field).toBe("cursor");
  });
});

describe("الموجة 2 — «منطقتي» (MK-13: مسجل فقط، والتحقق من المدينة والمنطقة)", () => {
  it("الزائر: GET وPUT بـ401 — موقعه للزيارة في رابط الصفحة فقط", async () => {
    const get = await apiGet(worker, null, "/api/market/v2/my-location");
    expect(get.status).toBe(401);
    const put = await apiPut(worker, null, "/api/market/v2/my-location", { cityId: 1, areaId: 101 });
    expect(put.status).toBe(401);
  });

  it("المسجل: GET فارغ ثم PUT يكتب ويُعِد ثم upsert يبدّل المنطقة", async () => {
    const empty = await apiGet(worker, locCookie, "/api/market/v2/my-location");
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ cityId: null, areaId: null });
    const write = await apiPut(worker, locCookie, "/api/market/v2/my-location", { cityId: 1, areaId: 101 });
    expect(write.status).toBe(200);
    expect(await write.json()).toEqual({ cityId: 1, areaId: 101 });
    const read = await apiGet(worker, locCookie, "/api/market/v2/my-location");
    expect(await read.json()).toEqual({ cityId: 1, areaId: 101 });
    const update = await apiPut(worker, locCookie, "/api/market/v2/my-location", { cityId: 1, areaId: 102 });
    expect(update.status).toBe(200);
    expect(await update.json()).toEqual({ cityId: 1, areaId: 102 });
    /* المدينة وحدها (منطقة فارغة) مسموحة — ثم نعيّن الشط للحالة الختامية
     * (الاختبار الأخير يقرأها من الخادم بلا معاملات الرابط). */
    const cityOnly = await apiPut(worker, locCookie, "/api/market/v2/my-location", { cityId: 2 });
    expect(cityOnly.status).toBe(200);
    expect(await cityOnly.json()).toEqual({ cityId: 2, areaId: null });
    const withArea = await apiPut(worker, locCookie, "/api/market/v2/my-location", {
      cityId: 2,
      areaId: 201,
    });
    expect(withArea.status).toBe(200);
    expect(await withArea.json()).toEqual({ cityId: 2, areaId: 201 });
  });

  it("PUT يتحقق: مدينة مجهولة 400، ومنطقة غير تابعة لمدينتها 400، وبلا مدينة 400", async () => {
    const unknownCity = await apiPut(worker, locCookie, "/api/market/v2/my-location", { cityId: 999 });
    expect(unknownCity.status).toBe(400);
    expect(
      ((await unknownCity.json()) as { error: { details: { field: string } } }).error.details.field,
    ).toBe("cityId");
    const wrongArea = await apiPut(worker, locCookie, "/api/market/v2/my-location", {
      cityId: 1,
      areaId: 201,
    });
    expect(wrongArea.status).toBe(400);
    expect(((await wrongArea.json()) as { error: { details: { field: string } } }).error.details.field).toBe(
      "areaId",
    );
    const noCity = await apiPut(worker, locCookie, "/api/market/v2/my-location", { areaId: 101 });
    expect(noCity.status).toBe(400);
    const badType = await apiPut(worker, locCookie, "/api/market/v2/my-location", { cityId: "x" });
    expect(badType.status).toBe(400);
  });

  it("«الأقرب» للمسجل يقرأ موقعه من الخادم بلا معاملات الرابط (MK-13)", async () => {
    /* موقع الحساب: إربد-الشط (آخر كتابة في الاختبار السابق). */
    const response = await apiGet(worker, locCookie, "/api/market/v2/listings?sort=nearest");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { id: string }[] };
    /* منطقتي (الشط): c ثم d (مشغول آخر)؛ مدينة إربد: f؛ ثم من يوصّل إليها
     * (b توصّل إلى إربد) ثم البقية بتاريخها. */
    expect(body.items.map(item => item.id)).toEqual([
      "lst_c",
      "lst_f",
      "lst_b",
      "lst_i",
      "lst_a",
      "lst_g",
      "lst_h",
      "lst_d",
      "lst_e",
    ]);
  });
});

describe("سوق-30 — إعلانات مورد واحد بفلتر خفي", () => {
  it("vendorId يعيد إعلانات المورد وحده بعدد صحيح، وفلتر المدينة يضيّق إعلاناته وحده", async () => {
    const db = await rawDb(worker);
    /* موردان: الأول له ثلاثة إعلانات (اثنان في مدينة 1 وواحد في مدينة 2). */
    const vendorIds = (
      await db
        .prepare("SELECT DISTINCT vendor_id FROM mk_listing ORDER BY vendor_id LIMIT 2")
        .all<{ vendor_id: string }>()
    ).results.map(row => row.vendor_id);
    expect(vendorIds.length).toBe(2);
    const [mainVendor, otherVendor] = vendorIds as [string, string];
    for (const [id, cityId] of [
      ["lst_w30_v1", 1],
      ["lst_w30_v2", 1],
      ["lst_w30_v3", 2],
    ] as const) {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, unit, " +
            "city_id, area_id, status, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
            "(?, ?, 'product', 10, 11, 'إعلان مورد 30', 'fixed', '1.000', 'kg', ?, NULL, 'published', ?, ?, ?, ?)",
        )
        .bind(
          id,
          mainVendor,
          cityId,
          Date.now() - 3600_000,
          Date.now() - 3600_000,
          Date.now() - 3600_000,
          Date.now() - 86_400_000,
        )
        .run();
    }
    const vendorParam = `vendorId=${encodeURIComponent(mainVendor)}`;
    const scope = (await (await apiGet(worker, null, `/api/market/v2/listings?${vendorParam}`)).json()) as {
      items: { id: string }[];
      total: number;
    };
    /* إعلانات المورد وحده + الإعلان الأصلي له إن كان له واحد. */
    const originalCount = Number(
      (await db
        .prepare(
          "SELECT COUNT(*)::int AS n FROM mk_listing WHERE vendor_id = ? AND status IN ('published','needs_confirm')",
        )
        .bind(mainVendor)
        .first<{ n: number }>())!.n,
    );
    expect(scope.items).toHaveLength(originalCount);
    expect(scope.total).toBe(originalCount);
    /* كل النتائج للمورد وحده. */
    const rows = await db
      .prepare("SELECT DISTINCT vendor_id FROM mk_listing WHERE id = ANY(?)")
      .bind(scope.items.map(item => item.id))
      .all<{ vendor_id: string }>();
    expect(rows.results.every(row => row.vendor_id === mainVendor)).toBe(true);
    /* فلتر المدينة يضيّق إعلانات المورد وحده — ما له في المدينة 2 فقط. */
    const narrowed = (await (
      await apiGet(worker, null, `/api/market/v2/listings?${vendorParam}&cityIds=2`)
    ).json()) as { items: { id: string }[]; total: number };
    const expectedCity2 = Number(
      (await db
        .prepare(
          "SELECT COUNT(*)::int AS n FROM mk_listing WHERE vendor_id = ? AND city_id = 2 " +
            "AND status IN ('published', 'needs_confirm') AND published_at IS NOT NULL",
        )
        .bind(mainVendor)
        .first<{ n: number }>())!.n,
    );
    expect(narrowed.items.map(item => item.id)).toContain("lst_w30_v3");
    expect(narrowed.total).toBe(expectedCity2);
    const narrowedOwners = await db
      .prepare("SELECT DISTINCT vendor_id FROM mk_listing WHERE id = ANY(?)")
      .bind(narrowed.items.map(item => item.id))
      .all<{ vendor_id: string }>();
    expect(narrowedOwners.results.every(row => row.vendor_id === mainVendor)).toBe(true);
    /* مورد آخر لا يرى إعلانات الأول. */
    const otherScope = (await (
      await apiGet(worker, null, `/api/market/v2/listings?vendorId=${encodeURIComponent(otherVendor)}`)
    ).json()) as { items: { id: string }[] };
    expect(otherScope.items.every(item => !item.id.startsWith("lst_w30_"))).toBe(true);
    /* تنظيف أثر البند. */
    await db.prepare("DELETE FROM mk_listing WHERE id IN ('lst_w30_v1', 'lst_w30_v2', 'lst_w30_v3')").run();
  });
});
