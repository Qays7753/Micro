/**
 * لوحة الإدارة — الخطوة 4 (أ.4 وأ.5 المتبقي وأ.12 البنود 4 و8 و9):
 *
 *  - نقطة «بانتظارك» الواحدة GET /api/admin/awaiting: المدير وحده (401/403)،
 *    والصفوف الموحدة من المصادر الاثني عشر بعد حذف المركبات والتوثيق
 *    (D-009)، والعدّ بلا تكرار (بلاغات الإعلان صف بعددها، وصور الإعلان
 *    قيد المراجعة داخل صفه لا صفّاً منفصلاً)، والترتيب (الفئة ثم الأقدم)،
 *    والفشل الجزئي (مصدر يفشل فالباقي يعود مع علامة القسم الفاشل).
 *  - أ.5/أ.12.8: القرار واحد — الإعلان وصوره في معاملة واحدة (علامات
 *    media مع قرار الإعلان)، ورفض صورة مع «اقبل الإعلان» يُرفض بصدق.
 *  - أ.5/أ.12.9: رفض القرار على عنصر لم يعد ينتظر — 409 على الإعلان
 *    والصورة معاً (لا قرار مزدوج ولا مس بالقرار القديم).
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

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

let worker: WorkerInstance;
let adminCookie: string;
let refs: WorkerRefs;

beforeEach(async () => {
  worker = await startWorker();
  const admin = await signInAs(worker, { sub: "await-admin", email: "await-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("await-admin@example.test")
    .run();
  adminCookie = admin.cookieHeader;
  refs = { worker, adminCookie };
});

afterEach(async () => {
  await worker.close();
});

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
  const body = (await response.json()) as { error?: { code?: string; details?: { reason?: string } } };
  return body.error?.details?.reason ?? body.error?.code ?? "";
}

async function fetchAwaiting(): Promise<{
  rows: {
    id: string;
    type: string;
    typeName: string;
    section: "market" | "delivery";
    category: number;
    createdAt: number | null;
    deadlineAt: number | null;
    subject: string;
    line: string | null;
    count: number | null;
    href: string;
    targetId: string;
  }[];
  failed: string[];
}> {
  const response = await apiGet(worker, adminCookie, "/api/admin/awaiting");
  expect(response.status).toBe(200);
  return (await response.json()) as { rows: never[]; failed: never[] };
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

/* ─── الصلاحية: المدير وحده (نقطة فحص المدير الواحدة) ─────────────────── */

describe("أ.4 — نقطة «بانتظارك»: المدير وحده", () => {
  it("الزائر 401 وغير المدير 403", async () => {
    const guest = await apiGet(worker, null, "/api/admin/awaiting");
    expect(guest.status).toBe(401);
    const user = await signInAs(worker, { sub: "await-user", email: "await-user@example.test" });
    const refused = await apiGet(worker, user.cookieHeader, "/api/admin/awaiting");
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_only");
  });
});

/* ─── الصفوف الموحدة: العدّ بلا تكرار والترتيب والفئات ───────────────── */

describe("أ.4 — الصفوف الموحدة: العدّ بلا تكرار، والترتيب، والفئات", () => {
  it(
    "كل المصادر الاثني عشر تُقرأ من مراجعها: صف لكل سبب بلا تكرار، والفئة ثم الأقدم",
    { timeout: 60_000 },
    async () => {
      const now = Date.now();
      /* — التوصيل: حجز مع حالات الإدارة الثلاث (بلاغ عبر المسار الحقيقي
       * وحالتا مشكلة واعتراض ببذر مباشر على الحجز نفسه) — */
      const owner = await signInAs(worker, { sub: "await-owner", email: "await-owner@example.test" });
      const ownerWorkspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع بانتظارك");
      const driver = await createApprovedDriver(refs, "await-driver@example.test", "await-driver");
      const bookingId = await setupExecutionPair(
        worker,
        owner.cookieHeader,
        driver.cookie,
        driver.driverProfileId,
        ownerWorkspaceId,
      );
      const projects = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
      const projectId = ((await projects.json()) as { projects: { id: string }[] }).projects[0]!.id;
      const filed = await apiPost(
        worker,
        owner.cookieHeader,
        `/api/delivery-v2/bookings/${bookingId}/report`,
        {
          projectId,
          reasonKey: "rude_behavior",
          note: "بلاغ لحجز بانتظار الإدارة",
        },
      );
      expect(filed.status).toBe(200);
      const db = await rawDb(worker);
      const ownerId = await identityIdOf("await-owner@example.test");
      /* المشكلة أقدم من الاعتراض — الترتيب داخل الفئة الأقدم أولاً. */
      await db
        .prepare(
          "INSERT INTO delivery_admin_case (id, booking_id, kind, reporter_identity_id, reporter_side, reason, opened_at, created_at) " +
            "VALUES ('ac-problem-1', ?, 'problem', ?, 'owner', 'الغرض لم يصل المستلم', ?, ?)",
        )
        .bind(bookingId, ownerId, now - 3 * DAY, now - 3 * DAY)
        .run();
      await db
        .prepare(
          "INSERT INTO delivery_admin_case (id, booking_id, kind, reporter_identity_id, reporter_side, reason, opened_at, created_at) " +
            "VALUES ('ac-objection-1', ?, 'no_show_objection', ?, 'driver', 'ثبت عدم الحضور', ?, ?)",
        )
        .bind(bookingId, ownerId, now - 1 * DAY, now - 1 * DAY)
        .run();
      /* — تقديم سائق (A-02): يبقى submitted بلا قرار — */
      const applicant = await signInAs(worker, {
        sub: "await-applicant",
        email: "await-applicant@example.test",
      });
      const applicantCookie = applicant.cookieHeader;
      const photo = await uploadMedia(applicantCookie, "driver_photo");
      const identityMedia = await uploadMedia(applicantCookie, "driver_evidence");
      const licenseMedia = await uploadMedia(applicantCookie, "driver_evidence");
      const ownershipMedia = await uploadMedia(applicantCookie, "driver_evidence");
      const steps: Record<number, Record<string, unknown>> = {
        1: {
          displayName: "سائق بانتظار القرار",
          phone: "962790000070",
          nationalIdNo: "9988776655",
          photoMediaId: photo,
        },
        2: { vehicleType: "sedan", plateNo: "111-222333" },
        3: {
          evidence: { identity: identityMedia, license: licenseMedia, vehicle_ownership: ownershipMedia },
        },
        4: { homeGovernorate: "عمان", homeArea: "ماركا", servingGovernorates: ["عمان"] },
        5: { prices: [{ fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3000" }] },
        6: {
          routes: [{ fromGovernorate: "عمان", toGovernorates: ["عمان"], days: ["sat"], pickupTime: "09:00" }],
        },
        7: { fullDayEnabled: true, fullDayPriceMinor: "25000" },
      };
      for (const step of [1, 2, 3, 4, 5, 6, 7]) {
        const response = await apiPost(worker, applicantCookie, "/api/delivery-v2/driver/step", {
          step,
          data: steps[step],
        });
        expect(response.status, `driver step ${step}`).toBe(201);
      }
      const submit = await apiPost(worker, applicantCookie, "/api/delivery-v2/driver/submit", {
        consentMicro: true,
        consentPersonal: true,
      });
      expect(submit.status).toBe(201);
      /* — تعديل ملف سائق معلق: بذر مباشر على السائق المعتمد — */
      await db
        .prepare(
          "INSERT INTO driver_profile_change (id, driver_profile_id, fields_json, status, created_at) " +
            "VALUES ('chg-await-1', ?, '{\"phone\":\"962790000080\"}', 'pending', ?)",
        )
        .bind(driver.driverProfileId, now - 2 * DAY)
        .run();
      /* — إشارات متكررة: ثلاث إشارات على السائق (العتبة 3) — */
      for (let index = 0; index < 3; index += 1) {
        await db
          .prepare(
            "INSERT INTO delivery_flag (id, side, driver_profile_id, booking_id, kind, reason, created_at) " +
              "VALUES (?, 'driver', ?, ?, 'no_show', 'لم يحضر', ?)",
          )
          .bind(`fl-await-${index}`, driver.driverProfileId, bookingId, now - (index + 1) * HOUR)
          .run();
      }
      /* — وثيقة تنتهي خلال 30 يوماً — */
      const evidenceMedia = await uploadMedia(adminCookie, "driver_evidence");
      await db
        .prepare(
          "INSERT INTO driver_evidence (id, driver_profile_id, category, media_id, status, expires_at, reviewed_by, reviewed_at, created_at, updated_at) " +
            "VALUES ('ev-await-1', ?, 'license', ?, 'approved', ?, ?, ?, ?, ?)",
        )
        .bind(driver.driverProfileId, evidenceMedia, now + 5 * DAY, "await-admin", now, now - DAY, now - DAY)
        .run();
      /* — طلب سائق لطريق — */
      await db
        .prepare(
          "INSERT INTO delivery_route_request (id, project_id, from_governorate, to_governorate, day_of_week, created_at) " +
            "VALUES ('rr-await-1', ?, 'عمان', 'إربد', 'tue', ?)",
        )
        .bind(projectId, now - 6 * HOUR)
        .run();
      /* — السوق: مورد بإعلان قيد المراجعة وصورته داخله — */
      const vendor = await signInAs(worker, { sub: "await-vendor", email: "await-vendor@example.test" });
      const vendorWorkspaceId = await createWorkspace(worker, vendor.cookieHeader, "مشروع مورد بانتظارك");
      const profileResponse = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/profile", {
        displayName: "مورد بانتظار القرار",
        contactPhone: "+962790555070",
        governorate: "عمان",
        supplierType: "manufacturer",
        deliveryOption: "pickup_only",
        termsAccepted: true,
        workspaceId: vendorWorkspaceId,
      });
      expect(profileResponse.status).toBe(201);
      const created = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/listings", {
        title: "كراتين شحن",
        category: "packaging",
        governorate: "عمان",
        description: "وصف مادة كافٍ للطول المطلوب في اختبار الخطوة الرابعة.",
        contactType: "phone",
        contactValue: "+962790555070",
        pricing: { mode: "fixed", priceMicroJod: "1500000", basis: { units: "1", unit: "حبة" } },
        quantity: { unit: "حبة", minQuantityMilli: "1000", stepMilli: "500", unpacked: true },
      });
      expect(created.status).toBe(201);
      const waitingListingId = ((await created.json()) as { listing: { id: string } }).listing.id;
      const waitingPhoto = await uploadMedia(vendor.cookieHeader, "market_listing_media");
      const attach = await apiPost(
        worker,
        vendor.cookieHeader,
        `/api/market/vendor/listings/${waitingListingId}/media`,
        { mediaId: waitingPhoto },
      );
      expect(attach.status).toBe(200);
      const submitListing = await apiPost(
        worker,
        vendor.cookieHeader,
        `/api/market/vendor/listings/${waitingListingId}/submit`,
        {},
      );
      expect(submitListing.status).toBe(200);
      /* — السوق: مورد بمنشور، وصور جديدة أُضيفت إلى إعلانه المنشور — */
      const publishedVendor = await signInAs(worker, {
        sub: "await-pvendor",
        email: "await-pvendor@example.test",
      });
      const publishedWorkspaceId = await createWorkspace(
        worker,
        publishedVendor.cookieHeader,
        "مشروع مورد منشور",
      );
      const publishedProfile = await apiPost(
        worker,
        publishedVendor.cookieHeader,
        "/api/market/vendor/profile",
        {
          displayName: "مورد منشور",
          contactPhone: "+962790555071",
          governorate: "عمان",
          supplierType: "manufacturer",
          deliveryOption: "pickup_only",
          termsAccepted: true,
          workspaceId: publishedWorkspaceId,
        },
      );
      expect(publishedProfile.status).toBe(201);
      const publishedCreated = await apiPost(
        worker,
        publishedVendor.cookieHeader,
        "/api/market/vendor/listings",
        {
          title: "أكواب كرتون",
          category: "packaging",
          governorate: "عمان",
          description: "وصف مادة كافٍ للطول المطلوب في اختبار الخطوة الرابعة.",
          contactType: "phone",
          contactValue: "+962790555071",
          pricing: { mode: "fixed", priceMicroJod: "1200000", basis: { units: "1", unit: "حبة" } },
          quantity: { unit: "حبة", minQuantityMilli: "1000", stepMilli: "500", unpacked: true },
        },
      );
      const publishedListingId = ((await publishedCreated.json()) as { listing: { id: string } }).listing.id;
      await apiPost(
        worker,
        publishedVendor.cookieHeader,
        `/api/market/vendor/listings/${publishedListingId}/submit`,
        {},
      );
      const approve = await apiPost(worker, adminCookie, `/api/market/review/listing/${publishedListingId}`, {
        action: "approve",
        verificationCall: { done: true, note: "اتصال تحقق موثق" },
      });
      expect(approve.status).toBe(200);
      const newPhotoOne = await uploadMedia(publishedVendor.cookieHeader, "market_listing_media");
      const newPhotoTwo = await uploadMedia(publishedVendor.cookieHeader, "market_listing_media");
      for (const mediaId of [newPhotoOne, newPhotoTwo]) {
        const attachNew = await apiPost(
          worker,
          publishedVendor.cookieHeader,
          `/api/market/vendor/listings/${publishedListingId}/media`,
          { mediaId },
        );
        expect(attachNew.status).toBe(200);
      }
      /* — بلاغات على الإعلان المنشور: بلاغان حقيقيان (فئة 3) — */
      for (const reporter of [
        { sub: "await-r1", email: "await-r1@example.test" },
        { sub: "await-r2", email: "await-r2@example.test" },
      ]) {
        const session = await signInAs(worker, reporter);
        const report = await apiPost(worker, session.cookieHeader, "/api/market/report", {
          listingId: publishedListingId,
          reason: "misleading",
          details: "السعر غير مطابق",
        });
        expect(report.status).toBe(201);
      }
      /* — وبلاغ فيه «احتيال» على إعلان آخر (فئة 1) — مفتاح الاحتيال ليس
       * في مجموعة البلاغات المغلقة اليوم فبُذر مباشراً ليثبت المسار — */
      await db
        .prepare(
          "INSERT INTO market_report (reporter_identity_id, object_type, object_id, reason, details, status, created_at) " +
            "VALUES (?, 'supplier_listing', ?, 'fraud', 'احتيال مباشر', 'open', ?)",
        )
        .bind(ownerId, waitingListingId, now - 2 * HOUR)
        .run();

      /* ——— القراءة الموحدة ——— */
      const body = await fetchAwaiting();
      expect(body.failed).toEqual([]);
      const rows = body.rows;
      const byType = (type: string) => rows.filter(row => row.type === type);

      /* لا تكرار: بلاغات الإعلان نفسه صف واحد بعددها. */
      const reportRows = byType("market.listing.report");
      expect(reportRows).toHaveLength(2);
      const publishedReportRow = reportRows.find(row => row.targetId === publishedListingId)!;
      expect(publishedReportRow.count).toBe(2);
      expect(publishedReportRow.category).toBe(3);
      expect(publishedReportRow.subject).toContain("أكواب كرتون");
      const fraudReportRow = reportRows.find(row => row.targetId === waitingListingId)!;
      expect(fraudReportRow.category).toBe(1);
      expect(fraudReportRow.line).toContain("احتيال");
      expect(fraudReportRow.count).toBe(1);

      /* لا تكرار: صور الإعلان قيد المراجعة داخل صفه لا صف صور منفصل له. */
      const waitingListingRow = rows.find(
        row => row.type === "market.listing.review" && row.targetId === waitingListingId,
      );
      expect(waitingListingRow).toBeDefined();
      expect(waitingListingRow!.line).toContain("مورد جديد");
      expect(waitingListingRow!.line).toContain("صور");
      expect(waitingListingRow!.category).toBe(2);
      const photoRowsForWaiting = rows.filter(
        row => row.type === "market.listing.photos" && row.targetId === waitingListingId,
      );
      expect(photoRowsForWaiting).toHaveLength(0);

      /* الصور الجديدة للإعلان المنشور: صف واحد بعدد صوره. */
      const photosRows = byType("market.listing.photos");
      expect(photosRows).toHaveLength(1);
      expect(photosRows[0]!.count).toBe(2);
      expect(photosRows[0]!.category).toBe(3);
      expect(photosRows[0]!.targetId).toBe(publishedListingId);

      /* حالات الإدارة: ثلاثة أنواع ثلاثة صفوف، ولكل منها فئته ورابطه. */
      expect(byType("delivery.case")).toHaveLength(1);
      expect(byType("delivery.case")[0]!.category).toBe(1);
      expect(byType("delivery.case")[0]!.href).toBe("/admin/delivery/cases/ac-problem-1");
      expect(byType("delivery.booking_report")).toHaveLength(1);
      expect(byType("delivery.booking_report")[0]!.category).toBe(1);
      expect(byType("delivery.dispute")).toHaveLength(1);
      expect(byType("delivery.dispute")[0]!.category).toBe(2);
      expect(byType("delivery.dispute")[0]!.typeName).toBe("اعتراض");

      /* تقديم السائق وتعديل الملف والإشارات والوثيقة والطريق. */
      expect(byType("delivery.driver.application")).toHaveLength(1);
      expect(byType("delivery.driver.application")[0]!.subject).toContain("سائق بانتظار القرار");
      expect(byType("delivery.driver.application")[0]!.href).toBe(
        `/admin/delivery/requests/${byType("delivery.driver.application")[0]!.targetId}`,
      );
      expect(byType("delivery.driver.change")).toHaveLength(1);
      expect(byType("delivery.driver.change")[0]!.category).toBe(2);
      expect(byType("delivery.flag")).toHaveLength(1);
      expect(byType("delivery.flag")[0]!.category).toBe(3);
      expect(byType("delivery.flag")[0]!.line).toContain("3 إشارات");
      expect(byType("delivery.document")).toHaveLength(1);
      expect(byType("delivery.document")[0]!.category).toBe(4);
      expect(byType("delivery.document")[0]!.deadlineAt).toBe(now + 5 * DAY);
      expect(byType("delivery.document")[0]!.line).toContain("license");
      expect(byType("delivery.route_request")).toHaveLength(1);
      expect(byType("delivery.route_request")[0]!.category).toBe(4);
      expect(byType("delivery.route_request")[0]!.subject).toBe("عمان ← إربد");

      /* الترتيب: الفئة أولاً، وضمن الفئة الأقدم أولاً — مشكلة الحجز (قبل
       * 3 أيام) قبل بلاغ الحجز وبلاغ الاحتيال (قبل ساعتين). */
      const categories = rows.map(row => row.category);
      const sortedCategories = [...categories].sort((a, b) => a - b);
      expect(categories).toEqual(sortedCategories);
      const categoryOne = rows.filter(row => row.category === 1);
      expect(categoryOne).toHaveLength(3);
      expect(categoryOne[0]!.type).toBe("delivery.case");
      for (let position = 1; position < categoryOne.length; position += 1) {
        expect(categoryOne[0]!.createdAt!).toBeLessThanOrEqual(categoryOne[position]!.createdAt!);
      }

      /* الإجمالي: 12 نوعاً حاضراً بلا صف زائد. */
      expect(rows).toHaveLength(12);
    },
  );

  it("القائمة فارغة بصدق على بيئة نظيفة", async () => {
    const body = await fetchAwaiting();
    expect(body.rows).toEqual([]);
    expect(body.failed).toEqual([]);
  });

  it("فشل مصدر واحد لا يُسقط القائمة: الباقي يعود مع علامة المصدر الفاشل", async () => {
    /* بيئة بسيطة: تقديم سائق بانتظار (مصدر توصيل) ثم تعطيل جدول البلاغات
     * (مصدر سوق) بإخفائه — القراءة الموحدة تعيد الباقي وتعلن الفشل. */
    const now = Date.now();
    const db = await rawDb(worker);
    const driver = await createApprovedDriver(refs, "await-pfdriver@example.test", "await-pfdriver");
    await db
      .prepare(
        "INSERT INTO driver_profile_change (id, driver_profile_id, fields_json, status, created_at) " +
          "VALUES ('chg-pf-1', ?, '{\"phone\":\"962790000081\"}', 'pending', ?)",
      )
      .bind(driver.driverProfileId, now - HOUR)
      .run();
    await db.prepare("ALTER TABLE market_report RENAME TO market_report_hidden_step4").run();
    try {
      const body = await fetchAwaiting();
      expect(body.failed).toContain("market_reports");
      const changeRows = body.rows.filter(row => row.type === "delivery.driver.change");
      expect(changeRows).toHaveLength(1);
      /* مصادر السوق الأخرى نجحت (لا بلاغات أصلاً) وفشل وحدها القراءة. */
      expect(body.rows.filter(row => row.section === "market")).toEqual([]);
    } finally {
      await db.prepare("ALTER TABLE market_report_hidden_step4 RENAME TO market_report").run();
    }
  });
});

/* ─── أ.5: القرار واحد — الإعلان وصوره في معاملة واحدة ────────────────── */

describe("أ.5 — دمج قرارات الصور في قرار الإعلان (معاملة واحدة)", () => {
  interface MarketFixture {
    listingId: string;
    photoIds: string[];
  }

  let seedCounter = 0;
  async function seedWaitingListingWithPhotos(): Promise<MarketFixture> {
    seedCounter += 1;
    const vendor = await signInAs(worker, {
      sub: `mg-vendor-${seedCounter}`,
      email: `mg-vendor-${seedCounter}@example.test`,
    });
    const vendorCookie = vendor.cookieHeader;
    const workspaceId = await createWorkspace(worker, vendorCookie, "مشروع دمج الصور");
    const profile = await apiPost(worker, vendorCookie, "/api/market/vendor/profile", {
      displayName: "مورد دمج الصور",
      contactPhone: "+962790555072",
      governorate: "عمان",
      supplierType: "manufacturer",
      deliveryOption: "pickup_only",
      termsAccepted: true,
      workspaceId,
    });
    expect(profile.status).toBe(201);
    const created = await apiPost(worker, vendorCookie, "/api/market/vendor/listings", {
      title: "إعلان دمج الصور",
      category: "packaging",
      governorate: "عمان",
      description: "وصف مادة كافٍ للطول المطلوب في اختبار الخطوة الرابعة.",
      contactType: "phone",
      contactValue: "+962790555072",
      pricing: { mode: "fixed", priceMicroJod: "1500000", basis: { units: "1", unit: "حبة" } },
      quantity: { unit: "حبة", minQuantityMilli: "1000", stepMilli: "500", unpacked: true },
    });
    expect(created.status).toBe(201);
    const listingId = ((await created.json()) as { listing: { id: string } }).listing.id;
    const photoIds: string[] = [];
    for (let index = 0; index < 2; index += 1) {
      const mediaId = await uploadMedia(vendorCookie, "market_listing_media");
      const attach = await apiPost(worker, vendorCookie, `/api/market/vendor/listings/${listingId}/media`, {
        mediaId,
      });
      expect(attach.status).toBe(200);
      photoIds.push(mediaId);
    }
    const submit = await apiPost(worker, vendorCookie, `/api/market/vendor/listings/${listingId}/submit`, {});
    expect(submit.status).toBe(200);
    return { listingId, photoIds };
  }

  it(
    "رفض صورة مع «اقبل الإعلان» يُرفض 400؛ وطلب التعديل بعلامات الصور قرار واحد: الإعلان وصوره في معاملة واحدة",
    { timeout: 45_000 },
    async () => {
      const { listingId, photoIds } = await seedWaitingListingWithPhotos();
      /* رفض صورة مع القبول: رفض صادق — الزر يتحول في الواجهة إلى طلب تعديل. */
      const refused = await apiPost(worker, adminCookie, `/api/market/review/listing/${listingId}`, {
        action: "approve",
        verificationCall: { done: true, note: "اتصال" },
        media: [
          { id: photoIds[0], action: "approve" },
          { id: photoIds[1], action: "reject" },
        ],
      });
      expect(refused.status).toBe(400);
      expect(await errorCodeOf(refused)).toBe("media_rejects_require_changes_requested");

      /* طلب التعديل مع رفض صورة: القرار واحد في معاملة واحدة. */
      const decided = await apiPost(worker, adminCookie, `/api/market/review/listing/${listingId}`, {
        action: "changes_requested",
        reason: "صور لا تُقبل — الصور: 2",
        media: [
          { id: photoIds[0], action: "approve" },
          { id: photoIds[1], action: "reject" },
        ],
      });
      expect(decided.status).toBe(200);
      const db = await rawDb(worker);
      const listingRow = await db
        .prepare("SELECT status FROM supplier_listing WHERE id = ?")
        .bind(listingId)
        .first<{ status: string }>();
      expect(listingRow!.status).toBe("changes_requested");
      const mediaRows = await db
        .prepare("SELECT id, status FROM media_object WHERE id IN (?, ?)")
        .bind(photoIds[0], photoIds[1])
        .all<{ id: string; status: string }>();
      const statuses = new Map(mediaRows.results.map(row => [row.id, row.status]));
      expect(statuses.get(photoIds[0])).toBe("approved");
      expect(statuses.get(photoIds[1])).toBe("rejected");
      /* سطر السجل للصورة المرفوضة سببه سبب القرار. */
      const auditRow = await db
        .prepare(
          "SELECT meta_json FROM network_audit_event WHERE action = 'review_media_reject' AND object_id = ?",
        )
        .bind(photoIds[1])
        .first<{ meta_json: string }>();
      expect(auditRow).not.toBeNull();
      expect(JSON.parse(auditRow!.meta_json).reason).toBe("صور لا تُقبل — الصور: 2");

      /* القبول بعلامات مقبولة كلها: المحتوى والصور معاً ثم بوابة النشر. */
      const second = await seedWaitingListingWithPhotos();
      const approved = await apiPost(worker, adminCookie, `/api/market/review/listing/${second.listingId}`, {
        action: "approve",
        verificationCall: { done: true, note: "اتصال تحقق موثق" },
        media: second.photoIds.map(id => ({ id, action: "approve" })),
      });
      expect(approved.status).toBe(200);
      const publishedRow = await db
        .prepare("SELECT status, published_at FROM supplier_listing WHERE id = ?")
        .bind(second.listingId)
        .first<{ status: string; published_at: number | null }>();
      /* القرار واحد أتم البوابة: المحتوى مقبول والصور كلها مقبولة → منشور. */
      expect(publishedRow!.status).toBe("approved_for_publish");
      expect(publishedRow!.published_at).not.toBeNull();
    },
  );

  it("رفض الإعلان يرفض صوره المعلقة معه في المعاملة نفسها", { timeout: 45_000 }, async () => {
    const { listingId, photoIds } = await seedWaitingListingWithPhotos();
    const rejected = await apiPost(worker, adminCookie, `/api/market/review/listing/${listingId}`, {
      action: "reject",
      reason: "خارج نطاق السوق تماماً",
    });
    expect(rejected.status).toBe(200);
    const db = await rawDb(worker);
    for (const mediaId of photoIds) {
      const row = await db
        .prepare("SELECT status FROM media_object WHERE id = ?")
        .bind(mediaId)
        .first<{ status: string }>();
      expect(row!.status).toBe("rejected");
    }
  });
});

/* ─── أ.5/أ.12.9: رفض القرار على عنصر لم يعد ينتظر (409) ─────────────── */

describe("أ.5 — القرار على عنصر لم يعد ينتظر: 409 صادقة في مسارين", () => {
  it("الإعلان المقرور سابقاً يُرفض 409 listing_not_awaiting ولا يُمس قراره القديم", async () => {
    const vendor = await signInAs(worker, { sub: "st-vendor", email: "st-vendor@example.test" });
    const vendorCookie = vendor.cookieHeader;
    const workspaceId = await createWorkspace(worker, vendorCookie, "مشروع العنصر المستقر");
    const profile = await apiPost(worker, vendorCookie, "/api/market/vendor/profile", {
      displayName: "مورد العنصر المستقر",
      contactPhone: "+962790555073",
      governorate: "عمان",
      supplierType: "manufacturer",
      deliveryOption: "pickup_only",
      termsAccepted: true,
      workspaceId,
    });
    expect(profile.status).toBe(201);
    const created = await apiPost(worker, vendorCookie, "/api/market/vendor/listings", {
      title: "إعلان العنصر المستقر",
      category: "packaging",
      governorate: "عمان",
      description: "وصف مادة كافٍ للطول المطلوب في اختبار الخطوة الرابعة.",
      contactType: "phone",
      contactValue: "+962790555073",
      pricing: { mode: "fixed", priceMicroJod: "1500000", basis: { units: "1", unit: "حبة" } },
      quantity: { unit: "حبة", minQuantityMilli: "1000", stepMilli: "500", unpacked: true },
    });
    const listingId = ((await created.json()) as { listing: { id: string } }).listing.id;
    await apiPost(worker, vendorCookie, `/api/market/vendor/listings/${listingId}/submit`, {});
    const first = await apiPost(worker, adminCookie, `/api/market/review/listing/${listingId}`, {
      action: "reject",
      reason: "لا يطابق نطاق السوق المطلوب",
    });
    expect(first.status).toBe(200);
    /* القرار الثاني على العنصر نفسه بعد أن حُسم: 409 صادقة. */
    const second = await apiPost(worker, adminCookie, `/api/market/review/listing/${listingId}`, {
      action: "reject",
      reason: "محاولة قرار ثانٍ",
    });
    expect(second.status).toBe(409);
    expect(await errorCodeOf(second)).toBe("listing_not_awaiting");
    const secondApprove = await apiPost(worker, adminCookie, `/api/market/review/listing/${listingId}`, {
      action: "approve",
      verificationCall: { done: true, note: "محاولة متأخرة" },
    });
    expect(secondApprove.status).toBe(409);
    expect(await errorCodeOf(secondApprove)).toBe("listing_not_awaiting");
    /* القرار القديم لم يُمس: الإعلان ما زال مرفوضاً بسببه الأول. */
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT status, review_reason FROM supplier_listing WHERE id = ?")
      .bind(listingId)
      .first<{ status: string; review_reason: string | null }>();
    expect(row!.status).toBe("rejected");
    expect(row!.review_reason).toBe("لا يطابق نطاق السوق المطلوب");
  });

  it("الصورة المقرورة سابقاً تُرفض 409 media_not_pending (المسار المستقل كما في الدمج)", async () => {
    const vendor = await signInAs(worker, { sub: "st-mvendor", email: "st-mvendor@example.test" });
    const mediaId = await uploadMedia(vendor.cookieHeader, "market_listing_media");
    const first = await apiPost(worker, adminCookie, `/api/market/review/media/${mediaId}`, {
      action: "approve",
    });
    expect(first.status).toBe(200);
    const second = await apiPost(worker, adminCookie, `/api/market/review/media/${mediaId}`, {
      action: "reject",
      reason: "محاولة قرار ثانٍ على صورة",
    });
    expect(second.status).toBe(409);
    expect(await errorCodeOf(second)).toBe("media_not_pending");
  });
});

/* ─── إعادة استخدام خدمات القوائم القائمة نفسها (بلا جدول جديد) ───────── */

describe("أ.4 — القراءة من المراجع القائمة لا جداول جديدة", () => {
  it("delivery_v2 مغلقاً والمدير خارج قائمة التجربة: «بانتظارك» يعمل", async () => {
    /* أ.9: الإدارة لا تمر على مفاتيح ميزات المستخدمين — القراءة الموحدة
     * تعمل مع المفتاح مغلقاً (startWorker يبدأ مغلقاً افتراضياً). */
    const response = await apiGet(worker, adminCookie, "/api/admin/awaiting");
    expect(response.status).toBe(200);
    const state = await apiGet(worker, adminCookie, "/api/delivery-v2/state");
    expect(((await state.json()) as { enabled: boolean }).enabled).toBe(false);
  });
});
