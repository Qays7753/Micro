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
import { pngBytes } from "./mediaBytes.ts";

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
    body: pngBytes([1, 2, 3, 4]),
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
      /* — السوق الجديد (الموجة 8 الخطوة 2): مورد بإعلان
       * قيد المراجعة وصورته داخله — بذر مباشر على mk_*
       * (نفس نمط مواجهات الموجة 7 — الأنظمة لميديا حقيقية). */
      const vendor = await signInAs(worker, { sub: "await-vendor", email: "await-vendor@example.test" });
      await db
        .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
        .run();
      const vendorIdentityRow = await db
        .prepare("SELECT id FROM network_identity WHERE email = ?")
        .bind("await-vendor@example.test")
        .first<{ id: string }>();
      await db
        .prepare(
          "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
            "VALUES ('vnd_await', ?, 'مورد بانتظار القرار', 'shop', 't1', 'none', 'new', 1, 1)",
        )
        .bind(vendorIdentityRow!.id)
        .run();
      const waitingListingId = "lst_await_wait";
      const waitingPhoto = await uploadMedia(vendor.cookieHeader, "market_listing_media");
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, updated_at, created_at) " +
            "VALUES ('lst_await_wait', 'vnd_await', 'كراتين شحن', 'كراتين شحن', 1, 'pending', 'fixed', '1.500', 'حبة', ?, ?)",
        )
        .bind(now - HOUR, now - 2 * HOUR)
        .run();
      await db
        .prepare("INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, ?, 0, 'cover')")
        .bind(waitingListingId, waitingPhoto)
        .run();
      /* — السوق الجديد (الموجة 8 الخطوة 2): مورد بمنشور
       * وصوره الملحقة به — بذر مباشر على mk_*. */
      const publishedVendor = await signInAs(worker, {
        sub: "await-pvendor",
        email: "await-pvendor@example.test",
      });
      const publishedIdentityRow = await db
        .prepare("SELECT id FROM network_identity WHERE email = ?")
        .bind("await-pvendor@example.test")
        .first<{ id: string }>();
      await db
        .prepare(
          "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
            "VALUES ('vnd_await_pub', ?, 'مورد منشور', 'shop', 't1', 'none', 'new', 1, 1)",
        )
        .bind(publishedIdentityRow!.id)
        .run();
      const publishedListingId = "lst_await_pub";
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at) " +
            "VALUES ('lst_await_pub', 'vnd_await_pub', 'أكواب كرتون', 'أكواب كرتون', 1, 'published', 'fixed', '1.200', 'حبة', ?, ?, ?, ?)",
        )
        .bind(now - 3 * DAY, now - 3 * DAY, now - 3 * DAY, now - 4 * DAY)
        .run();
      const newPhotoOne = await uploadMedia(publishedVendor.cookieHeader, "market_listing_media");
      const newPhotoTwo = await uploadMedia(publishedVendor.cookieHeader, "market_listing_media");
      for (const [sort, mediaId] of [0, 1].map(
        (i, index) => [index + 1, [newPhotoOne, newPhotoTwo][i]] as const,
      )) {
        await db
          .prepare(
            "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, ?, ?, 'gallery')",
          )
          .bind(publishedListingId, mediaId, sort)
          .run();
      }
      /* — بلاغات على الإعلان المنشور: بلاغان حقيقيان (فئة 3) — بذر
       * مباشر على mk_report (الموجة 8 الخطوة 2)؛ وبلاغ فيه «احتيال» على
       * إعلان آخر (فئة 1) — الاحتيال مفتاح قائم في العالم
       * الجديد فيُبذر مباشراً ليثبت المسار — */
      for (const reporterEmail of ["await-r1@example.test", "await-r2@example.test"]) {
        await signInAs(worker, { sub: reporterEmail.split("@")[0]!, email: reporterEmail });
        const reporterRow = await db
          .prepare("SELECT id FROM network_identity WHERE email = ?")
          .bind(reporterEmail)
          .first<{ id: string }>();
        await db
          .prepare(
            "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, details, status, created_at) " +
              "VALUES (?, ?, 'misleading', 'السعر غير مطابق', 'open', ?)",
          )
          .bind(reporterRow!.id, publishedListingId, now - 2 * HOUR)
          .run();
      }
      await db
        .prepare(
          "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, details, status, created_at) " +
            "VALUES (?, ?, 'fraud', 'احتيال مباشر', 'open', ?)",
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
      expect(rows.filter(row => row.type === "market.listing.photos")).toHaveLength(0);

      /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ6): مصدر «صور جديدة لإعلان
       * منشور» زال — الصور الجديدة تُراجع مع الإعلان (نسخة معدلة تدخل صف
       * المراجعة)، والإعلان المنشور بصوره لا يخرج من القائمة أبداً لأن
       * readMarketMedia كانت تعيد كل منشور فيه صور. */
      expect(byType("market.listing.photos")).toHaveLength(0);
      expect(
        rows.some(row => row.targetId === publishedListingId && row.type !== "market.listing.report"),
      ).toBe(false);
      /* والإعلان قيد المراجعة يبقى صفاً واحداً بعدد صوره (أ.5). */
      expect(
        rows.filter(row => row.targetId === waitingListingId && row.type === "market.listing.review"),
      ).toHaveLength(1);
      expect(waitingListingRow!.count).toBeGreaterThan(0);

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

      /* الإجمالي: 11 صفاً حاضراً بلا صف زائد — كان 12 قبل إزالة مصدر «صور
       * جديدة لإعلان منشور» (أمر تصحيحات الإدارة 31/12/2026 إ6). */
      expect(rows).toHaveLength(11);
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
    /* الموجة 8 الخطوة 2: مصدر البلاغات قرأ من mk_report. */
    await db.prepare("ALTER TABLE mk_report RENAME TO mk_report_hidden_step4").run();
    try {
      const body = await fetchAwaiting();
      expect(body.failed).toContain("market_reports");
      const changeRows = body.rows.filter(row => row.type === "delivery.driver.change");
      expect(changeRows).toHaveLength(1);
      /* مصادر السوق الأخرى نجحت (لا بلاغات أصلاً) وفشل وحدها القراءة. */
      expect(body.rows.filter(row => row.section === "market")).toEqual([]);
    } finally {
      await db.prepare("ALTER TABLE mk_report_hidden_step4 RENAME TO mk_report").run();
    }
  });
});
