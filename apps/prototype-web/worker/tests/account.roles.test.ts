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

/* 4ب (08/12/2026): أدوات مسارات v2 المشتركة داخل هذا الجناح — إنشاء مسودة
 * سائق (الخطوة 1 بصورة) وقراءة مشروع المالك وحجوزاته (كانت مسارات v1). */
async function uploadDriverPhoto(worker: WorkerInstance, cookie: string): Promise<string> {
  const response = await worker.fetch("/api/media?purpose=driver_photo", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: new Uint8Array([1, 2, 3, 4]),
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
  profileId: string;
  draftListingId: string;
  publishedListingId: string;
  mediaId: string;
}> {
  const session = await signInAs(worker, { sub: `rv-${tag}`, email: `rv-${tag}@example.test` });
  const cookie = session.cookieHeader;
  const workspaceId = await createWorkspace(worker, cookie, `مشروع ${tag}`);
  const profileResponse = await apiPost(worker, cookie, "/api/market/vendor/profile", {
    displayName: `مورد ${tag}`,
    contactPhone: "+962790100001",
    governorate: "عمان",
    supplierType: "manufacturer",
    deliveryOption: "delivery",
    termsAccepted: true,
    workspaceId,
  });
  const profile = (await profileResponse.json()) as { profile: { id: string; status: string } };
  expect(profile.profile.status).toBe("active");
  // A published listing (content + media approved — the full publication gate).
  const mediaResponse = await worker.fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: new Uint8Array([1, 2, 3, 4, 5]),
  });
  const media = (await mediaResponse.json()) as { media: { id: string } };
  const listingResponse = await apiPost(worker, cookie, "/api/market/vendor/listings", {
    title: `أكواب تغليف ${tag} للنشر 12 حبة`,
    category: "packaging",
    governorate: "عمان",
    description: "وصف مادة تغليف للاختبار مع تفاصيل كافية للنشر.",
    contactType: "phone",
    contactValue: "+962790100001",
    pricing: { mode: "fixed", priceMicroJod: "1500000", basis: { units: "12", unit: "حبة" } },
    quantity: { unit: "حبة", minQuantityMilli: "24000", stepMilli: "12000", unpacked: true },
  });
  const published = (await listingResponse.json()) as { listing: { id: string } };
  await apiPost(worker, cookie, `/api/market/vendor/listings/${published.listing.id}/media`, {
    mediaId: media.media.id,
    kind: "cover",
  });
  await apiPost(worker, cookie, `/api/market/vendor/listings/${published.listing.id}/submit`, {});
  await apiPost(worker, adminCookie, `/api/market/review/listing/${published.listing.id}`, {
    action: "approve",
    verificationCall: { done: true, note: "اتصال تحقق أول إعلان — تم" },
  });
  await apiPost(worker, adminCookie, `/api/market/review/media/${media.media.id}`, { action: "approve" });
  const browse = (await (await apiGet(worker, null, "/api/market/listings")).json()) as { count: number };
  expect(browse.count).toBe(1);
  // A second listing left in draft.
  const draftResponse = await apiPost(worker, cookie, "/api/market/vendor/listings", {
    title: `مسودة إعلان ${tag} لم تُنشر بعد`,
    category: "packaging",
    governorate: "عمان",
    description: "وصف مسودة إعلان كافٍ للطول المطلوب في التحقق الخادمي.",
    contactType: "phone",
    contactValue: "+962790100001",
    pricing: { mode: "fixed", priceMicroJod: "900000", basis: { units: "6", unit: "حبة" } },
    quantity: { unit: "حبة", minQuantityMilli: "6000", stepMilli: "6000", unpacked: true },
  });
  const draft = (await draftResponse.json()) as { listing: { id: string } };
  return {
    cookie,
    workspaceId,
    profileId: profile.profile.id,
    draftListingId: draft.listing.id,
    publishedListingId: published.listing.id,
    mediaId: media.media.id,
  };
}

describe("G01 role lifecycle: supplier draft cancellation (immediate)", () => {
  it("an INCOMPLETE profile stays draft and cancels immediately — rows gone, nothing public ever existed", async () => {
    const session = await signInAs(worker, { sub: "rv-draft1", email: "rv-draft1@example.test" });
    const cookie = session.cookieHeader;
    const workspaceId = await createWorkspace(worker, cookie, "مشروع مسودة المورد");
    const draft = await apiPost(worker, cookie, "/api/market/vendor/profile", {
      displayName: "مورد مسودة",
      contactPhone: "+962790200001",
      governorate: "عمان",
      workspaceId,
    });
    const body = (await draft.json()) as { profile: { status: string } };
    expect(body.profile.status).toBe("draft");
    const cancel = await apiPost(worker, cookie, "/api/account/roles/supplier/cancel-draft", {});
    expect(cancel.status).toBe(200);
    const db = await rawDb(worker);
    const count = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM supplier_profile WHERE identity_id = (SELECT id FROM network_identity WHERE email = ?)",
      )
      .bind("rv-draft1@example.test")
      .first<{ n: number }>();
    expect(Number(count!.n)).toBe(0);
    // The audit trail keeps the actorless-but-attributed record of the cancel.
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'supplier_draft_cancelled' AND result = 'success'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(1);
    // A fresh start stays possible — a NEW draft is not blocked by the cancel.
    const again = await apiPost(worker, cookie, "/api/market/vendor/profile", {
      displayName: "مورد مسودة جديدة",
      contactPhone: "+962790200002",
      governorate: "عمان",
      workspaceId,
    });
    const againBody = (await again.json()) as { profile: { status: string } };
    expect(againBody.profile.status).toBe("draft");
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
  it("removal archives EVERY listing, hides them publicly, and preserves every row", async () => {
    const vendor = await activeVendorWithListings("remove1");
    const remove = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    expect(remove.status).toBe(200);
    const db = await rawDb(worker);
    const profile = await db
      .prepare("SELECT status, removed_at FROM supplier_profile WHERE id = ?")
      .bind(vendor.profileId)
      .first<{ status: string; removed_at: number | null }>();
    expect(profile!.status).toBe("removed");
    expect(profile!.removed_at).not.toBeNull();
    // Every listing is archived and PRESERVED (never deleted).
    const listings = await db
      .prepare("SELECT id, status FROM supplier_listing WHERE supplier_profile_id = ? ORDER BY id")
      .bind(vendor.profileId)
      .all<{ id: string; status: string }>();
    expect(listings.results).toHaveLength(2);
    for (const row of listings.results) {
      expect(row.status).toBe("archived");
    }
    // Public surfaces: the published listing is gone from browse and detail.
    const browse = (await (await apiGet(worker, null, "/api/market/listings")).json()) as { count: number };
    expect(browse.count).toBe(0);
    const detail = await apiGet(worker, null, `/api/market/listings/${vendor.publishedListingId}`);
    expect(detail.status).toBe(404);
    // Audited.
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'supplier_role_removed' AND result = 'success'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(1);
  });

  it("a removed supplier's OLD application stays frozen — archived listings are not revived or mutated", async () => {
    const vendor = await activeVendorWithListings("remove2");
    await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    /* Owner supplement §10.1-1 (2026-11-22): re-adding is a NEW application
     * — the save below now creates a fresh profile (asserted in the re-add
     * suite); this test pins that the OLD application itself stays frozen:
     * its listings are never un-archived or mutated through their own paths. */
    const update = await apiPost(
      worker,
      vendor.cookie,
      `/api/market/vendor/listings/${vendor.draftListingId}`,
      { title: "تعديل بعد الإزالة مرفوض" },
    );
    expect(update.status).toBe(409);
    const secondRemove = await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    expect(secondRemove.status).toBe(409);
    const db = await rawDb(worker);
    const oldListings = await db
      .prepare("SELECT status FROM supplier_listing WHERE supplier_profile_id = ?")
      .bind(vendor.profileId)
      .all<{ status: string }>();
    expect(oldListings.results).toHaveLength(2);
    for (const row of oldListings.results) {
      expect(row.status).toBe("archived");
    }
  });
});

describe("G01 role re-add (owner supplement §10.1-1): a removed role is re-added as a NEW application", () => {
  it("supplier re-add: a fresh application row, the archived history untouched, nothing restored", async () => {
    const vendor = await activeVendorWithListings("readd1");
    await apiPost(worker, vendor.cookie, "/api/account/roles/supplier/remove", {});
    // Re-add = a new application through the normal save path (201, new id).
    const save = await apiPost(worker, vendor.cookie, "/api/market/vendor/profile", {
      displayName: "مورد عاد بطلب جديد",
      contactPhone: "+962790100001",
      governorate: "عمان",
      supplierType: "manufacturer",
      deliveryOption: "delivery",
      termsAccepted: true,
      workspaceId: vendor.workspaceId,
    });
    expect(save.status).toBe(201);
    const saved = (await save.json()) as {
      profile: { id: string; status: string };
      reapplied?: boolean;
    };
    expect(saved.profile.id).not.toBe(vendor.profileId);
    expect(saved.profile.status).toBe("active"); // the NORMAL new-application flow (complete + terms)
    expect(saved.reapplied).toBe(true);
    const db = await rawDb(worker);
    // The OLD row stays archived history — exactly as it was.
    const oldProfile = await db
      .prepare("SELECT status, removed_at FROM supplier_profile WHERE id = ?")
      .bind(vendor.profileId)
      .first<{ status: string; removed_at: number | null }>();
    expect(oldProfile!.status).toBe("removed");
    expect(oldProfile!.removed_at).not.toBeNull();
    const oldListings = await db
      .prepare("SELECT status FROM supplier_listing WHERE supplier_profile_id = ?")
      .bind(vendor.profileId)
      .all<{ status: string }>();
    expect(oldListings.results).toHaveLength(2);
    for (const row of oldListings.results) {
      expect(row.status).toBe("archived"); // NOT restored — no permission revives
    }
    // The old archived listing is NOT publicly revived by the re-add.
    const detail = await apiGet(worker, null, `/api/market/listings/${vendor.publishedListingId}`);
    expect(detail.status).toBe(404);
    // The archived listing of the OLD application is still frozen for edits.
    const updateOld = await apiPost(
      worker,
      vendor.cookie,
      `/api/market/vendor/listings/${vendor.draftListingId}`,
      { title: "تحرير إعلان الأرشيف مرفوض" },
    );
    expect(updateOld.status).toBe(409);
    // The NEW application starts from the beginning: a new listing is possible.
    const createNew = await apiPost(worker, vendor.cookie, "/api/market/vendor/listings", {
      title: "إعلان الطلب الجديد بعد الإعادة",
      category: "packaging",
      governorate: "عمان",
      description: "وصف كافٍ للطول المطلوب في التحقق الخادمي للاختبار.",
      contactType: "phone",
      contactValue: "+962790100001",
      pricing: { mode: "fixed", priceMicroJod: "700000", basis: { units: "4", unit: "حبة" } },
      quantity: { unit: "حبة", minQuantityMilli: "4000", stepMilli: "4000", unpacked: true },
    });
    expect(createNew.status).toBe(201);
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'supplier_role_reapplied' AND result = 'success'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(1);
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
    expect(body.error.details.reason).toBe("ongoing_booking_present");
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
