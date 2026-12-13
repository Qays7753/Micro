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
 *  - المسح الكامل (بند 2 من المهمة): مسارات كتابة إعلانات المورد الخمسة
 *    كانت مفتوحة لحساب الإدارة عبر تجاوز الملكية القديم للمدير في
 *    requireOwnListing — الحارس الموحد يغلقها كلها، وإشراف الإدارة على
 *    الإعلان يبقى في مسارات /api/market/review/* كما هو.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apiPost, createWorkspace, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { enableDeliveryV2 } from "./delivery.v2.helpers.ts";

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
    body: new Uint8Array([1, 2, 3, 4]),
  });
  if (response.status !== 201) throw new Error(`media upload failed: ${response.status}`);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

interface PublishedListing {
  vendorCookie: string;
  profileId: string;
  listingId: string;
}

/** مورد كامل بلا статع + إعلان منشور معتمد باتصال تحقق — عبر الواجهات الحقيقية. */
async function publishListing(title: string, phone: string): Promise<PublishedListing> {
  const vendor = await signInAs(worker, {
    sub: `fixguard-vendor-${phone.slice(-4)}`,
    email: `fixguard-vendor-${phone.slice(-4)}@example.test`,
  });
  const workspaceId = await createWorkspace(worker, vendor.cookieHeader, `مشروع ${title}`);
  const activation = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/profile", {
    displayName: "مورد اختبار الحارس",
    contactPhone: phone,
    governorate: "عمان",
    supplierType: "manufacturer",
    deliveryOption: "delivery",
    termsAccepted: true,
    workspaceId,
  });
  if (activation.status !== 201) throw new Error(`vendor activation failed: ${activation.status}`);
  const { profile } = (await activation.json()) as { profile: { id: string } };
  const created = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/listings", {
    title,
    category: "packaging",
    governorate: "عمان",
    description: "وصف مادة كافٍ للطول المطلوب في اختبار تصليح حارس العمل.",
    contactType: "phone",
    contactValue: phone,
    pricing: { mode: "fixed", priceMicroJod: "1500000", basis: { units: "1", unit: "حبة" } },
    quantity: { unit: "حبة", minQuantityMilli: "1000", stepMilli: "500", unpacked: true },
  });
  if (created.status !== 201) throw new Error(`listing creation failed: ${created.status}`);
  const { listing } = (await created.json()) as { listing: { id: string } };
  const submitted = await apiPost(
    worker,
    vendor.cookieHeader,
    `/api/market/vendor/listings/${listing.id}/submit`,
    {},
  );
  if (submitted.status !== 200) throw new Error(`listing submit failed: ${submitted.status}`);
  /* اعتماد الإدارة للإعلان عبر سطح المراجعة — هذا المسار الإداري لا يمسه الحارس. */
  const approved = await apiPost(worker, adminCookie, `/api/market/review/listing/${listing.id}`, {
    action: "approve",
    verificationCall: { done: true, note: "اتصال تحقق موثق لاختبار الحارس" },
  });
  if (approved.status !== 200) throw new Error(`listing approval failed: ${approved.status}`);
  return { vendorCookie: vendor.cookieHeader, profileId: profile.id, listingId: listing.id };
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

describe("أ.2.1 تصليح الحارس — «حفظ» إعلان في السوق (saved/:listingId)", () => {
  it("حساب الإدارة: 403 وسطر سجل ولا صف حفظ؛ والمستخدم العادي يحفظ ويلغي كما كان", async () => {
    const { listingId } = await publishListing("مادة اختبار الحفظ من الإدارة", "+962799100001");
    const refused = await apiPost(worker, adminCookie, `/api/market/saved/${listingId}`, {});
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    const denials = await denialRows();
    expect(denials).toHaveLength(1);
    expect(denials[0].objectType).toBe("supplier_listing");
    expect(denials[0].meta?.action).toBe("market_save");
    expect(denials[0].meta?.route).toBe("/api/market/saved/:listingId");
    const adminId = await identityIdOf(adminEmail);
    expect(
      await countRows("SELECT COUNT(*) AS n FROM market_saved_item WHERE identity_id = ?", adminId),
    ).toBe(0);
    /* المستخدم العادي كما كان: حفظ ثم إلغاء. */
    const user = await signInAs(worker, { sub: "fixguard-saver", email: "fixguard-saver@example.test" });
    const on = await apiPost(worker, user.cookieHeader, `/api/market/saved/${listingId}`, {});
    expect(on.status).toBe(200);
    expect(((await on.json()) as { saved: boolean }).saved).toBe(true);
    const userId = await identityIdOf("fixguard-saver@example.test");
    expect(await countRows("SELECT COUNT(*) AS n FROM market_saved_item WHERE identity_id = ?", userId)).toBe(
      1,
    );
    const off = await apiPost(worker, user.cookieHeader, `/api/market/saved/${listingId}`, {});
    expect(off.status).toBe(200);
    expect(((await off.json()) as { saved: boolean }).saved).toBe(false);
    expect(await countRows("SELECT COUNT(*) AS n FROM market_saved_item WHERE identity_id = ?", userId)).toBe(
      0,
    );
  });
});

/* ─── النقطة 3 من المراجعة: كشف رقم المورد ───────────────────────────── */

describe("أ.2.1 تصليح الحارس — كشف رقم المورد (reveal-phone)", () => {
  it("حساب الإدارة: 403 وسطر سجل ولا كشف يُحتسب في الدفتر؛ والمستخدم بلا دور يكشف كما كان", async () => {
    const { listingId } = await publishListing("مادة اختبار كشف الرقم من الإدارة", "+962799100002");
    const refused = await apiPost(worker, adminCookie, `/api/market/listings/${listingId}/reveal-phone`, {});
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    const denials = await denialRows();
    expect(denials).toHaveLength(1);
    expect(denials[0].objectType).toBe("supplier_profile");
    expect(denials[0].meta?.action).toBe("market_phone_reveal");
    expect(denials[0].meta?.route).toBe("/api/market/listings/:id/reveal-phone");
    const adminId = await identityIdOf(adminEmail);
    expect(
      await countRows("SELECT COUNT(*) AS n FROM market_phone_reveal WHERE identity_id = ?", adminId),
    ).toBe(0);
    /* المستخدم بلا دور كما كان (قرار §8-3: بلا بوابة دور) — 200 والرقم والدفتر يُحتسب. */
    const user = await signInAs(worker, {
      sub: "fixguard-revealer",
      email: "fixguard-revealer@example.test",
    });
    const revealed = await apiPost(
      worker,
      user.cookieHeader,
      `/api/market/listings/${listingId}/reveal-phone`,
      {},
    );
    expect(revealed.status).toBe(200);
    const body = (await revealed.json()) as { phone: string; remainingToday: number };
    expect(body.phone).toBe("+962799100002");
    expect(body.remainingToday).toBe(9);
    const userId = await identityIdOf("fixguard-revealer@example.test");
    expect(
      await countRows("SELECT COUNT(*) AS n FROM market_phone_reveal WHERE identity_id = ?", userId),
    ).toBe(1);
  });
});

/* ─── المسح الكامل: مسارات كتابة إعلانات المورد الخمسة ───────────────── */

describe("أ.2.1 تصليح الحارس — مسارات كتابة إعلانات المورد (تجاوز ملكية requireOwnListing)", () => {
  it("حساب الإدارة مرفوض على السبعة كلها بلا أي كتابة؛ وإشراف الإدارة على الإعلان يعمل كما هو", async () => {
    const { listingId } = await publishListing("مادة اختبار مسارات المورد", "+962799100003");
    const db = await rawDb(worker);
    const before = await db
      .prepare(
        "SELECT status, work_copy_json, availability_confirmed_at, updated_at FROM supplier_listing WHERE id = ?",
      )
      .bind(listingId)
      .first<Record<string, unknown>>();
    const attempts: Array<[string, string, unknown]> = [
      [
        "تعديل نسخة العمل",
        `/api/market/vendor/listings/${listingId}`,
        { description: "محاولة إدارة لتعديل وصف الإعلان بطول كافٍ للقاعدة." },
      ],
      ["تأكيد التوفر", `/api/market/vendor/listings/${listingId}/confirm-availability`, {}],
      [
        "التعديل المباشر",
        `/api/market/vendor/listings/${listingId}/direct-update`,
        { priceMicroJod: "1600000" },
      ],
      ["ربط صورة", `/api/market/vendor/listings/${listingId}/media`, { mediaId: "md_any" }],
      ["إيقاف", `/api/market/vendor/listings/${listingId}/pause`, {}],
      ["عودة", `/api/market/vendor/listings/${listingId}/resume`, {}],
      ["أرشفة", `/api/market/vendor/listings/${listingId}/archive`, {}],
    ];
    for (const [label, path, body] of attempts) {
      const refused = await apiPost(worker, adminCookie, path, body);
      expect(refused.status, label).toBe(403);
      expect(await errorCodeOf(refused), label).toBe("admin_account_no_business");
    }
    /* سبعة أسطر رفض بالمسارات السبعة نفسها، ولا كتابة واحدة تمت. */
    const denials = await denialRows();
    expect(denials).toHaveLength(7);
    const routes = denials.map(row => String(row.meta?.route));
    expect(routes).toEqual([
      "/api/market/vendor/listings/:id/archive",
      "/api/market/vendor/listings/:id/resume",
      "/api/market/vendor/listings/:id/pause",
      "/api/market/vendor/listings/:id/media",
      "/api/market/vendor/listings/:id/direct-update",
      "/api/market/vendor/listings/:id/confirm-availability",
      "/api/market/vendor/listings/:id",
    ]);
    for (const row of denials) {
      expect(row.meta?.action).toBe("listing");
      expect(row.objectType).toBe("supplier_listing");
      expect(row.result).toBe("denied");
    }
    const after = await db
      .prepare(
        "SELECT status, work_copy_json, availability_confirmed_at, updated_at FROM supplier_listing WHERE id = ?",
      )
      .bind(listingId)
      .first<Record<string, unknown>>();
    expect(String(after?.status)).toBe("approved_for_publish");
    expect(String(after?.work_copy_json)).toBe(String(before?.work_copy_json));
    expect(String(after?.availability_confirmed_at)).toBe(String(before?.availability_confirmed_at));
    expect(await countRows("SELECT COUNT(*) AS n FROM listing_media WHERE listing_id = ?", listingId)).toBe(
      0,
    );
    /* إشراف الإدارة الحقيقي (سطح المراجعة) ما زال يعمل للمدير كما هو. */
    const suspend = await apiPost(worker, adminCookie, `/api/market/review/listing/${listingId}`, {
      action: "admin_suspend",
      reason: "إيقاف إداري موثق للتحقق أن سطح المراجعة سليم",
    });
    expect(suspend.status).toBe(200);
    const unsuspend = await apiPost(worker, adminCookie, `/api/market/review/listing/${listingId}`, {
      action: "unsuspend",
      reason: "رفع الإيقاف الإداري للتحقق أن سطح المراجعة سليم",
    });
    expect(unsuspend.status).toBe(200);
  });

  it("المورد نفسه: كل مسارات الكتابة السبعة تعمل كما كانت تماماً", async () => {
    const { vendorCookie, listingId } = await publishListing("مادة سلوك المورد بعد الحارس", "+962799100004");
    const media = await uploadMedia(vendorCookie, "market_listing_media");
    const attach = await apiPost(worker, vendorCookie, `/api/market/vendor/listings/${listingId}/media`, {
      mediaId: media,
    });
    expect(attach.status).toBe(200);
    const confirm = await apiPost(
      worker,
      vendorCookie,
      `/api/market/vendor/listings/${listingId}/confirm-availability`,
      {},
    );
    expect(confirm.status).toBe(200);
    const direct = await apiPost(
      worker,
      vendorCookie,
      `/api/market/vendor/listings/${listingId}/direct-update`,
      {
        priceMicroJod: "1600000",
      },
    );
    expect(direct.status).toBe(200);
    const update = await apiPost(worker, vendorCookie, `/api/market/vendor/listings/${listingId}`, {
      description: "وصف محدث كافٍ للطول المطلوب في اختبار سلوك المورد.",
    });
    expect(update.status).toBe(200);
    const pause = await apiPost(worker, vendorCookie, `/api/market/vendor/listings/${listingId}/pause`, {});
    expect(pause.status).toBe(200);
    const resume = await apiPost(worker, vendorCookie, `/api/market/vendor/listings/${listingId}/resume`, {});
    expect(resume.status).toBe(200);
    const archive = await apiPost(
      worker,
      vendorCookie,
      `/api/market/vendor/listings/${listingId}/archive`,
      {},
    );
    expect(archive.status).toBe(200);
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT status FROM supplier_listing WHERE id = ?")
      .bind(listingId)
      .first<{ status: string }>();
    expect(String(row?.status)).toBe("archived");
  });
});
