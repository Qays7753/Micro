/**
 * أمر دفعة السيرفر 30/12/2026 — س3 (SYS-07): «الأكثر تواصلاً» بعدد
 * **الأشخاص** لا بعدد الأحداث. قرار المالك: كل شخص يُعدّ مرة واحدة لكل
 * إعلان في نافذة الثلاثين يوماً نفسها (COUNT(DISTINCT ce.identity_id))،
 * والمؤشر (cursor) يستعمل القيمة نفسها، وإحصاءات صاحب الإعلان لا تتغير.
 *
 * القبول: إعلان ضغطه شخص واحد عشر مرات يأتي بعد إعلان ضغطه شخصان مرة
 * واحدة. والتنقل بين الصفحات لا يكرر إعلاناً ولا يسقطه.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
const now = Date.parse("2026-12-22T10:00:00.000Z");
const DAY = 86_400_000;

beforeAll(async () => {
  worker = await startWorker();
  const db = await rawDb(worker);
  /* مراجع القائمة: مدينة ومنطقة وقسم وفرع (أنفس صُور الاختبار القائم —
   * القائمة تعرض المكونات المكتملة فقط). */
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
        "(11, 10, 'علب وصناديق كرتون', NULL, NULL, 'product', true, 1)",
    )
    .run();
  /* هويتان فقط: «العاشر» (شخص واحد) و«الاثنان» (شخصان). */
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES " +
        "('idt_p1','gs_p1','p1@b.c','الشخص الأول',1,1), ('idt_p2','gs_p2','p2@b.c','الشخص الثاني',1,1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        "('vnd_p1', 'idt_p1', 'مؤسسة الأول', 'manufacturer', 'verified', 'trusted', 1, 1), " +
        "('vnd_p2', 'idt_p2', 'مؤسسة الثاني', 'manufacturer', 'verified', 'trusted', 1, 1)",
    )
    .run();
  /* إعلانان منشوران — الترتيب بينهما بمفتاح «عدد الأشخاص» وحده. */
  for (const [id, vendor] of [
    ["lst_p_single", "vnd_p1"],
    ["lst_p_pair", "vnd_p2"],
  ] as const) {
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, price, " +
          "unit, min_qty, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, serves_city_ids, " +
          "payment_methods, city_id, area_id, status, published_at, created_at, updated_at) " +
          "VALUES (?, ?, 'product', 10, 11, ?, ?, 'fixed', '12.500', 'carton', 10, 'available', 'new', TRUE, 'deliver', '{1}', '{}', " +
          "'{cash}', 1, 101, 'published', ?, ?, ?)",
      )
      .bind(id, vendor, `إعلان ${id}`, `إعلان ${id}`, now - 1000, now - 2000, now - 2000)
      .run();
  }
  /* lst_p_single: عشر ضغطات من شخص واحد = شخص واحد. */
  for (let index = 0; index < 10; index += 1) {
    await db
      .prepare(
        "INSERT INTO mk_contact_event (identity_id, listing_id, channel, created_at) VALUES ('idt_p1', 'lst_p_single', 'call', ?)",
      )
      .bind(now - (index + 1) * 3_600_000)
      .run();
  }
  /* lst_p_pair: ضغطة من كل شخص من اثنين = شخصان. */
  await db
    .prepare(
      "INSERT INTO mk_contact_event (identity_id, listing_id, channel, created_at) VALUES ('idt_p1', 'lst_p_pair', 'call', ?)",
    )
    .bind(now - 2 * DAY)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_contact_event (identity_id, listing_id, channel, created_at) VALUES ('idt_p2', 'lst_p_pair', 'call', ?)",
    )
    .bind(now - 3 * DAY)
    .run();
}, 60_000);

afterAll(async () => {
  await worker.close();
});

interface Page {
  items: Array<{ id: string }>;
  nextCursor: string | null;
}

async function page(query: string): Promise<Page> {
  const response = await apiGet(worker, null, `/api/market/v2/listings${query}`);
  expect(response.status).toBe(200);
  return (await response.json()) as Page;
}

describe("س3 — SYS-07: «الأكثر تواصلاً» بعدد الأشخاص", () => {
  it("إعلان ضغطه شخصان مرة واحدة يسبق إعلاناً ضغطه شخص واحد عشر مرات", async () => {
    const body = await page("?sort=most_contacted&limit=20");
    const order = body.items.map(item => item.id);
    const pairIndex = order.indexOf("lst_p_pair");
    const singleIndex = order.indexOf("lst_p_single");
    expect(pairIndex).toBeGreaterThanOrEqual(0);
    expect(singleIndex).toBeGreaterThanOrEqual(0);
    expect(pairIndex).toBeLessThan(singleIndex);
  });

  it("نفس الشخص مضاعفاً لا يغيّر الترتيب: الضغطات العشر تقاس شخصاً واحداً", async () => {
    const db = await rawDb(worker);
    /* خمس ضغطات إضافية من الشخص نفسه على الإعلان «المفرد» — يبقى شخصاً واحداً. */
    for (let index = 0; index < 5; index += 1) {
      await db
        .prepare(
          "INSERT INTO mk_contact_event (identity_id, listing_id, channel, created_at) VALUES ('idt_p1', 'lst_p_single', 'call', ?)",
        )
        .bind(now - 20 * DAY - index * 3_600_000)
        .run();
    }
    const body = await page("?sort=most_contacted&limit=20");
    const order = body.items.map(item => item.id);
    expect(order.indexOf("lst_p_pair")).toBeLessThan(order.indexOf("lst_p_single"));
  });

  it("التنقل بين الصفحات لا يكرر إعلاناً ولا يسقطه", async () => {
    const collected: string[] = [];
    let cursor: string | null = null;
    let guard = 0;
    do {
      const query =
        cursor === null
          ? "?sort=most_contacted&limit=1"
          : `?sort=most_contacted&limit=1&cursor=${encodeURIComponent(cursor)}`;
      const body = await page(query);
      collected.push(...body.items.map(item => item.id));
      cursor = body.nextCursor;
      guard += 1;
      expect(guard).toBeLessThan(40);
    } while (cursor !== null);
    /* لا تكرار. */
    expect(new Set(collected).size).toBe(collected.length);
    /* ولا فقدان: الإعلانان موجودان. */
    expect(collected).toContain("lst_p_pair");
    expect(collected).toContain("lst_p_single");
  });
});
