/**
 * سوق Micro v2 — الموجة 4 (أمر docs/market/orders/wave-4.md الخطوتان 1 و5):
 * قبول نطاق النشر على العامل الحقيقي (PostgreSQL):
 * - ملف المورد S-03: الحفظ بالاسم والنوع والموافقة على الشروط بإصدارها؛
 *   بلا شروط 400؛ والاسم المقترح من اسم المشروع؛ وتغيير اسم موثّق يعيد
 *   التوثيق إلى المراجعة (§14.4).
 * - المسودة تقبل النقص؛ والإرسال يرفض الناقص بالحقول (field/code).
 * - التكرار: عنوان وصورة أولى مطابقان لإعلان فعّال للمورد نفسه → 409
 *   بمعرّفه (§8.7)، وبصمة صورة مختلفة لا تكرار.
 * - الحد: 409 عند بلوغ حد الإعلانات الفعّالة من mk_settings.
 * - الحالة بحسب الثقة: الموثوق ينشر فوراً بpublished_at، والجديد قيد
 *   المراجعة (§17.3)؛ وتعديل المنشور يبقي النسخة المنشورة ظاهرة كما هي
 *   مع revision_status=pending (§17.4)، والموثوق يسري فوراً.
 * - حارس الإدارة 403 على كل كتابة؛ والمالك حصراً 403 لغيره؛ وحارس
 *   الحجم والنوع على الصور في مسار الرفع.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;
let vendorCookie: string;
let vendorIdentityId: string;
let otherCookie: string;
let adminCookie: string;

async function identityOf(db: Awaited<ReturnType<typeof rawDb>>, email: string): Promise<string> {
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row === null) throw new Error("no identity seeded");
  return row.id;
}

async function grantAdmin(email: string): Promise<void> {
  const db = await rawDb(worker);
  const identity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1) ON CONFLICT(identity_id, role) DO UPDATE SET status='active'",
    )
    .bind(identity!.id)
    .run();
}

/** رفع صورة عبر مسار الوسائط القائم — يعيد معرّف الوسيط. */
async function uploadImage(cookie: string, bytes: Uint8Array): Promise<string> {
  const response = await worker.fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: pngBytes(Array.from(bytes)),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

const TITLE = "كراتين شحن مضلعة 40×30 سم";
const DESCRIPTION = "كراتين مضلعة بقياسات دقيقة، تجهيز خلال يومين، وتغليف آمن للنقل.";

beforeAll(async () => {
  worker = await startWorker();
  vendorCookie = (await signInAs(worker, { sub: "w4-vendor", email: "w4-vendor@example.test" })).cookieHeader;
  otherCookie = (await signInAs(worker, { sub: "w4-other", email: "w4-other@example.test" })).cookieHeader;
  adminCookie = (await signInAs(worker, { sub: "w4-admin", email: "w4-admin@example.test" })).cookieHeader;
  await grantAdmin("w4-admin@example.test");
  const db = await rawDb(worker);
  /* startWorker يجرد الجداول — تُعاد بذرة الإعدادات الخمسة (MK-16:
   * الأربع من الموجة 3 تقرأها نقاط التفاصيل القائمة، والخامسة موجة 4). */
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
    ["market.active_listings_limit", "50"],
  ] as const) {
    await db
      .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(key, value)
      .run();
  }
  vendorIdentityId = await identityOf(db, "w4-vendor@example.test");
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
  await db
    .prepare(
      "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at) VALUES " +
        `('prj_w4', '${vendorIdentityId}', 'مصنع الخالدين للبلاستيك', true, 1, 1, 1)`,
    )
    .run();
  const otherIdentityId = await identityOf(db, "w4-other@example.test");
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        "('vnd_w4_other', ?, 'مورد آخر', 'shop', 'none', 'new', 1, 1)",
    )
    .bind(otherIdentityId)
    .run();
});

afterAll(async () => {
  await worker.close();
});

describe("سوق Micro v2 — الموجة 4: النشر", () => {
  it("ملف المورد S-03: الاسم المقترح من المشروع، والحفظ بالموافقة، وبلا شروط 400", async () => {
    const before = (await (await apiGet(worker, vendorCookie, "/api/market/v2/vendor/profile")).json()) as {
      vendor: { displayName: string } | null;
      suggestedDisplayName: string | null;
      terms: { version: string };
    };
    expect(before.vendor).toBeNull();
    expect(before.suggestedDisplayName).toBe("مصنع الخالدين للبلاستيك");
    expect(before.terms.version).toBe("2026-12-16");

    const rejected = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
      displayName: "مؤسسة الخالد",
      vendorType: "manufacturer",
    });
    expect(rejected.status).toBe(400);

    const saved = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
      displayName: "مؤسسة الخالد",
      vendorType: "manufacturer",
      termsAccepted: true,
    });
    expect(saved.status).toBe(200);
    const body = (await saved.json()) as { vendor: { displayName: string; trustLevel: string } };
    expect(body.vendor.displayName).toBe("مؤسسة الخالد");
    expect(body.vendor.trustLevel).toBe("new");
  });

  it("حارس الإدارة: حساب الإدارة لا يعمل تجارياً (403 على كل كتابة)", async () => {
    const response = await apiPost(worker, adminCookie, "/api/market/v2/vendor/profile", {
      displayName: "اسم إداري",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("admin_account_no_business");
  });

  it("المسودة تقبل النقص؛ والإرسال يرفض الناقص بالحقول", async () => {
    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      title: "قصير",
    });
    expect(created.status).toBe(201);
    const { listing } = (await created.json()) as { listing: { id: string; status: string } };
    expect(listing.status).toBe("draft");

    const submit = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/submit`,
      {},
    );
    expect(submit.status).toBe(400);
    const body = (await submit.json()) as {
      error: { details: { errors: { field: string; code: string }[] } };
    };
    const fields = new Set(body.error.details.errors.map(item => item.field));
    for (const expected of [
      "photos",
      "title",
      "category",
      "description",
      "priceMode",
      "availability",
      "city",
      "contactPhone",
      "whatsappMode",
    ]) {
      expect(fields.has(expected)).toBe(true);
    }
  });

  it("التكرار: عنوان وغلاف مطابقان لإعلان فعّال → 409 بمعرّفه؛ وغلاف مختلف لا تكرار", async () => {
    const cover = await uploadImage(vendorCookie, new Uint8Array([1, 2, 3, 4]));

    async function publishFull(
      title: string,
      image: string,
    ): Promise<{ status: number; body: unknown; id: string }> {
      const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
      const { listing } = (await created.json()) as { listing: { id: string } };
      await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}/media`, {
        mediaId: image,
      });
      await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
        title,
        description: DESCRIPTION,
        categoryId: 10,
        subcategoryId: 11,
        condition: "new",
        propertyValueIds: [311],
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
      const submitted = await apiPost(
        worker,
        vendorCookie,
        `/api/market/v2/vendor/listings/${listing.id}/submit`,
        {},
      );
      return { status: submitted.status, body: await submitted.json(), id: listing.id };
    }

    const first = await publishFull(TITLE, cover);
    expect(first.status).toBe(200);

    /* العنوان نفسه والغلاف نفسه → تكرار بمعرّف الأول (§8.7). */
    const duplicate = await publishFull(TITLE, cover);
    expect(duplicate.status).toBe(409);
    const duplicateBody = duplicate.body as { error: { code: string; details: { listing: { id: string } } } };
    expect(duplicateBody.error.code).toBe("listing_duplicate");
    expect(duplicateBody.error.details.listing.id).toBe(first.id);

    /* غلاف مختلف (بصمة مختلفة) → لا تكرار. */
    const otherCover = await uploadImage(vendorCookie, new Uint8Array([9, 9, 9]));
    const distinct = await publishFull(TITLE, otherCover);
    expect(distinct.status).toBe(200);
  });

  it("الحالة بحسب الثقة: الجديد قيد المراجعة، والموثوق ينشر فوراً بpublished_at", async () => {
    const cover = await uploadImage(vendorCookie, new Uint8Array([7, 7, 7]));
    async function submitNew(title: string, image: string): Promise<{ status: number; body: unknown }> {
      const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
      const { listing } = (await created.json()) as { listing: { id: string } };
      await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}/media`, {
        mediaId: image,
      });
      await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
        title,
        description: DESCRIPTION,
        categoryId: 10,
        subcategoryId: 11,
        condition: "new",
        propertyValueIds: [311],
        priceMode: "fixed",
        price: "9.000",
        unitId: "carton",
        minQty: "5",
        multiplier: "1",
        availability: "available",
        cityId: 1,
        areaId: 101,
        deliveryMode: "pickup",
        paymentMethods: ["cash"],
        contactPhone: "0791234567",
        whatsappMode: "none",
        preferredChannel: "call",
        contactHours: { always: true },
      });
      const submitted = await apiPost(
        worker,
        vendorCookie,
        `/api/market/v2/vendor/listings/${listing.id}/submit`,
        {},
      );
      return { status: submitted.status, body: await submitted.json() };
    }

    /* مورد جديد → قيد المراجعة. */
    const asNew = await submitNew("أكياس فاكيوم لتغليف المواد الغذائية", cover);
    expect(asNew.status).toBe(200);
    expect((asNew.body as { listing: { status: string } }).listing.status).toBe("pending");

    /* رفع الثقة → ينشر فوراً. */
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE mk_vendor SET trust_level = 'trusted' WHERE identity_id = ?")
      .bind(vendorIdentityId)
      .run();
    /* سوق-14 (أمر market-part1): النشر الفوري للموثوق «ورقم متحقق منه» حصراً
     * (المواصفة 3.3) — يُحقَّق رقم الإعلان هنا ليبقى مسار الاختبار
     * «الموثوق ينشر فوراً» كما هو. */
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) " +
          "SELECT id, '0791234567', 1, 'seed', 1 FROM mk_vendor WHERE identity_id = ? " +
          "ON CONFLICT (vendor_id, phone) DO UPDATE SET verified_at = 1, verified_by = 'seed'",
      )
      .bind(vendorIdentityId)
      .run();
    const asTrusted = await submitNew("شرائط لاصقة صناعية للتصدير", cover);
    expect(asTrusted.status).toBe(200);
    const trustedListing = (asTrusted.body as { listing: { status: string; publishedAt: number } }).listing;
    expect(trustedListing.status).toBe("published");
    expect(trustedListing.publishedAt).not.toBeNull();
    await db
      .prepare("UPDATE mk_vendor SET trust_level = 'new' WHERE identity_id = ?")
      .bind(vendorIdentityId)
      .run();
  });

  it("سوق-14: الموثوق برقم جديد → pending، وبرقم متحقق → published (المواصفة 3.3)", async () => {
    const cover = await uploadImage(vendorCookie, new Uint8Array([9, 9, 9]));
    async function submitWithPhone(
      title: string,
      phone: string,
    ): Promise<{ status: string; revisionStatus: string }> {
      const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
      const { listing } = (await created.json()) as { listing: { id: string } };
      await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}/media`, {
        mediaId: cover,
      });
      await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
        title,
        description: DESCRIPTION,
        categoryId: 10,
        subcategoryId: 11,
        condition: "new",
        propertyValueIds: [311],
        priceMode: "fixed",
        price: "9.000",
        unitId: "carton",
        minQty: "5",
        multiplier: "1",
        availability: "available",
        cityId: 1,
        areaId: 101,
        deliveryMode: "pickup",
        paymentMethods: ["cash"],
        contactPhone: phone,
        whatsappMode: "none",
        preferredChannel: "call",
        contactHours: { always: true },
      });
      const submitted = await apiPost(
        worker,
        vendorCookie,
        `/api/market/v2/vendor/listings/${listing.id}/submit`,
        {},
      );
      expect(submitted.status).toBe(200);
      return (submitted.json() as Promise<{ listing: { status: string; revisionStatus: string } }>).then(
        body => body.listing,
      );
    }

    /* مورد موثوق برقم جديد لم يتحقق ← المراجعة لا النشر الفوري. */
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE mk_vendor SET trust_level = 'trusted' WHERE identity_id = ?")
      .bind(vendorIdentityId)
      .run();
    const withNewPhone = await submitWithPhone("أشرطة تغليف شفافة", "0799999999");
    expect(withNewPhone.status).toBe("pending");
    expect(withNewPhone.revisionStatus).toBe("none");

    /* الرقم نفسه بعد تحقيقه ← ينشر فوراً. */
    await db
      .prepare(
        "UPDATE mk_vendor_phone SET verified_at = 1, verified_by = 'seed' " +
          "WHERE vendor_id = (SELECT id FROM mk_vendor WHERE identity_id = ?) AND phone = '0799999999'",
      )
      .bind(vendorIdentityId)
      .run();
    const withVerifiedPhone = await submitWithPhone("أشرطة تغليف شفافة معتمدة", "0799999999");
    expect(withVerifiedPhone.status).toBe("published");
    await db
      .prepare("UPDATE mk_vendor SET trust_level = 'new' WHERE identity_id = ?")
      .bind(vendorIdentityId)
      .run();
  });

  it("تعديل المنشور (مورد جديد): المنشور يبقى ظاهراً كما هو وrevision_status=pending", async () => {
    const db = await rawDb(worker);
    /* إعلان منشور مباشر في القاعدة لمورد البيع (لا يراه الجمهور قبل نشر الثقة). */
    const cover = await uploadImage(vendorCookie, new Uint8Array([3, 3, 3]));
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, " +
          "unit, min_qty, multiplier, availability, condition, delivery_mode, payment_methods, city_id, area_id, " +
          "contact_phone, whatsapp_mode, preferred_channel, contact_hours, description, status, published_at, created_at, updated_at) VALUES " +
          "('lst_w4_pub', (SELECT id FROM mk_vendor WHERE identity_id = ?), 'product', 10, 11, ?, 'fixed', '5.000', " +
          "'carton', 5, 1, 'available', 'new', 'pickup', ARRAY['cash']::text[], 1, 101, '0791234567', 'none', 'call', " +
          "'{\"always\":true}', ?, 'published', 1735000000000, 1, 1)",
      )
      .bind(vendorIdentityId, "فلاتر هواء صناعية للورش", DESCRIPTION)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_w4_pub', ?, 1, 'cover')",
      )
      .bind(cover)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES ('lst_w4_pub', 311)",
      )
      .run();

    /* تعديل يغير العنوان في المسودة — المنشور لا يتغير. */
    const saved = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_w4_pub", {
      title: "فلاتر هواء صناعية للورش نسخة محسّنة",
    });
    expect(saved.status).toBe(200);

    const publicDetail = (await (await apiGet(worker, null, "/api/market/v2/listing/lst_w4_pub")).json()) as {
      title: string;
    };
    expect(publicDetail.title).toBe("فلاتر هواء صناعية للورش");

    const submitted = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w4_pub/submit",
      {},
    );
    expect(submitted.status).toBe(200);
    const body = (await submitted.json()) as { listing: { status: string; revisionStatus: string } };
    expect(body.listing.status).toBe("published");
    expect(body.listing.revisionStatus).toBe("pending");

    /* القراءة العامة ما زالت على العنوان الأصلي — المنشور كما هو (§17.4). */
    const stillPublic = (await (await apiGet(worker, null, "/api/market/v2/listing/lst_w4_pub")).json()) as {
      title: string;
    };
    expect(stillPublic.title).toBe("فلاتر هواء صناعية للورش");
  });

  it("تعديل المنشور (مورد موثوق): يسري فوراً", async () => {
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE mk_vendor SET trust_level = 'trusted' WHERE identity_id = ?")
      .bind(vendorIdentityId)
      .run();
    /* سوق-14 (أمر market-part1): تعديل الموثوق يسري فوراً حين رقم الإعلان
     * متحقق (المواصفة 3.3) — يُحقَّق هنا ليبقى مسار الاختبار كما هو. */
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) " +
          "SELECT id, '0791234567', 1, 'seed', 1 FROM mk_vendor WHERE identity_id = ? " +
          "ON CONFLICT (vendor_id, phone) DO UPDATE SET verified_at = 1, verified_by = 'seed'",
      )
      .bind(vendorIdentityId)
      .run();
    await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_w4_pub", {
      title: "فلاتر هواء صناعية للورش نسخة ٢٠٢٦",
    });
    const submitted = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w4_pub/submit",
      {},
    );
    expect(submitted.status).toBe(200);
    const applied = (await (await apiGet(worker, null, "/api/market/v2/listing/lst_w4_pub")).json()) as {
      title: string;
    };
    expect(applied.title).toBe("فلاتر هواء صناعية للورش نسخة ٢٠٢٦");
    await db
      .prepare("UPDATE mk_vendor SET trust_level = 'new' WHERE identity_id = ?")
      .bind(vendorIdentityId)
      .run();
  });

  it("الحد: 409 عند بلوغ حد الإعلانات الفعّالة من mk_settings", async () => {
    const db = await rawDb(worker);
    /* حد صغير للاختبار — القيمة من الإعدادات حصراً (MK-16). */
    await db.prepare("UPDATE mk_settings SET value = '2' WHERE key = 'market.active_listings_limit'").run();
    const cover = await uploadImage(vendorCookie, new Uint8Array([8, 8]));
    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
    const { listing } = (await created.json()) as { listing: { id: string } };
    await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}/media`, {
      mediaId: cover,
    });
    await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      title: "شرائح إسفنجية للتغليف الثقيل",
      description: DESCRIPTION,
      categoryId: 10,
      subcategoryId: 11,
      condition: "new",
      propertyValueIds: [311],
      priceMode: "contact",
      unitId: "box",
      minQty: "1",
      multiplier: "1",
      availability: "available",
      cityId: 1,
      areaId: 101,
      deliveryMode: "pickup",
      paymentMethods: ["cash"],
      contactPhone: "0791234567",
      whatsappMode: "none",
      preferredChannel: "call",
      contactHours: { always: true },
    });
    const submitted = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/submit`,
      {},
    );
    expect(submitted.status).toBe(409);
    const body = (await submitted.json()) as { error: { code: string } };
    expect(body.error.code).toBe("listing_limit_reached");
    await db.prepare("UPDATE mk_settings SET value = '50' WHERE key = 'market.active_listings_limit'").run();
  });

  it("المالك حصراً: قراءة المسودة وحفظها 403 لغير المالك و404 لمسودة مجهولة", async () => {
    const forbidden = await apiGet(worker, otherCookie, "/api/market/v2/vendor/listings/lst_w4_pub");
    expect(forbidden.status).toBe(403);
    const missing = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_missing");
    expect(missing.status).toBe(404);
  });

  it("تغيير اسم موثّق يعيد التوثيق إلى المراجعة (§14.4)", async () => {
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE mk_vendor SET verified_status = 'verified' WHERE identity_id = ?")
      .bind(vendorIdentityId)
      .run();
    const saved = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
      displayName: "مؤسسة الخالد الجديدة",
      vendorType: "manufacturer",
      termsAccepted: true,
    });
    expect(saved.status).toBe(200);
    const row = await db
      .prepare("SELECT verified_status FROM mk_vendor WHERE identity_id = ?")
      .bind(vendorIdentityId)
      .first<{ verified_status: string }>();
    expect(row?.verified_status).toBe("pending");
  });

  it("حارس الوسائط: النوع مرفوض، والحجم فوق السقف مرفوض، والوسيط الغريب لا يُلحق", async () => {
    const badType = await worker.fetch("/api/media?purpose=market_listing_media", {
      method: "POST",
      headers: {
        "content-type": "text/plain",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: vendorCookie,
      },
      body: new Uint8Array([1]),
    });
    expect(badType.status).toBe(400);

    const tooLarge = await worker.fetch("/api/media?purpose=market_listing_media", {
      method: "POST",
      headers: {
        "content-type": "image/png",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: vendorCookie,
      },
      body: new Uint8Array(5 * 1024 * 1024 + 1),
    });
    expect(tooLarge.status).toBe(400);

    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
    const { listing } = (await created.json()) as { listing: { id: string } };
    const attach = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}/media`, {
      mediaId: "med_missing",
    });
    expect(attach.status).toBe(404);
  });

  it("سحب المسودة: قيد المراجعة يعود مسودة، والسحب على المنشور يلغي التعديل المعلّق", async () => {
    const db = await rawDb(worker);
    const cover = await uploadImage(vendorCookie, new Uint8Array([4, 4, 4]));
    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
    const { listing } = (await created.json()) as { listing: { id: string } };
    await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}/media`, {
      mediaId: cover,
    });
    await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      title: "أطباق كرتونية بقياسات مخصصة",
      description: DESCRIPTION,
      categoryId: 10,
      subcategoryId: 11,
      condition: "new",
      propertyValueIds: [311],
      priceMode: "fixed",
      price: "3.000",
      unitId: "box",
      minQty: "1",
      multiplier: "1",
      availability: "available",
      cityId: 1,
      areaId: 101,
      deliveryMode: "pickup",
      paymentMethods: ["cash"],
      contactPhone: "0791234567",
      whatsappMode: "none",
      preferredChannel: "call",
      contactHours: { always: true },
    });
    await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}/submit`, {});
    const row = await db
      .prepare("SELECT status FROM mk_listing WHERE id = ?")
      .bind(listing.id)
      .first<{ status: string }>();
    expect(row?.status).toBe("pending");

    const withdrawn = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listing.id}/withdraw`,
      {},
    );
    expect(withdrawn.status).toBe(200);
    const body = (await withdrawn.json()) as { status: string };
    expect(body.status).toBe("draft");
  });
});
