/**
 * Account role lifecycle (Post-Group 6 continuous completion — WS-251/DOC-041,
 * owner order 7593b9c4 §4 G01): the non-destructive role-removal and
 * draft-cancellation behavior stated verbatim in the 2026-11-21 final
 * decisions (ب — دورة الدور Q5):
 *
 *   - «إلغاء المسودة فوري» — an immediate draft cancel that deletes only
 *     rows which never left the owner's account (no public/counterparty data).
 *   - «السائق لا يُزال دوره وعنده حجز جارٍ» — the ongoing-booking protection.
 *   - «المورد تُخفى إعلاناته فورًا وتُؤرشف» — supplier removal hides+archives
 *     every listing and preserves every row (never a financial/history delete).
 *   - «السجلات المنتهية التي تخص الطرف الآخر تبقى باسم «مستخدم سابق»» — the
 *     other party's records survive under the former-user mask.
 *   - Removal is not silently reversible (re-adding is an unspecified recovery
 *     semantic — refused honestly, decided by the owner).
 */
import { vendorStatus } from "../authorization.ts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  apiGet,
  apiPost,
  createWorkspace,
  rawDb,
  signInAs,
  startWorker,
  type WorkerInstance,
} from "./harness.ts";
import {
  createApprovedDriver,
  enableDeliveryV2,
  setupExecutionPair,
  type WorkerRefs,
} from "./delivery.v2.helpers.ts";
import { pngBytes } from "./mediaBytes.ts";

/* 4ب (08/12/2026): أدوات مسارات v2 المشتركة داخل هذا الجناح — إنشاء مسودة
 * سائق (الخطوة 1 بصورة) وقراءة مشروع المالك وحجوزاته (كانت مسارات v1). */
async function uploadDriverPhoto(worker: WorkerInstance, cookie: string): Promise<string> {
  const response = await worker.fetch("/api/media?purpose=driver_photo", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: pngBytes([1, 2, 3, 4]),
  });
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

async function saveDraftStep1(
  worker: WorkerInstance,
  cookie: string,
  displayName: string,
  phone: string,
): Promise<{ driverProfileId: string; reapplied?: boolean }> {
  const photo = await uploadDriverPhoto(worker, cookie);
  const response = await apiPost(worker, cookie, "/api/delivery-v2/driver/step", {
    step: 1,
    data: {
      displayName,
      phone,
      nationalIdNo: Math.floor(Math.random() * 1e10)
        .toString()
        .padStart(10, "0"),
      photoMediaId: photo,
    },
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { driverProfileId: string; reapplied?: boolean };
}

async function ownerProjectId(worker: WorkerInstance, ownerCookie: string): Promise<string> {
  const projects = await apiGet(worker, ownerCookie, "/api/delivery-v2/projects");
  const body = (await projects.json()) as { projects: { id: string }[] };
  expect(body.projects.length).toBeGreaterThan(0);
  return body.projects[0]!.id;
}

async function ownerBookingRows(
  worker: WorkerInstance,
  ownerCookie: string,
  projectId: string,
): Promise<{ bookingId: string; driverName: string | null }[]> {
  const response = await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings?projectId=${projectId}`);
  const view = (await response.json()) as {
    waitingDecision: { bookingId: string; driverName: string | null }[];
    upcoming: { bookingId: string; driverName: string | null }[];
    ended: { bookingId: string; driverName: string | null }[];
  };
  return [...view.waitingDecision, ...view.upcoming, ...view.ended];
}

let worker: WorkerInstance;
let adminCookie: string;
let refs: WorkerRefs;

beforeEach(async () => {
  worker = await startWorker();
  const admin = await signInAs(worker, { sub: "roles-admin", email: "roles-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("roles-admin@example.test")
    .run();
  adminCookie = admin.cookieHeader;
  refs = { worker, adminCookie };
});

afterEach(async () => {
  await worker.close();
});

async function activeVendorWithListings(tag: string): Promise<{
  cookie: string;
  workspaceId: string;
  vendorId: string;
  draftListingId: string;
  publishedListingId: string;
  mediaId: string;
}> {
  /* الموجة 8 الخطوة 2 (أمر wave-8.md): المورد من السوق
   * الجديد — بذر مباشر على mk_* (نمط
   * مواجهات الموجة 7): مورد له إعلان منشور
   * وإعلان مسودة — دور الجلسة 'active'
   * ويحفظ الحد المعرفات القديمة. */
  const session = await signInAs(worker, { sub: `rv-${tag}`, email: `rv-${tag}@example.test` });
  const cookie = session.cookieHeader;
  const workspaceId = await createWorkspace(worker, cookie, `مشروع ${tag}`);
  const db = await rawDb(worker);
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  /* الترحيل يبذر mk_settings لكن منشئ التفاصيل يقرأها — تُبذر هنا (نمط الموجة 7). */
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
  const identityId = (await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(`rv-${tag}@example.test`)
    .first<{ id: string }>())!.id;
  const vendorId = `vnd_${tag}`;
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
        `VALUES ('${vendorId}', ?, 'مورد ${tag}', 'shop', 't1', 'none', 'new', 1, 1)`,
    )
    .bind(identityId)
    .run();
  const mediaResponse = await worker.fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: pngBytes([1, 2, 3, 4, 5]),
  });
  const media = (await mediaResponse.json()) as { media: { id: string } };
  const publishedListingId = `lst_${tag}_pub`;
  const draftListingId = `lst_${tag}_dft`;
  const now = Date.now();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at) " +
        `VALUES (?, ?, 'إعلان منشور ${tag}', 'إعلان منشور ${tag}', 1, 'published', 'fixed', '1.500', 'حبة', ?, ?, ?, ?)`,
    )
    .bind(publishedListingId, vendorId, now, now, now, now)
    .run();
  await db
    .prepare("INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, ?, 0, 'cover')")
    .bind(publishedListingId, media.media.id)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, updated_at, created_at) " +
        `VALUES (?, ?, 'مسودة إعلان ${tag}', 'مسودة إعلان ${tag}', 1, 'draft', 'fixed', '0.900', 'حبة', ?, ?)`,
    )
    .bind(draftListingId, vendorId, now, now)
    .run();
  return {
    cookie,
    workspaceId,
    vendorId,
    draftListingId,
    publishedListingId,
    mediaId: media.media.id,
  };
}

describe("G01 role lifecycle: supplier draft cancellation (immediate)", () => {
  it("an INCOMPLETE profile stays draft and cancels immediately — rows gone, nothing public ever existed", async () => {
    /* الموجة 8 الخطوة 2 (أمر wave-8.md): مسودة المورد في
     * العالم الجديد = ملف S-03 محفوظ وإعلاناته كلها
     * مسودات (رحلة S-03/S-05 في
     * الطريق) — الجلسة تقول 'draft'
     * بالاشتقاق الجديد
     * (vendorStatus من mk_vendor/mk_listing)،
     * والإلغاء يمسح
     * المسودات
     * وصورها والملف
     * دفعة واحدة. */
    const session = await signInAs(worker, { sub: "rv-draft1", email: "rv-draft1@example.test" });
    const cookie = session.cookieHeader;
    const workspaceId = await createWorkspace(worker, cookie, "مشروع مسودة المورد");
    const db = await rawDb(worker);
    await db
      .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
      .run();
    /* الترحيل يبذر mk_settings لكن منشئ التفاصيل يقرأها — تُبذر هنا (نمط الموجة 7). */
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
    const identityId = (await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("rv-draft1@example.test")
      .first<{ id: string }>())!.id;
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
          "VALUES ('vnd_draft1', ?, 'مورد مسودة', 'shop', 't1', 'none', 'new', 1, 1)",
      )
      .bind(identityId)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, updated_at, created_at) " +
          "VALUES ('lst_draft1', 'vnd_draft1', 'مسودة إعلان', 'مسودة إعلان', 1, 'draft', 'fixed', '0.900', 'حبة', 1, 1)",
      )
      .run();
    const sessionBody = (await (await apiGet(worker, cookie, "/api/auth/session")).json()) as {
      vendor: { status: string } | null;
    };
    expect(sessionBody.vendor?.status).toBe("draft");
    const cancel = await apiPost(worker, cookie, "/api/account/roles/supplier/cancel-draft", {});
    expect(cancel.status).toBe(200);
    const vendorCount = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM mk_vendor WHERE identity_id = (SELECT id FROM network_identity WHERE email = ?)",
      )
      .bind("rv-draft1@example.test")
      .first<{ n: number }>();
    expect(Number(vendorCount!.n)).toBe(0);
    const listingCount = await db
      .prepare("SELECT COUNT(*) AS n FROM mk_listing WHERE id = 'lst_draft1'")
      .first<{ n: number }>();
    expect(Number(listingCount!.n)).toBe(0);
    // The audit trail keeps the attributed record of the cancel.
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'supplier_draft_cancelled' AND result = 'success'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(1);
    // A fresh start stays possible — a NEW profile is not blocked by the cancel.
    const again = await apiPost(worker, cookie, "/api/market/v2/vendor/profile", {
      displayName: "مورد مسودة جديدة",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(again.status).toBe(200);
    const againSession = (await (await apiGet(worker, cookie, "/api/auth/session")).json()) as {
      vendor: { status: string } | null;
    };
    expect(againSession.vendor?.status).toBe("draft");
  });

  it("cancel-draft refuses an ACTIVATED profile honestly (removal is the path, never a silent delete)", async () => {
    const vendor = await activeVendorWithListings("cancelrefuse");
    const cancel = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/cancel-draft", {});
    expect(cancel.status).toBe(409);
    const body = (await cancel.json()) as { error: { details: { reason: string } } };
    expect(body.error.details.reason).toContain("supplier_draft_required");
  });

  it("a driver draft cancels immediately — profile, vehicle and evidence rows gone", async () => {
    /* 4ب (08/12/2026): المسودة تُبدأ بخطوة v2 الأولى (صورة + اسم + هاتف +
     * رقم وطني) — مسار /api/driver/profile v1 أُزيل مع مخططه. */
    await enableDeliveryV2(worker);
    const session = await signInAs(worker, { sub: "drv-draft1", email: "drv-draft1@example.test" });
    const cookie = session.cookieHeader;
    const profile = await saveDraftStep1(worker, cookie, "سائق مسودة", "962790300001");
    const cancel = await apiPost(worker, cookie, "/api/account/roles/driver/cancel-draft", {});
    expect(cancel.status).toBe(200);
    const db = await rawDb(worker);
    const count = await db
      .prepare("SELECT COUNT(*) AS n FROM driver_profile WHERE id = ?")
      .bind(profile.driverProfileId)
      .first<{ n: number }>();
    expect(Number(count!.n)).toBe(0);
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'driver_draft_cancelled' AND result = 'success'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(1);
  });

  it("cancel-draft refuses an approved driver (his application is not a draft)", async () => {
    const driver = await createApprovedDriver(refs, "drv-approve1@example.test", "drv-approve1");
    const cancel = await apiPost(worker, driver.cookie, "/api/account/roles/driver/cancel-draft", {});
    expect(cancel.status).toBe(409);
  });

  it("a stranger with no profile gets an honest 404 (no cross-account effect)", async () => {
    const stranger = await signInAs(worker, { sub: "rv-none", email: "rv-none@example.test" });
    const supplier = await apiPost(
      worker,
      stranger.cookieHeader,
      "/api/account/roles/supplier/cancel-draft",
      {},
    );
    expect(supplier.status).toBe(404);
    const driver = await apiPost(worker, stranger.cookieHeader, "/api/account/roles/driver/cancel-draft", {});
    expect(driver.status).toBe(404);
  });
});

describe("G01 role lifecycle: supplier removal — «تُخفى إعلاناته فورًا وتُؤرشف»", () => {
  it("removal deletes-mark EVERY listing, hides them publicly, and preserves every row", async () => {
    /* الموجة 8 الخطوة 2 (أمر wave-8.md): سلوك
     * الحذف نفسه على mk_* — إعلاناته
     * ← 'deleted' (حالة نهائية
     * حافطة للصفوف،
     * بديل الأرشيف
     * القديم)؛ وحفظه
     * وتنبيهاته ورقمه
     * المورد تُمسح. صف
     * mk_vendor نفسه يبقى
     * شاهد قبر لمفاتيح
     * إعلاناته
     * المحذوفة —
     * الانحراف
     * الموثق
     * المقترح
     * أندر
     * الموجة
     * (المواصفة
     * الجديدة بلا
     * إزالة دور
     * مورد)؛
     * الفرق
     * الواحد:
     * لا
     * حالة
     * 'removed'
     * تُشتق
     * للجلسة
     * (الملف
     * يبقى
     * حياً
     * للجلسة
     * ؛التوثيق
     * في
     * التقرير). */
    const vendor = await activeVendorWithListings("remove1");
    const remove = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    expect(remove.status).toBe(200);
    const db = await rawDb(worker);
    // Every listing is delete-marked and PRESERVED (never row-deleted).
    const listings = await db
      .prepare("SELECT id, status, deleted_at FROM mk_listing WHERE vendor_id = ? ORDER BY id")
      .bind(vendor.vendorId)
      .all<{ id: string; status: string; deleted_at: number | null }>();
    expect(listings.results).toHaveLength(2);
    for (const row of listings.results) {
      expect(row.status).toBe("deleted");
      expect(row.deleted_at).not.toBeNull();
    }
    // The vendor row itself stays as the FK tombstone.
    const vendorRow = await db
      .prepare("SELECT id FROM mk_vendor WHERE id = ?")
      .bind(vendor.vendorId)
      .first<{ id: string }>();
    expect(vendorRow).not.toBeNull();
    // Public surfaces: the published listing is gone from browse and detail.
    const browse = (await (await apiGet(worker, null, "/api/market/v2/listings")).json()) as {
      items: unknown[];
    };
    expect(browse.items).toHaveLength(0);
    const detail = await apiGet(worker, null, `/api/market/v2/listing/${vendor.publishedListingId}`);
    expect(detail.status).toBe(410); /* المواصفة: المحذوف «لم يعد متاحاً» 410. */
    // Audited.
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'supplier_role_removed' AND result = 'success'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(1);
  });

  it("a removed supplier's OLD application stays frozen — deleted listings are not revived or mutated", async () => {
    const vendor = await activeVendorWithListings("remove2");
    await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    /* العالم الجديد: المسودة نفسها الإعلان
     * مسح مع الإزالة فلا
     * مسار تحرير له
     * (requireOwnListing يرفض 404 للمحذوف)،
     * والإزالة الثانية
     * إمثالية
     * صادقة
     * (لا
     * مؤشر
     * removed
     * يُفحصه —
     * الانحراف الموثوق). */
    const update = await apiPost(
      worker,
      vendor.cookie,
      `/api/market/v2/vendor/listings/${vendor.draftListingId}`,
      { title: "تعديل بعد الإزالة مرفوض" },
    );
    /* M-15 (أمر market-part1): 409 vendor_removed صريحة (كان 404 من مسح
     * المسودة — الرفض الآن قبل الوصول للإعلان لأن الدور مُزال). */
    expect(update.status).toBe(409);
    const secondRemove = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    /* M-15 (أمر market-part1): إزالة ثانية 409 already_removed — كان 200
     * (لا مؤشر removed يُفحصه — عين ما أصلحه البند). */
    expect(secondRemove.status).toBe(409);
    const db = await rawDb(worker);
    const oldListings = await db
      .prepare("SELECT status FROM mk_listing WHERE vendor_id = ?")
      .bind(vendor.vendorId)
      .all<{ status: string }>();
    expect(oldListings.results).toHaveLength(2);
    for (const row of oldListings.results) {
      expect(row.status).toBe("deleted");
    }
  });
});

describe("G01 role re-add (owner supplement §10.1-1): a removed role is re-added as a NEW application", () => {
  it("supplier re-add: the profile row is completed again, the deleted history untouched, nothing restored", async () => {
    /* الموجة 8 الخطوة 2: فرادة identity_id
     * الوحيدة على mk_vendor تمنع ملفاً
     * جديداً — الإعادة تكمل الملف القائم
     * (تحديثاً) وتبدأ المورد من
     * مكانه؛ والمحذوف يبقى محذوفاً
     * (لا شيء يستعيده). الانحراف
     * الموثوق المقترح: الجلسة ترى
     * المورد حياً بعد الإزالة
     * (لا حالة removed في
     * العالم الجديد). */
    const vendor = await activeVendorWithListings("readd1");
    await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    // Re-add = completing the vendor profile again through the normal save path.
    const save = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/profile", {
      displayName: "مورد عاد وثن جديد",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(save.status).toBe(200);
    const db = await rawDb(worker);
    // One row, completed again — no second vendor row is possible.
    const vendorRows = await db
      .prepare(
        "SELECT id, display_name FROM mk_vendor WHERE identity_id = (SELECT id FROM network_identity WHERE email = ?)",
      )
      .bind("rv-readd1@example.test")
      .all<{ id: string; display_name: string }>();
    expect(vendorRows.results).toHaveLength(1);
    expect(vendorRows.results[0]!.display_name).toBe("مورد عاد وثن جديد");
    // The deleted history stays deleted — nothing is restored.
    const oldListings = await db
      .prepare("SELECT status FROM mk_listing WHERE vendor_id = ?")
      .bind(vendor.vendorId)
      .all<{ status: string }>();
    expect(oldListings.results).toHaveLength(2);
    for (const row of oldListings.results) {
      expect(row.status).toBe("deleted");
    }
    // The old deleted listing is NOT publicly revived by the re-add, nor editable.
    const detail = await apiGet(worker, null, `/api/market/v2/listing/${vendor.publishedListingId}`);
    expect(detail.status).toBe(410); /* المحذوف 410 لا 404 — مواصفة «لم يعد متاحاً». */
    const updateOld = await apiPost(
      worker,
      vendor.cookie,
      `/api/market/v2/vendor/listings/${vendor.draftListingId}`,
      { title: "تحرير إعلان المحذوف مرفوض" },
    );
    expect(updateOld.status).toBe(404);
    // The completed vendor starts from the beginning: a new draft listing is possible.
    const createNew = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/listings", {
      title: "إعلان الطلب الجديد بعد الإعادة",
    });
    expect(createNew.status).toBe(201);
    const newSession = (await (await apiGet(worker, vendor.cookie, "/api/auth/session")).json()) as {
      vendor: { status: string } | null;
    };
    expect(newSession.vendor?.status).toBe("active");
  });

  it("driver re-add: a fresh draft application; the old bookings keep «مستخدم سابق»; approval is the normal admin flow", async () => {
    const owner = await signInAs(worker, { sub: "rv-readd-owner", email: "rv-readd-owner@example.test" });
    const ownerWorkspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع إعادة السائق");
    const driver = await createApprovedDriver(refs, "drv-readd@example.test", "drv-readd");
    const bookingId = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      ownerWorkspaceId,
    );
    // Terminate the booking honestly (v2 G-09 driver cancel with a closed
    // reason key), then remove the role (no ongoing booking).
    const cancelBooking = await apiPost(
      worker,
      driver.cookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/cancel`,
      {
        reasonKey: "car_broke_down",
      },
    );
    expect(cancelBooking.status).toBe(200);
    const remove = await apiPost(worker, driver.cookie, "/api/account/roles/driver/remove", {});
    expect(remove.status).toBe(200);
    // Re-apply through the normal save path: a NEW draft row (201, new id).
    /* 4ب (08/12/2026): إعادة التقديم عبر الخطوة الأولى من مسار v2 — القرار
     * 2026-11-21 «الإضافة من «حسابي» في أي وقت» (كان مسار v1 المحذوف). */
    await enableDeliveryV2(worker);
    const saved = await saveDraftStep1(worker, driver.cookie, "سائق عاد بطلب جديد", "962790000010");
    expect(saved.driverProfileId).not.toBe(driver.driverProfileId);
    expect(saved.reapplied).toBe(true);
    const db = await rawDb(worker);
    // The OLD profile stays archived history; the old booking keeps pointing at it.
    const oldProfile = await db
      .prepare("SELECT status FROM driver_profile WHERE id = ?")
      .bind(driver.driverProfileId)
      .first<{ status: string }>();
    expect(oldProfile!.status).toBe("removed");
    const oldVehicles = await db
      .prepare("SELECT COUNT(*) AS n FROM driver_vehicle WHERE driver_profile_id = ?")
      .bind(driver.driverProfileId)
      .first<{ n: number }>();
    expect(Number(oldVehicles!.n)).toBeGreaterThan(0); // preserved archived, never deleted
    // The requester's record of the old booking keeps the «مستخدم سابق» mask.
    /* 4ب: قائمة حجوزات الطالب على v2 (كان /api/delivery/overview v1) — القناع
     * في وجه الطالب من bookingViews. */
    const projectId = await ownerProjectId(worker, owner.cookieHeader);
    const rows = await ownerBookingRows(worker, owner.cookieHeader, projectId);
    const oldBooking = rows.find(request => request.bookingId === bookingId);
    expect(oldBooking?.driverName).toBe("مستخدم سابق");
    // The NEW application starts from the beginning: draft → submit needs its
    // own evidence; the admin approval is the normal flow (not a restoration).
    const newProfileStatus = await db
      .prepare("SELECT status FROM driver_profile WHERE id = ?")
      .bind(saved.driverProfileId)
      .first<{ status: string }>();
    expect(newProfileStatus!.status).toBe("draft");
    const submitTooEarly = await apiPost(worker, driver.cookie, "/api/delivery-v2/driver/submit", {
      consentMicro: true,
      consentPersonal: true,
    });
    expect(submitTooEarly.status).toBe(400); // steps_incomplete — الخطوة 1 وحدها لا تُرسل
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'driver_role_reapplied' AND result = 'success'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(1);
  });
});

describe("G01 role lifecycle: driver removal — «لا يُزال دوره وعنده حجز جارٍ»", () => {
  it("an ONGOING booking blocks removal (the exact protection the decision states)", async () => {
    const owner = await signInAs(worker, { sub: "rv-owner1", email: "rv-owner1@example.test" });
    const ownerWorkspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع صاحب الحجز");
    const driver = await createApprovedDriver(refs, "drv-ongoing@example.test", "drv-ongoing");
    await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      ownerWorkspaceId,
    );
    const remove = await apiPost(worker, driver.cookie, "/api/account/roles/driver/remove", {});
    expect(remove.status).toBe(409);
    const body = (await remove.json()) as { error: { details: { reason: string } } };
    /* تحديث موثّق (M-14، أمر 26/12/2026): الرمز صار driver_has_live_booking
     * (برسالة تُعرض للسائق) — الحالات السبع الحية كلها تمنع الآن لا ثلاث. */
    expect(body.error.details.reason).toBe("driver_has_live_booking");
    const db = await rawDb(worker);
    const profile = await db
      .prepare("SELECT status FROM driver_profile WHERE id = ?")
      .bind(driver.driverProfileId)
      .first<{ status: string }>();
    expect(profile!.status).toBe("approved");
  });

  it("with NO ongoing booking the removal succeeds, the public surfaces hide him, and his own records stay", async () => {
    const owner = await signInAs(worker, { sub: "rv-owner2", email: "rv-owner2@example.test" });
    const ownerWorkspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع صاحب الحجز الثاني");
    const driver = await createApprovedDriver(refs, "drv-free@example.test", "drv-free");
    const bookingId = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      ownerWorkspaceId,
    );
    // Terminate the booking honestly (the v2 driver cancel with a closed
    // reason key → 'cancelled', a terminal state — nothing «جارٍ» remains).
    const cancel = await apiPost(
      worker,
      driver.cookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/cancel`,
      {
        reasonKey: "car_broke_down",
      },
    );
    expect(cancel.status).toBe(200);
    const remove = await apiPost(worker, driver.cookie, "/api/account/roles/driver/remove", {});
    expect(remove.status).toBe(200);
    const db = await rawDb(worker);
    const profile = await db
      .prepare("SELECT status, removed_at FROM driver_profile WHERE id = ?")
      .bind(driver.driverProfileId)
      .first<{ status: string; removed_at: number | null }>();
    expect(profile!.status).toBe("removed");
    expect(profile!.removed_at).not.toBeNull();
    // The v2 directory and the public profile no longer expose him.
    /* 4ب (08/12/2026): دليل v2 العام (كان /api/delivery/drivers v1) — الحالة
     * الوحيدة الظاهرة «approved» فالمُزال يختفي تلقائياً؛ وملفه العام
     * (V-02 قرار 14) يظهر البطاقة الصادقة «غير متاح» بلا سبب — بلا هاتف
     * ولا خطوط ولا أسعار. */
    const directory = (await (await apiGet(worker, null, "/api/delivery-v2/directory")).json()) as {
      levels: { drivers: { driverProfileId: string }[] }[];
    };
    const directoryDrivers = directory.levels.flatMap(level => level.drivers);
    expect(directoryDrivers.find(d => d.driverProfileId === driver.driverProfileId)).toBeUndefined();
    const publicProfile = (await (
      await apiGet(worker, owner.cookieHeader, `/api/delivery-v2/directory/profile/${driver.driverProfileId}`)
    ).json()) as { profile: { availability: string; phone: string | null; routes: unknown[] } };
    expect(publicProfile.profile.availability).toBe("unavailable");
    expect(publicProfile.profile.phone).toBeNull();
    expect(publicProfile.profile.routes).toHaveLength(0);
    // The booking ROW survives untouched (never deleted).
    const bookingRow = await db
      .prepare("SELECT status FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ status: string }>();
    expect(bookingRow!.status).toBe("cancelled");
    // His own state view still opens and reports the honest removed state.
    const state = (await (await apiGet(worker, driver.cookie, "/api/delivery-v2/driver")).json()) as {
      state: { application: { status: string | null } | null };
    };
    expect(state.state.application?.status).toBe("removed");
    /* Owner supplement §10.1-1 (2026-11-22): a save after removal is now a
     * NEW application (a fresh draft row — proven in the re-add suite); here
     * we pin that it is NOT a restoration: the removed row keeps its state
     * and stays out of the public directory. */
    await enableDeliveryV2(worker);
    const save = await saveDraftStep1(worker, driver.cookie, "سائق يحاول العودة", "962790300010");
    expect(save.driverProfileId).not.toBe(driver.driverProfileId);
    const oldRow = await db
      .prepare("SELECT status FROM driver_profile WHERE id = ?")
      .bind(driver.driverProfileId)
      .first<{ status: string }>();
    expect(oldRow!.status).toBe("removed"); // never restored by the re-application
    const directoryAfter = (await (await apiGet(worker, null, "/api/delivery-v2/directory")).json()) as {
      levels: { drivers: { driverProfileId: string }[] }[];
    };
    expect(
      directoryAfter.levels
        .flatMap(level => level.drivers)
        .find(d => d.driverProfileId === driver.driverProfileId),
    ).toBeUndefined();
    // Audited.
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'driver_role_removed' AND result = 'success'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(1);
  });

  it("«مستخدم سابق»: the requester's records of a removed driver keep the mask; his own view keeps his name", async () => {
    const owner = await signInAs(worker, { sub: "rv-owner3", email: "rv-owner3@example.test" });
    const ownerWorkspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع مستخدم سابق");
    const driver = await createApprovedDriver(refs, "drv-former@example.test", "drv-former");
    const bookingId = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      ownerWorkspaceId,
    );
    await apiPost(worker, driver.cookie, `/api/delivery-v2/driver/bookings/${bookingId}/cancel`, {
      reasonKey: "car_broke_down",
    });
    await apiPost(worker, driver.cookie, "/api/account/roles/driver/remove", {});
    // The requester's bookings card: the former-user mask, not the name.
    /* 4ب (08/12/2026): قائمة حجوزات الطالب على v2 — القناع في وجه الطالب. */
    const projectId = await ownerProjectId(worker, owner.cookieHeader);
    const rows = await ownerBookingRows(worker, owner.cookieHeader, projectId);
    const card = rows.find(r => r.bookingId === bookingId);
    expect(card?.driverName).toBe("مستخدم سابق");
    // The requester's detail view: masked name, no contact.
    const detail = (await (
      await apiGet(worker, owner.cookieHeader, `/api/delivery-v2/bookings/${bookingId}`)
    ).json()) as {
      booking: { counterpart: { displayName: string | null; phone: string | null } };
    };
    expect(detail.booking.counterpart.displayName).toBe("مستخدم سابق");
    expect(detail.booking.counterpart.phone).toBeNull();
    // The removed driver's OWN surface keeps his identity (D-13: his state
    // view carries his real name — never the mask).
    const own = (await (await apiGet(worker, driver.cookie, "/api/delivery-v2/driver")).json()) as {
      state: { profile: { displayName: string | null } };
    };
    expect(own.state.profile.displayName).not.toBe("مستخدم سابق");
  });
});

describe("M-15 — إزالة دور المورد لا تخلط بين المورد والمشتري", () => {
  it("بعد الإزالة: المحفوظات وحالة السوق باقية، والحالة removed، والكتابات مرفوضة؛ والعودة بلا إعلانات قديمة", async () => {
    const vendor = await activeVendorWithListings("m15");
    const db = await rawDb(worker);
    const identityId = (await db
      .prepare("SELECT id FROM network_identity WHERE email = 'rv-m15@example.test'")
      .first<{ id: string }>())!.id;
    /* ما حفظه الشخص كمشترٍ وحالة سوقه — للشخص لا للمورد. */
    await db
      .prepare("INSERT INTO mk_saved (identity_id, listing_id, created_at) VALUES (?, ?, 1)")
      .bind(identityId, vendor.publishedListingId)
      .run();
    await db
      .prepare("INSERT INTO mk_user_market_state (identity_id, safety_ack_at) VALUES (?, 1)")
      .bind(identityId)
      .run();
    const remove = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    expect(remove.status).toBe(200);
    /* المحفوظات وحالة السوق باقيتان (كانتا تُمسحان مع الدور). */
    const savedCount = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_saved WHERE identity_id = ?")
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(savedCount!.n)).toBe(1);
    const stateCount = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_user_market_state WHERE identity_id = ?")
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(stateCount!.n)).toBe(1);
    /* الحالة «مُزال» في الجلسة وremoved_at مضبوط. */
    const status = await vendorStatus(db, identityId);
    expect(status?.status).toBe("removed");
    const vendorRow = await db
      .prepare("SELECT removed_at FROM mk_vendor WHERE id = ?")
      .bind(vendor.vendorId)
      .first<{ removed_at: number | null }>();
    expect(vendorRow!.removed_at).not.toBeNull();
    /* كتابات المورد مرفوضة: الإنشاء والإيقاف والإزالة الثانية. */
    const refusedCreate = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/listings", {});
    expect(refusedCreate.status).toBe(409);
    expect(((await refusedCreate.json()) as { error: { code: string } }).error.code).toBe("vendor_removed");
    const refusedPause = await apiPost(
      worker,
      vendor.cookie,
      `/api/market/v2/vendor/listings/${vendor.publishedListingId}/pause`,
      {},
    );
    expect(refusedPause.status).toBe(409);
    const secondRemove = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    expect(secondRemove.status).toBe(409);
    /* العودة: موافقة جديدة تمسح removed_at (دور فعّال بلا إعلانات قديمة —
     * أول إرسال جديد يفعّله من جديد). */
    const back = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/profile", {
      displayName: "مورد عاد",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(back.status).toBe(200);
    const afterBack = await db
      .prepare("SELECT removed_at FROM mk_vendor WHERE id = ?")
      .bind(vendor.vendorId)
      .first<{ removed_at: number | null }>();
    expect(afterBack!.removed_at).toBeNull();
    const oldListings = await db
      .prepare("SELECT status FROM mk_listing WHERE vendor_id = ?")
      .bind(vendor.vendorId)
      .all<{ status: string }>();
    expect(oldListings.results.length).toBeGreaterThanOrEqual(2);
    for (const row of oldListings.results) {
      expect(row.status).toBe("deleted");
    }
    /* والكتابة تعود بعد الموافقة. */
    const createdAfter = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/listings", {});
    expect(createdAfter.status).toBe(201);
    /* تنظيف أثر البند. */
    const createdBody = (await createdAfter.json()) as { listing: { id: string } };
    await db.prepare("DELETE FROM mk_listing WHERE id = ?").bind(createdBody.listing.id).run();
    await db.prepare("DELETE FROM mk_saved WHERE identity_id = ?").bind(identityId).run();
    await db.prepare("DELETE FROM mk_user_market_state WHERE identity_id = ?").bind(identityId).run();
  });
});

describe("M-15 (مراجعة PR #477) — العودة تتطلب موافقة جديدة في كل مسارها", () => {
  it("مورد مُزال يعود بلا موافقة ← 400 termsAccepted، وبموافقة ← 200", async () => {
    const vendor = await activeVendorWithListings("m15r1");
    const db = await rawDb(worker);
    const remove = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    expect(remove.status).toBe(200);
    /* بلا موافقة — الرفض باسم الحقل (إصدار الشروط الحالي نفسه، والمانع
     * removed_at). */
    const refused = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/profile", {
      displayName: "مورد عاد بلا موافقة",
      vendorType: "shop",
    });
    expect(refused.status).toBe(400);
    const refusedBody = (await refused.json()) as {
      error: { details: { errors: { field: string; code: string }[] } };
    };
    expect(refusedBody.error.details.errors.some(e => e.field === "termsAccepted")).toBe(true);
    /* بموافقة — تنجح وتمسح removed_at. */
    const back = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/profile", {
      displayName: "مورد عاد بموافقة",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(back.status).toBe(200);
    const after = await db
      .prepare("SELECT removed_at FROM mk_vendor WHERE id = ?")
      .bind(vendor.vendorId)
      .first<{ removed_at: number | null }>();
    expect(after!.removed_at).toBeNull();
  });

  it("عودة مورد موثّق غيّر اسمه تنجح: verifiedReset يمسح removed_at ويعيد التوثيق للمراجعة", async () => {
    const vendor = await activeVendorWithListings("m15r2");
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE mk_vendor SET verified_status = 'verified' WHERE id = ?")
      .bind(vendor.vendorId)
      .run();
    const remove = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    expect(remove.status).toBe(200);
    /* عودة بتغيير الاسم — فرع verifiedReset: موافقة إلزامية وremoved_at
     * يُمسح وإلا بقي المورد مُزالاً بعد موافقته. */
    const refused = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/profile", {
      displayName: "اسم جديد كلياً",
      vendorType: "shop",
    });
    expect(refused.status).toBe(400);
    const back = await apiPost(worker, vendor.cookie, "/api/market/v2/vendor/profile", {
      displayName: "اسم جديد كلياً",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(back.status).toBe(200);
    const after = await db
      .prepare("SELECT removed_at, verified_status, display_name FROM mk_vendor WHERE id = ?")
      .bind(vendor.vendorId)
      .first<{ removed_at: number | null; verified_status: string; display_name: string }>();
    expect(after!.removed_at).toBeNull();
    expect(after!.verified_status).toBe("pending");
    expect(after!.display_name).toBe("اسم جديد كلياً");
  });
});
