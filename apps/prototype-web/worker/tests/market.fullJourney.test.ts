/**
 * سوق-87 (أمر phase4-final — DOC-057): رحلة كاملة عبر HTTP على العامل
 * الحقيقي وPostgreSQL، بنمط market.wave4.editor.test.ts — مورد جديد من إنشاء
 * الملف حتى الإرسال، فقبول الإدارة مع تحقق الرقم، فمشترٍ يرى الشرائح
 * والخيار والساعات ويتواصل واتساب بالرقم الصحيح، فتعديل المورد للسعر
 * والصورة وقبول الإدارة للنسخة المعدلة وتغير العام، فالإيقاف الإداري
 * ورفعه ثم إيقاف المورد وإعادة الإظهار. الكتابة المباشرة في الجداول
 * لإنشاء الحسابات والبذرة فقط.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;
let vendorCookie = "";
let buyerCookie = "";
let adminCookie = "";

async function identityOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return String(row!.id);
}

async function grantAdmin(email: string): Promise<void> {
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(await identityOf(email))
    .run();
}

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

const DESCRIPTION = "أرفف معدنية بطلاء مضاد للصدأ، تُجمع خلال يوم، وتتحمل الأوزان الثقيلة.";

const DRAFT_BODY = (overrides: Record<string, unknown> = {}) => ({
  title: "أرفف معدنية للمستودعات",
  description: DESCRIPTION,
  categoryId: 10,
  subcategoryId: 11,
  condition: "new",
  propertyValueIds: [311],
  priceMode: "tiered",
  price: null,
  tiers: [
    { fromQty: "10", unitPrice: "12.500" },
    { fromQty: "50", unitPrice: "11.000" },
  ],
  options: [{ name: "الطول 2 متر", price: "15.000", minQty: "1", availability: "available" }],
  unitId: "carton",
  minQty: "10",
  multiplier: "1",
  availability: "available",
  cityId: 1,
  areaId: 101,
  deliveryMode: "deliver",
  deliverCityIds: [1],
  servesCityIds: [],
  paymentMethods: ["cash"],
  contactPhone: "0791234567",
  whatsappMode: "other",
  whatsappPhone: "0795550000",
  preferredChannel: "whatsapp",
  contactHours: { always: false, days: ["sun"], from: "09:00", to: "10:00" },
  ...overrides,
});

beforeAll(async () => {
  worker = await startWorker();
  vendorCookie = (await signInAs(worker, { sub: "fj-vendor", email: "fj-vendor@example.test" })).cookieHeader;
  buyerCookie = (await signInAs(worker, { sub: "fj-buyer", email: "fj-buyer@example.test" })).cookieHeader;
  adminCookie = (await signInAs(worker, { sub: "fj-admin", email: "fj-admin@example.test" })).cookieHeader;
  await grantAdmin("fj-admin@example.test");
  const db = await rawDb(worker);
  /* startWorker يجرد الجداول — تُعاد بذرة الإعدادات (MK-16 وقراءة التفاصيل
   * والتواصل وحدّا الثقة لسوق-74 لأن قرار القبول يعيد حسابها). */
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
    ["market.active_listings_limit", "50"],
    ["market.trust.accepted_listings", "3"],
    ["market.trust.no_proven_report_days", "90"],
  ] as const) {
    await db
      .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(key, value)
      .run();
  }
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
});

afterAll(async () => {
  await worker.close();
});

describe("سوق-87 — الرحلة الكاملة عبر HTTP", () => {
  it("من إنشاء المورد حتى الإيقافين ورفعهما، بكل القرارات على المسارات الكنونية", async () => {
    /* ── 1) مورد جديد: بيانات، ثم إعلان بشريحتين وخيار وساعات محددة
     * وصورتين، ثم إرسال. */
    const profile = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
      displayName: "ورش الرحلة الكاملة",
      vendorType: "manufacturer",
      termsAccepted: true,
    });
    expect(profile.status).toBe(200);

    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
    expect(created.status).toBe(201);
    const listingId = ((await created.json()) as { listing: { id: string } }).listing.id;

    const cover = await uploadImage(vendorCookie, new Uint8Array([1, 2, 3, 4]));
    const photo = await uploadImage(vendorCookie, new Uint8Array([5, 6, 7, 8]));
    for (const mediaId of [cover, photo]) {
      const media = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listingId}/media`, {
        mediaId,
      });
      expect(media.status).toBe(200);
    }

    const saved = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}`,
      DRAFT_BODY(),
    );
    expect(saved.status).toBe(200);

    const submitted = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/submit`,
      {},
    );
    expect(submitted.status).toBe(200);
    const submittedBody = (await submitted.json()) as { listing: { status: string } };
    expect(submittedBody.listing.status).toBe("pending");

    /* ── 2) الإدارة: القبول مع تحقق الرقم — رقم جديد لم يتحقق يُرفض
     * أولاً (409 phone_unverified) ثم phoneVerified يحقق ويقبل. */
    const blocked = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/listings/${listingId}/decision`,
      { decision: "accept" },
    );
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "phone_unverified",
    );

    const accepted = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/listings/${listingId}/decision`,
      { decision: "accept", phoneVerified: true },
    );
    expect(accepted.status).toBe(200);

    /* ── 3) مشترٍ: يرى الشرائح والخيار والساعات، ويتواصل واتساب
     * بالرقم الصحيح. */
    const detailResponse = await apiGet(worker, buyerCookie, `/api/market/v2/listing/${listingId}`);
    expect(detailResponse.status).toBe(200);
    const detail = (await detailResponse.json()) as {
      tiers: { fromQty: number; unitPrice: string }[];
      options: { name: string }[];
      contactHours: { always: boolean; days: string[]; from: string; to: string };
    };
    expect(detail.tiers.length).toBe(2);
    expect(detail.tiers[0].unitPrice).toBe("12.500");
    expect(detail.options.map(option => option.name)).toEqual(["الطول 2 متر"]);
    expect(detail.contactHours).toEqual({ always: false, days: ["sun"], from: "09:00", to: "10:00" });

    const contact = await apiPost(worker, buyerCookie, `/api/market/v2/listing/${listingId}/contact`, {
      channel: "whatsapp",
      qty: 20,
    });
    expect(contact.status).toBe(200);
    const contactBody = (await contact.json()) as {
      whatsappPhone: string;
      preferredChannel: string;
      message: string;
    };
    expect(contactBody.whatsappPhone).toBe("0795550000");
    expect(contactBody.preferredChannel).toBe("whatsapp");

    /* ── 4) المورد يعدّل السعر والصورة، والإدارة ترى القديم والجديد
     * وتقبل، والعام يتغير. */
    const newPhoto = await uploadImage(vendorCookie, new Uint8Array([9, 9, 9, 9]));
    const mediaEdit = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/media`,
      { mediaId: newPhoto },
    );
    expect(mediaEdit.status).toBe(200);
    const editBody = DRAFT_BODY({
      tiers: [
        { fromQty: "10", unitPrice: "13.750" },
        { fromQty: "50", unitPrice: "12.000" },
      ],
    });
    const edited = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}`,
      editBody,
    );
    expect(edited.status).toBe(200);
    const resubmitted = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/submit`,
      {},
    );
    expect(resubmitted.status).toBe(200);

    /* الإدارة ترى القديم والجديد قبل القرار. */
    const adminDetail = await apiGet(worker, adminCookie, `/api/admin/market-v2/listings/${listingId}`);
    expect(adminDetail.status).toBe(200);
    const adminBody = (await adminDetail.json()) as {
      /* القديم والجديد: حالة النسخة في القمة وملخص الفروق في changes —
       * تغيّر الغلاف والشرائح يظهران هنا قبل القرار. */
      revisionStatus: string;
      changes: { field: string; before: string; after: string }[] | null;
    };
    expect(adminBody.revisionStatus).toBe("pending");
    expect(adminBody.changes?.some(change => change.field === "gallery")).toBe(true);

    const revisionAccepted = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/listings/${listingId}/decision`,
      { decision: "accept" },
    );
    expect(revisionAccepted.status).toBe(200);

    /* العام يتغير — السعر الجديد ظاهر والقديم ذهب. */
    const afterEdit = await apiGet(worker, buyerCookie, `/api/market/v2/listing/${listingId}`);
    expect(afterEdit.status).toBe(200);
    const afterEditBody = (await afterEdit.json()) as { tiers: { unitPrice: string }[] };
    expect(afterEditBody.tiers.map(tier => tier.unitPrice)).toEqual(["13.750", "12.000"]);

    /* ── 5) الإدارة توقف ثم تعيد — والمورد يوقف ثم يعيد الإظهار. */
    const suspended = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/listings/${listingId}/suspend`,
      {
        reason: "فحص سلامة المحتوى",
      },
    );
    expect(suspended.status).toBe(200);
    const duringSuspend = await apiGet(worker, buyerCookie, `/api/market/v2/listing/${listingId}`);
    expect(duringSuspend.status).toBe(410);

    const unsuspended = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/listings/${listingId}/unsuspend`,
      {},
    );
    expect(unsuspended.status).toBe(200);
    const afterUnsuspend = await apiGet(worker, buyerCookie, `/api/market/v2/listing/${listingId}`);
    expect(afterUnsuspend.status).toBe(200);

    const paused = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listingId}/pause`, {
      reason: "انتهى المخزون مؤقتاً",
    });
    expect(paused.status).toBe(200);
    const duringPause = await apiGet(worker, buyerCookie, `/api/market/v2/listing/${listingId}`);
    expect(duringPause.status).toBe(410);

    const restored = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/restore`,
      {},
    );
    expect(restored.status).toBe(200);
    const afterRestore = await apiGet(worker, buyerCookie, `/api/market/v2/listing/${listingId}`);
    expect(afterRestore.status).toBe(200);
    const finalBody = (await afterRestore.json()) as { tiers: { unitPrice: string }[] };
    expect(finalBody.tiers[0].unitPrice).toBe("13.750");
  });
});
