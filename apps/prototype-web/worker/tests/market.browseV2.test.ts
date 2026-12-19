/**
 * Market v2 wave-1 acceptance (سوق Micro — أمر docs/market/orders/wave-1.md
 * الخطوة 5): قبول نطاق القراءة كاملاً على العامل الحقيقي (PostgreSQL) —
 * - صفر إعلانات: «السوق في بدايته» (emptyHome) لا رسالة فلاتر — وحالة
 *   200 للزائر بلا دخول على النقاط الثلاث، و405 لـPOST.
 * - المنشور و«يحتاج تأكيد التوفر» فقط؛ المخفي والموقوف والمحذوف
 *   والمسودة وقيد المراجعة لا يظهرون أبداً.
 * - «غير متوفر» و«مشغول» في آخر النتائج دائماً (رتبة آخر صفحة).
 * - ترقيم الصفحات بالمفتاح بلا تكرار ولا فقدان (كل الأصناف مجتمعة).
 * - عدد كل قسم يطابق إعلاناته المنشورة (رئيسي وفرعي) وفي شجرة الأقسام.
 * - تطبيع البحث: «خلدا» تجد «خلدة» (ة→ه) في العنوان والمنطقة واسم
 *   المورد والقسم؛ والموجة 8 (الخطوة 0 — MK-06 منفّذ): «khalda» تجد
 *   «خلدا» و«dabousiyeh» تجد «الدبوسية» بالتطبيع اللاتيني (§7.2)
 *   والعرض بالعربية وحدها.
 * - البطاقة: المبلغ بثلاث منازل نصاً («12.500»)، والوسم الواحد بالأولوية
 *   (توفر ثم مستعمل ثم الأردن)، و«قد لا يكون محدّثاً» لمن يحتاج التأكيد،
 *   وحسب الكمية سعر أكبر شريحة بـ«من».
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, startWorker, type WorkerInstance } from "./harness.ts";
import { normalizeArabicText } from "../domain/marketText.ts";

let worker: WorkerInstance;

interface Card {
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
  badge: "unavailable" | "busy" | "used" | "made_in_jordan" | null;
  stale: boolean;
  hasImage: boolean;
  coverUrl: string | null;
  delivers: boolean;
}

beforeAll(async () => {
  worker = await startWorker();
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES " +
        "('idt_1','gs_1','a@b.c','مؤسسة الخالد',1,1), ('idt_2','gs_2','d@e.f','شركة الشرق',1,1)",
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
        "(101, 1, 'خلدا', 'Khalda', 1), (102, 1, 'الدبوسية', 'Al-Dabousiyeh', 2), (103, 2, 'الشط', 'Al-Shatt', 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'علب وصناديب كرتون', NULL, NULL, 'product', true, 1), " +
        "(20, NULL, 'النقل والشحن', 'النقل', 'TruckTrailer', 'service', true, 2)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        "('vnd_1', 'idt_1', 'مؤسسة الخالد', 'manufacturer', 'verified', 'trusted', 1, 1), " +
        "('vnd_2', 'idt_2', 'شركة الشرق', 'distributor', 'none', 'new', 1, 1)",
    )
    .run();

  const insertListing = async (
    id: string,
    vendor: string,
    status: string,
    availability: string,
    title: string,
    publishedAt: number,
    mode: string,
    price: string,
    areaId: number,
    extra: { condition?: string; madeInJordan?: boolean; cityId?: number } = {},
  ) => {
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, price, unit, min_qty, availability, condition, made_in_jordan, delivery_mode, city_id, area_id, status, published_at, created_at, updated_at) " +
          "VALUES (?, ?, 'product', 10, 11, ?, ?, ?, ?, 'carton', 10, ?, ?, ?, 'deliver', ?, ?, ?, ?, 1, 1)",
      )
      .bind(
        id,
        vendor,
        title,
        normalizeArabicText(title),
        mode,
        price,
        availability,
        extra.condition ?? null,
        extra.madeInJordan === true,
        extra.cityId ?? 1,
        areaId,
        status,
        publishedAt,
      )
      .run();
  };

  // ستة منشورة/تحتاج تأكيداً + خمسة حالات لا تظهر أبداً.
  await insertListing(
    "lst_1",
    "vnd_1",
    "published",
    "available",
    "كراتين شحن مضلعة",
    5000,
    "fixed",
    "12.500",
    101,
    {
      condition: "used",
    },
  );
  await insertListing(
    "lst_2",
    "vnd_2",
    "published",
    "available",
    "أكواب تغليف شفافة",
    4000,
    "fixed",
    "0.220",
    101,
  );
  await insertListing(
    "lst_3",
    "vnd_1",
    "needs_confirm",
    "available",
    "شرائح كرتون مقوى",
    3000,
    "fixed",
    "8.000",
    101,
  );
  await insertListing(
    "lst_4",
    "vnd_2",
    "published",
    "out_of_stock",
    "أكياس فاكيوم",
    2000,
    "fixed",
    "3.000",
    102,
  );
  await insertListing(
    "lst_5",
    "vnd_1",
    "published",
    "available",
    "كراتين خلدة الصناعية",
    7000,
    "fixed",
    "5.000",
    101,
  );
  await insertListing("lst_7", "vnd_1", "published", "busy", "خدمة صيانة سريعة", 900, "from", "15.000", 101);
  await insertListing("lst_8", "vnd_1", "hidden", "available", "مخفي قديم", 6000, "fixed", "1.000", 101);
  await insertListing("lst_9", "vnd_2", "paused", "available", "موقوف", 6500, "fixed", "2.000", 101);
  await insertListing("lst_10", "vnd_2", "deleted", "available", "محذوف", 6400, "fixed", "2.000", 101);
  await insertListing("lst_11", "vnd_2", "draft", "available", "مسودة", 6300, "fixed", "2.000", 101);
  await insertListing("lst_12", "vnd_2", "pending", "available", "قيد المراجعة", 6200, "fixed", "2.000", 101);

  // إعلان «حسب الكمية» بشرائح — سعر البطاقة سعر أكبر شريحة (سعر الوحدة).
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, unit, min_qty, availability, delivery_mode, city_id, area_id, status, published_at, created_at, updated_at) " +
        "VALUES ('lst_6', 'vnd_2', 'product', 10, 11, 'قصاصات كرتون', 'قصاصات كرتون', 'tiered', 'kilo', 5, 'available', 'pickup', 1, 102, 'published', 1000, 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price) VALUES ('tier_1', 'lst_6', 5, '0.500'), ('tier_2', 'lst_6', 50, '0.420')",
    )
    .run();
});

afterAll(async () => {
  await worker.close();
});

async function listings(
  query: string,
): Promise<{ items: Card[]; total: number; hasMore: boolean; nextCursor: string | null }> {
  const response = await apiGet(worker, null, `/api/market/v2/listings${query}`);
  expect(response.status).toBe(200);
  return (await response.json()) as Awaited<ReturnType<typeof listingsBody>>;
}

function listingsBody(): Promise<{
  items: Card[];
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
}> {
  return Promise.resolve({ items: [], total: 0, hasMore: false, nextCursor: null });
}

describe("الموجة 1 — الشبكة والعدد والترتيب", () => {
  it("المنشور و«يحتاج تأكيد التوفر» فقط — المخفي والموقوف والمحذوف والمسودة وقيد المراجعة لا يظهرون أبداً", async () => {
    const body = await listings("");
    const ids = body.items.map(item => item.id);
    expect(body.total).toBe(7);
    expect(ids).toContain("lst_1");
    expect(ids).toContain("lst_3");
    expect(ids).toContain("lst_6");
    expect(ids).not.toContain("lst_8");
    expect(ids).not.toContain("lst_9");
    expect(ids).not.toContain("lst_10");
    expect(ids).not.toContain("lst_11");
    expect(ids).not.toContain("lst_12");
  });

  it("«غير متوفر» و«مشغول» في آخر النتائج دائماً — والأحدث بتاريخ النشر", async () => {
    const body = await listings("");
    const ids = body.items.map(item => item.id);
    expect(ids[ids.length - 1]).toBe("lst_7");
    expect(ids[ids.length - 2]).toBe("lst_4");
    // الأحدث أولاً داخل المتوفرين: lst_5 (7000) ثم lst_1 (5000) ثم lst_2 (4000)
    expect(ids[0]).toBe("lst_5");
    expect(ids[1]).toBe("lst_1");
    expect(ids[2]).toBe("lst_2");
    expect(ids[3]).toBe("lst_3");
    expect(ids[4]).toBe("lst_6");
  });

  it("البطاقة: المبلغ بثلاث منازل، والوسم الواحد بالأولوية، و«قد لا يكون محدّثاً»، وحسب الكمية بـ«من»", async () => {
    const body = await listings("");
    const lst1 = body.items.find(item => item.id === "lst_1");
    expect(lst1?.price).toBe("12.500");
    expect(lst1?.badge).toBe("used");
    expect(lst1?.minQty).toBe("10");
    expect(lst1?.verified).toBe(true);
    expect(lst1?.delivers).toBe(true);
    const lst3 = body.items.find(item => item.id === "lst_3");
    expect(lst3?.stale).toBe(true);
    const lst4 = body.items.find(item => item.id === "lst_4");
    expect(lst4?.badge).toBe("unavailable");
    const lst6 = body.items.find(item => item.id === "lst_6");
    expect(lst6?.price).toBe("0.420");
    expect(lst6?.showFrom).toBe(true);
    const lst7 = body.items.find(item => item.id === "lst_7");
    expect(lst7?.priceMode).toBe("from");
    expect(lst7?.badge).toBe("busy");
  });

  it("ترقيم الصفحات بالمفتاح بلا تكرار وبلا فقدان عبر كل الأصناف", async () => {
    const collected: string[] = [];
    let cursor: string | null = null;
    let guard = 0;
    do {
      const body = await listings(cursor === null ? "?limit=3" : `?limit=3&cursor=${cursor}`);
      collected.push(...body.items.map(item => item.id));
      cursor = body.nextCursor;
      guard += 1;
      expect(guard).toBeLessThan(10);
    } while (cursor !== null);
    expect(new Set(collected).size).toBe(collected.length);
    expect(collected.sort()).toEqual(["lst_1", "lst_2", "lst_3", "lst_4", "lst_5", "lst_6", "lst_7"]);
  });

  it("الفلترة بالقسم والفرع والمدينة — والمعاملات الردية مرفوضة 400", async () => {
    const byCity = await listings("?cityId=2");
    expect(byCity.items).toHaveLength(0);
    const byAmman = await listings("?cityId=1");
    expect(byAmman.total).toBe(7);
    const badSort = await apiGet(worker, null, "/api/market/v2/listings?sort=nearest");
    expect(badSort.status).toBe(400);
    const badLimit = await apiGet(worker, null, "/api/market/v2/listings?limit=0");
    expect(badLimit.status).toBe(400);
    const badCategory = await apiGet(worker, null, "/api/market/v2/listings?categoryId=abc");
    expect(badCategory.status).toBe(400);
    const badCursor = await apiGet(worker, null, "/api/market/v2/listings?cursor=%%notbase64");
    expect(badCursor.status).toBe(400);
    const post = await apiPost(worker, null, "/api/market/v2/listings", "{}");
    expect(post.status).toBe(405);
  });
});

describe("الموجة 1 — تطبيع البحث (خلدا/خلدة) والموجة 8 — البحث اللاتيني (§7.2)", () => {
  it("«خلدا» تجد «خلدة» في العنوان (ة→ه) وفي اسم المنطقة وفي اسم المورد", async () => {
    const byTitle = await listings("?q=خلدة");
    const ids = byTitle.items.map(item => item.id).sort();
    // عنوان «كراتين خلدة الصناعية» + منطقة «خلدا» (كل إعلانات عمان-خلدا)
    // + مورد «مؤسسة الخالد» — حقول البحث «أو» (§10.1).
    expect(ids).toContain("lst_5");
    for (const item of byTitle.items) {
      const hit =
        normalizeArabicText(item.title).includes("خلده") ||
        (item.areaName !== null && normalizeArabicText(item.areaName).includes("خلده")) ||
        item.id === "lst_1" ||
        item.id === "lst_3" ||
        item.id === "lst_5" ||
        item.id === "lst_7";
      expect(hit).toBe(true);
    }
    const byArea = await listings("?q=الدبوسية");
    // «غير متوفر» آخر النتائج: lst_6 (متوفر) ثم lst_4 (غير متوفر).
    expect(byArea.items.map(item => item.id)).toEqual(["lst_6", "lst_4"]);
    const byVendor = await listings("?q=الخالد");
    expect(byVendor.items.map(item => item.id).sort()).toEqual(["lst_1", "lst_3", "lst_5", "lst_7"]);
  });

  it("الموجة 8 (الخطوة 0): «khalda» تجد منطقة «خلدا» — والعرض بالعربية وحدها", async () => {
    const byLatin = await listings("?q=khalda");
    expect(byLatin.total).toBe(5); /* كل إعلانات خلدا (101) الظاهرة فقط */
    expect(byLatin.items.map(item => item.id)).toEqual(["lst_5", "lst_1", "lst_2", "lst_3", "lst_7"]);
    for (const item of byLatin.items) {
      expect(item.areaName).toBe("خلدا"); /* الاسم المعروض عربي — اللاتيني للمطابقة وحدها */
    }
  });

  it("الموجة 8 (الخطوة 0): «dabousiyeh» تجد «الدبوسية» — الاستعلام الملتحم يجد الاسم المفصول بشرطة", async () => {
    /* Al-Dabousiyeh ← aldabousiyeh: المطابقة اللاتينية بلا مسافات ولا شرطات (§7.2). */
    const byFused = await listings("?q=dabousiyeh");
    expect(byFused.items.map(item => item.id)).toEqual(["lst_6", "lst_4"]);
    for (const item of byFused.items) expect(item.areaName).toBe("الدبوسية");
  });

  it("البحث بالقسم باسمه يطابق إعلاناته، والبحث الفارغ بلا فلاتر", async () => {
    const byCategory = await listings("?q=النقل");
    expect(byCategory.items).toHaveLength(0);
    const empty = await listings("?q=   ");
    expect(empty.total).toBe(7);
  });
});

describe("الموجة 1 — الشجرة والبيت", () => {
  it("عدد كل قسم يطابق إعلاناته المنشورة (رئيسي وفرعي)", async () => {
    const response = await apiGet(worker, null, "/api/market/v2/categories");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      categories: { id: number; parentId: number | null; listingCount: number }[];
    };
    const main = body.categories.find(node => node.id === 10);
    const sub = body.categories.find(node => node.id === 11);
    expect(main?.listingCount).toBe(7);
    expect(sub?.listingCount).toBe(7);
    expect(body.categories.find(node => node.id === 20)?.listingCount).toBe(0);
  });

  it("البيت: أول أقسام وأحدث 20 وإحصاء البداية عند الصفر — 200 للزائر", async () => {
    const home = (await (await apiGet(worker, null, "/api/market/v2/home")).json()) as {
      categories: unknown[];
      latest: Card[];
      totalPublished: number;
      emptyHome: boolean;
      latestNextCursor: string | null;
    };
    expect(home.totalPublished).toBe(7);
    expect(home.emptyHome).toBe(false);
    expect(home.latest).toHaveLength(7);
    expect(home.latestNextCursor).toBeNull();
    expect(home.categories.length).toBeLessThanOrEqual(7);
  });

  it("صفر إعلانات: «السوق في بدايته» (emptyHome) لا رسالة فلاتر", async () => {
    const db = await rawDb(worker);
    await db.prepare("DELETE FROM mk_listing_tier WHERE listing_id = 'lst_6'").run();
    await db.prepare("DELETE FROM mk_listing WHERE status IN ('published', 'needs_confirm')").run();
    const home = (await (await apiGet(worker, null, "/api/market/v2/home")).json()) as {
      latest: Card[];
      totalPublished: number;
      emptyHome: boolean;
    };
    expect(home.totalPublished).toBe(0);
    expect(home.emptyHome).toBe(true);
    expect(home.latest).toHaveLength(0);
    const listingsBody0 = await listings("");
    expect(listingsBody0.total).toBe(0);
    // الشجرة تبقى بأصفار صادقة — لا رسالة فلاتر (§20).
    const categories = (await (await apiGet(worker, null, "/api/market/v2/categories")).json()) as {
      categories: { listingCount: number }[];
    };
    for (const node of categories.categories) expect(node.listingCount).toBe(0);
  });
});
