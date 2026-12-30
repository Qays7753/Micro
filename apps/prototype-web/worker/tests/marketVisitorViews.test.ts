/**
 * أمر دفعة السيرفر 30/12/2026 — س5 (SYS-64): مشاهدات **الزائر** تُحسب مرة
 * واحدة لكل إعلان في نافذة 24 ساعة (المسجّل وصاحب الإعلان كما هما).
 *
 * المفتاح: نوع خاص + تجزئة عنوان الاتصال مع User-Agent + معرّف الإعلان +
 * رقم النافذة (consumeRate في worker/ratelimit.ts والجدول rate_counter
 * القائم) — فلا يُحفظ العنوان ولا User-Agent خاماً أبداً. والتكرار يرجع
 * العدد الحالي بنجاح (لا 429).
 *
 * القبول: عشرة طلبات من الزائر نفسه تزيد العدد واحداً؛ وزائران مختلفان
 * يزيدانه اثنين؛ وبعد انتهاء النافذة يُحسب من جديد.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
const DAY = 86_400_000;

beforeAll(async () => {
  worker = await startWorker();
  const db = await rawDb(worker);
  /* startWorker يجرد الجداول — تُعاد بذور mk_settings الأربع (MK-16: القيم
   * من الإعدادات حصراً؛ غياب الصف خطأ تشغيلي صريح). */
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
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES " +
        "('idt_v1','gs_v1','v1@b.c','مورد المشاهدات',1,1)",
    )
    .run();
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  await db
    .prepare("INSERT INTO mk_area (id, city_id, name_ar, name_latin, sort) VALUES (101, 1, 'خلدا', NULL, 1)")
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
        "('vnd_v1', 'idt_v1', 'مورد المشاهدات', 'manufacturer', 'verified', 'trusted', 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, price, " +
        "unit, min_qty, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, serves_city_ids, " +
        "payment_methods, city_id, area_id, status, published_at, created_at, updated_at) " +
        "VALUES ('lst_v1', 'vnd_v1', 'product', 10, 11, 'إعلان المشاهدات', 'إعلان المشاهدات', 'fixed', '12.500', " +
        "'carton', 10, 'available', 'new', TRUE, 'deliver', '{1}', '{}', '{cash}', 1, 101, 'published', 1, 1, 1)",
    )
    .run();
}, 60_000);

afterAll(async () => {
  await worker.close();
});

const VISITOR_A = { "cf-connecting-ip": "203.0.113.10", "user-agent": "Mozilla/5.0 (visitor-a)" };
const VISITOR_B = { "cf-connecting-ip": "203.0.113.11", "user-agent": "Mozilla/5.0 (visitor-b)" };

async function view(headers: Record<string, string>): Promise<number> {
  const response = await apiPost(worker, null, "/api/market/v2/listing/lst_v1/view", {}, headers);
  expect(response.status).toBe(200);
  return ((await response.json()) as { views: number }).views;
}

describe("س5 — SYS-64: مشاهدات الزائر مرة واحدة لكل 24 ساعة", () => {
  it("عشرة طلبات من الزائر نفسه تزيد العدد واحداً فقط (بلا 429)", async () => {
    const first = await view(VISITOR_A);
    for (let index = 0; index < 9; index += 1) {
      expect(await view(VISITOR_A)).toBe(first);
    }
    const db = await rawDb(worker);
    const row = await db
      .prepare(
        "SELECT COALESCE(SUM(count), 0)::int AS total FROM mk_listing_view WHERE listing_id = 'lst_v1'",
      )
      .first<{ total: number }>();
    expect(Number(row!.total)).toBe(first);
  });

  it("زائران مختلفان يزيدان العدد اثنين", async () => {
    const before = await view(VISITOR_A);
    const afterB = await view(VISITOR_B);
    expect(afterB).toBe(before + 1);
    /* والزائر الثاني أيضاً مرة واحدة. */
    expect(await view(VISITOR_B)).toBe(afterB);
  });

  it("بعد انتهاء النافذة يُحسب من جديد", async () => {
    const db = await rawDb(worker);
    /* دفع نافذة العدّاد إلى الماضي — فالطلب التالي يفتح نافذة جديدة. */
    const row = await db
      .prepare("SELECT bucket FROM rate_counter WHERE bucket LIKE 'market-visitor-view:%lst_v1%' LIMIT 1")
      .first<{ bucket: string }>();
    expect(row).not.toBeNull();
    await db
      .prepare("UPDATE rate_counter SET window_start = window_start - ? WHERE bucket = ?")
      .bind(DAY * 2, row!.bucket)
      .run();
    const before = await view(VISITOR_A);
    const after = await view(VISITOR_A);
    /* الطلب الأول بعد انتهاء النافذة أعاد العدّ (نافذة جديدة) ثم ثبت. */
    expect(after).toBe(before);
    const total = await db
      .prepare(
        "SELECT COALESCE(SUM(count), 0)::int AS total FROM mk_listing_view WHERE listing_id = 'lst_v1'",
      )
      .first<{ total: number }>();
    expect(Number(total!.total)).toBeGreaterThanOrEqual(3);
  });

  it("لا يُحفظ العنوان ولا User-Agent خاماً في مفاتيح العدّاد", async () => {
    const db = await rawDb(worker);
    const rows = (await db
      .prepare("SELECT bucket FROM rate_counter WHERE bucket LIKE 'market-visitor-view:%'")
      .all()) as { results: Array<{ bucket: string }> };
    for (const row of rows.results) {
      expect(row.bucket).not.toContain("203.0.113");
      expect(row.bucket).not.toContain("Mozilla");
    }
  });
});
