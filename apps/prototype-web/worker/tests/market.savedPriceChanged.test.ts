/**
 * سوق-54 (أمر باقي السوق 27/12/2026): وسم «تغيّر السعر» في المحفوظة من
 * وقت تغيّر السعر نفسه (الكونسبت §13.1) — لا من وقت الحفظ: من حفظ قبل
 * 10 أيام وتغيّر السعر اليوم يرى الوسم، ومن تغيّر سعره قبل 8 أيام لا يراه.
 * والعمود يُكتب في التحديث السريع عند تغيّر السعر الفعلي وحده.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const DAY = 24 * 60 * 60 * 1000;
let worker: WorkerInstance;
let userCookie: string;
let vendorCookie: string;
let userIdentityId: string;
let vendorIdentityId: string;

beforeAll(async () => {
  worker = await startWorker();
  userCookie = (await signInAs(worker, { sub: "gs_pc_u", email: "pc-u@x.test", name: "مشتري محفوظة" }))
    .cookieHeader;
  vendorCookie = (await signInAs(worker, { sub: "gs_pc_v", email: "pc-v@x.test", name: "مورد تغيير السعر" }))
    .cookieHeader;
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT id, email FROM network_identity WHERE email IN ('pc-u@x.test','pc-v@x.test')")
    .all<{ id: string; email: string }>();
  userIdentityId = rows.results.find(row => row.email === "pc-u@x.test")!.id;
  vendorIdentityId = rows.results.find(row => row.email === "pc-v@x.test")!.id;
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  await db
    .prepare(
      "INSERT INTO mk_area (id, city_id, name_ar, name_latin, sort) VALUES (101, 1, 'خلدا', 'Khalda', 1)",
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
        "('vnd_pc', ?, 'مورد تغيير السعر', 'manufacturer', 'verified', 'trusted', 1, 1)",
    )
    .bind(vendorIdentityId)
    .run();
  const insertListing = async (id: string, title: string, price: string, priceChangedAt: number | null) => {
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, price, unit, min_qty, availability, condition, made_in_jordan, delivery_mode, city_id, area_id, status, published_at, last_confirmed_at, created_at, updated_at, price_changed_at) " +
          "VALUES (?, 'vnd_pc', 'product', 10, 11, ?, ?, 'fixed', ?, 'carton', 5, 'available', null, false, 'deliver', 1, 101, 'published', 100, 100, 1, 1, ?)",
      )
      .bind(id, title, `${title}`, price, priceChangedAt)
      .run();
  };
  const NOW = Date.now();
  /* أربعة إعلانات بنفس السعر الحالي (12.000) وسعر الحفظ (10.000) — الفرق
   * في وقت تغيّر السعر وحده: اليوم، قبل 8 أيام (خارج النافذة)، قبل الحفظ،
   * ولم يتغير أصلاً. */
  await insertListing("lst_pc_today", "كرتون اليوم", "12.000", NOW - 3_600_000);
  await insertListing("lst_pc_oldchg", "كرتون قديم التغيير", "12.000", NOW - 8 * DAY);
  await insertListing("lst_pc_before", "كرتون قبل الحفظ", "12.000", NOW - 12 * DAY);
  await insertListing("lst_pc_same", "كرتون بلا تغيير", "10.000", null);
  /* إعلان التحديث السريع كامل الصلاحية (نمط wave5) — التحقق يجري على
   * المحتوى المدمج كله فيجب أن يكون صالحاً من الأساس. */
  await db
    .prepare(
      "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
        "('med_pc_1', 'r2/med_pc_1', ?, 'market_listing_media', 'image/jpeg', 4, 'approved', 1)",
    )
    .bind(vendorIdentityId)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, description, description_norm, condition, price_mode, price, unit, min_qty, multiplier, availability, city_id, area_id, delivery_mode, deliver_city_ids, payment_methods, contact_phone, whatsapp_mode, contact_hours, status, published_at, last_confirmed_at, created_at, updated_at, price_changed_at) " +
        "VALUES ('lst_pc_quick', 'vnd_pc', 'product', 10, 11, 'كرتون التحديث السريع', 'كرتون التحديث السريع', 'وصف كامل للتحديث السريع.', 'وصف كامل', 'new', 'fixed', '10.000', 'carton', '5', '1', 'available', 1, 101, 'deliver', '{1}', '{cash}', '0770000000', 'none', '{\"always\":true}', 'published', 100, 100, 1, 1, null)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_pc_quick', 'med_pc_1', 0, 'cover')",
    )
    .run();
  /* الحفظ قبل 10 أيام بسعر 10.000 للجميع. */
  for (const id of ["lst_pc_today", "lst_pc_oldchg", "lst_pc_before", "lst_pc_same", "lst_pc_quick"]) {
    await db
      .prepare(
        "INSERT INTO mk_saved (identity_id, listing_id, created_at, price_at_save) VALUES (?, ?, ?, 10.0)",
      )
      .bind(userIdentityId, id, NOW - 10 * DAY)
      .run();
  }
});

afterAll(async () => {
  await worker.close();
});

describe("سوق-54 — وسم «تغيّر السعر» من وقت تغيّر السعر لا وقت الحفظ", () => {
  it("حفظ قبل 10 أيام وتغيير اليوم: الوسم يظهر — وتغيير قبل 8 أيام أو قبل الحفظ أو بلا تغيير: لا يظهر", async () => {
    const response = await apiGet(worker, userCookie, "/api/market/v2/saved");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { id: string; priceChanged: boolean }[] };
    const byId = new Map(body.items.map(item => [item.id, item.priceChanged]));
    expect(byId.get("lst_pc_today")).toBe(true);
    expect(byId.get("lst_pc_oldchg")).toBe(false);
    expect(byId.get("lst_pc_before")).toBe(false);
    expect(byId.get("lst_pc_same")).toBe(false);
  });

  it("التحديث السريع بتغيير سعر يكتب وقت التغيير — وبنفس السعر أو بلا سعر لا يُمس العمود", async () => {
    const before = await rawDb(worker);
    const quickListing = await before
      .prepare("SELECT price_changed_at, min_qty FROM mk_listing WHERE id = 'lst_pc_quick'")
      .first<{ price_changed_at: number | null; min_qty: string | null }>();
    expect(quickListing!.price_changed_at).toBeNull();
    /* تحديث بلا سعر (أقل طلب وحده) — العمود لا يُكتب. */
    const minOnly = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pc_quick/quick-update",
      { minQty: "8" },
    );
    expect(minOnly.status).toBe(200);
    const afterMin = await rawDb(worker);
    const minRow = await afterMin
      .prepare("SELECT price_changed_at, min_qty FROM mk_listing WHERE id = 'lst_pc_quick'")
      .first<{ price_changed_at: number | null; min_qty: string | null }>();
    expect(minRow!.price_changed_at).toBeNull();
    expect(minRow!.min_qty).not.toBe(quickListing!.min_qty);
    /* تغيير السعر الفعلي — العمود يُكتب الآن. */
    const changed = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pc_quick/quick-update",
      { price: "13.500" },
    );
    expect(changed.status).toBe(200);
    const afterChange = await rawDb(worker);
    const changedRow = await afterChange
      .prepare("SELECT price_changed_at, price::text AS price FROM mk_listing WHERE id = 'lst_pc_quick'")
      .first<{ price_changed_at: number | null; price: string }>();
    expect(changedRow!.price).toBe("13.500");
    expect(changedRow!.price_changed_at).not.toBeNull();
    expect(Number(changedRow!.price_changed_at)).toBeGreaterThan(Date.now() - 60_000);
    /* نفس السعر مرة ثانية — العمود لا يُلمس (القيمة القديمة تبقى). */
    const samePrice = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pc_quick/quick-update",
      { price: "13.500" },
    );
    expect(samePrice.status).toBe(200);
    const afterSame = await rawDb(worker);
    const sameRow = await afterSame
      .prepare("SELECT price_changed_at FROM mk_listing WHERE id = 'lst_pc_quick'")
      .first<{ price_changed_at: number | null }>();
    expect(sameRow!.price_changed_at).toBe(changedRow!.price_changed_at);
    /* والوسم صار ظاهراً في المحفوظة (تغيير بعد الحفظ وداخل النافذة). */
    const saved = await apiGet(worker, userCookie, "/api/market/v2/saved");
    const savedBody = (await saved.json()) as { items: { id: string; priceChanged: boolean }[] };
    expect(savedBody.items.find(item => item.id === "lst_pc_quick")!.priceChanged).toBe(true);
  });
});
