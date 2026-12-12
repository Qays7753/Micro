/**
 * Phase E (S12 wave W6) focused guards:
 *  - F-07: delivery_scoped reads and DENIED reads are audited (contract 22 §4)
 *          — actor/reference/time only, never a content copy.
 *  - F-08: a multi-hat admin cannot review their own records (OD18 parity).
 *  - F-09: the public driver profile is rate-limited like the directory.
 *  - F-12: report follow-up decisions (contract 22 §2 closed set) with no
 *          auto-mutation of the reported object.
 *  - F-13: driver application invitations (OD22 — context only, single-use).
 *  - F-25: the global module kill-switch fails business actions closed with
 *          an honest state while entry points/reads stay available.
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

let worker: WorkerInstance;
let adminCookie: string;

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

/* الخطوة 3 (أ.14.4): السبب إلزامي في PUT الإعدادات — الغلاف يرسله دائماً. */
async function putSetting(cookie: string, key: string, value: unknown): Promise<Response> {
  return worker.fetch(`/api/admin/settings/${key}`, {
    method: "PUT",
    headers: { "content-type": "application/json", origin: worker.origin, "x-micro-api": "1", cookie },
    body: JSON.stringify({ value, reason: "سبب فحص إعدادات الخطوة 3" }),
  });
}

async function apiDelete(cookie: string, path: string): Promise<Response> {
  return worker.fetch(path, {
    method: "DELETE",
    headers: { "content-type": "application/json", origin: worker.origin, "x-micro-api": "1", cookie },
    body: JSON.stringify({}),
  });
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

const BOOKING_PAYLOAD = (driverProfileId: string) => ({
  driverProfileId,
  needType: "deliver_to_customer",
  loadClass: "small",
  weightBand: "under_10kg",
  pieceCount: 2,
  pricingMode: "prepriced",
  offeredFareMinor: "300",
  payload: {
    pickup: {
      governorate: "عمان",
      area: "تلاع العلي",
      name: "ورشة",
      phone: "+962795555001",
      address: "شارع 1",
    },
    dropoff: {
      governorate: "الزرقاء",
      area: "وسط",
      name: "زبون",
      phone: "+962795555002",
      address: "بناية 2",
    },
    load: { description: "صناديق", parcels: 3, fragile: false },
    schedule: { pickupWindow: "09:00-11:00", dropoffWindow: "13:00-15:00", date: "2026-11-21" },
  },
});

beforeEach(async () => {
  worker = await startWorker();
  adminCookie = await makeAdmin("pe-admin@example.test");
});

afterEach(async () => {
  await worker.close();
});

describe("F-25: global module kill-switch — business actions fail closed, entries stay", () => {
  it("market disabled → vendor actions 503 module_globally_disabled with an honest message; public reads unaffected; re-enable restores", async () => {
    const vendor = await signInAs(worker, { sub: "pe-v1", email: "pe-v1@example.test" });
    const peV1Workspace = await createWorkspace(worker, vendor.cookieHeader, "مشروع القاطع");
    const profile = {
      displayName: "مورد القاطع",
      contactPhone: "+962790000101",
      governorate: "عمان",
    };
    const first = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/profile", {
      ...profile,
      workspaceId: peV1Workspace,
    });
    expect(first.status).toBe(201);
    // Only the admin may flip the switch; only honest values are accepted.
    expect((await putSetting(vendor.cookieHeader, "market.enabled", "disabled")).status).toBe(403);
    expect((await putSetting(adminCookie, "market.enabled", "maybe")).status).toBe(400);
    expect((await putSetting(adminCookie, "market.enabled", "disabled")).status).toBe(200);
    const blocked = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/profile", {
      ...profile,
      workspaceId: peV1Workspace,
      contactPhone: "+962790000102",
    });
    expect(blocked.status).toBe(503);
    const body = (await blocked.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("module_globally_disabled");
    expect(body.error.message).toContain("موقوفة مؤقتًا");
    // Entry points / public reads stay available (EX-D19: the product is
    // never hidden — only the business action fails closed).
    expect((await apiGet(worker, null, "/api/market/listings")).status).toBe(200);
    expect((await apiGet(worker, null, "/api/market/meta")).status).toBe(200);
    // Re-enabling restores the action — the profile now exists, so the
    // honest success is the UPDATE path (200), not a second create.
    expect((await putSetting(adminCookie, "market.enabled", "enabled")).status).toBe(200);
    const restored = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/profile", {
      ...profile,
      workspaceId: peV1Workspace,
      contactPhone: "+962790000103",
    });
    expect(restored.status).toBe(200);
    const restoredBody = (await restored.json()) as { profile: { status: string } };
    expect(restoredBody.profile.status).toBe("draft");
  });

  it("delivery disabled → booking creation fails closed 503", async () => {
    /* 4ب (08/12/2026): مفتاح إيقاف التوصيل الحي في v2 هو علم delivery_v2
     * (فشل مغلق 503 — كان مفتاح delivery.enabled لمسارات v1). الإرسال الحقيقي
     * عبر مسار v2، والدليل العام مقفول بالعلم نفسه (وضع 2أ الموثق: العلم
     * يقفل الوحدة كلها — بقاء الإدخالات حالة v1). */
    const refs: WorkerRefs = { worker, adminCookie };
    const driver = await createApprovedDriver(refs, "pe-driver-k@example.test", "pe-driver-k");
    const owner = await signInAs(worker, { sub: "pe-ok1", email: "pe-ok1@example.test" });
    const peOk1Workspace = await createWorkspace(worker, owner.cookieHeader, "مشروع حجز القاطع");
    const first = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      peOk1Workspace,
    );
    expect(first).toBeTruthy();
    expect((await putSetting(adminCookie, "delivery_v2", false)).status).toBe(200);
    const blocked = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/directory");
    expect(blocked.status).toBe(503);
    const body = (await blocked.json()) as { error: { code: string } };
    expect(body.error.code).toBe("delivery_v2_disabled");
    expect((await putSetting(adminCookie, "delivery_v2", true)).status).toBe(200);
  });

  it("Phase F (reviews 3+5): the kill-switch covers NON-ENTRY business writes too — listing submission and booking submission — while bookmarks, reports, and admin review stay available", async () => {
    const vendor = await signInAs(worker, { sub: "pe-v9", email: "pe-v9@example.test" });
    const peV9Workspace = await createWorkspace(worker, vendor.cookieHeader, "مشروع التغطية");
    // Publish ONE listing through the honest gate while market is enabled —
    // bookmarks may only ever touch PUBLISHED data (OD-04/OD-09), so the
    // keep-available assertions need a genuinely published listing.
    // Wave 2: complete + terms ACTIVATES the supplier (no review anywhere).
    const profileSaved = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/profile", {
      displayName: "مورد التغطية",
      contactPhone: "+962790000130",
      governorate: "عمان",
      supplierType: "shop",
      deliveryOption: "delivery",
      termsAccepted: true,
      workspaceId: peV9Workspace,
    });
    expect(profileSaved.status).toBe(201);
    expect(((await profileSaved.json()) as { profile: { status: string } }).profile.status).toBe("active");
    const publishablePayload = {
      title: "كرتون تغليف متين للاختبار",
      category: "packaging",
      governorate: "عمان",
      description: "كرتونات تغليف متينة للشحن مع تفاصيل كافية للنشر.",
      contactType: "phone",
      contactValue: "+962790000131",
      pricing: { mode: "fixed", priceMicroJod: "2500000", basis: { units: "12", unit: "كرتون" } },
      quantity: { unit: "كرتون", minQuantityMilli: "1000", stepMilli: "500", unpacked: true },
    };
    const published = await apiPost(
      worker,
      vendor.cookieHeader,
      "/api/market/vendor/listings",
      publishablePayload,
    );
    expect(published.status).toBe(201);
    const listingA = ((await published.json()) as { listing: { id: string } }).listing;
    expect(
      (await apiPost(worker, vendor.cookieHeader, `/api/market/vendor/listings/${listingA.id}/submit`, {}))
        .status,
    ).toBe(200);
    // First approve = content + the FIRST-listing verification call (Wave 2);
    // with an ACTIVE supplier and NO pending media attached, the same call
    // passes the publication gate and publishes atomically (spec §7.4 — with
    // pending media it would stop at content_approved instead).
    expect(
      (
        await apiPost(worker, adminCookie, `/api/market/review/listing/${listingA.id}`, {
          action: "approve",
          verificationCall: { done: true },
        })
      ).status,
    ).toBe(200);
    expect((await apiGet(worker, null, `/api/market/listings/${listingA.id}`)).status).toBe(200);
    // A SECOND listing stays a draft — the non-entry write to block below.
    const draftListing = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/listings", {
      ...publishablePayload,
      title: "كرتون مسودة غير منشور",
    });
    expect(draftListing.status).toBe(201);
    const listingB = ((await draftListing.json()) as { listing: { id: string } }).listing;
    // Disable market — the kill-switch must stop the NON-entry write too.
    expect((await putSetting(adminCookie, "market.enabled", "disabled")).status).toBe(200);
    const submitBlocked = await apiPost(
      worker,
      vendor.cookieHeader,
      `/api/market/vendor/listings/${listingB.id}/submit`,
      {},
    );
    expect(submitBlocked.status).toBe(503);
    expect(((await submitBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "module_globally_disabled",
    );
    // Personal bookmarks (saved listings) stay available — they are the
    // reader's own data, not module business activity.
    const saved = await apiPost(worker, vendor.cookieHeader, `/api/market/saved/${listingA.id}`, {});
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { saved: boolean }).saved).toBe(true);
    // Abuse reports stay available — an incident stop must never remove the
    // way to report a problem.
    const report = await apiPost(worker, vendor.cookieHeader, "/api/market/report", {
      listingId: listingA.id,
      reason: "spam",
    });
    expect(report.status).toBe(201);
    // Admin review surfaces stay available (admins act DURING incidents).
    expect((await apiGet(worker, adminCookie, "/api/market/review/queue")).status).toBe(200);

    // Delivery non-entry write: create a draft while enabled, disable, then
    // the submit of the EXISTING draft is blocked too.
    const refs: WorkerRefs = { worker, adminCookie };
    const driver = await createApprovedDriver(refs, "pe-driver-cov@example.test", "pe-driver-cov");
    const owner = await signInAs(worker, { sub: "pe-oc", email: "pe-oc@example.test" });
    const peOcWorkspace = await createWorkspace(worker, owner.cookieHeader, "مشروع الحجز غير المدخلي");
    /* 4ب (08/12/2026): مسودة الحجز في v2 عميلية حتى الإرسال — فالكتابة غير
     * المدخلية هي الإرسال نفسه؛ بالعلم مطفأ تفشل مغلقة 503. */
    const bookingId = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      peOcWorkspace,
    );
    expect(bookingId).toBeTruthy();
    expect((await putSetting(adminCookie, "delivery_v2", false)).status).toBe(200);
    const projectsRow = await rawDb(worker);
    const projectIdRow = await projectsRow
      .prepare(
        "SELECT id FROM network_project WHERE owner_identity_id = (SELECT id FROM network_identity WHERE email = 'pe-oc@example.test') LIMIT 1",
      )
      .first<{ id: string }>();
    const sendBlocked = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/booking/send", {
      projectId: projectIdRow!.id,
      driverProfileId: driver.driverProfileId,
      draftId: `dft-pe-blocked-${Date.now()}`,
      draft: {
        needType: "deliver_to_customer",
        from: { governorate: "عمان", area: "تلاع العلي", description: "ورشة" },
        to: { governorate: "الزرقاء", area: "وسط", description: "بناية 2" },
        contactPerson: { name: "زبون", phone: "962795555002" },
        readyFrom: Date.now() + 2 * 24 * 60 * 60 * 1000,
        arrivalStart: Date.now() + 2 * 24 * 60 * 60 * 1000,
        arrivalEnd: Date.now() + 2 * 24 * 60 * 60 * 1000 + 5 * 60 * 60 * 1000,
        load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
        cod: null,
        notes: null,
      },
    });
    expect(sendBlocked.status).toBe(503);
    expect(((await sendBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "delivery_v2_disabled",
    );
    // Restore BOTH switches — later guards in this file (F-07/F-08) perform
    // ordinary module writes and must not inherit an incident state.
    expect((await putSetting(adminCookie, "market.enabled", "enabled")).status).toBe(200);
    expect((await putSetting(adminCookie, "delivery_v2", true)).status).toBe(200);
  });
});

describe("F-08: a multi-hat admin cannot review their own records", () => {
  it("W1/G02: the admin account cannot hold a vendor profile at all; a seeded own-record review is still refused; another admin decides", async () => {
    // Post-Group 6 W1 (EX-D24 — final decision ب-المشرف): the administration
    // account holds no business roles — creating a vendor profile through the
    // API is an honest 403, so the multi-hat case is unreachable by design.
    const refused = await apiPost(worker, adminCookie, "/api/market/vendor/profile", {
      displayName: "الأدمن المورد",
      contactPhone: "+962790000110",
      governorate: "عمان",
      workspaceId: "ws_any",
    });
    expect(refused.status).toBe(403);
    /* أ.2.1 (لوحة الإدارة — D-008): الحارس الموحد حل محل الفحص المتفرق —
     * نفس الرفض 403 لكن بالرمز الموحد admin_account_no_business. */
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "admin_account_no_business",
    );
    // The self-review guard itself stays enforced for any seeded/legacy
    // record owned by the reviewer: seed the profile directly (the API path
    // above is refused), submitted, then the review attempt must refuse.
    const db = await rawDb(worker);
    const adminId = await identityIdOf("pe-admin@example.test");
    const seededWorkspace = "ws_admin_seeded";
    await db
      .prepare(
        "INSERT INTO workspace (id, display_name, created_by_identity_id, market_enabled, delivery_enabled, created_at, updated_at) VALUES (?, ?, ?, 1, 1, 1, 1)",
      )
      .bind(seededWorkspace, "مساحة مزروعة", adminId)
      .run();
    await db
      .prepare(
        "INSERT INTO supplier_profile (id, identity_id, workspace_id, work_copy_json, status, created_at, updated_at) VALUES ('sp_admin_seeded', ?, ?, '{}', 'submitted', 1, 1)",
      )
      .bind(adminId, seededWorkspace)
      .run();
    const profileRow = await db
      .prepare("SELECT id, status FROM supplier_profile WHERE identity_id = ?")
      .bind(adminId)
      .first<{ id: string; status: string }>();
    expect(profileRow?.status).toBe("submitted");
    // Wave 2: profile review is abolished — the remaining administrative
    // actions are suspend/unsuspend, and the self-review guard still refuses
    // the multi-hat admin deciding their own record.
    const review = await apiPost(worker, adminCookie, `/api/market/review/profile/${profileRow!.id}`, {
      action: "approve",
    });
    expect(review.status).toBe(400);
    expect(((await review.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "profile_review_abolished_admin_actions_only",
    );
    const selfSuspend = await apiPost(worker, adminCookie, `/api/market/review/profile/${profileRow!.id}`, {
      action: "suspend",
      reason: "إيقاف ذاتي مرفوض",
    });
    expect(selfSuspend.status).toBe(403);
    const body = (await selfSuspend.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("self_review_forbidden");
    expect(body.error.message).toContain("سجلك الخاص");
    // The record was NOT decided by the refusal.
    const after = await db
      .prepare("SELECT status FROM supplier_profile WHERE id = ?")
      .bind(profileRow!.id)
      .first<{ status: string }>();
    expect(after?.status).toBe("submitted");
    // A DIFFERENT admin suspends the same record fine (the honest action).
    const admin2 = await makeAdmin("pe-admin2@example.test");
    const ok = await apiPost(worker, admin2, `/api/market/review/profile/${profileRow!.id}`, {
      action: "suspend",
      reason: "إيقاف إداري من مشرف آخر",
    });
    expect(ok.status).toBe(200);
  });

  it("the admin's own uploaded media is refused the same way", async () => {
    const upload = await worker.fetch("/api/media?purpose=market_listing_media", {
      method: "POST",
      headers: {
        "content-type": "image/png",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: adminCookie,
      },
      body: new Uint8Array([1, 2, 3, 4]),
    });
    expect(upload.status).toBe(201);
    const { media } = (await upload.json()) as { media: { id: string } };
    const review = await apiPost(worker, adminCookie, `/api/market/review/media/${media.id}`, {
      action: "approve",
    });
    expect(review.status).toBe(403);
    const body = (await review.json()) as { error: { code: string } };
    expect(body.error.code).toBe("self_review_forbidden");
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT status FROM media_object WHERE id = ?")
      .bind(media.id)
      .first<{ status: string }>();
    expect(row?.status).toBe("pending");
  });
});

describe("F-12: report follow-up decisions (contract 22 §2 closed set)", () => {
  it("acknowledge keeps the report open; close resolves with actor+note; every decision is recorded; the object never auto-mutates", async () => {
    const reporter = await signInAs(worker, { sub: "pe-rep", email: "pe-rep@example.test" });
    const filed = await apiPost(worker, reporter.cookieHeader, "/api/market/report", {
      listingId: "lst_report_target",
      reason: "spam",
    });
    expect(filed.status).toBe(201);
    const db = await rawDb(worker);
    const reportId = (
      await db.prepare("SELECT id FROM market_report ORDER BY id DESC LIMIT 1").first<{ id: string }>()
    )?.id;
    expect(reportId).toBeTruthy();
    // Closed-set validation: unknown action / missing reason are 400s; a
    // non-admin is refused.
    expect(
      (await apiPost(worker, adminCookie, `/api/market/review/report/${reportId}`, { action: "delete" }))
        .status,
    ).toBe(400);
    expect(
      (await apiPost(worker, adminCookie, `/api/market/review/report/${reportId}`, { action: "acknowledge" }))
        .status,
    ).toBe(400);
    expect(
      (
        await apiPost(worker, reporter.cookieHeader, `/api/market/review/report/${reportId}`, {
          action: "close",
          reason: "إغلاق ذاتي",
        })
      ).status,
    ).toBe(403);
    // Acknowledge: recorded, report stays open.
    const ack = await apiPost(worker, adminCookie, `/api/market/review/report/${reportId}`, {
      action: "acknowledge",
      reason: "تم استلام البلاغ",
    });
    expect(ack.status).toBe(200);
    expect(((await ack.json()) as { resolved: boolean }).resolved).toBe(false);
    let row = await db
      .prepare("SELECT status, resolution_note, resolved_by, resolved_at FROM market_report WHERE id = ?")
      .bind(reportId)
      .first<{
        status: string;
        resolution_note: string | null;
        resolved_by: string | null;
        resolved_at: number | null;
      }>();
    expect(row?.status).toBe("open");
    expect(row?.resolved_at).toBeNull();
    // Close: resolves with actor + note.
    const close = await apiPost(worker, adminCookie, `/api/market/review/report/${reportId}`, {
      action: "close",
      reason: "لا مخالفة بعد المراجعة",
    });
    expect(close.status).toBe(200);
    expect(((await close.json()) as { resolved: boolean }).resolved).toBe(true);
    row = await db
      .prepare("SELECT status, resolution_note, resolved_by, resolved_at FROM market_report WHERE id = ?")
      .bind(reportId)
      .first<{ status: string; resolution_note: string; resolved_by: string; resolved_at: number | null }>();
    expect(row?.status).toBe("resolved");
    expect(row?.resolution_note).toBe("لا مخالفة بعد المراجعة");
    const adminId = await identityIdOf("pe-admin@example.test");
    expect(row?.resolved_by).toBe(adminId);
    expect(row?.resolved_at).not.toBeNull();
    // A resolved report is never re-decided from this path.
    expect(
      (
        await apiPost(worker, adminCookie, `/api/market/review/report/${reportId}`, {
          action: "close",
          reason: "مرة أخرى",
        })
      ).status,
    ).toBe(409);
    // Every decision lives in the moderation history + audit + reporter inbox.
    const events = await db
      .prepare(
        "SELECT action, reason, actor_identity_id FROM market_moderation_event WHERE object_type = 'market_report' AND object_id = ? ORDER BY id",
      )
      .bind(String(reportId))
      .all<{ action: string; reason: string; actor_identity_id: string }>();
    expect(events.results.map(event => event.action)).toEqual(["acknowledge", "close"]);
    const audits = await db
      .prepare(
        "SELECT action, result FROM network_audit_event WHERE object_type = 'market_report' ORDER BY id",
      )
      .all<{ action: string; result: string }>();
    expect(audits.results.map(entry => entry.action)).toEqual([
      "review_report_acknowledge",
      "review_report_close",
    ]);
    const reporterId = await identityIdOf("pe-rep@example.test");
    const notes = await db
      .prepare("SELECT type FROM network_notification WHERE identity_id = ? ORDER BY id")
      .bind(reporterId)
      .all<{ type: string }>();
    // Filing already receipts the reporter (report_replied), then each
    // recorded decision notifies again — three in-app messages total.
    expect(notes.results.map(note => note.type)).toEqual([
      "report_replied",
      "report_replied",
      "report_replied",
    ]);
  });

  it("the admin who filed the report cannot resolve it either", async () => {
    const adminId = await identityIdOf("pe-admin@example.test");
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO market_report (reporter_identity_id, object_type, object_id, reason, created_at) VALUES (?, 'supplier_listing', 'lst_x', 'other', 1)",
      )
      .bind(adminId)
      .run();
    const reportId = (
      await db.prepare("SELECT id FROM market_report ORDER BY id DESC LIMIT 1").first<{ id: string }>()
    )?.id;
    const attempt = await apiPost(worker, adminCookie, `/api/market/review/report/${reportId}`, {
      action: "close",
      reason: "بلاغي",
    });
    expect(attempt.status).toBe(403);
    const body = (await attempt.json()) as { error: { code: string } };
    expect(body.error.code).toBe("self_review_forbidden");
  });
});

describe("F-13: driver application invitations (OD22 — context only, single-use)", () => {
  it("create → consume binds exactly one identity; reuse is 409; nothing is activated; the trail is audited", async () => {
    const plain = await signInAs(worker, { sub: "pe-p1", email: "pe-p1@example.test" });
    // Only the admin issues invitations.
    expect((await apiPost(worker, plain.cookieHeader, "/api/admin/driver-invitations", {})).status).toBe(403);
    expect(
      (await apiPost(worker, adminCookie, "/api/admin/driver-invitations", { expiresInDays: 0 })).status,
    ).toBe(400);
    const created = await apiPost(worker, adminCookie, "/api/admin/driver-invitations", {});
    expect(created.status).toBe(201);
    const { invitation } = (await created.json()) as { invitation: { code: string; expiresAt: number } };
    expect(invitation.code).toMatch(/^dinv_/);
    expect(invitation.expiresAt).toBeGreaterThan(Date.now());
    // Consuming requires the shared Micro session.
    expect((await apiPost(worker, null, `/api/driver/invitation/${invitation.code}`, {})).status).toBe(401);
    const db = await rawDb(worker);
    const identitiesBefore = (
      await db.prepare("SELECT COUNT(*) AS n FROM network_identity").first<{ n: number }>()
    )?.n;
    const consumed = await apiPost(
      worker,
      plain.cookieHeader,
      `/api/driver/invitation/${invitation.code}`,
      {},
    );
    expect(consumed.status).toBe(200);
    expect(((await consumed.json()) as { invitationContext: boolean }).invitationContext).toBe(true);
    // Single-use: the same person (or anyone else) gets 409 afterwards.
    expect(
      (await apiPost(worker, plain.cookieHeader, `/api/driver/invitation/${invitation.code}`, {})).status,
    ).toBe(409);
    const other = await signInAs(worker, { sub: "pe-p2", email: "pe-p2@example.test" });
    expect(
      (await apiPost(worker, other.cookieHeader, `/api/driver/invitation/${invitation.code}`, {})).status,
    ).toBe(409);
    // The row is bound to exactly the consuming identity — AT38: the same
    // person with the same Micro identity, no second account created.
    const row = await db
      .prepare("SELECT used_by_identity_id, used_at FROM driver_invitation WHERE code = ?")
      .bind(invitation.code)
      .first<{ used_by_identity_id: string; used_at: number }>();
    const plainId = await identityIdOf("pe-p1@example.test");
    expect(row?.used_by_identity_id).toBe(plainId);
    expect(row?.used_at).not.toBeNull();
    const identitiesAfter = (
      await db.prepare("SELECT COUNT(*) AS n FROM network_identity").first<{ n: number }>()
    )?.n;
    expect(identitiesAfter).toBe(identitiesBefore! + 1); // only `other`'s sign-in
    // Context ONLY: no driver profile, no activation, no membership.
    const profiles = await db.prepare("SELECT COUNT(*) AS n FROM driver_profile").first<{ n: number }>();
    expect(profiles?.n).toBe(0);
    const memberships = await db
      .prepare("SELECT COUNT(*) AS n FROM workspace_member WHERE identity_id = ?")
      .bind(plainId)
      .first<{ n: number }>();
    expect(memberships?.n).toBe(0);
    // The admin trail is audited.
    const audits = await db
      .prepare("SELECT action FROM network_audit_event WHERE object_type = 'driver_invitation' ORDER BY id")
      .all<{ action: string }>();
    expect(audits.results.map(entry => entry.action)).toEqual([
      "driver_invitation_created",
      "driver_invitation_consumed",
    ]);
    // Unknown codes are a plain 404.
    expect(
      (await apiPost(worker, plain.cookieHeader, "/api/driver/invitation/dinv_missing", {})).status,
    ).toBe(404);
  });

  it("cancellation and expiry fail closed; self-application stays open regardless (OD22)", async () => {
    const user = await signInAs(worker, { sub: "pe-p3", email: "pe-p3@example.test" });
    // Create → cancel → consume is 410.
    const created = await apiPost(worker, adminCookie, "/api/admin/driver-invitations", { expiresInDays: 7 });
    const { code } = ((await created.json()) as { invitation: { code: string } }).invitation;
    expect((await apiDelete(adminCookie, `/api/admin/driver-invitations/${code}`)).status).toBe(200);
    const afterCancel = await apiPost(worker, user.cookieHeader, `/api/driver/invitation/${code}`, {});
    expect(afterCancel.status).toBe(410);
    expect(((await afterCancel.json()) as { error: { code: string } }).error.code).toBe("invitation_expired");
    // Cancelling an unused invitation is idempotent (200 again); cancelling
    // a CONSUMED invitation is a 409 (it is history now, not a live token).
    expect((await apiDelete(adminCookie, `/api/admin/driver-invitations/${code}`)).status).toBe(200);
    const createdUsed = await apiPost(worker, adminCookie, "/api/admin/driver-invitations", {});
    const { code: usedCode } = ((await createdUsed.json()) as { invitation: { code: string } }).invitation;
    expect((await apiPost(worker, user.cookieHeader, `/api/driver/invitation/${usedCode}`, {})).status).toBe(
      200,
    );
    expect((await apiDelete(adminCookie, `/api/admin/driver-invitations/${usedCode}`)).status).toBe(409);
    // A naturally expired invitation is 410 as well.
    const created2 = await apiPost(worker, adminCookie, "/api/admin/driver-invitations", {});
    const { code: code2 } = ((await created2.json()) as { invitation: { code: string } }).invitation;
    const db = await rawDb(worker);
    await db.prepare("UPDATE driver_invitation SET expires_at = 1 WHERE code = ?").bind(code2).run();
    const expired = await apiPost(worker, user.cookieHeader, `/api/driver/invitation/${code2}`, {});
    expect(expired.status).toBe(410);
    // OD22: self-application is NEVER blocked by invitation state.
    /* 4ب (08/12/2026): التقديم الذاتي عبر الخطوة الأولى من مسار v2 (كان
     * /api/driver/profile v1) — بالعلم والصورة والاسم العربي الكلمتين. */
    await enableDeliveryV2(worker);
    const applyPhoto = await worker.fetch("/api/media?purpose=driver_photo", {
      method: "POST",
      headers: {
        "content-type": "image/png",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: user.cookieHeader,
      },
      body: new Uint8Array([1, 2, 3, 4]),
    });
    const applyPhotoId = ((await applyPhoto.json()) as { media: { id: string } }).media.id;
    const apply = await apiPost(worker, user.cookieHeader, "/api/delivery-v2/driver/step", {
      step: 1,
      data: {
        displayName: "سائق متقدم",
        phone: "962790000120",
        nationalIdNo: "6665554443",
        photoMediaId: applyPhotoId,
      },
    });
    expect(apply.status).toBe(201);
    const profileRow = await db
      .prepare("SELECT status FROM driver_profile WHERE identity_id = ?")
      .bind(await identityIdOf("pe-p3@example.test"))
      .first<{ status: string }>();
    // Review is still required — an invitation never approves anything.
    expect(profileRow?.status).not.toBe("approved");
  });
});

describe("F-09: the public driver profile is rate-limited (guest abuse control)", () => {
  /* المهلة الصريحة 90 ثانية: انتظار تجاوز حدّ الدقيقة (حتى حوالي 60 ثانية) يحتاج أكثر من المهلة الافتراضية (5 ثوانٍ). */
  it(
    "exceeding the guest read limit throttles driver profile reads like the directory",
    { timeout: 90_000 },
    async () => {
      const refs: WorkerRefs = { worker, adminCookie };
      const driver = await createApprovedDriver(refs, "pe-d9@example.test", "pe-d9");
      expect((await putSetting(adminCookie, "rate.limits", { guestReadsPerMinute: 2 })).status).toBe(200);
      /* الخطوة 5 (تثبيت F-09): النافذة دقيقة حائطية ثابتة (windowStart في
       * ratelimit.ts يطرح لبداية الدقيقة الجارية، ومفتاح الدلو يحمل رقمها)
       * — فإذا وقعت القراءات الثلاث على جانبي حدّ الدقيقة حصلت الثالثة على
       * دلو جديد فرجعت 200 بدل 429 (رشّة CI مرتين بهذا الوجه). الضبط في
       * زمن الاختبار وحده: ننتظر تجاوز الحدّ قبل القراءات إن كنا في آخر
       * الدقيقة، فتتم الثلاث كاملة داخل دقيقة واحدة — الفحص نفسه لا
       * يُضعف ولا سلوك الحد يتغير (قراءتان مسموحتان ثم 429 كما كان). */
      const msLeftInMinute = 60_000 - (Date.now() % 60_000);
      if (msLeftInMinute < 10_000) {
        await new Promise(resolve => setTimeout(resolve, msLeftInMinute + 250));
      }
      /* 4ب (08/12/2026): قراءة الدليل العام v2 للضيف خلف الحد نفسه (F-09 —
       * كان مسار ملف السائق العام v1 المحذوف). */
      const read = () => apiGet(worker, null, "/api/delivery-v2/directory");
      expect((await read()).status).toBe(200);
      expect((await read()).status).toBe(200);
      const throttled = await read();
      expect(throttled.status).toBe(429);
      expect(((await throttled.json()) as { error: { code: string } }).error.code).toBe("too_many_requests");
    },
  );
});

describe("F-07: delivery scoped-read and denied-read audit (contract 22 §4)", () => {
  it("a stranger's denied request read returns 404 AND is audited (no content copy)", async () => {
    const refs: WorkerRefs = { worker, adminCookie };
    const driver = await createApprovedDriver(refs, "pe-d1@example.test", "pe-d1");
    const owner = await signInAs(worker, { sub: "pe-o2", email: "pe-o2@example.test" });
    const peO2Workspace = await createWorkspace(worker, owner.cookieHeader, "مشروع قراءة مرفوضة");
    const requestId = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      peO2Workspace,
    );
    const stranger = await signInAs(worker, { sub: "pe-s1", email: "pe-s1@example.test" });
    /* 4ب (08/12/2026): عقد 22 §4 على دفتر v2 — المحاولة المرفوضة لغير
     * الأطراف تُدقّق delivery_booking_read/denied بلا أي نسخة محتوى ثم 404
     * واحدة (كان delivery_request_read على مسار v1 المحذوف). */
    const denied = await apiGet(worker, stranger.cookieHeader, `/api/delivery-v2/bookings/${requestId}`);
    expect(denied.status).toBe(404);
    const db = await rawDb(worker);
    const strangerId = await identityIdOf("pe-s1@example.test");
    const row = await db
      .prepare(
        "SELECT actor_identity_id, action, result, object_id, meta_json, created_at FROM network_audit_event WHERE action = 'delivery_booking_read'",
      )
      .first<{
        actor_identity_id: string;
        action: string;
        result: string;
        object_id: string;
        meta_json: string | null;
        created_at: number;
      }>();
    expect(row?.result).toBe("denied");
    expect(row?.actor_identity_id).toBe(strangerId);
    expect(row?.object_id).toBe(requestId);
    expect(row?.created_at).toBeGreaterThan(0);
    // No content copy — the audit row carries no payload fields at all.
    expect(row?.meta_json).toBeNull();
  });

  it("the assigned driver reading recipient-scoped details under the allowed disclosure is audited (scope only)", async () => {
    const refs: WorkerRefs = { worker, adminCookie };
    const driver = await createApprovedDriver(refs, "pe-d2@example.test", "pe-d2");
    const owner = await signInAs(worker, { sub: "pe-o3", email: "pe-o3@example.test" });
    const peO3Workspace = await createWorkspace(worker, owner.cookieHeader, "مشروع إفصاح مسموع");
    // Owner/legal gate decision recorded through the allowlisted setting.
    expect((await putSetting(adminCookie, "disclosure.recipient", "allowed_after_acceptance")).status).toBe(
      200,
    );
    const requestId = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      peO3Workspace,
    );
    const view = await apiGet(worker, driver.cookie, `/api/delivery-v2/bookings/${requestId}`);
    expect(view.status).toBe(200);
    /* 4ب (08/12/2026): عقد 22 §4 على دفتر v2 — قراءة السائق المعيّن
     * لتفاصيل الطرف المقابل تُدقّق delivery_scoped_read/success بوسم
     * النطاق حصراً بلا أي نسخة محتوى (كان على مسار v1 المحذوف). */
    const db = await rawDb(worker);
    const driverId = await identityIdOf("pe-d2@example.test");
    const row = await db
      .prepare(
        "SELECT actor_identity_id, action, result, object_id, meta_json FROM network_audit_event WHERE action = 'delivery_scoped_read'",
      )
      .first<{
        actor_identity_id: string;
        action: string;
        result: string;
        object_id: string;
        meta_json: string | null;
      }>();
    expect(row?.result).toBe("success");
    expect(row?.actor_identity_id).toBe(driverId);
    expect(row?.object_id).toBe(requestId);
    // The audit carries the SCOPE marker only — never the field contents
    // (the recipient phone must not appear anywhere in the audit row).
    expect(row?.meta_json).toBe(JSON.stringify({ scope: "recipient_details" }));
    expect(row?.meta_json).not.toContain("+962");
    // The requester reading their own request is NOT a scoped read (own data).
    await apiGet(worker, owner.cookieHeader, `/api/delivery-v2/bookings/${requestId}`);
    const scopedCount = (
      await db
        .prepare("SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'delivery_scoped_read'")
        .first<{ n: number }>()
    )?.n;
    expect(scopedCount).toBe(1);
  });
});
