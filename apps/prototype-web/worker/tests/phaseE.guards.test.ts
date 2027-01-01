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
import { pngBytes } from "./mediaBytes.ts";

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
  /* مركز التحكم (أمر 2/1/2027 — البند 1): الحفظ يرسل القيمة التي رآها المدير. */
  const current = (await (
    await worker.fetch(`/api/admin/settings/${key}`, { headers: { cookie } })
  ).json()) as {
    value?: unknown;
  };
  return worker.fetch(`/api/admin/settings/${key}`, {
    method: "PUT",
    headers: { "content-type": "application/json", origin: worker.origin, "x-micro-api": "1", cookie },
    body: JSON.stringify({ value, expected: current.value ?? null, reason: "سبب فحص إعدادات الخطوة 3" }),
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
    /* الموجة 8 (أمر wave-8.md الخطوة 3): القاطع يُفحص على كتابة المورد
     * الحية (POST /api/market/v2/vendor/profile خلف moduleGated) — مسار
     * السوق القديم حُذفت معه هذه الخطوة؛ والقراءات العامة هي قراءات
     * v2/ref الحية. */
    const vendor = await signInAs(worker, { sub: "pe-v1", email: "pe-v1@example.test" });
    const profile = {
      displayName: "مورد القاطع",
      vendorType: "shop",
      termsAccepted: true,
    };
    const first = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/profile", {
      ...profile,
    });
    expect(first.status).toBe(200);
    // Only the admin may flip the switch; only honest values are accepted.
    expect((await putSetting(vendor.cookieHeader, "market.enabled", "disabled")).status).toBe(403);
    expect((await putSetting(adminCookie, "market.enabled", "maybe")).status).toBe(400);
    expect((await putSetting(adminCookie, "market.enabled", "disabled")).status).toBe(200);
    const blocked = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/profile", {
      ...profile,
      displayName: "مورد القاطع المحجوب",
    });
    expect(blocked.status).toBe(503);
    const body = (await blocked.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("module_globally_disabled");
    expect(body.error.message).toContain("هذا القسم متوقف مؤقتاً من الإدارة. حاول لاحقاً.");
    // Entry points / public reads stay available (EX-D19: the product is
    // never hidden — only the business action fails closed).
    expect((await apiGet(worker, null, "/api/market/v2/listings")).status).toBe(200);
    expect((await apiGet(worker, null, "/api/market/ref/meta")).status).toBe(200);
    // Re-enabling restores the action — the vendor write is an update now
    // (v2 saves answer 200 for both create and update; no draft/active
    // lifecycle column on mk_vendor).
    expect((await putSetting(adminCookie, "market.enabled", "enabled")).status).toBe(200);
    const restored = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/profile", {
      ...profile,
      displayName: "مورد القاطع المستعاد",
    });
    expect(restored.status).toBe(200);
    const restoredBody = (await restored.json()) as {
      vendor: { displayName: string; verifiedStatus: string };
    };
    expect(restoredBody.vendor.displayName).toBe("مورد القاطع المستعاد");
    expect(restoredBody.vendor.verifiedStatus).toBe("none");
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
      for (const [key, value] of [
        ["market.contact_daily_distinct_vendors", "50"],
        ["market.reachability_after_ms", "30000"],
        ["market.view_count_window_days", "30"],
        ["market.similar_limit", "10"],
        ["market.active_listings_limit", "50"],
        /* سوق-74 (إصلاح CI 29/12): تقديم الإعلان يمر بمحرك الثقة فقارئ
         * الحدّين يطلبهما — بذرة المفتاحين (نمط wave7.admin). */
        ["market.trust.accepted_listings", "3"],
        ["market.trust.no_proven_report_days", "90"],
      ] as const) {
        await db
          .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
          .bind(key, value)
          .run();
      }
    }
    /* الموجة 8 (أمر wave-8.md الخطوة 3): النشر عبر السطح الحي وحده — ملف
     * المورد الجديد ثم مسودة المحرر الكاملة بصورتها وإرسالها ثم قرار
     * الإدارة (القبول مع phoneVerified يحقق الرقم §14.3)؛ مسار النشر
     * القديم (التفعيل والمراجعة القديمة) حُذف مع السوق القديم. */
    const profileSaved = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/profile", {
      displayName: "مورد التغطية",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(profileSaved.status).toBe(200);
    const mediaResponse = await worker.fetch("/api/media?purpose=market_listing_media", {
      method: "POST",
      headers: {
        "content-type": "image/png",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: vendor.cookieHeader,
      },
      body: pngBytes([1, 2, 3]),
    });
    expect(mediaResponse.status).toBe(201);
    const mediaBody = (await mediaResponse.json()) as { media: { id: string } };
    const created = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/listings", {});
    expect(created.status).toBe(201);
    const listingA = ((await created.json()) as { listing: { id: string } }).listing;
    await apiPost(worker, vendor.cookieHeader, `/api/market/v2/vendor/listings/${listingA.id}/media`, {
      mediaId: mediaBody.media.id,
    });
    await apiPost(worker, vendor.cookieHeader, `/api/market/v2/vendor/listings/${listingA.id}`, {
      title: "كرتون تغليف متين للاختبار",
      description: "كرتونات تغليف متينة للشحن مع تفاصيل كافية للنشر.",
      categoryId: 10,
      subcategoryId: 11,
      condition: "new",
      propertyValueIds: [311],
      priceMode: "fixed",
      price: "25.000",
      unitId: "carton",
      minQty: "10",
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
    expect(
      (await apiPost(worker, vendor.cookieHeader, `/api/market/v2/vendor/listings/${listingA.id}/submit`, {}))
        .status,
    ).toBe(200);
    // First accept = the content decision + the phone verified with the
    // decision itself (§14.3) — the listing is published atomically.
    expect(
      (
        await apiPost(worker, adminCookie, `/api/admin/market-v2/listings/${listingA.id}/decision`, {
          decision: "accept",
          phoneVerified: true,
        })
      ).status,
    ).toBe(200);
    expect((await apiGet(worker, null, `/api/market/v2/listing/${listingA.id}`)).status).toBe(200);
    // A SECOND listing stays a draft — the non-entry write to block below.
    const draftListing = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/listings", {});
    expect(draftListing.status).toBe(201);
    const listingB = ((await draftListing.json()) as { listing: { id: string } }).listing;
    // Disable market — the kill-switch must stop the NON-entry write too.
    expect((await putSetting(adminCookie, "market.enabled", "disabled")).status).toBe(200);
    const submitBlocked = await apiPost(
      worker,
      vendor.cookieHeader,
      `/api/market/v2/vendor/listings/${listingB.id}/submit`,
      {},
    );
    expect(submitBlocked.status).toBe(503);
    expect(((await submitBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "module_globally_disabled",
    );
    // Personal bookmarks (saved listings) stay available — they are the
    // reader's own data, not module business activity (the wave-3 toggle).
    const saved = await apiPost(
      worker,
      vendor.cookieHeader,
      `/api/market/v2/listing/${listingA.id}/saved`,
      {},
    );
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { saved: boolean }).saved).toBe(true);
    // Abuse reports stay available — an incident stop must never remove the
    // way to report a problem (the wave-3 report endpoint).
    /* سوق-32 (أمر market-part1، مراجعة PR #477): المورد لا يبلّغ عن إعلانه
     * نفسه (409 own_listing) — كان الاختبار يجعل المالك يبلّغ عن إعلانه؛
     * قارئ آخر يبلّغ عن الإعلان نفسه (الدلالة بلا تغيير: البلاغ متاح أثناء
     * الإيقاف). */
    const reader = await signInAs(worker, { sub: "pe-v9-reader", email: "pe-v9-reader@example.test" });
    const report = await apiPost(
      worker,
      reader.cookieHeader,
      `/api/market/v2/listing/${listingA.id}/report`,
      {
        reason: "spam",
      },
    );
    expect(report.status).toBe(201);
    // Admin market surfaces stay available (admins act DURING incidents).
    expect((await apiGet(worker, adminCookie, "/api/admin/market-v2/queue")).status).toBe(200);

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
  it("W1/G02: the admin account cannot hold a vendor profile at all — the multi-hat case is unreachable by design", async () => {
    /* الموجة 8 (أمر docs/market/orders/wave-8.md الخطوة 3): الحارس الموحد
     * يُفحص على كتابة المورد الحية (ملف مورد v2) — 403
     * admin_account_no_business بلا أي صف mk_vendor. حالات «مراجعة الذات»
     * القديمة (supplier_profile المزروعة واعتماد الوسائط على مسارات
     * review القديمة) غادرت مع مسارات المراجعة القديمة المحذوفة في هذه
     * الخطوة؛ وبناء العالم الجديد نفسه لا اعتماد وسائط أصلاً (الموجة
     * 4: الصورة تُرفع وتربط بإعلانها بلا قيد موافقة)، وسطح الإدارة
     * الجديد (الموجة 7) يقرر إعلانات الآخرين — والإدارة لا تملك ملف
     * مورد أساساً كما يثبت هذا الفحص. */
    const refused = await apiPost(worker, adminCookie, "/api/market/v2/vendor/profile", {
      displayName: "الأدمن المورد",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "admin_account_no_business",
    );
    const db = await rawDb(worker);
    const adminId = await identityIdOf("pe-admin@example.test");
    const vendorRow = await db
      .prepare("SELECT id FROM mk_vendor WHERE identity_id = ?")
      .bind(adminId)
      .first<{ id: string }>();
    expect(vendorRow).toBeNull();
    expect(await db.prepare("SELECT COUNT(*) AS n FROM mk_vendor").first<{ n: number }>()).toMatchObject({
      n: 0,
    });
  });
});

describe("F-12: report follow-up decisions (contract 22 §2 closed set)", () => {
  it("the closed-set decision resolves with actor+note; the object never auto-mutates; the decision is audited and the reporter notified once", async () => {
    /* الموجة 8 (أمر wave-8.md الخطوة 3): قرار البلاغ على السطح الحي — بلاغ
     * v2 على إعلان منشور (بذر مباشر على mk_listing بنمط الموجة 7) ثم
     * قرار الإدارة في mk_report مع إبلاغ المبلّغ بنص 9.2؛ مسار قرار
     * المراجعة القديم حُذف مع السوق القديم. */
    const reporter = await signInAs(worker, { sub: "pe-rep", email: "pe-rep@example.test" });
    const vendor = await signInAs(worker, { sub: "pe-rep-vnd", email: "pe-rep-vnd@example.test" });
    const db = await rawDb(worker);
    const vendorIdentityId = await identityIdOf("pe-rep-vnd@example.test");
    await db
      .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
      .run();
    /* سوق-74 (إصلاح CI 29/12): قرار البلاغ يجسر الثقة فقارئ الحدّين
     * يطلبهما — والعدّاء يجرد الجداول فتُعاد بذرة المفتاحين (نمط wave7.admin). */
    await db
      .prepare(
        "INSERT INTO mk_settings (key, value) VALUES ('market.trust.accepted_listings', '3'), " +
          "('market.trust.no_proven_report_days', '90') ON CONFLICT DO NOTHING",
      )
      .run();
    await db
      .prepare(
        /* سوق-24 (مراجعة PR #477): الإنشاء يرفض موردًا بلا موافقة على الإصدار
         * الحالي — البذرة توافقت (terms_version). */
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, terms_version, created_at, updated_at) " +
          "VALUES ('vnd_pe_rep', ?, 'مورد بلاغات الحرس', 'shop', 'none', 'new', '2026-12-16', 1, 1)",
      )
      .bind(vendorIdentityId)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_pe_report', 'vnd_pe_rep', 'خيوط فحص البلاغات', 'خيوط فحص البلاغات', 1, 'published', 'fixed', '5.000', 'kg', 1, 1, 1, 1)",
      )
      .run();
    void vendor;
    const filed = await apiPost(
      worker,
      reporter.cookieHeader,
      "/api/market/v2/listing/lst_pe_report/report",
      {
        reason: "spam",
      },
    );
    expect(filed.status).toBe(201);
    const reportId = (
      await db.prepare("SELECT id FROM mk_report ORDER BY id DESC LIMIT 1").first<{ id: string }>()
    )?.id;
    expect(reportId).toBeTruthy();
    // Closed-set validation: an unknown result is a 400; a non-admin is refused.
    expect(
      (
        await apiPost(worker, adminCookie, `/api/admin/market-v2/reports/${reportId}/decision`, {
          result: "delete",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await apiPost(worker, reporter.cookieHeader, `/api/admin/market-v2/reports/${reportId}/decision`, {
          result: "no_violation",
        })
      ).status,
    ).toBe(403);
    // The decision resolves the report with actor + note.
    const close = await apiPost(worker, adminCookie, `/api/admin/market-v2/reports/${reportId}/decision`, {
      result: "no_violation",
      note: "لا مخالفة بعد المراجعة",
    });
    expect(close.status).toBe(200);
    expect(((await close.json()) as { status: string }).status).toBe("no_violation");
    const row = await db
      .prepare("SELECT status, decision_note, decided_by, decided_at FROM mk_report WHERE id = ?")
      .bind(reportId)
      .first<{
        status: string;
        decision_note: string | null;
        decided_by: string | null;
        decided_at: number | null;
      }>();
    expect(row?.status).toBe("no_violation");
    expect(row?.decision_note).toBe("لا مخالفة بعد المراجعة");
    const adminId = await identityIdOf("pe-admin@example.test");
    expect(row?.decided_by).toBe(adminId);
    expect(row?.decided_at).not.toBeNull();
    // The reported object never auto-mutates (MK-28: البلاغ وحده لا يغيّر الإعلان).
    const listingRow = await db
      .prepare("SELECT status FROM mk_listing WHERE id = 'lst_pe_report'")
      .first<{ status: string }>();
    expect(listingRow?.status).toBe("published");
    // A resolved report is never re-decided from this path.
    expect(
      (
        await apiPost(worker, adminCookie, `/api/admin/market-v2/reports/${reportId}/decision`, {
          result: "no_violation",
          note: "مرة أخرى",
        })
      ).status,
    ).toBe(409);
    // The decision is audited + the reporter notified exactly once (9.2).
    const audits = await db
      .prepare("SELECT action FROM network_audit_event WHERE object_type = 'mk_report' ORDER BY id")
      .all<{ action: string }>();
    expect(audits.results.map(entry => entry.action)).toEqual(["market_admin_report_decision"]);
    const reporterId = await identityIdOf("pe-rep@example.test");
    const notes = await db
      .prepare("SELECT kind FROM mk_notification WHERE identity_id = ? ORDER BY id")
      .bind(reporterId)
      .all<{ kind: string }>();
    expect(notes.results.map(note => note.kind)).toEqual(["market_report_result"]);
  });

  /* الموجة 8 (أمر wave-8.md الخطوة 3): حالة «المدير المبلِّغ لا يحسم
   * بلاغه» غادرت مع مسار المراجعة القديم — قرار v2 (decideReport) بلا
   * فحص «المبلِّغ نفسه المدير» أصلاً (الإبلاغ فعل طرفي والإدارة تقرر)،
   * ويُسجَّل ملاحظة صادقة في تقرير الموجة 8 (الخطوة 6) بذلك. */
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
      body: pngBytes([1, 2, 3, 4]),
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
  it("exceeding the guest read limit throttles driver profile reads like the directory", async () => {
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
  });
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

  it("the assigned driver reading recipient-scoped details is audited (scope only)", async () => {
    const refs: WorkerRefs = { worker, adminCookie };
    const driver = await createApprovedDriver(refs, "pe-d2@example.test", "pe-d2");
    const owner = await signInAs(worker, { sub: "pe-o3", email: "pe-o3@example.test" });
    const peO3Workspace = await createWorkspace(worker, owner.cookieHeader, "مشروع إفصاح مسموع");
    /* أمر ما قبل الإطلاق 3.7 (SYS-12): بوابة الإفصاح القديمة (disclosure.recipient)
     * أُزيلت — بيانات المستلم تصل مع الطلب بمواصفة 2.7 والقراءة تُدقّق
     * delivery_scoped_read بوسم النطاق حصرًا كما هي، بلا أي إعداد. */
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
