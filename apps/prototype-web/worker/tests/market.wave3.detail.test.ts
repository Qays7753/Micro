/**
 * سوق Micro v2 — الموجة 3 (أمر docs/market/orders/wave-3.md الخطوتان 1 و5):
 * قبول نطاق التفاصيل والتواصل على العامل الحقيقي (PostgreSQL):
 * - التفاصيل العامة كاملة لـM-09 **ولا رقم اتصال في أي حقل** (§18.3)،
 *   والمشابهة ببطاقات الشبكة نفسها من القسم الفرعي نفسه.
 * - غير المنشور (مسودة/مخفي/محذوف) 410، والمفقود 404؛ وعرض المالك يعمل
 *   لمالكه وحده (403 لغيره) مع الإحصاءات 7/30 (مشاهدات واتصال وواتساب
 *   وحفظ).
 * - المشاهدات تزيد بكل ضغطة وتبقى مجموع النافذة (market.view_count_window_days).
 * - التواصل يسجّل الحدث في mk_contact_event الموحد (MK-15)، ويعيد الرقم
 *   ورقم واتساب والقناة المفضلة والرسالة الجاهزة (10.1) مع جملة الكمية
 *   بقاعدة الوحدة (3.6)، ويحترم حد الموردين المختلفين اليوم من
 *   mk_settings (429 عند تجاوزه — والمورد المحسوب سابقاً لا يُحصب مرتين).
 * - الحفظ يبدّل ويحفظ السعر وقت الحفظ؛ البلاغ مرة واحدة لكل إعلان لكل
 *   حساب و«سبب آخر» بلا تفاصيل 400؛ نصيحة الأمان تُقرأ وتُسجّل مرة؛
 *   الوصولية صف واحد لكل يوم و«لا» تُلزم سبباً من الأربعة.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let ownerCookie: string;
let ownerIdentityId: string;
let shopperCookie: string;
let shopperIdentityId: string;

const HOUR = 3_600_000;

async function identityOf(db: Awaited<ReturnType<typeof rawDb>>, email: string): Promise<string> {
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row === null) throw new Error("no identity seeded");
  return row.id;
}

beforeAll(async () => {
  worker = await startWorker();
  ownerCookie = (await signInAs(worker, { sub: "w3-owner", email: "w3-owner@example.test" })).cookieHeader;
  shopperCookie = (await signInAs(worker, { sub: "w3-shopper", email: "w3-shopper@example.test" }))
    .cookieHeader;
  const db = await rawDb(worker);
  /* الترحيل يبذر mk_settings لكن startWorker يجرد الجداول — تُعاد البذور
   * الأربع هنا (MK-16: القيم من الإعدادات حصراً). */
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
  ownerIdentityId = await identityOf(db, "w3-owner@example.test");
  shopperIdentityId = await identityOf(db, "w3-shopper@example.test");
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES " +
        "('idt_v2','gs_v2','v2@x.y','شركة الشرق',1,1), ('idt_v3','gs_v3','v3@x.y','مؤسسة النور',1,1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1), (2, 'إربد', 'Irbid', 2)",
    )
    .run();
  await db.prepare("INSERT INTO mk_area (id, city_id, name_ar, sort) VALUES (101, 1, 'خلدا', 1)").run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'علب وصناديب كرتون', NULL, NULL, 'product', true, 1)",
    )
    .run();
  await db.prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (1, 10, 'المادة', 1)").run();
  await db
    .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (311, 1, 'كرتون', 1)")
    .run();
  /* المورد الأول هو المالك المسجّل نفسه، والثاني والثالث لأصنام أخرى. */
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        `('vnd_1', '${ownerIdentityId}', 'مؤسسة الخالد', 'manufacturer', 'verified', 'trusted', 1, 1), ` +
        "('vnd_2', 'idt_v2', 'شركة الشرق', 'distributor', 'none', 'new', 1, 1), " +
        "('vnd_3', 'idt_v3', 'مؤسسة النور', 'importer', 'none', 'new', 1, 1)",
    )
    .run();
  /* إعلان كامل المنشور: ثابت السعر، واتساب نفس الرقم، القناة المفضلة الاتصال. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, " +
        "unit, min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, " +
        "payment_methods, city_id, area_id, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
        "description, status, published_at, created_at, updated_at) VALUES " +
        "('lst_a', 'vnd_1', 'product', 10, 11, 'كراتين شحن مضلعة 40×30 سم', 'fixed', '12.500', 'carton', 10, 10, " +
        "'available', 'new', true, 'deliver', ARRAY[1,2]::int[], ARRAY['cash','cliq_transfer']::text[], 1, 101, " +
        "'0791234567', 'same', 'call', '{\"always\":true}', 'كراتين مضلعة بقياسات دقيقة، تجهيز خلال يومين.', " +
        "'published', 1735000000000, 1, 1)",
    )
    .run();
  /* حسب الكمية: شريحتان بلا واتساب أصلاً. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, " +
        "unit, min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, " +
        "payment_methods, city_id, area_id, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
        "description, status, published_at, created_at, updated_at) VALUES " +
        "('lst_t', 'vnd_1', 'product', 10, 11, 'حافظات كرتون مقوى', 'tiered', 'carton', 10, 5, 'available', 'new', " +
        "false, 'deliver', ARRAY[1]::int[], ARRAY['cash']::text[], 1, 101, '0791112223', 'none', 'call', " +
        "'{\"always\":true}', 'حافظات بأنواع متعددة.', 'published', 1736000000000, 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price, sort) VALUES " +
        "('t1', 'lst_t', 10, '0.500', 0), ('t2', 'lst_t', 50, '0.450', 1)",
    )
    .run();
  /* السعر عند التواصل مع ملاحظة المورد. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price_note, " +
        "unit, min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, " +
        "payment_methods, city_id, area_id, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
        "description, status, published_at, created_at, updated_at) VALUES " +
        "('lst_g', 'vnd_2', 'product', 10, 11, 'أكياس فاكيوم', 'contact', 'السعر حسب الكمية والمقاس.', 'pack', 1, 1, " +
        "'available', 'new', false, 'pickup', NULL, ARRAY['cash']::text[], 1, 101, '0781234567', 'other', " +
        "'whatsapp', '{\"always\":true}', 'أكياس بأحجام مختلفة.', 'published', 1737000000000, 1, 1)",
    )
    .run();
  await db.prepare("UPDATE mk_listing SET whatsapp_phone = '0787654321' WHERE id = 'lst_g'").run();
  /* شقيقا المشابهة، وواحد لكل مورد ثانٍ وثالث لاختبار الحد. */
  for (const id of ["lst_y", "lst_z"]) {
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, unit, " +
          "min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, " +
          "payment_methods, city_id, area_id, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
          "description, status, published_at, created_at, updated_at) VALUES " +
          `('${id}', 'vnd_1', 'product', 10, 11, 'شقيق ${id}', 'fixed', '10.000', 'carton', 5, 5, 'available', 'new', false, ` +
          "'deliver', NULL, ARRAY['cash']::text[], 1, 101, '0790000000', 'none', 'call', '{\"always\":true}', " +
          "'وصف قصير.', 'published', 1738000000000, 1, 1)",
      )
      .run();
  }
  for (const [id, vendor, phone] of [
    ["lst_x", "vnd_2", "0792223334"],
    ["lst_n", "vnd_3", "0793334445"],
  ] as const) {
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, unit, " +
          "min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, " +
          "payment_methods, city_id, area_id, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
          "description, status, published_at, created_at, updated_at) VALUES " +
          `('${id}', '${vendor}', 'product', 10, 11, 'إعلان ${id}', 'fixed', '9.000', 'carton', 5, 5, 'available', 'new', false, ` +
          `'deliver', NULL, ARRAY['cash']::text[], 1, 101, '${phone}', 'none', 'call', '{\"always\":true}', ` +
          "'وصف قصير.', 'published', 1739000000000, 1, 1)",
      )
      .run();
  }
  /* مسودة ومخفي وبيانات خيارات ووسائط وخصائص للإعلان الأول. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, " +
        "unit, min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, payment_methods, " +
        "city_id, area_id, contact_phone, whatsapp_mode, preferred_channel, contact_hours, status, " +
        "published_at, created_at, updated_at) VALUES " +
        "('lst_d', 'vnd_1', 'product', 10, 11, 'مسودة لا تُرى', 'fixed', '5.000', 'carton', 1, 1, 'available', " +
        "'new', false, 'deliver', ARRAY['cash']::text[], 1, 101, '0791234567', 'none', 'call', '{\"always\":true}', " +
        "'draft', NULL, 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, " +
        "unit, min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, payment_methods, " +
        "city_id, area_id, contact_phone, whatsapp_mode, preferred_channel, contact_hours, status, " +
        "published_at, created_at, updated_at) VALUES " +
        "('lst_h', 'vnd_1', 'product', 10, 11, 'مخفي لعدم التأكيد', 'fixed', '5.000', 'carton', 1, 1, 'available', " +
        "'new', false, 'deliver', ARRAY['cash']::text[], 1, 101, '0791234567', 'none', 'call', '{\"always\":true}', " +
        "'hidden', 1734000000000, 1, 1)",
    )
    .run();
  await db
    .prepare("INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES ('lst_a', 311)")
    .run();
  for (const [id, name, price, minQty] of [
    ["opt_1", "مقاس 40×30", "13.500", "20"],
    ["opt_2", "مقاس 50×40", "15.000", "10"],
  ] as const) {
    await db
      .prepare(
        "INSERT INTO mk_listing_option (id, listing_id, name, price, min_qty, availability, sort) VALUES " +
          `('${id}', 'lst_a', '${name}', ${price}, ${minQty}, 'available', 0)`,
      )
      .run();
  }
  await db
    .prepare(
      "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
        `('med_1', 'r2/med_1', '${ownerIdentityId}', 'market_listing_media', 'image/jpeg', 4, 'approved', 1), ` +
        `('med_2', 'r2/med_2', '${ownerIdentityId}', 'market_listing_media', 'image/jpeg', 4, 'approved', 1)`,
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES " +
        "('lst_a', 'med_1', 0, 'cover'), ('lst_a', 'med_2', 1, 'gallery')",
    )
    .run();
  /* مشاهدات واتصالات وأحداث سابقة للتحقق من الإحصاءات والنوافذ. */
  const now = Date.now();
  await db
    .prepare("INSERT INTO mk_listing_view (listing_id, day, count) VALUES ('lst_a', CURRENT_DATE, 41)")
    .run();
  await db
    .prepare(
      "INSERT INTO mk_contact_event (identity_id, listing_id, channel, created_at) VALUES " +
        `('idt_v2', 'lst_a', 'call', ${now - HOUR}), ('idt_v2', 'lst_a', 'whatsapp', ${now - 2 * HOUR})`,
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_saved (identity_id, listing_id, created_at, price_at_save) VALUES " +
        `('idt_v2', 'lst_a', ${now - HOUR}, '12.000')`,
    )
    .run();
});

afterAll(async () => {
  await worker.close();
});

async function getDetail(listingId: string): Promise<Record<string, unknown>> {
  const response = await apiGet(worker, null, `/api/market/v2/listing/${listingId}`);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

describe("الموجة 3 — التفاصيل العامة (M-09) بلا رقم في أي حقل", () => {
  it("الحمولة كاملة ولا تحمل رقم الاتصال في أي حقل، والوسوم والمصنفات كما زُرعت", async () => {
    const detail = await getDetail("lst_a");
    expect(JSON.stringify(detail)).not.toContain("0791234567");
    expect(detail.id).toBe("lst_a");
    expect(detail.title).toBe("كراتين شحن مضلعة 40×30 سم");
    expect(detail.subcategoryName).toBe("علب وصناديب كرتون");
    expect(detail.mainCategoryIcon).toBe("Package");
    expect(detail.condition).toBe("new");
    expect(detail.madeInJordan).toBe(true);
    expect(detail.freshness).toBeNull();
    expect(detail.priceMode).toBe("fixed");
    expect(detail.price).toBe("12.500");
    expect(detail.unitId).toBe("carton");
    expect(detail.minQty).toBe("10");
    expect(detail.multiplier).toBe("10");
    expect(detail.availability).toBe("available");
    expect(detail.deliveryMode).toBe("deliver");
    expect(detail.deliverCities).toEqual([
      { id: 1, name: "عمان" },
      { id: 2, name: "إربد" },
    ]);
    expect(detail.paymentMethods).toEqual(["cash", "cliq_transfer"]);
    expect(detail.contactHours).toEqual({ always: true, days: null, from: null, to: null });
    expect(detail.availableNow).toBe(true);
    expect(detail.areaName).toBe("خلدا");
    expect(detail.cityName).toBe("عمان");
    const vendor = detail.vendor as Record<string, unknown>;
    expect(vendor.displayName).toBe("مؤسسة الخالد");
    expect(vendor.verified).toBe(true);
    expect(vendor.vendorType).toBe("manufacturer");
    expect(vendor.otherPublishedCount).toBe(3);
    expect(detail.gallery).toEqual([
      { mediaId: "med_1", url: "/api/media/med_1" },
      { mediaId: "med_2", url: "/api/media/med_2" },
    ]);
    expect(detail.options).toHaveLength(2);
    expect((detail.options as Record<string, unknown>[])[0]).toMatchObject({
      id: "opt_1",
      name: "مقاس 40×30",
      price: "13.500",
      minQty: "20",
      availability: "available",
    });
    expect(detail.properties).toEqual([{ name: "المادة", value: "كرتون" }]);
    expect(detail.description).toBe("كراتين مضلعة بقياسات دقيقة، تجهيز خلال يومين.");
  });

  it("المشاهدات مجموع النافذة (41 المزروعة + ما يزيد لاحقاً)، وتنبيه الحداثة للقديم الوحيد", async () => {
    const detail = await getDetail("lst_a");
    expect(detail.views).toBe(41);
    const tiered = await getDetail("lst_t");
    expect(tiered.tiers).toEqual([
      { fromQty: "10", unitPrice: "0.500" },
      { fromQty: "50", unitPrice: "0.450" },
    ]);
    const contact = await getDetail("lst_g");
    expect(contact.priceMode).toBe("contact");
    expect(contact.price).toBeNull();
    expect(contact.priceNote).toBe("السعر حسب الكمية والمقاس.");
  });

  it("غير المنشور 410 بنمط «لم يعد متاحاً» والمفقود 404", async () => {
    for (const id of ["lst_d", "lst_h"]) {
      const response = await apiGet(worker, null, `/api/market/v2/listing/${id}`);
      expect(response.status).toBe(410);
      const body = (await response.json()) as { error?: { code?: string; details?: { reason?: string } } };
      expect(body.error?.code).toBe("gone");
      expect(body.error?.details?.reason).toBe("listing_unavailable");
    }
    const missing = await apiGet(worker, null, "/api/market/v2/listing/nope");
    expect(missing.status).toBe(404);
  });

  it("المشابهة من القسم الفرعي نفسه ببطاقات الشبكة، بلا الإعلان نفسه", async () => {
    const response = await apiGet(worker, null, "/api/market/v2/listing/lst_a/similar");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { id: string; title: string }[] };
    const ids = body.items.map(item => item.id);
    expect(ids).not.toContain("lst_a");
    expect(ids).toContain("lst_y");
    expect(ids).toContain("lst_z");
    expect(ids).toContain("lst_x");
    expect(body.items.length).toBeLessThanOrEqual(10);
  });
});

describe("الموجة 3 — عرض المالك وإحصاءاته 7/30", () => {
  it("لمالكه وحده: 403 لغير المالك و401 للزائر", async () => {
    const ownerResponse = await apiGet(worker, ownerCookie, "/api/market/v2/listing/lst_a/owner");
    expect(ownerResponse.status).toBe(200);
    const body = (await ownerResponse.json()) as Record<string, unknown>;
    expect(body.status).toBe("published");
    const stats = body.stats as Record<string, Record<string, number>>;
    expect(stats.days7.calls).toBe(1);
    expect(stats.days7.whatsapp).toBe(1);
    expect(stats.days30.calls).toBe(1);
    expect(stats.days7.saves).toBe(1);
    expect(stats.days7.views).toBe(41);
    const other = await apiGet(worker, shopperCookie, "/api/market/v2/listing/lst_a/owner");
    expect(other.status).toBe(403);
    const guest = await apiGet(worker, null, "/api/market/v2/listing/lst_a/owner");
    expect(guest.status).toBe(401);
  });

  it("المالك يرى مسودته بأي حالة والسبب مع الشارة", async () => {
    const response = await apiGet(worker, ownerCookie, "/api/market/v2/listing/lst_d/owner");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe("draft");
  });
});

describe("الموجة 3 — المشاهدات والحداثة", () => {
  it("POST view يزيد عدّاد اليوم ويعيد مجموع النافذة للزائر كذلك", async () => {
    /* تعديل موثق (أمر دفعة السيرفر 30/12/2026 — س5/SYS-64): كان الاختبار
     * يثبت أن ضغطتين من الزائر نفسه تزيدان العدد اثنين، وقرار المالك صار
     * «الزائر يُحسب مرة واحدة لكل إعلان في 24 ساعة» — فالضغطة الثانية من
     * الزائر نفسه تعيد العدد نفسه (والسلوك الجديد كامل يُثبت في
     * marketVisitorViews.test.ts: عشرة طلبات = 1، وزائران = 2، ونافذة
     * جديدة تُحسب من جديد). */
    const first = await apiPost(worker, null, "/api/market/v2/listing/lst_y/view", {});
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { views: number };
    expect(firstBody.views).toBe(1);
    const second = await apiPost(worker, null, "/api/market/v2/listing/lst_y/view", {});
    const secondBody = (await second.json()) as { views: number };
    expect(secondBody.views).toBe(1);
  });
});

describe("الموجة 3 — التواصل (MK-15/MK-17)", () => {
  it("يسجّل الحدث ويعيد الرقم والقناة المفضلة والرسالة الجاهزة مع جملة الكمية بقاعدة الوحدة", async () => {
    const call = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_a/contact", {
      channel: "call",
    });
    expect(call.status).toBe(200);
    const body = (await call.json()) as Record<string, unknown>;
    expect(body.phone).toBe("0791234567");
    expect(body.whatsappPhone).toBe("0791234567");
    expect(body.preferredChannel).toBe("call");
    expect(String(body.message)).toContain("كراتين شحن مضلعة 40×30 سم");
    expect(String(body.message)).toContain("/market/listing/lst_a");
    /* مهلة M-15 من الإعدادات لا من ثابت (MK-16) — في استجابة التواصل. */
    expect(body.reachabilityAfterMs).toBe(30000);
    const qtyFew = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_a/contact", {
      channel: "whatsapp",
      qty: 5,
    });
    /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ8): النص المعتمد بالفصحى —
     * الاختبار بالنص الكامل بعد تعبئة القيم (قرار المالك يلغي استثناء
     * لهجة الكلام). */
    const listingRow = await (
      await rawDb(worker)
    )
      .prepare("SELECT listing_no FROM mk_listing WHERE id = 'lst_a'")
      .first<{ listing_no: number }>();
    const readyMessage = `مرحباً، اطلعت على إعلانك "كراتين شحن مضلعة 40×30 سم" (الإعلان ${Number(listingRow!.listing_no)}) في سوق Micro، وأرغب في الاستفسار عنه. http://mf.local/market/listing/lst_a`;
    expect(String(body.message)).toBe(readyMessage);
    expect(String(body.message)).not.toMatch(/شفت|حابب|بدي|هاد /);
    expect(String(((await qtyFew.json()) as Record<string, unknown>).message)).toBe(
      `${readyMessage} الكمية المطلوبة تقريباً 5 كراتين.`,
    );
    const qtyMany = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_a/contact", {
      channel: "call",
      qty: 20,
    });
    expect(String(((await qtyMany.json()) as Record<string, unknown>).message)).toContain(
      "تقريباً 20 كرتونة",
    );
    const db = await rawDb(worker);
    const events = await db
      .prepare("SELECT channel FROM mk_contact_event WHERE identity_id = ? AND listing_id = ? ORDER BY id")
      .bind(shopperIdentityId, "lst_a")
      .all<{ channel: string }>();
    expect(events.results.map(event => event.channel)).toEqual(["call", "whatsapp", "call"]);
  });

  it("سوق-80: whatsapp_mode الفارغ والمجهول مثل none — لا زر واتساب ولا قناة واتساب", async () => {
    const db = await rawDb(worker);
    /* القيمة الفارغة (NULL — القيد لا يسجل سلسلة فارغة): التفاصيل بلا زر
     * واتساب، وقناة واتساب مرفوضة مثل none. */
    await db.prepare("UPDATE mk_listing SET whatsapp_mode = NULL WHERE id = 'lst_t'").run();
    const emptyDetail = await getDetail("lst_t");
    expect(emptyDetail.hasWhatsapp).toBe(false);
    const emptyContact = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_t/contact", {
      channel: "whatsapp",
    });
    expect(emptyContact.status).toBe(400);
    /* والقيمة المعروفة same تبقى متاحة. */
    await db.prepare("UPDATE mk_listing SET whatsapp_mode = 'same' WHERE id = 'lst_t'").run();
    const sameDetail = await getDetail("lst_t");
    expect(sameDetail.hasWhatsapp).toBe(true);
    await db.prepare("UPDATE mk_listing SET whatsapp_mode = 'none' WHERE id = 'lst_t'").run();
  });

  it("واتساب لإعلان لا واتساب له 400، والقناة الرديئة 400، والكمية الرديئة 400", async () => {
    const whatsapp = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_t/contact", {
      channel: "whatsapp",
    });
    expect(whatsapp.status).toBe(400);
    const badChannel = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_a/contact", {
      channel: "sms",
    });
    expect(badChannel.status).toBe(400);
    const badQty = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_a/contact", {
      channel: "call",
      qty: -1,
    });
    expect(badQty.status).toBe(400);
    const guest = await apiPost(worker, null, "/api/market/v2/listing/lst_a/contact", { channel: "call" });
    expect(guest.status).toBe(401);
  });

  it("الحد اليومي للموردين المختلفين من mk_settings: 429 عند تجاوزه، والمورد المحسوب لا يُحصب مرتين", async () => {
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE mk_settings SET value = '2' WHERE key = 'market.contact_daily_distinct_vendors'")
      .run();
    try {
      const first = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_a/contact", {
        channel: "call",
      });
      expect(first.status).toBe(200);
      const second = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_g/contact", {
        channel: "call",
      });
      expect(second.status).toBe(200);
      const third = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_n/contact", {
        channel: "call",
      });
      expect(third.status).toBe(429);
      const body = (await third.json()) as { error?: { details?: { reason?: string; message?: string } } };
      expect(body.error?.details?.reason).toBe("contact_daily_limit");
      expect(body.error?.details?.message).toContain("حد التواصل اليومي");
      /* إعادة التواصل مع مورد محسوب سابقاً اليوم مسموحة (لا مورداً جديداً). */
      const again = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_a/contact", {
        channel: "call",
      });
      expect(again.status).toBe(200);
      /* الضغطة المرفوضة لم تُسجّل حدثاً. */
      const events = await db
        .prepare(
          "SELECT COUNT(*)::int AS n FROM mk_contact_event WHERE identity_id = ? AND listing_id = 'lst_n'",
        )
        .bind(shopperIdentityId)
        .first<{ n: number }>();
      expect(Number(events?.n ?? 0)).toBe(0);
    } finally {
      await db
        .prepare("UPDATE mk_settings SET value = '50' WHERE key = 'market.contact_daily_distinct_vendors'")
        .run();
    }
  });
});

describe("الموجة 3 — الحفظ مع سعر الوقت", () => {
  it("يبديل الحفظ ويحفظ السعر وقت الحفظ ويعيد الحالة والعدد", async () => {
    const state = await apiGet(worker, shopperCookie, "/api/market/v2/listing/lst_z/saved");
    const stateBody = (await state.json()) as { saved: boolean };
    expect(stateBody.saved).toBe(false);
    const save = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_z/saved", {});
    expect(save.status).toBe(200);
    const saveBody = (await save.json()) as { saved: boolean; count: number };
    expect(saveBody.saved).toBe(true);
    expect(saveBody.count).toBe(1);
    const db = await rawDb(worker);
    const row = await db
      .prepare(
        "SELECT price_at_save::text AS price FROM mk_saved WHERE identity_id = ? AND listing_id = 'lst_z'",
      )
      .bind(shopperIdentityId)
      .first<{ price: string }>();
    expect(row?.price).toBe("10.000");
    const unsave = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_z/saved", {});
    const unsaveBody = (await unsave.json()) as { saved: boolean; count: number };
    expect(unsaveBody.saved).toBe(false);
    expect(unsaveBody.count).toBe(0);
    const guest = await apiPost(worker, null, "/api/market/v2/listing/lst_z/saved", {});
    expect(guest.status).toBe(401);
  });
});

describe("الموجة 3 — البلاغ (M-14)", () => {
  it("«سبب آخر» بلا تفاصيل 400، والبلاغ مرة واحدة و409 عند التكرار، ولا يغيّر الإعلان", async () => {
    const missing = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_y/report", {
      reason: "other",
    });
    expect(missing.status).toBe(400);
    const bad = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_y/report", {
      reason: "nonsense",
    });
    expect(bad.status).toBe(400);
    const first = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_y/report", {
      reason: "spam",
      details: "تكرار مزعج",
    });
    expect(first.status).toBe(201);
    const second = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_y/report", {
      reason: "fraud",
    });
    expect(second.status).toBe(409);
    const db = await rawDb(worker);
    const reports = await db
      .prepare("SELECT reason, details FROM mk_report WHERE listing_id = 'lst_y'")
      .all<{ reason: string; details: string | null }>();
    expect(reports.results).toHaveLength(1);
    expect(reports.results[0]?.reason).toBe("spam");
    expect(reports.results[0]?.details).toBe("تكرار مزعج");
    const stillPublished = await apiGet(worker, null, "/api/market/v2/listing/lst_y");
    expect(stillPublished.status).toBe(200);
  });

  /* ص9 (أمر 29/12/2026): علم البلاغ للمشاهد نفسه فقط في قراءة التفاصيل —
   * هوية منع التكرار نفسها؛ الزائر والغير يرون false ولا يعرف أحد بلاغات
   * غيره. (lst_z إعلان مستقل عن بلاغ lst_y في الاختبار أعلاه.) */
  it("ص9: التفاصيل تعيد viewerReported للمشاهد نفسه ولا تعرف غيره ببلاغه", async () => {
    const first = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_z/report", {
      reason: "spam",
    });
    expect(first.status).toBe(201);
    const own = await apiGet(worker, shopperCookie, "/api/market/v2/listing/lst_z");
    expect(own.status).toBe(200);
    expect(((await own.json()) as { viewerReported: boolean }).viewerReported).toBe(true);
    const other = await apiGet(worker, ownerCookie, "/api/market/v2/listing/lst_z");
    expect(other.status).toBe(200);
    expect(((await other.json()) as { viewerReported: boolean }).viewerReported).toBe(false);
    const guest = await apiGet(worker, null, "/api/market/v2/listing/lst_z");
    expect(guest.status).toBe(200);
    expect(((await guest.json()) as { viewerReported: boolean }).viewerReported).toBe(false);
  });

  /* ص9 (أمر 29/12/2026 — الترويسة): الرد الحامل للعلم الشخصي لا يدخل ذاكرة
   * مشتركة — ترويسته «private, no-store» (نمط سوق-49)؛ ورد الزائر العام
   * يبقى كما هو «public, max-age=60». وبعد إرسال البلاغ تظهر الحالة الجديدة
   * فوراً من القراءة التالية للسيرفر لا من نسخة مخزّنة. */
  it("ص9: ترويسة الرد الشخصي private,no-store والزائر عام كما هو والحالة فورية بعد البلاغ", async () => {
    const report = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_n/report", {
      reason: "spam",
    });
    expect(report.status).toBe(201);
    /* فوراً بعد البلاغ: القراءة التالية للجلسة نفسها تعيد العلم الجديد من
     * السيرفر، وترويسته «private, no-store» فلا تُقدَّم لاحقاً من نسخة مخزّنة. */
    const own = await apiGet(worker, shopperCookie, "/api/market/v2/listing/lst_n");
    expect(own.status).toBe(200);
    expect(own.headers.get("cache-control")).toBe("private, no-store");
    expect(((await own.json()) as { viewerReported: boolean }).viewerReported).toBe(true);
    /* مستخدم آخر بجلسة: لا يعرف ببلاغ غيره، وردّه المعتمد على الجلسة خاص
     * بلا تخزين كذلك. */
    const other = await apiGet(worker, ownerCookie, "/api/market/v2/listing/lst_n");
    expect(other.status).toBe(200);
    expect(other.headers.get("cache-control")).toBe("private, no-store");
    expect(((await other.json()) as { viewerReported: boolean }).viewerReported).toBe(false);
    /* الزائر العام: ترويسته كما هي اليوم حرفياً، وعلمه false دائماً. */
    const guest = await apiGet(worker, null, "/api/market/v2/listing/lst_n");
    expect(guest.status).toBe(200);
    expect(guest.headers.get("cache-control")).toBe("public, max-age=60");
    expect(((await guest.json()) as { viewerReported: boolean }).viewerReported).toBe(false);
  });
});

describe("الموجة 3 — نصيحة الأمان (M-13) والوصول (M-15)", () => {
  it("تُقرأ وتُسجّل مرة واحدة (أول قراءة تبقى)", async () => {
    const before = await apiGet(worker, shopperCookie, "/api/market/v2/safety");
    const beforeBody = (await before.json()) as { acknowledgedAt: number | null };
    expect(beforeBody.acknowledgedAt).toBeNull();
    const ack = await apiPost(worker, shopperCookie, "/api/market/v2/safety/ack", {});
    expect(ack.status).toBe(200);
    const first = (await ack.json()) as { acknowledgedAt: number };
    expect(first.acknowledgedAt).toBeGreaterThan(0);
    await new Promise(resolve => setTimeout(resolve, 5));
    const again = await apiPost(worker, shopperCookie, "/api/market/v2/safety/ack", {});
    const kept = (await again.json()) as { acknowledgedAt: number };
    expect(kept.acknowledgedAt).toBe(first.acknowledgedAt);
    const after = await apiGet(worker, shopperCookie, "/api/market/v2/safety");
    const afterBody = (await after.json()) as { acknowledgedAt: number | null };
    expect(afterBody.acknowledgedAt).toBe(first.acknowledgedAt);
    const guest = await apiGet(worker, null, "/api/market/v2/safety");
    expect(guest.status).toBe(401);
  });

  it("الوصولية: «لا» بلا سبب 400، وصف واحد لكل يوم و409 عند التكرار", async () => {
    const noReason = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_z/reachability", {
      answer: "no",
    });
    expect(noReason.status).toBe(400);
    const badReason = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_z/reachability", {
      answer: "no",
      reason: "maybe",
    });
    expect(badReason.status).toBe(400);
    const yes = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_z/reachability", {
      answer: "yes",
    });
    expect(yes.status).toBe(201);
    const yesAgain = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_z/reachability", {
      answer: "yes",
    });
    expect(yesAgain.status).toBe(409);
    const no = await apiPost(worker, shopperCookie, "/api/market/v2/listing/lst_y/reachability", {
      answer: "no",
      reason: "wrong_number",
    });
    expect(no.status).toBe(201);
    const db = await rawDb(worker);
    const rows = await db
      .prepare("SELECT answer, reason FROM mk_reachability WHERE identity_id = ? ORDER BY listing_id")
      .bind(shopperIdentityId)
      .all<{ answer: string; reason: string | null }>();
    expect(rows.results.map(row => [row.answer, row.reason])).toEqual([
      ["no", "wrong_number"],
      ["yes", null],
    ]);
  });
});

describe("الموجة 3 — «الأكثر تواصلاً» بعد توحيد mk_contact_event (MK-15)", () => {
  it("يقرأ الجدول الموحد: أحداث اليوم تُعدّ في الترتيب", async () => {
    const response = await apiGet(worker, null, "/api/market/v2/listings?sort=most_contacted&limit=5");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { id: string }[] };
    expect(body.items[0]?.id).toBe("lst_a");
  });
});

describe("سوق-31 — الحد اليومي يمنع موردًا جديدًا لا إعلانًا جديدًا لنفس المورد", () => {
  it("الحد 1: إعلان ثانٍ للمورد نفسه 200، ومورد آخر 429", async () => {
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE mk_settings SET value = '1' WHERE key = 'market.contact_daily_distinct_vendors'")
      .run();
    /* مورد جديد بإعلانين + مورد آخر بإعلان واحد. */
    const shopper = await signInAs(worker, { sub: "w31-shopper", email: "w31-shopper@example.test" });
    await db
      .prepare(
        "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES " +
          "('idt_w31a', 'gs_w31a', 'w31a@x.y', 'مورد 31', 1, 1), ('idt_w31b', 'gs_w31b', 'w31b@x.y', 'مورد 31ب', 1, 1)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
          "('vnd_w31', 'idt_w31a', 'مورد 31', 'shop', 'none', 'new', 1, 1), ('vnd_w31b', 'idt_w31b', 'مورد 31ب', 'shop', 'none', 'new', 1, 1)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) VALUES " +
          "('vnd_w31', '079000031', 1, 'seed', 1), ('vnd_w31b', '079000032', 1, 'seed', 1)",
      )
      .run();
    for (const [id, vendorId] of [
      ["lst_w31_a", "vnd_w31"],
      ["lst_w31_b", "vnd_w31"],
      ["lst_w31_c", "vnd_w31b"],
    ] as const) {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, " +
            "unit, availability, city_id, area_id, delivery_mode, payment_methods, contact_phone, whatsapp_mode, " +
            "status, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
            "(?, ?, 'product', 10, 11, 'إعلان 31', 'fixed', '1.000', 'kg', 'available', 1, 101, 'pickup', " +
            "?, (SELECT phone FROM mk_vendor_phone WHERE vendor_id = ?), 'same', 'published', 1, 1, 1, 1)",
        )
        .bind(id, vendorId, ["cash"], vendorId)
        .run();
    }
    try {
      /* أول تواصل — المورد الأول يُحسب. */
      const first = await apiPost(worker, shopper.cookieHeader, "/api/market/v2/listing/lst_w31_a/contact", {
        channel: "call",
      });
      expect(first.status).toBe(200);
      /* إعلان ثانٍ للمورد نفسه — مسموح (كان 429 لأن الفحص كان بالإعلان نفسه). */
      const second = await apiPost(worker, shopper.cookieHeader, "/api/market/v2/listing/lst_w31_b/contact", {
        channel: "call",
      });
      expect(second.status).toBe(200);
      /* مورد جديد بعد بلوغ الحد — 429. */
      const third = await apiPost(worker, shopper.cookieHeader, "/api/market/v2/listing/lst_w31_c/contact", {
        channel: "call",
      });
      expect(third.status).toBe(429);
      const body = (await third.json()) as { error?: { details?: { reason?: string } } };
      expect(body.error?.details?.reason).toBe("contact_daily_limit");
    } finally {
      await db
        .prepare(
          "DELETE FROM mk_contact_event WHERE identity_id = " +
            "(SELECT id FROM network_identity WHERE email = 'w31-shopper@example.test')",
        )
        .run();
      await db.prepare("DELETE FROM mk_listing WHERE id IN ('lst_w31_a', 'lst_w31_b', 'lst_w31_c')").run();
      await db.prepare("DELETE FROM mk_vendor_phone WHERE vendor_id IN ('vnd_w31', 'vnd_w31b')").run();
      await db.prepare("DELETE FROM mk_vendor WHERE id IN ('vnd_w31', 'vnd_w31b')").run();
      await db.prepare("DELETE FROM network_identity WHERE id IN ('idt_w31a', 'idt_w31b')").run();
      await db
        .prepare("UPDATE mk_settings SET value = '3' WHERE key = 'market.contact_daily_distinct_vendors'")
        .run();
    }
  });
});

describe("سوق-32 — المورد لا يتواصل مع إعلانه ولا يبلّغ عنه ولا تُحتسب مشاهداته", () => {
  it("التواصل والبلاغ و«هل وصلت» على إعلان المورد نفسه 409 own_listing بلا تسجيل، وستة طلبات مشاهدة من الحساب نفسه تزيد العدد واحداً", async () => {
    const db = await rawDb(worker);
    /* مورد مسجّل بإعلان منشور. */
    const vendorSession = await signInAs(worker, { sub: "w32-vendor", email: "w32-vendor@example.test" });
    const vendorIdentity = (await db
      .prepare("SELECT id FROM network_identity WHERE email = 'w32-vendor@example.test'")
      .first<{ id: string }>())!.id;
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
          "('vnd_w32', ?, 'مورد 32', 'shop', 'none', 'new', 1, 1)",
      )
      .bind(vendorIdentity)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) VALUES ('vnd_w32', '079000032', 1, 'seed', 1)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, " +
          "unit, availability, city_id, area_id, delivery_mode, payment_methods, contact_phone, whatsapp_mode, " +
          "status, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_w32', 'vnd_w32', 'product', 10, 11, 'إعلان 32', 'fixed', '1.000', 'kg', 'available', 1, 101, " +
          "'pickup', ?, '079000032', 'same', 'published', 1, 1, 1, 1)",
      )
      .bind(["cash"])
      .run();
    /* التواصل والبلاغ و«هل وصلت» على إعلانه — 409 بلا تسجيل. */
    const contact = await apiPost(
      worker,
      vendorSession.cookieHeader,
      "/api/market/v2/listing/lst_w32/contact",
      {
        channel: "call",
      },
    );
    expect(contact.status).toBe(409);
    expect(((await contact.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "own_listing",
    );
    const report = await apiPost(
      worker,
      vendorSession.cookieHeader,
      "/api/market/v2/listing/lst_w32/report",
      {
        reason: "spam",
      },
    );
    expect(report.status).toBe(409);
    expect(((await report.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "own_listing",
    );
    const reach = await apiPost(
      worker,
      vendorSession.cookieHeader,
      "/api/market/v2/listing/lst_w32/reachability",
      { answer: "no", reason: "no_answer" },
    );
    expect(reach.status).toBe(409);
    const events = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_contact_event WHERE listing_id = 'lst_w32'")
      .first<{ n: number }>();
    expect(Number(events!.n)).toBe(0);
    const reports = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_report WHERE listing_id = 'lst_w32'")
      .first<{ n: number }>();
    expect(Number(reports!.n)).toBe(0);
    /* مشاهدات المورد نفسه لا تُحتسب: العدد يبقى ما كان. */
    const beforeViews = Number(
      (await db
        .prepare("SELECT COALESCE(SUM(count), 0)::int AS n FROM mk_listing_view WHERE listing_id = 'lst_w32'")
        .first<{ n: number }>())!.n,
    );
    for (let i = 0; i < 3; i += 1) {
      const ownView = await apiPost(
        worker,
        vendorSession.cookieHeader,
        "/api/market/v2/listing/lst_w32/view",
        {},
      );
      expect(ownView.status).toBe(200);
    }
    const afterOwnViews = Number(
      (await db
        .prepare("SELECT COALESCE(SUM(count), 0)::int AS n FROM mk_listing_view WHERE listing_id = 'lst_w32'")
        .first<{ n: number }>())!.n,
    );
    expect(afterOwnViews).toBe(beforeViews);
    /* ستة طلبات مشاهدة من الحساب نفسه (مشترٍ) تزيد العدد واحداً فقط. */
    const shopper = await signInAs(worker, { sub: "w32-shopper", email: "w32-shopper@example.test" });
    let lastViews = -1;
    for (let i = 0; i < 6; i += 1) {
      const view = await apiPost(worker, shopper.cookieHeader, "/api/market/v2/listing/lst_w32/view", {});
      expect(view.status).toBe(200);
      lastViews = ((await view.json()) as { views: number }).views;
    }
    const shopperViews = Number(
      (await db
        .prepare("SELECT COALESCE(SUM(count), 0)::int AS n FROM mk_listing_view WHERE listing_id = 'lst_w32'")
        .first<{ n: number }>())!.n,
    );
    expect(shopperViews).toBe(beforeViews + 1);
    expect(lastViews).toBe(beforeViews + 1);
    /* تنظيف أثر البند. */
    await db.prepare("DELETE FROM mk_listing_view_identity WHERE listing_id = 'lst_w32'").run();
    await db.prepare("DELETE FROM mk_listing_view WHERE listing_id = 'lst_w32'").run();
    await db.prepare("DELETE FROM mk_listing WHERE id = 'lst_w32'").run();
    await db.prepare("DELETE FROM mk_vendor_phone WHERE vendor_id = 'vnd_w32'").run();
    await db.prepare("DELETE FROM mk_vendor WHERE id = 'vnd_w32'").run();
  });
});
