/**
 * لوحة الإدارة — تصليح حارس العمل التجاري (أ.2.1) بعد مراجعة Claude
 * المستقلة للوحة (docs/admin/reports/claude-review-package.md — السؤال 2):
 * كل نقطة دخول تجارية جديدة محروسة بالحارس الموحد، ومحاولة حساب الإدارة
 * لا تنشئ أي صف، وسلوك المستخدم العادي كما كان تماماً.
 *
 *  - النقاط الثلاث التي وجدتها المراجعة: (1) حفظ خطوة تقديم السائق —
 *    الخطوة 1 تنشئ صف driver_profile فيكتسب حساب الإدارة ملف سائق رغم أن
 *    الإرسال محروس؛ (2) «حفظ» إعلان في السوق؛ (3) كشف رقم المورد — كل
 *    كشف يُحتسب في دفتر market_phone_reveal.
 *  - المسح الكامل (بند 2 من المهمة): مسارات كتابة إعلانات المورد كانت
 *    مفتوحة لحساب الإدارة عبر تجاوز الملكية القديم للمدير في
 *    requireOwnListing — الحارس الموحد يغلقها كلها، وإشراف الإدارة على
 *    الإعلان يبقى في مسارات الإدارة كما هو.
 *
 * الموجة 8 (سوق Micro — أمر docs/market/orders/wave-8.md الخطوة 3): كل نقاط
 * السوق هنا أُعيد توجيهها إلى السطح الحي للسوق الجديد — إزالة الحفظ
 * (DELETE /api/market/v2/listing/:id/saved بحارسه)، ومسح كتابات إعلان
 * المورد كافة (المسودة والإرسال والسحب ودورة الحياة والتحديث السريع
 * والمسودة الجديدة)، وإشراف الإدارة على قرار السوق الجديد
 * (/api/admin/market-v2/*). مسار كشف رقم المورد القديم ودفتره حُذف مع
 * السوق القديم؛ والتواصل الجديد (M-09) فعل طرفي بلا حارس إدارة —
 * يُسجَّل ملاحظةً صادقة في تقرير الموجة 8 (الخطوة 6).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { enableDeliveryV2 } from "./delivery.v2.helpers.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;
let adminCookie: string;
const adminEmail = "fixguard-admin@example.test";

async function makeAdmin(email: string): Promise<string> {
  const session = await signInAs(worker, { sub: email, email });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind(email)
    .run();
  return session.cookieHeader;
}

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (!row) throw new Error(`identity ${email} missing`);
  return row.id;
}

async function errorCodeOf(response: Response): Promise<string> {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code ?? "";
}

interface DenialRow {
  actor: string;
  objectType: string;
  objectId: string | null;
  result: string;
  meta: Record<string, unknown> | null;
}

/** أسطر سجل الرفض الموحد — الأحدث أولاً (نفس نمط اختبار الخطوة 2). */
async function denialRows(): Promise<DenialRow[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare(
      "SELECT actor_identity_id, object_type, object_id, result, meta_json " +
        "FROM network_audit_event WHERE action = 'admin_business_action_denied' ORDER BY id DESC",
    )
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    actor: row.actor_identity_id === null ? "" : String(row.actor_identity_id),
    objectType: String(row.object_type),
    objectId: row.object_id === null ? null : String(row.object_id),
    result: String(row.result),
    meta:
      row.meta_json === null || row.meta_json === undefined
        ? null
        : (JSON.parse(String(row.meta_json)) as Record<string, unknown>),
  }));
}

async function countRows(sql: string, ...binds: unknown[]): Promise<number> {
  const db = await rawDb(worker);
  const row = await db
    .prepare(sql)
    .bind(...binds)
    .first<{ n: number | string }>();
  return Number(row?.n ?? 0);
}

async function uploadMedia(cookie: string, purpose: string): Promise<string> {
  const response = await worker.fetch(`/api/media?purpose=${purpose}`, {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: pngBytes([1, 2, 3, 4]),
  });
  if (response.status !== 201) throw new Error(`media upload failed: ${response.status}`);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

async function apiDelete(cookie: string, path: string): Promise<Response> {
  return worker.fetch(path, {
    method: "DELETE",
    headers: { "content-type": "application/json", origin: worker.origin, "x-micro-api": "1", cookie },
    body: JSON.stringify({}),
  });
}

interface PublishedListing {
  vendorCookie: string;
  listingId: string;
}

/** مورد كامل + إعلان منشور بقرار إدارة — عبر الواجهات الحقيقية للسوق الجديد. */
async function publishListing(title: string, phone: string): Promise<PublishedListing> {
  /* الموجة 8 (أمر wave-8.md الخطوة 3): النشر عبر السطح الحي وحده — ملف
   * المورد v2 ثم مسودة المحرر الكاملة بصورتها وإرسالها ثم قرار الإدارة
   * (القبول مع phoneVerified يحقق الرقم §14.3). مسار النشر القديم (الملف
   * القديم والمراجعة القديمة واعتماد وسائطها) حُذف مع السوق القديم. */
  const vendor = await signInAs(worker, {
    sub: `fixguard-vendor-${phone.slice(-4)}`,
    email: `fixguard-vendor-${phone.slice(-4)}@example.test`,
  });
  /* بذر البيانات المرجعية الخمسة (نمط الموجة 4/7 نفسه — startWorker يجرد
   * الجداول): المدينة والمنطقة والقسمان والخاصية وقيمتها، مع حد الإعلانات
   * الفعّالة في mk_settings. */
  {
    const db = await rawDb(worker);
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
    await db
      .prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (1, 10, 'المادة', 1)")
      .run();
    await db
      .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (311, 1, 'كرتون', 1)")
      .run();
    await db
      .prepare(
        "INSERT INTO mk_settings (key, value) VALUES ('market.active_listings_limit', '50') ON CONFLICT DO NOTHING",
      )
      .run();
    /* سوق-74 (إصلاح CI 29/12): كتابات إعلانات المورد تمر بمحرك الثقة فقارئ
     * الحدّين يطلبهما — بذرة المفتاحين (نمط wave7.admin). */
    await db
      .prepare(
        "INSERT INTO mk_settings (key, value) VALUES ('market.trust.accepted_listings', '3'), " +
          "('market.trust.no_proven_report_days', '90') ON CONFLICT DO NOTHING",
      )
      .run();
  }
  const activation = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/profile", {
    displayName: "مورد اختبار الحارس",
    vendorType: "manufacturer",
    termsAccepted: true,
  });
  if (activation.status !== 200) throw new Error(`vendor activation failed: ${activation.status}`);
  const media = await uploadMedia(vendor.cookieHeader, "market_listing_media");
  const created = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/listings", {});
  if (created.status !== 201) throw new Error(`listing creation failed: ${created.status}`);
  const { listing } = (await created.json()) as { listing: { id: string } };
  const attached = await apiPost(
    worker,
    vendor.cookieHeader,
    `/api/market/v2/vendor/listings/${listing.id}/media`,
    { mediaId: media },
  );
  if (attached.status !== 200) throw new Error(`media attach failed: ${attached.status}`);
  const saved = await apiPost(worker, vendor.cookieHeader, `/api/market/v2/vendor/listings/${listing.id}`, {
    title,
    description: "وصف مادة كافٍ للطول المطلوب في اختبار تصليح حارس العمل.",
    categoryId: 10,
    subcategoryId: 11,
    condition: "new",
    propertyValueIds: [311],
    priceMode: "fixed",
    price: "15.000",
    unitId: "carton",
    minQty: "10",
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
  if (saved.status !== 200) throw new Error(`draft save failed: ${saved.status}`);
  const submitted = await apiPost(
    worker,
    vendor.cookieHeader,
    `/api/market/v2/vendor/listings/${listing.id}/submit`,
    {},
  );
  if (submitted.status !== 200) throw new Error(`listing submit failed: ${submitted.status}`);
  /* قرار الإدارة ينشر — هذا المسار الإداري لا يمسه الحارس. */
  const approved = await apiPost(
    worker,
    adminCookie,
    `/api/admin/market-v2/listings/${listing.id}/decision`,
    {
      decision: "accept",
      phoneVerified: true,
    },
  );
  if (approved.status !== 200) throw new Error(`listing approval failed: ${approved.status}`);
  return { vendorCookie: vendor.cookieHeader, listingId: listing.id };
}

beforeEach(async () => {
  worker = await startWorker();
  adminCookie = await makeAdmin(adminEmail);
});

afterEach(async () => {
  await worker.close();
});

/* ─── النقطة 1 من المراجعة: حفظ خطوة تقديم السائق ────────────────────── */

describe("أ.2.1 تصليح الحارس — حفظ خطوة تقديم السائق (driver/step)", () => {
  it("حساب الإدارة: 403 admin_account_no_business وسطر سجل denied ولا ينشأ أي صف driver_profile", async () => {
    await enableDeliveryV2(worker);
    const refused = await apiPost(worker, adminCookie, "/api/delivery-v2/driver/step", {
      step: 1,
      data: {
        displayName: "سائق الإدارة",
        phone: "962790000201",
        nationalIdNo: "9876543210",
        photoMediaId: "md_any",
      },
    });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    const denials = await denialRows();
    expect(denials).toHaveLength(1);
    expect(denials[0].result).toBe("denied");
    expect(denials[0].objectType).toBe("driver_profile");
    expect(denials[0].meta?.action).toBe("driver_application");
    expect(denials[0].meta?.route).toBe("/api/delivery-v2/driver/step");
    /* لا ملف سائق إطلاقاً: الخطوة 1 هي التي كانت تنشئ الصف قبل الحارس. */
    const adminId = await identityIdOf(adminEmail);
    expect(await countRows("SELECT COUNT(*) AS n FROM driver_profile WHERE identity_id = ?", adminId)).toBe(
      0,
    );
  });

  it("المستخدم العادي: الخطوة 1 تنشئ الطلب كما كان تماماً (201 وصف draft برقم سائق)", async () => {
    await enableDeliveryV2(worker);
    const user = await signInAs(worker, {
      sub: "fixguard-driver",
      email: "fixguard-driver@example.test",
    });
    const photo = await uploadMedia(user.cookieHeader, "driver_photo");
    const saved = await apiPost(worker, user.cookieHeader, "/api/delivery-v2/driver/step", {
      step: 1,
      data: {
        displayName: "سائق عادي كالعادة",
        phone: "962790000202",
        nationalIdNo: "1234567890",
        photoMediaId: photo,
      },
    });
    expect(saved.status).toBe(201);
    const identityId = await identityIdOf("fixguard-driver@example.test");
    expect(
      await countRows("SELECT COUNT(*) AS n FROM driver_profile WHERE identity_id = ?", identityId),
    ).toBe(1);
    /* ولا سطر رفض في السجل — الحارس لا يمس غير المدير. */
    expect(await denialRows()).toHaveLength(0);
  });
});

/* ─── النقطة 2 من المراجعة: «حفظ» إعلان في السوق ─────────────────────── */

describe("أ.2.1 تصليح الحارس — إزالة الحفظ في السوق الجديد (DELETE saved)", () => {
  it("حساب الإدارة: 403 وسطر سجل ولا صف حفظ؛ والمستخدم العادي يحفظ ويزيل كما كان", async () => {
    const { listingId } = await publishListing("مادة اختبار الحفظ من الإدارة", "0791000001");
    const refused = await apiDelete(adminCookie, `/api/market/v2/listing/${listingId}/saved`);
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    const denials = await denialRows();
    expect(denials).toHaveLength(1);
    expect(denials[0].objectType).toBe("mk_saved");
    expect(denials[0].meta?.action).toBe("saved_listing");
    expect(denials[0].meta?.route).toBe("/api/market/v2/listing/:id/saved");
    const adminId = await identityIdOf(adminEmail);
    expect(await countRows("SELECT COUNT(*) AS n FROM mk_saved WHERE identity_id = ?", adminId)).toBe(0);
    /* المستخدم العادي كما كان: حفظ (تبديل الموجة 3) ثم إزالة (نقطة الموجة 6). */
    const user = await signInAs(worker, { sub: "fixguard-saver", email: "fixguard-saver@example.test" });
    const on = await apiPost(worker, user.cookieHeader, `/api/market/v2/listing/${listingId}/saved`, {});
    expect(on.status).toBe(200);
    expect(((await on.json()) as { saved: boolean }).saved).toBe(true);
    const userId = await identityIdOf("fixguard-saver@example.test");
    expect(await countRows("SELECT COUNT(*) AS n FROM mk_saved WHERE identity_id = ?", userId)).toBe(1);
    const off = await apiDelete(user.cookieHeader, `/api/market/v2/listing/${listingId}/saved`);
    expect(off.status).toBe(200);
    expect(((await off.json()) as { saved: boolean }).saved).toBe(false);
    expect(await countRows("SELECT COUNT(*) AS n FROM mk_saved WHERE identity_id = ?", userId)).toBe(0);
  });
});

/* ─── النقطة 3 من المراجعة: كشف رقم المورد ───────────────────────────── */

/* الموجة 8 (أمر wave-8.md الخطوة 3): مسار كشف رقم المورد القديم ودفتره
 * (market_phone_reveal) حُذفا مع السوق القديم؛ ومكافئه في العالم الجديد —
 * التواصل (POST /api/market/v2/listing/:id/contact بعد الضغطة، M-09) —
 * فعلٌ طرفي لا يحمل حارس refuseAdminBusinessAction (القراءة للجميع بعد
 * الضغطة والعدّ اليومي للموردين المختلفين في البنية القائمة)، ويُسجَّل
 * ذلك ملاحظةً صادقة في تقرير الموجة 8 (الخطوة 6) لا تصليحاً صامتاً في
 * موجة الحذف. حارس العمل التجاري نفسه على كتابات السوق الحية يُفحص في
 * النقطتين أعلاه وأدناه. */

/* ─── المسح الكامل: مسارات كتابة إعلانات المورد ─────────────────────── */

describe("أ.2.1 تصليح الحارس — مسارات كتابة إعلانات المورد (الحارس الموحد على السوق الجديد)", () => {
  it("حساب الإدارة مرفوض على كتابات الإعلان كلها بلا أي كتابة؛ وإشراف الإدارة على الإعلان يعمل كما هو", async () => {
    const { listingId } = await publishListing("مادة اختبار مسارات المورد", "0791000003");
    const db = await rawDb(worker);
    const before = await db
      .prepare("SELECT * FROM mk_listing WHERE id = ?")
      .bind(listingId)
      .first<Record<string, unknown>>();
    const attempts: Array<[string, string, unknown, string]> = [
      ["إنشاء مسودة", `/api/market/v2/vendor/listings`, {}, "/api/market/v2/vendor/listings"],
      [
        "حفظ المسودة",
        `/api/market/v2/vendor/listings/${listingId}`,
        { title: "محاولة إدارة على المسودة" },
        "/api/market/v2/vendor/listings/:id",
      ],
      [
        "ربط صورة",
        `/api/market/v2/vendor/listings/${listingId}/media`,
        { mediaId: "md_any" },
        "/api/market/v2/vendor/listings/:id/media",
      ],
      [
        "الإرسال",
        `/api/market/v2/vendor/listings/${listingId}/submit`,
        {},
        "/api/market/v2/vendor/listings/:id/submit",
      ],
      [
        "السحب",
        `/api/market/v2/vendor/listings/${listingId}/withdraw`,
        {},
        "/api/market/v2/vendor/listings/:id/withdraw",
      ],
      [
        "تأكيد التوفر",
        `/api/market/v2/vendor/listings/${listingId}/confirm`,
        {},
        "/api/market/v2/vendor/listings/:id/confirm",
      ],
      [
        "النشر مجدداً",
        `/api/market/v2/vendor/listings/${listingId}/republish`,
        {},
        "/api/market/v2/vendor/listings/:id/republish",
      ],
      [
        "الإيقاف",
        `/api/market/v2/vendor/listings/${listingId}/pause`,
        {},
        "/api/market/v2/vendor/listings/:id/pause",
      ],
      [
        "العودة",
        `/api/market/v2/vendor/listings/${listingId}/restore`,
        {},
        "/api/market/v2/vendor/listings/:id/restore",
      ],
      [
        "الحذف",
        `/api/market/v2/vendor/listings/${listingId}/delete`,
        {},
        "/api/market/v2/vendor/listings/:id/delete",
      ],
      [
        "التحديث السريع",
        `/api/market/v2/vendor/listings/${listingId}/quick-update`,
        { price: "16.000", minQty: "6", multiplier: "1", availability: "on_order" },
        "/api/market/v2/vendor/listings/:id/quick-update",
      ],
    ];
    for (const [label, path, body] of attempts) {
      const refused = await apiPost(worker, adminCookie, path, body);
      expect(refused.status, label).toBe(403);
      expect(await errorCodeOf(refused), label).toBe("admin_account_no_business");
    }
    /* أسطر الرفض بالمسارات الأحد عشر نفسها (الأحدث أولاً)، ولا كتابة واحدة تمت. */
    const denials = await denialRows();
    expect(denials).toHaveLength(attempts.length);
    const routes = denials.map(row => String(row.meta?.route));
    expect(routes).toEqual([...attempts].reverse().map(Attempt => Attempt[3]));
    for (const row of denials) {
      expect(row.meta?.action).toBe("listing");
      expect(row.objectType).toBe("mk_listing");
      expect(row.result).toBe("denied");
    }
    const after = await db
      .prepare("SELECT * FROM mk_listing WHERE id = ?")
      .bind(listingId)
      .first<Record<string, unknown>>();
    expect(after).toEqual(before);
    expect(
      await countRows("SELECT COUNT(*) AS n FROM mk_listing_media WHERE listing_id = ?", listingId),
    ).toBe(1);
    /* إشراف الإدارة الحقيقي (سطح الإدارة الجديد) ما زال يعمل للمدير كما هو. */
    const suspend = await apiPost(worker, adminCookie, `/api/admin/market-v2/listings/${listingId}/suspend`, {
      reason: "إيقاف إداري موثق للتحقق أن سطح الإدارة سليم",
    });
    expect(suspend.status).toBe(200);
    const unsuspend = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/listings/${listingId}/unsuspend`,
      {},
    );
    expect(unsuspend.status).toBe(200);
  });

  it("المورد نفسه: مسارات الكتابة الحية تعمل كما بُنيت", async () => {
    const { vendorCookie, listingId } = await publishListing("مادة سلوك المورد بعد الحارس", "0791000004");
    const quick = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/quick-update`,
      {
        price: "16.000",
        minQty: "6",
        multiplier: "1",
        availability: "on_order",
      },
    );
    expect(quick.status).toBe(200);
    const confirm = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/confirm`,
      {},
    );
    expect(confirm.status).toBe(200);
    const pause = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/pause`,
      {},
    );
    expect(pause.status).toBe(200);
    const restore = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/restore`,
      {},
    );
    expect(restore.status).toBe(200);
    const remove = await apiPost(
      worker,
      vendorCookie,
      `/api/market/v2/vendor/listings/${listingId}/delete`,
      {},
    );
    expect(remove.status).toBe(200);
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT status FROM mk_listing WHERE id = ?")
      .bind(listingId)
      .first<{ status: string }>();
    expect(String(row?.status)).toBe("deleted");
  });
});
