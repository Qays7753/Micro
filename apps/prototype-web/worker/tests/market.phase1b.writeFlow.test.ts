/**
 * سوق-1 (أمر المالك 25/12/2026 — المرحلة 1-ب): سيناريو المورد الكامل على
 * العامل الحقيقي وPostgreSQL حقيقية — «بيانات مورد، ثم مسودة، ثم صورة،
 * ثم إرسال، ثم كل أفعال إعلاناتي الستة، وكلها 2xx» — كما ترسلها دوال
 * العميل المصلحة بترويسة x-micro-api (كانت كلها تعود 403 missing_api_header
 * قبل الإصلاح). ويُثبت العكس في الوقت نفسه: بلا الترويسة يبقى الحارس
 * يرفض 403 — لا إضعاف لحارس CSRF ولا استثناء لمسارات السوق منه.
 *
 * «التحديث السريع» هنا على إعلان بذوره سليمة (contact_hours كائن) — تعديل
 * إعلان أُنشئ عبر المسودة الكاملة يُرفض اليوم بـcontactHours required
 * لأن النشر يعيد ترميز الساعات (جذر سوق-5 نفسه: «وعند النشر تتكرر.
 * والتعديل الثاني عليه يُرفض») — يُغطى مساره الكامل من خلال المسودة إلى
 * التحديث السريع في اختبار سوق-5 بعد إصلاح الجذر.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;
let vendorCookie: string;

const NOW = Date.now();

beforeAll(async () => {
  worker = await startWorker();
  vendorCookie = (await signInAs(worker, { sub: "p1b-vendor", email: "p1b-vendor@example.test" }))
    .cookieHeader;
  const db = await rawDb(worker);
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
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
});

afterAll(async () => {
  await worker.close();
});

describe("سوق-1: كل كتابات المورد 2xx على العامل الحقيقي", () => {
  it("السيناريو الكامل: بيانات المورد ثم مسودة ثم صورة ثم إرسال ثم الأفعال الستة", async () => {
    /* 1) بيانات المورد (S-03) — 2xx */
    const profile = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
      displayName: "مؤسسة الخالد للتغليف",
      vendorType: "manufacturer",
      termsAccepted: true,
    });
    expect(profile.status).toBe(200);

    /* ترقية الثقة كما تقررها إدارة التوثيق — كي ينشر الإرسال فوراً
     * (الجديد قيد المراجعة) وتصير كل الأفعال الستة على إعلان فعّال. */
    const db = await rawDb(worker);
    await db
      .prepare(
        "UPDATE mk_vendor SET verified_status = 'verified', trust_level = 'trusted' " +
          "WHERE identity_id = (SELECT id FROM network_identity WHERE email = 'p1b-vendor@example.test')",
      )
      .run();
    /* سوق-14 (أمر market-part1): النشر الفوري للموثوق «ورقم متحقق منه» حصراً
     * (المواصفة 3.3) — يُحقَّق رقم الإعلان هنا (قبل تسجيل الإرسال له بلا
     * تحقق) ليبقى مسار الاختبار «ينشر فوراً» كما هو. */
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) " +
          "SELECT id, '0791234567', 1, 'seed', 1 FROM mk_vendor " +
          "WHERE identity_id = (SELECT id FROM network_identity WHERE email = 'p1b-vendor@example.test') " +
          "ON CONFLICT (vendor_id, phone) DO UPDATE SET verified_at = 1, verified_by = 'seed'",
      )
      .run();

    /* 2) المسودة — 2xx */
    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
    expect(created.status).toBe(201);
    const { listing } = (await created.json()) as { listing: { id: string } };

    /* 3) الصورة: رفع بالترويسة نفسها ثم إلحاق — 2xx */
    const uploaded = await worker.fetch("/api/media?purpose=market_listing_media", {
      method: "POST",
      headers: {
        "content-type": "image/png",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: vendorCookie,
      },
      body: pngBytes([1, 2, 3, 4]),
    });
    expect(uploaded.status).toBe(201);
    const { media } = (await uploaded.json()) as { media: { id: string } };
    const attached = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/media`,
      {
        mediaId: media.id,
      },
    );
    expect(attached.status).toBe(200);

    /* حفظ المسودة الكاملة ثم الإرسال — 2xx ومنشور فوراً (موثوق) */
    const saved = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      title: "كراتين شحن مضلعة 40×30 سم",
      description: "كراتين مضلعة بقياسات دقيقة، تجهيز خلال يومين، وتغليف آمن للنقل.",
      categoryId: 10,
      subcategoryId: 11,
      condition: "new",
      priceMode: "fixed",
      price: "12.500",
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
    });
    expect(saved.status).toBe(200);
    const submitted = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/submit`,
      {},
    );
    expect(submitted.status).toBe(200);
    const submittedBody = (await submitted.json()) as { listing: { status: string } };
    expect(submittedBody.listing.status).toBe("published");

    /* 4) أفعال «إعلاناتي» — كلها 2xx */
    const confirm = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/confirm`,
      {},
    );
    expect(confirm.status).toBe(200);

    const paused = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/pause`,
      {},
    );
    expect(paused.status).toBe(200);

    const restored = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/restore`,
      {},
    );
    expect(restored.status).toBe(200);

    /* «أعد النشر» يخص المخفي وحده (سوق-69 — القرار 8): كان الاختبار يبذر
     * needs_confirm ويعيد نشرها؛ الآن فعله الصحيح «أكّد التوفر» و«أعد
     * النشر» للـhidden — نبذرها كما يتركها معالج الحداثة عند اليوم 60 ثم
     * «أعد النشر» للموثوق ينشر فوراً بتاريخ جديد. */
    await db.prepare("UPDATE mk_listing SET status = 'hidden' WHERE id = ?").bind(listing.id).run();
    const republished = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/republish`,
      {},
    );
    expect(republished.status).toBe(200);

    const deleted = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/delete`,
      {},
    );
    expect(deleted.status).toBe(200);
    const row = await db
      .prepare("SELECT status FROM mk_listing WHERE id = ?")
      .bind(listing.id)
      .first<{ status: string }>();
    expect(row!.status).toBe("deleted");

    /* «التحديث السريع» — على إعلان بذور سليمة (ساعات كائن) كصفوف الإنتاج
     * بعد ترحيل سوق-5: النقطة 2xx بالترويسة عبر myListingsFetch. المسار
     * الكامل من المسودة يغطيه اختبار سوق-5 (التعديل الثاني على إعلان
     * نُشرت ساعاته هو عرَض سوق-5 نفسه). */
    const vendorRow = await db
      .prepare(
        "SELECT id FROM mk_vendor WHERE identity_id = " +
          "(SELECT id FROM network_identity WHERE email = 'p1b-vendor@example.test')",
      )
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, description, category_id, subcategory_id, kind, " +
          "condition, price_mode, price, unit, min_qty, multiplier, availability, city_id, area_id, delivery_mode, " +
          "deliver_city_ids, payment_methods, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
          "status, published_at, last_confirmed_at, created_at, updated_at) VALUES " +
          "('lst_p1b_quick', ?, 'أكياس تغليف شفافة', 'أكياس تغليف شفافة', 'أكياس عالية الشفافية بمقاسات متعددة.', " +
          "10, 11, 'product', 'new', 'fixed', 9.500, 'bag', '5', '1', 'available', 1, 101, 'deliver', '{1}', " +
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
        "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
          "('med_p1b_q', 'r2/med_p1b_q', (SELECT id FROM network_identity WHERE email = 'p1b-vendor@example.test'), 'market_listing_media', 'image/png', 4, 'approved', 1)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_p1b_quick', 'med_p1b_q', 0, 'cover')",
      )
      .run();
    const quick = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_p1b_quick/quick-update",
      {
        price: "10.500",
      },
    );
    expect(quick.status).toBe(200);
    const quickRow = await db
      .prepare("SELECT price::text AS price, status FROM mk_listing WHERE id = 'lst_p1b_quick'")
      .first<{ price: string; status: string }>();
    expect(quickRow!.price).toBe("10.500");
    expect(quickRow!.status).toBe("published");
  });

  it("بلا الترويسة يبقى الحارس يرفض 403 missing_api_header — لا إضعاف ولا استثناء", async () => {
    const response = await worker.fetch("/api/market/v2/vendor/profile", {
      method: "POST",
      headers: { "content-type": "application/json", origin: worker.origin, cookie: vendorCookie },
      body: JSON.stringify({ displayName: "بلا ترويسة", vendorType: "shop", termsAccepted: true }),
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string; details?: { reason?: string } } };
    expect(body.error.code).toBe("forbidden");
    expect(body.error.details?.reason).toBe("missing_api_header");
  });
});

describe("سوق-24 — تحديث الشروط يُطلب من المورد", () => {
  it("إصدار قديم: الإنشاء وإرسال الجديد 409 terms_outdated ثم الموافقة ثم 200؛ وتعديل المنشور وإيقافه لا يمنعان", async () => {
    const db = await rawDb(worker);
    const vendorId = (await db
      .prepare(
        "SELECT id FROM mk_vendor WHERE identity_id = " +
          "(SELECT id FROM network_identity WHERE email = 'p1b-vendor@example.test')",
      )
      .first<{ id: string }>())!.id;
    /* مورد وافق على إصدار قديم. */
    await db.prepare("UPDATE mk_vendor SET terms_version = '2020-01-01' WHERE id = ?").bind(vendorId).run();
    /* إنشاء إعلان جديد ← 409. */
    const refusedCreate = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
    expect(refusedCreate.status).toBe(409);
    expect(((await refusedCreate.json()) as { error: { code: string } }).error.code).toBe("terms_outdated");
    /* إرسال مسودة قائمة (لم تُنشر قط) ← 409. */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, unit, " +
          "contact_phone, whatsapp_mode, created_at, updated_at) VALUES " +
          "('lst_w24_old', ?, 'مسودة قديمة', 'مسوده قديمه', 1, 'draft', 'contact', 'kg', NULL, 'none', ?, ?)",
      )
      .bind(vendorId, Date.now(), Date.now())
      .run();
    const refusedSubmit = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w24_old/submit",
      {},
    );
    expect(refusedSubmit.status).toBe(409);
    expect(((await refusedSubmit.json()) as { error: { code: string } }).error.code).toBe("terms_outdated");
    /* تعديل المنشور (مراجعة نسخته) وإيقافه لا يمنعان — بالإصدار القديم نفسه. */
    const publishedRow = await db
      .prepare("SELECT id FROM mk_listing WHERE vendor_id = ? AND status = 'published' LIMIT 1")
      .bind(vendorId)
      .first<{ id: string }>();
    expect(publishedRow).not.toBeNull();
    const paused = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${publishedRow!.id}/pause`,
      {},
    );
    expect(paused.status).toBe(200);
    const revision = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${publishedRow!.id}/submit`,
      {},
    );
    expect(revision.status).toBe(200);
    /* الموافقة على الإصدار الجديد ثم 200. */
    const consent = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
      displayName: "مورد الكتابة",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(consent.status).toBe(200);
    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { listing: { id: string } };
    /* تنظيف أثر البند: أعد المنشور لحاله وامسح المسودات الجديدة. */
    await db
      .prepare(
        "UPDATE mk_listing SET status = 'published', revision_status = 'none', revision_copy = NULL WHERE id = ?",
      )
      .bind(publishedRow!.id)
      .run();
    await db
      .prepare("DELETE FROM mk_listing WHERE id IN ('lst_w24_old', ?)")
      .bind(createdBody.listing.id)
      .run();
  });
});
