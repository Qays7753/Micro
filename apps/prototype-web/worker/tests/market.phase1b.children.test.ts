/**
 * سوق-4 (أمر المالك 25/12/2026 — المرحلة 1-ب): نشر المورد الموثوق كان يحذف
 * الشرائح والخيارات والخصائص — الجذر كما في الأمر: marketEditorSubmit كان
 * يمرر content (أعمدة الصف) إلى applyContentStatements وهذه تقرأ منها
 * tiers/options/property_value_ids — والأبناء تعيش في جداول منفصلة لا
 * أعمدة، فيُعامل الغائب كقائمة فارغة: حذف كامل بلا إضافة. الإصلاح:
 * ContentChildren وسيط إلزامي منفصل (لا قراءة من content إطلاقاً) +
 * readEffectiveChildren المشتركة (قيمة النسخة إن وُجد مفتاحها وإلا الحية)
 * في الإرسال وقبول الإدارة.
 *
 * القبول كما في الأمر: نشر موثوق بشريحتين وخيار وخاصية ثم عدّها في
 * الجداول؛ وقبول تعديل صورة فقط على إعلان بشرائح دون أن تتغير.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;
let trustedCookie: string;
let freshCookie: string;
let adminCookie: string;

const NOW = Date.now();

interface ChildCounts {
  tiers: number;
  options: number;
  propertyValues: number;
}

async function childCounts(db: Awaited<ReturnType<typeof rawDb>>, listingId: string): Promise<ChildCounts> {
  const [tiers, options, values] = await Promise.all([
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_tier WHERE listing_id = ?")
      .bind(listingId)
      .first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_option WHERE listing_id = ?")
      .bind(listingId)
      .first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_property_value WHERE listing_id = ?")
      .bind(listingId)
      .first<{ n: number }>(),
  ]);
  return { tiers: Number(tiers!.n), options: Number(options!.n), propertyValues: Number(values!.n) };
}

beforeAll(async () => {
  worker = await startWorker();
  trustedCookie = (await signInAs(worker, { sub: "p1b-c-tr", email: "p1b-c-tr@example.test" })).cookieHeader;
  freshCookie = (await signInAs(worker, { sub: "p1b-c-nw", email: "p1b-c-nw@example.test" })).cookieHeader;
  adminCookie = (await signInAs(worker, { sub: "p1b-c-ad", email: "p1b-c-ad@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'p1b-c-ad@example.test'",
    )
    .run();
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    /* سوق-74: حدّا الثقة — قرار القبول يقرؤهما. */
    ["market.trust.accepted_listings", "3"],
    ["market.trust.no_proven_report_days", "90"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
    ["market.active_listings_limit", "50"],
  ] as const) {
    await db.prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?)").bind(key, value).run();
  }
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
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
});

afterAll(async () => {
  await worker.close();
});

async function uploadImage(cookie: string, bytes: number[]): Promise<string> {
  const response = await worker.fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: pngBytes(bytes),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

describe("سوق-4: النشر لا يحذف الأبناء", () => {
  it("نشر موثوق بشريحتين وخيار وخاصية ثم عدّها في الجداول", async () => {
    const db = await rawDb(worker);
    /* مورد موثوق (كما تقرره إدارة التوثيق) — ينشر فوراً (§17.3) */
    const savedProfile = await apiPost(worker, trustedCookie, "/api/market/v2/vendor/profile", {
      displayName: "مؤسسة الشرائح",
      vendorType: "manufacturer",
      termsAccepted: true,
    });
    expect(savedProfile.status).toBe(200);
    await db
      .prepare(
        "UPDATE mk_vendor SET verified_status = 'verified', trust_level = 'trusted' " +
          "WHERE identity_id = (SELECT id FROM network_identity WHERE email = 'p1b-c-tr@example.test')",
      )
      .run();
    /* سوق-14 (أمر market-part1): النشر الفوري للموثوق «ورقم متحقق منه» حصراً
     * (المواصفة 3.3) — يُحقَّق رقم الإعلان هنا (قبل تسجيل الإرسال له بلا
     * تحقق) ليبقى مسار الاختبار «ينشر فوراً» كما هو. */
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) " +
          "SELECT id, '0791234567', 1, 'seed', 1 FROM mk_vendor " +
          "WHERE identity_id = (SELECT id FROM network_identity WHERE email = 'p1b-c-tr@example.test') " +
          "ON CONFLICT (vendor_id, phone) DO UPDATE SET verified_at = 1, verified_by = 'seed'",
      )
      .run();

    const created = await apiPost(worker, trustedCookie, "/api/market/v2/vendor/listings", {});
    expect(created.status).toBe(201);
    const { listing } = (await created.json()) as { listing: { id: string } };
    const cover = await uploadImage(trustedCookie, [1, 2, 3, 4]);
    await apiPost(worker, trustedCookie, `/api/market/v2/vendor/listings/${listing.id}/media`, {
      mediaId: cover,
    });

    /* المسودة بشريحتين وخيار وخاصية — تسعير حسب الكمية */
    const saved = await apiPost(worker, trustedCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      title: "كراتين شحن بأسعار الكمية",
      description: "كراتين مضلعة بقياسات دقيقة، تجهيز خلال يومين، وتغليف آمن للنقل.",
      categoryId: 10,
      subcategoryId: 11,
      condition: "new",
      propertyValueIds: [311],
      priceMode: "tiered",
      price: null,
      unitId: "carton",
      minQty: "10",
      multiplier: "1",
      availability: "available",
      cityId: 1,
      areaId: 101,
      deliveryMode: "deliver",
      deliverCityIds: [1],
      paymentMethods: ["cash"],
      contactPhone: "0791234567",
      whatsappMode: "none",
      preferredChannel: "call",
      contactHours: { always: true },
      tiers: [
        { fromQty: "10", unitPrice: "12.000" },
        { fromQty: "20", unitPrice: "11.000" },
      ],
      options: [{ name: "طباعة الشعار", price: "5.000", minQty: "50", availability: "available" }],
    });
    expect(saved.status).toBe(200);

    /* الأبناء في الجداول الحية قبل الإرسال (المسودة تكتبها في الجداول) */
    const beforeSubmit = await childCounts(db, listing.id);
    expect(beforeSubmit).toEqual({ tiers: 2, options: 1, propertyValues: 1 });

    /* الإرسال — الموثوق ينشر فوراً: الأبناء تبقى كما هي (كانت تُحذف كلها) */
    const submitted = await apiPost(
      worker,
      trustedCookie,
      `/api/market/v2/vendor/listings/${listing.id}/submit`,
      {},
    );
    expect(submitted.status).toBe(200);
    const submitBody = (await submitted.json()) as { listing: { status: string } };
    expect(submitBody.listing.status).toBe("published");

    const afterPublish = await childCounts(db, listing.id);
    expect(afterPublish).toEqual({ tiers: 2, options: 1, propertyValues: 1 });
  });

  it("قبول تعديل صورة فقط على إعلان بشرائح دون أن تتغير", async () => {
    const db = await rawDb(worker);
    /* مورد جديد بإعلان منشور بشرائح — بذر مباشر كما تفعل اختبارات الموجة 5 */
    const savedProfile = await apiPost(worker, freshCookie, "/api/market/v2/vendor/profile", {
      displayName: "مؤسسة جديدة",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(savedProfile.status).toBe(200);
    const vendorRow = await db
      .prepare(
        "SELECT id FROM mk_vendor WHERE identity_id = " +
          "(SELECT id FROM network_identity WHERE email = 'p1b-c-nw@example.test')",
      )
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
          "('med_p1b_a', 'r2/med_p1b_a', (SELECT id FROM network_identity WHERE email = 'p1b-c-nw@example.test'), 'market_listing_media', 'image/png', 4, 'approved', 1)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, description, category_id, subcategory_id, kind, " +
          "condition, price_mode, unit, min_qty, multiplier, availability, city_id, area_id, delivery_mode, " +
          "deliver_city_ids, payment_methods, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
          "status, published_at, last_confirmed_at, created_at, updated_at) VALUES " +
          "('lst_p1b_photo', ?, 'أكياس بأسعار الكمية', 'أكياس بأسعار الكمية', 'أكياس عالية الشفافية بمقاسات متعددة.', " +
          "10, 11, 'product', 'new', 'tiered', 'bag', '10', '1', 'available', 1, 101, 'deliver', '{1}', " +
          "'{cash}', '0791234567', 'none', 'call', ?, 'published', ?, ?, ?, ?)",
      )
      .bind(
        vendorRow!.id,
        JSON.stringify({ always: true, days: null, from: null, to: null }),
        NOW,
        NOW,
        NOW,
        NOW,
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price, sort) VALUES " +
          "('tier_p1b_1', 'lst_p1b_photo', '10', '9.000', 0), ('tier_p1b_2', 'lst_p1b_photo', '20', '8.000', 1)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES ('lst_p1b_photo', 311)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_p1b_photo', 'med_p1b_a', 1, 'cover')",
      )
      .run();

    /* تعديل صورة فقط: إلحاق صورة جديدة على المنشور (تسجل في اللقطة) ثم إرسال */
    const newPhoto = await uploadImage(freshCookie, [9, 9, 9]);
    const attached = await apiPost(
      worker,
      freshCookie,
      "/api/market/v2/vendor/listings/lst_p1b_photo/media",
      {
        mediaId: newPhoto,
      },
    );
    expect(attached.status).toBe(200);
    const submitted = await apiPost(
      worker,
      freshCookie,
      "/api/market/v2/vendor/listings/lst_p1b_photo/submit",
      {},
    );
    expect(submitted.status).toBe(200);
    const revisionRow = await db
      .prepare("SELECT status, revision_status FROM mk_listing WHERE id = 'lst_p1b_photo'")
      .first<{ status: string; revision_status: string }>();
    expect(revisionRow!.status).toBe("published");
    expect(revisionRow!.revision_status).toBe("pending");

    /* قبول الإدارة للتعديل (صور فقط — اللقطة بلا مفاتيح أبناء): الشرائح
     * الحية تبقى كما هي (كانت تُحذف كلها قبل سوق-4). */
    /* §14.3: القبول يحقق الرقم الجديد مع القرار (خيار المدير نفسه) */
    const accepted = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_p1b_photo/decision",
      {
        decision: "accept",
        phoneVerified: true,
      },
    );
    expect(accepted.status).toBe(200);

    const afterAccept = await childCounts(db, "lst_p1b_photo");
    expect(afterAccept.tiers).toBe(2);
    /* والصورة الجديدة صارت في المعرض العام بعد القبول */
    const mediaRows = await db
      .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = 'lst_p1b_photo' ORDER BY sort ASC")
      .all<{ media_id: string }>();
    expect(mediaRows.results.map(row => row.media_id)).toEqual(["med_p1b_a", newPhoto]);
  });
});
