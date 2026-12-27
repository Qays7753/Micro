/**
 * سوق-49 (أمر باقي السوق 27/12/2026): ترويسة ذاكرة واحدة لكل رد سوق —
 * والقرار حسب وجود جلسة في الطلب، لا حسب نوع الفلتر.
 * - الزائر: عام (public, max-age) — وترويسة Cache-Control واحدة لا قيمتان
 *   معاً (كانت «no-store» من الأساس تُدمج مع «public, max-age=60» بحالة
 *   أحرف مختلفة).
 * - المسجل: «private, no-store» — فلا تختلط ترتيبات «الأقرب» بين
 *   مستخدمين بمدينتين مختلفتين على الرابط نفسه، ولا يقرأ صاحب الإعلان
 *   تفاصيله من ذاكرة بعد تعديل سعره.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { normalizeArabicText } from "../domain/marketText.ts";

let worker: WorkerInstance;
let cookieA: string;
let cookieB: string;

beforeAll(async () => {
  worker = await startWorker();
  cookieA = (await signInAs(worker, { sub: "gs_a", email: "a@cache.test", name: "مستعمل عمان" }))
    .cookieHeader;
  cookieB = (await signInAs(worker, { sub: "gs_b", email: "b@cache.test", name: "مستعمل إربد" }))
    .cookieHeader;
  const db = await rawDb(worker);
  /* الترحيل يبذر mk_settings لكن startWorker يجرد الجداول — تُعاد البذور
   * هنا (نمط wave3) لأن نقطة التفاصيل تقرأ الإعدادات حصراً. */
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
  ] as const) {
    await db
      .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(key, value)
      .run();
  }
  const rows = await db
    .prepare("SELECT id, email FROM network_identity WHERE email IN ('a@cache.test','b@cache.test')")
    .all<{ id: string; email: string }>();
  const idA = rows.results.find(row => row.email === "a@cache.test")!.id;
  const idB = rows.results.find(row => row.email === "b@cache.test")!.id;
  await db
    .prepare(
      "INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1), (2, 'إربد', 'Irbid', 2)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_area (id, city_id, name_ar, name_latin, sort) VALUES (101, 1, 'خلدا', 'Khalda', 1), (103, 2, 'الشط', 'Al-Shatt', 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'علب وصناديب كرتون', NULL, NULL, 'product', true, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        "('vnd_1', ?, 'مؤسسة الخالد', 'manufacturer', 'verified', 'trusted', 1, 1), " +
        "('vnd_2', ?, 'شركة الشرق', 'distributor', 'none', 'new', 1, 1)",
    )
    .bind(idA, idB)
    .run();
  const insertListing = async (
    id: string,
    vendor: string,
    title: string,
    price: string,
    cityId: number,
    areaId: number,
  ) => {
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, price, unit, min_qty, availability, condition, made_in_jordan, delivery_mode, city_id, area_id, status, published_at, created_at, updated_at) " +
          "VALUES (?, ?, 'product', 10, 11, ?, ?, 'fixed', ?, 'carton', 10, 'available', null, false, 'deliver', ?, ?, 'published', 100, 1, 1)",
      )
      .bind(id, vendor, title, normalizeArabicText(title), price, cityId, areaId)
      .run();
  };
  await insertListing("lst_amman", "vnd_1", "كرتون شحن عمان", "12.500", 1, 101);
  await insertListing("lst_irbid", "vnd_2", "كرتون شحن إربد", "13.000", 2, 103);
  // «منطقتي» على الخادم: عمان للمسجل الأول وإربد للثاني (MK-13).
  await db
    .prepare(
      "INSERT INTO mk_user_location (identity_id, city_id, area_id, updated_at) VALUES (?, 1, 101, 1), (?, 2, 103, 1)",
    )
    .bind(idA, idB)
    .run();
});

afterAll(async () => {
  await worker.close();
});

describe("سوق-49 — ترويسة ذاكرة واحدة والخاصة بالجلسة للمسجل", () => {
  it("الزائر: ترويسة عامة واحدة بلا قيمتين معاً على الشبكة والتفاصيل والرئيسية", async () => {
    const browse = await apiGet(worker, null, "/api/market/v2/listings?sort=newest");
    expect(browse.status).toBe(200);
    expect(browse.headers.get("cache-control")).toBe("public, max-age=60");
    const detail = await apiGet(worker, null, "/api/market/v2/listing/lst_amman");
    expect(detail.status).toBe(200);
    expect(detail.headers.get("cache-control")).toBe("public, max-age=60");
    const home = await apiGet(worker, null, "/api/market/v2/home");
    expect(home.status).toBe(200);
    expect(home.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it("المسجل: «private, no-store» واحدة على الشبكة والرئيسية والتفاصيل", async () => {
    const browse = await apiGet(worker, cookieA, "/api/market/v2/listings?sort=newest");
    expect(browse.status).toBe(200);
    expect(browse.headers.get("cache-control")).toBe("private, no-store");
    const home = await apiGet(worker, cookieA, "/api/market/v2/home");
    expect(home.status).toBe(200);
    expect(home.headers.get("cache-control")).toBe("private, no-store");
    const detail = await apiGet(worker, cookieA, "/api/market/v2/listing/lst_amman");
    expect(detail.status).toBe(200);
    expect(detail.headers.get("cache-control")).toBe("private, no-store");
  });

  it("مستخدمان بمدينتين مختلفتين على الرابط نفسه: كل واحد يرى ترتيب «الأقرب» له", async () => {
    const sameUrl = "/api/market/v2/listings?sort=nearest";
    const first = await apiGet(worker, cookieA, sameUrl);
    expect(first.status).toBe(200);
    const itemsA = (await first.json()) as { items: { id: string }[] };
    expect(itemsA.items.map(item => item.id)).toEqual(["lst_amman", "lst_irbid"]);
    const second = await apiGet(worker, cookieB, sameUrl);
    expect(second.status).toBe(200);
    const itemsB = (await second.json()) as { items: { id: string }[] };
    expect(itemsB.items.map(item => item.id)).toEqual(["lst_irbid", "lst_amman"]);
  });

  it("تعديل السعر ثم فتح الإعلان من صاحبه: السعر الجديد فوراً", async () => {
    const before = await apiGet(worker, cookieA, "/api/market/v2/listing/lst_amman");
    expect((await before.json()) as { price: string }).toMatchObject({ price: "12.500" });
    const db = await rawDb(worker);
    await db.prepare("UPDATE mk_listing SET price = 14.750, updated_at = 2 WHERE id = 'lst_amman'").run();
    const after = await apiGet(worker, cookieA, "/api/market/v2/listing/lst_amman");
    expect(after.status).toBe(200);
    expect((await after.json()) as { price: string }).toMatchObject({ price: "14.750" });
  });
});
