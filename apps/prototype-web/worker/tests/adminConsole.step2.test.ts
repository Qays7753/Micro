/**
 * لوحة الإدارة — الخطوة 2 (الخادم): اختبارات المواصفة admin-console-spec-v1.1.md
 * (أ.1، أ.2، أ.7، أ.9، أ.12، أ.14 — قرار D-008/D-009).
 *
 *  - أ.1: نقطة فحص المدير الواحدة — كل مسار إداري يرفض غير المدير بالرمز
 *    نفسه (403 admin_only) والزائر بـ401.
 *  - أ.9: الإدارة لا تمر على مفاتيح ميزات المستخدمين — مع delivery_v2
 *    مغلقاً والمدير خارج قائمة التجربة تعمل مسارات الإدارة (قراءة وكتابة).
 *  - أ.2.1: حارس العمل التجاري الموحد — سبعة أفعال، كل منها 403
 *    admin_account_no_business وسطر سجل denied، والمستخدم العادي كما كان.
 *  - أ.2.2: منح الإدارة يرفض الحساب الذي له أي دور تجاري.
 *  - أ.7/أ.12.7: السبب المتحقق منه يكتب في السجل (meta.reason) لقرارات
 *    التوصيل السبعة والمواضع الثلاثة الجديدة (أ.14).
 *  - أ.12.10: الإعدادات بالقيمة قبل/بعد وبالسبب إن أُرسل.
 *  - أ.12.7: نقطة قراءة السجل GET /api/admin/audit (فلاتر وترقيم وصلاحية).
 *  - أ.14.1: قبول التقديم يعتمد مركبات pending في المعاملة نفسها.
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
import { enableDeliveryV2 } from "./delivery.v2.helpers.ts";
import { pngBytes } from "./mediaBytes.ts";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

let worker: WorkerInstance;
let adminCookie: string;
let adminEmail = "step2-admin@example.test";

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

interface AuditRow {
  actor: string | null;
  objectType: string;
  objectId: string | null;
  result: string;
  meta: Record<string, unknown> | null;
}

async function auditEvents(action: string): Promise<AuditRow[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare(
      "SELECT actor_identity_id, object_type, object_id, result, meta_json FROM network_audit_event WHERE action = ? ORDER BY id DESC",
    )
    .bind(action)
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    actor: row.actor_identity_id === null ? null : String(row.actor_identity_id),
    objectType: String(row.object_type),
    objectId: row.object_id === null ? null : String(row.object_id),
    result: String(row.result),
    meta:
      row.meta_json === null || row.meta_json === undefined
        ? null
        : (JSON.parse(String(row.meta_json)) as Record<string, unknown>),
  }));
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

/** تقديم سائق كامل (خطوات 1-7 ثم الإرسال) بلا قبول إداري — يبقى submitted. */
async function submitDriverApplication(
  email: string,
  sub: string,
): Promise<{ cookie: string; driverProfileId: string }> {
  await enableDeliveryV2(worker);
  const session = await signInAs(worker, { sub, email });
  const cookie = session.cookieHeader;
  const photo = await uploadMedia(cookie, "driver_photo");
  const identityMedia = await uploadMedia(cookie, "driver_evidence");
  const licenseMedia = await uploadMedia(cookie, "driver_evidence");
  const ownershipMedia = await uploadMedia(cookie, "driver_evidence");
  const steps: Record<number, Record<string, unknown>> = {
    1: {
      displayName: "سائق التوصيل",
      phone: "962790000010",
      nationalIdNo: Math.floor(Math.random() * 1e10)
        .toString()
        .padStart(10, "0"),
      photoMediaId: photo,
    },
    2: {
      vehicleType: "sedan",
      plateNo: `${Math.floor(Math.random() * 900) + 100}-${Math.floor(Math.random() * 900000) + 100000}`,
    },
    3: { evidence: { identity: identityMedia, license: licenseMedia, vehicle_ownership: ownershipMedia } },
    4: { homeGovernorate: "عمان", homeArea: "ماركا", servingGovernorates: ["عمان", "الزرقاء"] },
    5: {
      prices: [
        { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3000" },
        { fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" },
      ],
    },
    6: {
      routes: [{ fromGovernorate: "عمان", toGovernorates: ["الزرقاء"], days: ["sat"], pickupTime: "09:00" }],
    },
    7: { fullDayEnabled: true, fullDayPriceMinor: "25000" },
  };
  for (const step of [1, 2, 3, 4, 5, 6, 7]) {
    const response = await apiPost(worker, cookie, "/api/delivery-v2/driver/step", {
      step,
      data: steps[step],
    });
    if (response.status !== 201) {
      throw new Error(`driver step ${step} failed: ${response.status}`);
    }
  }
  const submit = await apiPost(worker, cookie, "/api/delivery-v2/driver/submit", {
    consentMicro: true,
    consentPersonal: true,
  });
  if (submit.status !== 201) throw new Error(`driver submit failed: ${submit.status}`);
  const driverProfileId = await identityIdOf(email).then(async identityId => {
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT id FROM driver_profile WHERE identity_id = ?")
      .bind(identityId)
      .first<{ id: string }>();
    return String(row!.id);
  });
  return { cookie, driverProfileId };
}

/** بذر مورد موقوف مباشرة (مراجعة الملفات ملغاة — الإيقاف/الرفع الإداريان فقط). */
/* الموجة 8 (أمر wave-8.md الخطوة 3): بذرة المورد الموقوف القديم
 * (supplier_profile بمسار المراجعة القديم) حُذفت مع السوق القديم —
 * الإيقاف الناجي على إعلان السوق الجديد يُبذر مباشرةً في حالة الاختبار. */

async function errorCodeOf(response: Response): Promise<string> {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code ?? "";
}

async function apiPut(cookie: string, pathAndQuery: string, body: unknown): Promise<Response> {
  return worker.fetch(pathAndQuery, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
    },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  worker = await startWorker();
  adminCookie = await makeAdmin(adminEmail);
});

afterEach(async () => {
  await worker.close();
});

/* ─── أ.1: نقطة فحص المدير الواحدة ───────────────────────────────────── */

describe("أ.1 — نقطة فحص المدير الواحدة: كل مسار إداري خلفها", () => {
  it("غير المدير 403 admin_only والزائر 401 على عينة من كل وحدة إدارية", async () => {
    const user = await signInAs(worker, { sub: "step2-user", email: "step2-user@example.test" });
    const getRoutes = [
      "/api/admin/panel/queues",
      "/api/admin/panel/decisions",
      "/api/admin/settings/delivery_v2",
      /* الموجة 8 (أمر wave-8.md الخطوة 3): قراءات إدارة السوق الجديد بديلاً
       * عن مسارا المراجعة القديمة المحذوفين. */
      "/api/admin/market-v2/queue",
      "/api/admin/market-v2/listings",
      "/api/admin/audit",
      "/api/admin/delivery-v2/queue",
      "/api/admin/delivery-v2/cases",
      "/api/admin/delivery-v2/flags",
      "/api/admin/delivery-v2/documents",
      "/api/admin/delivery-v2/route-requests",
      "/api/admin/delivery-v2/drivers",
    ];
    for (const route of getRoutes) {
      const refused = await apiGet(worker, user.cookieHeader, route);
      expect(refused.status, route).toBe(403);
      expect(await errorCodeOf(refused), route).toBe("forbidden");
      const guest = await apiGet(worker, null, route);
      expect(guest.status, route).toBe(401);
    }
    const postRoutes: Array<[string, string, unknown]> = [
      /* الموجة 8 (أمر wave-8.md الخطوة 3): نقطة قرار إدارة السوق الجديد
       * بديلاً عن POST /api/admin/reminders/due القديم الذي حُذف مع
       * تذكيرات السوق القديم (api/reminders.ts). */
      [
        "/api/admin/market-v2/listings/lst_none/decision",
        "POST",
        { decision: "reject", reason: "سبب إداري معتبر للفحص" },
      ],
      ["/api/admin/driver-invitations", "POST", {}],
      ["/api/admin/delivery-v2/projects/p-1/suspend", "POST", { reason: "سبب معتبر للفحص" }],
      ["/api/admin/delivery-v2/cases/cs-1/close", "POST", { note: "ملاحظة إغلاق للفحص" }],
      ["/api/admin/delivery-v2/flags/ignore", "POST", { side: "driver", driverProfileId: "dp-1" }],
      ["/api/admin/delivery-v2/scheduled/run", "POST", {}],
    ];
    for (const [route, method, body] of postRoutes) {
      const refused = await apiPost(worker, user.cookieHeader, route, body);
      expect(refused.status, route).toBe(403);
      expect(await errorCodeOf(refused), route).toBe("forbidden");
    }
    /* المدير نفسه يمر على المسارات نفسها (قراءات فقط هنا) — النقطة لا تعطّل الإدارة. */
    for (const route of getRoutes) {
      const allowed = await apiGet(worker, adminCookie, route);
      expect(allowed.status, route).toBe(200);
    }
  });

  it("إيقاف هوية: نفس رمز الرفض للنقطة الواحدة (403 admin_only) والمدير يعمل", async () => {
    const user = await signInAs(worker, { sub: "step2-target", email: "step2-target@example.test" });
    const targetId = await identityIdOf("step2-target@example.test");
    const byUser = await apiPost(
      worker,
      user.cookieHeader,
      `/api/admin/panel/identities/${targetId}/suspend`,
      { reason: "محاولة غير مصرح بها" },
    );
    expect(byUser.status).toBe(403);
    expect(await errorCodeOf(byUser)).toBe("forbidden");
    const byAdmin = await apiPost(worker, adminCookie, `/api/admin/panel/identities/${targetId}/suspend`, {
      reason: "سبب موثق للاختبار",
    });
    expect(byAdmin.status).toBe(201);
  });
});

/* ─── أ.9: الإدارة لا تمر على مفاتيح ميزات المستخدمين ───────────────── */

describe("أ.9 — مع delivery_v2 مغلقاً والمدير خارج القائمة: مسارات الإدارة تعمل", () => {
  it("القراءة 200 والكتابة تنجح للمدير؛ غير المدير 403 والزائر 401؛ ومسار الطرف ما زال 503", async () => {
    /* أنشئ سائقاً معتمداً والمفتاح مفتوح، ثم أغلق المفتاح — المدير ليس في
     * قائمة التجربة (لم يضبط delivery_v2_testers إطلاقاً). */
    const { createApprovedDriver } = await import("./delivery.v2.helpers.ts");
    const refs = { worker, adminCookie };
    const driver = await createApprovedDriver(refs, "step2-driver@example.test", "step2-driver");
    const db = await rawDb(worker);
    await db.prepare("UPDATE network_settings SET value_json = 'false' WHERE key = 'delivery_v2'").run();
    /* القراءة الإدارية تعمل والمفتاح مغلق. */
    const queue = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/queue");
    expect(queue.status).toBe(200);
    /* كتابة إدارية (تنبيه سائق) تنجح والمفتاح مغلق. */
    const warn = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${driver.driverProfileId}/warn`,
      { text: "تنبيه إداري والمفتاح مغلق" },
    );
    expect(warn.status).toBe(200);
    /* غير المدير على المسار الإداري نفسه: 403؛ والزائر: 401. */
    const user = await signInAs(worker, { sub: "step2-outsider", email: "step2-outsider@example.test" });
    const refused = await apiGet(worker, user.cookieHeader, "/api/admin/delivery-v2/queue");
    expect(refused.status).toBe(403);
    const guest = await apiGet(worker, null, "/api/admin/delivery-v2/queue");
    expect(guest.status).toBe(401);
    /* مسارات الأطراف ما زالت فاشلة مغلقة خلف المفتاح (لم يضعف التصليح المفتاح). */
    const driverRoute = await apiGet(worker, driver.cookie, "/api/delivery-v2/driver");
    expect(driverRoute.status).toBe(503);
    expect(await errorCodeOf(driverRoute)).toBe("delivery_v2_disabled");
  });
});

/* ─── أ.2.1: منع العمل التجاري لحساب الإدارة ─────────────────────────── */

describe("أ.2.1 — حارس العمل التجاري الموحد: سبعة أفعال", () => {
  it("إنشاء مشروع: المدير 403 admin_account_no_business وسجل denied؛ والمستخدم 201", async () => {
    const refused = await apiPost(worker, adminCookie, "/api/workspaces", { displayName: "مشروع الإدارة" });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    const denials = await auditEvents("admin_business_action_denied");
    expect(denials).toHaveLength(1);
    expect(denials[0].result).toBe("denied");
    expect(denials[0].objectType).toBe("workspace");
    expect(denials[0].meta?.action).toBe("create_project");
    expect(denials[0].meta?.route).toBe("/api/workspaces");
    const user = await signInAs(worker, { sub: "step2-owner", email: "step2-owner@example.test" });
    const created = await apiPost(worker, user.cookieHeader, "/api/workspaces", {
      displayName: "مشروع المستخدم",
    });
    expect(created.status).toBe(201);
  });

  it("إنشاء مشروع v2 (المشروع الموحد): المدير مرفوض بالحارس نفسه؛ والمستخدم 201", async () => {
    await enableDeliveryV2(worker);
    const refused = await apiPost(worker, adminCookie, "/api/delivery-v2/projects", {
      name: "مشروع الإدارة v2",
    });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    const denials = await auditEvents("admin_business_action_denied");
    expect(denials[0].meta?.route).toBe("/api/delivery-v2/projects");
    const user = await signInAs(worker, { sub: "step2-v2owner", email: "step2-v2owner@example.test" });
    const created = await apiPost(worker, user.cookieHeader, "/api/delivery-v2/projects", {
      name: "مشروع المستخدم v2",
    });
    expect(created.status).toBe(201);
  });

  it("الحجز (booking/send): المدير مرفوض بالحارس قبل أي منطق؛ والمستخدم كما كان (400 بلا مشروع)", async () => {
    await enableDeliveryV2(worker);
    const refused = await apiPost(worker, adminCookie, "/api/delivery-v2/booking/send", {
      driverProfileId: "dp-any",
      draftId: "dft-step2-guard-1",
      draft: {},
    });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    expect((await auditEvents("admin_business_action_denied"))[0].meta?.action).toBe("delivery_booking");
    const user = await signInAs(worker, { sub: "step2-booker", email: "step2-booker@example.test" });
    const unchanged = await apiPost(worker, user.cookieHeader, "/api/delivery-v2/booking/send", {
      driverProfileId: "dp-any",
      draftId: "dft-step2-guard-2",
      draft: {},
    });
    expect(unchanged.status).toBe(400);
    expect(await errorCodeOf(unchanged)).not.toBe("admin_account_no_business");
  });

  it("تقديم سائق: المدير مرفوض بالحارس؛ والمستخدم يكمل تقديمه 201", async () => {
    await enableDeliveryV2(worker);
    const refused = await apiPost(worker, adminCookie, "/api/delivery-v2/driver/submit", {
      consentMicro: true,
      consentPersonal: true,
    });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    expect((await auditEvents("admin_business_action_denied"))[0].meta?.action).toBe("driver_application");
    const submitted = await submitDriverApplication("step2-candidate@example.test", "step2-candidate");
    expect(submitted.driverProfileId).toBeTruthy();
  });

  it("الإعلان (ملف مورد + إرسال إعلان): المدير مرفوض بالحارس؛ والمستخدم كما كان", async () => {
    /* الموجة 8 (أمر wave-8.md الخطوة 3): كتابات السوق الحية — ملف مورد v2
     * وإرسال v2؛ المسارات القديمة حُذفت مع السوق القديم. */
    const vendorRefused = await apiPost(worker, adminCookie, "/api/market/v2/vendor/profile", {
      displayName: "الأدمن المورد",
      vendorType: "shop",
      termsAccepted: true,
    });
    expect(vendorRefused.status).toBe(403);
    expect(await errorCodeOf(vendorRefused)).toBe("admin_account_no_business");
    expect((await auditEvents("admin_business_action_denied"))[0].meta?.action).toBe("vendor_profile");
    /* إرسال الإعلان. */
    const submitRefused = await apiPost(worker, adminCookie, "/api/market/v2/vendor/listings/l-1/submit", {});
    expect(submitRefused.status).toBe(403);
    expect(await errorCodeOf(submitRefused)).toBe("admin_account_no_business");
    expect((await auditEvents("admin_business_action_denied"))[0].meta?.action).toBe("listing");
    /* المستخدم العادي بلا ملف مورد: الجواب الصادق للعالم الجديد 409
     * vendor_profile_required قبل البحث عن الإعلان المجهول. */
    const user = await signInAs(worker, { sub: "step2-vendor", email: "step2-vendor@example.test" });
    const unchanged = await apiPost(
      worker,
      user.cookieHeader,
      "/api/market/v2/vendor/listings/l-1/submit",
      {},
    );
    expect(unchanged.status).toBe(409);
    expect(await errorCodeOf(unchanged)).toBe("vendor_profile_required");
  });

  it("البلاغ (السوق): الحارس صار عليه بأمر الإصلاح الأمني MK-36 — المدير 403 قبل البحث، والمستخدم كما كان", async () => {
    /* الإصلاح الأمني قبل الدمج (أمر security-fix.md الخطوة 1 — MK-36): بلاغ
     * v2 (M-14) صار محروساً بحارس refuseAdminBusinessAction كسائر كتابات
     * السوق — ملاحظة الموجة 8 الخطوة 6 (أ.2.1 قائمة جزئياً: ست نقاط مستخدم
     * بلا حارس) أُغلقت بهذا الأمر؛ الحارس يسبق أي قراءة للجسم أو البحث عن
     * الإعلان فالمدير يرى 403 admin_account_no_business حتى على إعلان
     * مجهول، والمستخدم العادي كما كان تماماً (404 للمجهول و400 للسبب
     * الرديء). */
    const refused = await apiPost(worker, adminCookie, "/api/market/v2/listing/l-1/report", {
      reason: "spam",
    });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    expect((await auditEvents("admin_business_action_denied"))[0].meta?.action).toBe("listing_report");
    const user = await signInAs(worker, { sub: "step2-reporter", email: "step2-reporter@example.test" });
    const unchanged = await apiPost(worker, user.cookieHeader, "/api/market/v2/listing/l-1/report", {
      reason: "spam",
    });
    expect(unchanged.status).toBe(404);
    const invalid = await apiPost(worker, user.cookieHeader, "/api/market/v2/listing/l-1/report", {
      reason: "ليس-سبباً-مقبولاً",
    });
    expect(invalid.status).toBe(400);
  });

  it("التقييم: المدير مرفوض بالحارس؛ والمستخدم كما كان (400 بلا نجوم)", async () => {
    await enableDeliveryV2(worker);
    const refused = await apiPost(worker, adminCookie, "/api/delivery-v2/bookings/bk-1/rating", {});
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");
    expect((await auditEvents("admin_business_action_denied"))[0].meta?.action).toBe("delivery_rating");
    const user = await signInAs(worker, { sub: "step2-rater", email: "step2-rater@example.test" });
    const unchanged = await apiPost(worker, user.cookieHeader, "/api/delivery-v2/bookings/bk-1/rating", {});
    expect(unchanged.status).toBe(400);
  });
});

/* ─── أ.2.2: منح الإدارة يرفض الحساب التجاري ─────────────────────────── */

describe("أ.2.2 — منح الإدارة يرفض حساباً له أي دور تجاري", () => {
  it("هوية لها ملف مورد (دور تجاري ليس عضوية مشروع فقط) تُرفض من البوابة؛ والنظيفة تُمنح", async () => {
    const bootstrapWorker = await startWorker({
      bindings: { BOOTSTRAP_OWNER_EMAIL: "step2-bootstrap@example.test" },
    });
    try {
      /* 1) حساب نظيف يُمنح الإدارة (شرط أول مدير كما هو). */
      const clean = await signInAs(bootstrapWorker, {
        sub: "step2-clean",
        email: "step2-bootstrap@example.test",
      });
      const cleanSession = (await (
        await apiGet(bootstrapWorker, clean.cookieHeader, "/api/auth/session")
      ).json()) as { isAdmin: boolean };
      expect(cleanSession.isAdmin).toBe(true);
      /* 2) نفس الهوية تكتسب دوراً تجارياً (ملف مورد — ليس عضوية مشروع)،
       * ثم تُبطأ عضوية الإدارة: البوابة القادمة ترفضها — التعميم على كل
       * دور تجاري (identityHoldsBusinessRole في authorization.ts). */
      const db = await rawDb(bootstrapWorker);
      const identityRow = await db
        .prepare("SELECT id FROM network_identity WHERE email = ?")
        .bind("step2-bootstrap@example.test")
        .first<{ id: string }>();
      /* الموجة 8 الخطوة 2: دور المورد التجاري من mk_vendor. */
      await db
        .prepare(
          "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) VALUES ('vnd_step2_bootstrap', ?, 'مورد البذر', 'shop', 't1', 'none', 'new', 1, 1)",
        )
        .bind(identityRow!.id)
        .run();
      await db.prepare("UPDATE network_membership SET status = 'inactive' WHERE role = 'admin'").run();
      const again = await signInAs(bootstrapWorker, {
        sub: "step2-clean",
        email: "step2-bootstrap@example.test",
      });
      const refusedSession = (await (
        await apiGet(bootstrapWorker, again.cookieHeader, "/api/auth/session")
      ).json()) as { isAdmin: boolean };
      expect(refusedSession.isAdmin).toBe(false);
      const refusal = await db
        .prepare(
          "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'signin_bootstrap_admin_refused'",
        )
        .first<{ n: number }>();
      expect(Number(refusal!.n)).toBe(1);
    } finally {
      await bootstrapWorker.close();
    }
  });
});

/* ─── أ.7/أ.12.7: السبب في السجل — قرارات التوصيل السبعة ─────────────── */

describe("أ.7 — قرارات التوصيل v2 السبعة تكتب السبب في network_audit_event", () => {
  let driver: { cookie: string; driverProfileId: string };

  beforeEach(async () => {
    const { createApprovedDriver } = await import("./delivery.v2.helpers.ts");
    driver = await createApprovedDriver({ worker, adminCookie }, "step2-drv@example.test", "step2-drv");
  });

  /** صاحب فريد لكل اختبار — مساحة مشروع العميل تتخزن مؤقتاً بالبريد في
   * helpers والقاعدة تُفرَّغ بين الاختبارات، فبريد مكرر يعيد مشروعاً ميتاً. */
  async function freshOwner(tag: string): Promise<string> {
    const owner = await signInAs(worker, { sub: `step2-own-${tag}`, email: `step2-own-${tag}@example.test` });
    return owner.cookieHeader;
  }

  it("رفض التقديم: السبب المتحقق منه في meta.reason", async () => {
    const candidate = await submitDriverApplication("step2-reject@example.test", "step2-reject");
    const reject = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/${candidate.driverProfileId}/reject`,
      { reason: "الوثائق غير واضحة الصورة" },
    );
    expect(reject.status).toBe(200);
    const rows = await auditEvents("delivery_v2_application_rejected");
    expect(rows[0].objectId).toBe(candidate.driverProfileId);
    expect(rows[0].meta?.reason).toBe("الوثائق غير واضحة الصورة");
  });

  it("رفض تعديل الملف: السبب المتحقق منه في meta.reason", async () => {
    const edit = await apiPost(worker, driver.cookie, "/api/delivery-v2/driver/edit", {
      fields: { displayName: "سائق التوصيل", phone: "962790000011" },
    });
    expect(edit.status).toBe(201);
    const db = await rawDb(worker);
    const change = await db
      .prepare("SELECT id FROM driver_profile_change WHERE driver_profile_id = ? AND status = 'pending'")
      .bind(driver.driverProfileId)
      .first<{ id: string }>();
    const reject = await apiPost(worker, adminCookie, `/api/admin/delivery-v2/changes/${change!.id}/reject`, {
      reason: "الاسم لا يطابق الهوية",
    });
    expect(reject.status).toBe(200);
    const rows = await auditEvents("delivery_v2_profile_edit_rejected");
    expect(rows[0].meta?.reason).toBe("الاسم لا يطابق الهوية");
  });

  it("إيقاف السائق ثم إعادته وتنبيهه: الأسباب في meta.reason", async () => {
    const suspend = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${driver.driverProfileId}/suspend`,
      { reason: "تأخر متكرر عن الجلب" },
    );
    expect(suspend.status).toBe(200);
    /* استجابة الأثر للشاشة كما كانت (لا سبب فيها). */
    const suspendBody = (await suspend.json()) as { impact: Record<string, unknown> };
    expect("reason" in suspendBody.impact).toBe(false);
    expect((await auditEvents("delivery_v2_driver_suspended"))[0].meta?.reason).toBe("تأخر متكرر عن الجلب");

    const reactivate = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${driver.driverProfileId}/reactivate`,
      { reason: "أكمل الالتزام المطلوب" },
    );
    expect(reactivate.status).toBe(200);
    expect((await auditEvents("delivery_v2_driver_reactivated"))[0].meta?.reason).toBe(
      "أكمل الالتزام المطلوب",
    );

    const warn = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${driver.driverProfileId}/warn`,
      { text: "تنبيه أخير قبل الإيقاف" },
    );
    expect(warn.status).toBe(200);
    expect((await auditEvents("delivery_v2_driver_warned"))[0].meta?.reason).toBe("تنبيه أخير قبل الإيقاف");
  });

  it("إغلاق الحجز الإداري: الملاحظة مع النتيجة وعلى من تُحتسب في meta.reason", async () => {
    const { setupExecutionPair } = await import("./delivery.v2.helpers.ts");
    const bookingId = await setupExecutionPair(
      worker,
      await freshOwner("close"),
      driver.cookie,
      driver.driverProfileId,
    );
    const close = await apiPost(worker, adminCookie, `/api/admin/delivery-v2/bookings/${bookingId}/close`, {
      result: "completed",
      countedOn: "project",
      note: "أكد الطرفان التسليم والسعر",
    });
    expect(close.status).toBe(200);
    const rows = await auditEvents("delivery_v2_admin_closed_booking");
    expect(rows[0].objectId).toBe(bookingId);
    expect(rows[0].meta?.reason).toBe("أكد الطرفان التسليم والسعر");
    expect(rows[0].meta?.result).toBe("completed");
    expect(rows[0].meta?.countedOn).toBe("project");
    /* استجابة الأثر كما كانت (لا ملاحظة فيها). */
    const closeBody = (await close.json()) as Record<string, unknown>;
    expect("note" in closeBody).toBe(false);
  });

  it("إغلاق بلاغ وقرار «لم يحضر»: الملاحظة في meta.reason", async () => {
    const { setupExecutionPair } = await import("./delivery.v2.helpers.ts");
    const ownerCookie = await freshOwner("report");
    const bookingId = await setupExecutionPair(worker, ownerCookie, driver.cookie, driver.driverProfileId);
    /* بلاغ مشترك من السائق → حالة report لدى الإدارة. */
    const now = Date.now();
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE delivery_booking SET pickup_at = ?, arrival_start = ?, arrival_end = ? WHERE id = ?")
      .bind(now - 2 * HOUR, now - HOUR, now, bookingId)
      .run();
    const report = await apiPost(worker, driver.cookie, `/api/delivery-v2/bookings/${bookingId}/report`, {
      reasonKey: "goods_not_as_described",
      note: "الغرض قطعتان لا ثلاث",
    });
    expect(report.status).toBe(200);
    const caseRow = await db
      .prepare(
        "SELECT id FROM delivery_admin_case WHERE booking_id = ? AND kind = 'report' AND resolved_at IS NULL",
      )
      .bind(bookingId)
      .first<{ id: string }>();
    const closeCase = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/cases/${caseRow!.id}/close`,
      {
        note: "اتصل الطرفان وحُلّت المسألة",
      },
    );
    expect(closeCase.status).toBe(200);
    expect((await auditEvents("delivery_v2_case_closed"))[0].meta?.reason).toBe(
      "اتصل الطرفان وحُلّت المسألة",
    );

    /* «لم يحضر» + اعتراض → قرار الإدارة — صاحب الحجز الثاني بنفسه. */
    const noshowOwnerCookie = await freshOwner("noshow");
    const booking2 = await setupExecutionPair(
      worker,
      noshowOwnerCookie,
      driver.cookie,
      driver.driverProfileId,
    );
    const db2 = await rawDb(worker);
    await db2
      .prepare("UPDATE delivery_booking SET pickup_at = ? WHERE id = ?")
      .bind(Date.now() - 2 * HOUR, booking2)
      .run();
    const noShow = await apiPost(worker, noshowOwnerCookie, `/api/delivery-v2/bookings/${booking2}/no-show`, {
      projectId: (await db2
        .prepare("SELECT project_id FROM delivery_booking WHERE id = ?")
        .bind(booking2)
        .first<{ project_id: string }>())!.project_id,
    });
    expect(noShow.status).toBe(200);
    const objection = await apiPost(
      worker,
      driver.cookie,
      `/api/delivery-v2/driver/bookings/${booking2}/object-no-show`,
      {},
    );
    expect(objection.status).toBe(200);
    const objectionCase = await db2
      .prepare(
        "SELECT id FROM delivery_admin_case WHERE booking_id = ? AND kind = 'no_show_objection' AND resolved_at IS NULL",
      )
      .bind(booking2)
      .first<{ id: string }>();
    const decision = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/cases/${objectionCase!.id}/no-show-decision`,
      { decision: "uphold", note: "لم يصل السائق ولم يرد" },
    );
    expect(decision.status).toBe(200);
    const rows = await auditEvents("delivery_v2_no_show_decision");
    expect(rows[0].meta?.reason).toBe("لم يصل السائق ولم يرد");
    expect(rows[0].meta?.decision).toBe("uphold");
  });
});

/* ─── أ.7/أ.14: المواضع الثلاثة الجديدة (سبب إلزامي + السجل) ──────────── */

describe("أ.14 — رفض صورة السوق ورفع الإيقاف وإعادة الحجز: سبب إلزامي في السجل", () => {
  /* الموجة 8 (أمر docs/market/orders/wave-8.md الخطوة 3): اعتماد وسائط
   * السوق القديم (مسار /api/market/review/media/:id) حُذف مع السوق القديم —
   * العالم الجديد بلا قيد اعتماد وسائط أصلاً (الموجة 4: الصورة تُرفع وتربط
   * بإعلانها)، فقاعدة «السبب الإلزامي عند الرفض» تعيش على أسطح الأسباب
   * الناجية: قرار إدارة السوق (needs_edit/reject بسبب 8.3) وإيقاف إعلان
   * السوق (أدناه) وإجراءات التوصيل/الهوية في هذا الملف نفسه. */

  it("إيقاف إعلان السوق بلا سبب 400؛ وبه يُكتب في السجل (وفكّه كما كان بلا سبب)", async () => {
    /* الموجة 8 (أمر wave-8.md الخطوة 3): قاعدة السبب على السطح الحي —
     * إيقاف إعلان v2 بسبب إلزامي وفكّه بلا سبب (الموجة 7 §17.3)؛ إيقاف
     * مورد السوق القديم (مسار review/profile) حُذف مع السوق القديم. */
    const db = await rawDb(worker);
    await db
      .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
      .run();
    /* سوق-74 (إصلاح CI 29/12): الإيقاف الإداري يجسر الثقة فقارئ الحدّين
     * يطلبهما — والعدّاء يجرد الجداول فتُعاد بذرة المفتاحين (نمط wave7.admin). */
    await db
      .prepare(
        "INSERT INTO mk_settings (key, value) VALUES ('market.trust.accepted_listings', '3'), " +
          "('market.trust.no_proven_report_days', '90') ON CONFLICT DO NOTHING",
      )
      .run();
    const vendorEmail = "step2-suspended@example.test";
    await signInAs(worker, { sub: "step2-suspended", email: vendorEmail });
    const vendorIdentityId = (await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(vendorEmail)
      .first<{ id: string }>())!.id;
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) " +
          "VALUES ('vnd_step2_susp', ?, 'مورد إيقاف السوق', 'shop', 'none', 'new', 1, 1)",
      )
      .bind(vendorIdentityId)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_step2_susp', 'vnd_step2_susp', 'مادة إيقاف السوق', 'مادة إيقاف السوق', 1, 'published', 'fixed', '5.000', 'kg', 1, 1, 1, 1)",
      )
      .run();
    const noReason = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_step2_susp/suspend",
      {},
    );
    expect(noReason.status).toBe(400);
    const shortReason = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_step2_susp/suspend",
      { reason: "قص" },
    );
    expect(shortReason.status).toBe(400);
    const suspended = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_step2_susp/suspend",
      { reason: "سبب إداري معتبر للفحص" },
    );
    expect(suspended.status).toBe(200);
    const rows = await auditEvents("market_admin_listing_suspend");
    expect(rows[0].objectId).toBe("lst_step2_susp");
    /* السبب يُكتب في صف الإعلان نفسه (admin_reason — الموجة 7) والسطر
     * التدقيقي يسجل الفعل على mk_listing. */
    const suspendedRow = await db
      .prepare("SELECT status, admin_reason FROM mk_listing WHERE id = 'lst_step2_susp'")
      .first<{ status: string; admin_reason: string | null }>();
    expect(suspendedRow?.status).toBe("admin_suspended");
    expect(suspendedRow?.admin_reason).toBe("سبب إداري معتبر للفحص");
    /* فكّ الإيقاف كما كان: بلا سبب (الموجة 7). */
    const lifted = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_step2_susp/unsuspend",
      {},
    );
    expect(lifted.status).toBe(200);
  });

  it("إعادة حجز مشروع بلا سبب 400؛ وبه يُكتب في السجل (والإيقاف كما كان بسبب)", async () => {
    await enableDeliveryV2(worker);
    const owner = await signInAs(worker, { sub: "step2-proj", email: "step2-proj@example.test" });
    const created = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", {
      name: "مشروع الإعادة",
    });
    const projectId = ((await created.json()) as { project: { id: string } }).project.id;
    const suspended = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/projects/${projectId}/suspend`,
      {
        reason: "سبب إيقاف موثق",
      },
    );
    expect(suspended.status).toBe(200);
    const suspendRows = await auditEvents("delivery_v2_project_suspended");
    expect(suspendRows[0].meta?.reason).toBe("سبب إيقاف موثق");
    const noReason = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/projects/${projectId}/restore`,
      {},
    );
    expect(noReason.status).toBe(400);
    const restored = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/projects/${projectId}/restore`,
      {
        reason: "عاد الالتزام فأعيد الحجز",
      },
    );
    expect(restored.status).toBe(200);
    const restoreRows = await auditEvents("delivery_v2_project_delivery_restored");
    expect(restoreRows[0].objectId).toBe(projectId);
    expect(restoreRows[0].meta?.reason).toBe("عاد الالتزام فأعيد الحجز");
  });
});

/* ─── أ.12.10: الإعدادات قبل/بعد + السبق ────────────────────────────── */

describe("أ.12.10 — الإعدادات: القيمة قبل وبعد والسبب في السجل", () => {
  it("التحديث بلا سبب مرفوض (400 — أ.14.4 أصبح إلزامياً في الخطوة 3)، ومع السبب قبل/after صادقة", async () => {
    const first = await apiPut(adminCookie, "/api/admin/settings/delivery.notifications_retention_days", {
      value: 30,
      /* مركز التحكم (البند 1): القيمة التي رآها المدير — لا صف بعد. */
      expected: null,
      reason: "ضبط مبدئي للاختبار",
    });
    expect(first.status).toBe(200);
    /* الخطوة 3 (أ.14.4): السبب إلزامي بعد التقليم — بلا سبب أو بأقل من 3 أحرف رفض 400. */
    const second = await apiPut(adminCookie, "/api/admin/settings/delivery.notifications_retention_days", {
      value: 60,
    });
    expect(second.status).toBe(400);
    const shortReason = await apiPut(
      adminCookie,
      "/api/admin/settings/delivery.notifications_retention_days",
      {
        value: 60,
        reason: "  م  ",
      },
    );
    expect(shortReason.status).toBe(400);
    const third = await apiPut(adminCookie, "/api/admin/settings/delivery.notifications_retention_days", {
      value: 60,
      expected: 30,
      reason: "زيادة مدة الاحتفاظ للفحص",
    });
    expect(third.status).toBe(200);
    const rows = await auditEvents("admin_setting_update");
    expect(rows).toHaveLength(2);
    /* الأحدث أولاً: التحديث الثالث بالسبب. */
    expect(rows[0].meta?.key).toBe("delivery.notifications_retention_days");
    expect(rows[0].meta?.before).toBe(30);
    expect(rows[0].meta?.after).toBe(60);
    expect(rows[0].meta?.reason).toBe("زيادة مدة الاحتفاظ للفحص");
    expect(rows[1].meta?.before).toBeNull();
    expect(rows[1].meta?.after).toBe(30);
    expect(rows[1].meta?.reason).toBe("ضبط مبدئي للاختبار");
  });
});

/* ─── أ.12.7: نقطة قراءة السجل ──────────────────────────────────────── */

describe("أ.12.7 — GET /api/admin/audit: الفلاتر والترقيم والصلاحية", () => {
  it("للمدير وحده؛ الأحدث أولاً؛ فلاتر القسم والتاريخ ورقم الموضوع", async () => {
    /* بذر أحداث متنوعة: إعداد + إيقاف هوية. */
    await apiPut(adminCookie, "/api/admin/settings/delivery.notifications_retention_days", {
      value: 45,
      expected: null,
      reason: "حدث فحص",
    });
    const target = await signInAs(worker, { sub: "step2-suspend", email: "step2-suspend@example.test" });
    const targetId = await identityIdOf("step2-suspend@example.test");
    await apiPost(worker, adminCookie, `/api/admin/panel/identities/${targetId}/suspend`, {
      reason: "سبب إيقاف الهوية",
    });
    /* الصلاحية — مستخدم عادي (غير الموقوف؛ إيقاف الهوية يسحب جلساته). */
    const reader = await signInAs(worker, { sub: "step2-reader", email: "step2-reader@example.test" });
    const refused = await apiGet(worker, reader.cookieHeader, "/api/admin/audit");
    expect(refused.status).toBe(403);
    const guest = await apiGet(worker, null, "/api/admin/audit");
    expect(guest.status).toBe(401);
    /* القائمة كاملة: الأحدث أولاً. */
    const all = await apiGet(worker, adminCookie, "/api/admin/audit");
    expect(all.status).toBe(200);
    const allBody = (await all.json()) as {
      events: Array<{
        id: number;
        createdAt: number;
        actorName: string;
        action: string;
        reason: string | null;
        before: unknown;
        after: unknown;
      }>;
      page: number;
      hasMore: boolean;
      pageSize: number;
    };
    expect(allBody.pageSize).toBe(50);
    expect(allBody.page).toBe(1);
    expect(allBody.hasMore).toBe(false);
    expect(allBody.events.length).toBeGreaterThanOrEqual(2);
    const createdAts = allBody.events.map(event => event.createdAt);
    expect([...createdAts].sort((a, b) => b - a)).toEqual(createdAts);
    expect(allBody.events.every(event => typeof event.actorName === "string")).toBe(true);
    /* فلتر القسم: الإعدادات وحدها. */
    const settings = await apiGet(worker, adminCookie, "/api/admin/audit?section=settings");
    const settingsBody = (await settings.json()) as { events: Array<{ action: string }> };
    expect(settingsBody.events.length).toBeGreaterThanOrEqual(1);
    expect(settingsBody.events.every(event => event.action === "admin_setting_update")).toBe(true);
    /* فلتر القسم: الحسابات (إيقاف الهوية). */
    const accounts = await apiGet(worker, adminCookie, "/api/admin/audit?section=accounts");
    const accountsBody = (await accounts.json()) as { events: Array<{ action: string }> };
    expect(accountsBody.events.some(event => event.action === "identity_suspended")).toBe(true);
    /* رقم الموضوع. */
    const byObject = await apiGet(
      worker,
      adminCookie,
      `/api/admin/audit?objectId=${encodeURIComponent(targetId)}`,
    );
    const byObjectBody = (await byObject.json()) as {
      events: Array<{ objectId: string | null; reason: string | null }>;
    };
    expect(byObjectBody.events.length).toBeGreaterThanOrEqual(1);
    expect(byObjectBody.events.every(event => event.objectId === targetId)).toBe(true);
    expect(byObjectBody.events[0].reason).toBe("سبب إيقاف الهوية");
    /* التاريخ من/إلى: نافذة ضيقة حول إعداد الفحص لا تجلب الأقدم. */
    const now = Date.now();
    const none = await apiGet(
      worker,
      adminCookie,
      `/api/admin/audit?from=${now + 60_000}&to=${now + 120_000}`,
    );
    const noneBody = (await none.json()) as { events: unknown[] };
    expect(noneBody.events).toHaveLength(0);
    const wide = await apiGet(worker, adminCookie, `/api/admin/audit?from=0&to=${now + 60_000}`);
    const wideBody = (await wide.json()) as { events: unknown[] };
    expect(wideBody.events.length).toBeGreaterThan(0);
    /* فلتر قسم غير معروف يُرفض بصدق. */
    const badSection = await apiGet(worker, adminCookie, "/api/admin/audit?section=unknown");
    expect(badSection.status).toBe(400);
    /* القيم قبل/بعد تظهر في السطر. */
    const settingsRow = settingsBody.events[0] as unknown as { before: unknown; after: unknown };
    expect(settingsRow.after).toBe(45);
  });
});

/* ─── أ.14.1: المركبات تعتمد مع قبول التقديم ────────────────────────── */

describe("أ.14.1 — قبول التقديم يعتمد مركبات pending في المعاملة نفسها", () => {
  it("تقديم جديد → مركبته pending → القبول → كل مركباته approved ولا pending يبقى", async () => {
    const candidate = await submitDriverApplication("step2-vehicle@example.test", "step2-vehicle");
    const db = await rawDb(worker);
    const before = await db
      .prepare("SELECT status FROM driver_vehicle WHERE driver_profile_id = ?")
      .bind(candidate.driverProfileId)
      .all<{ status: string }>();
    expect(before.results.length).toBeGreaterThanOrEqual(1);
    expect(before.results.every(row => row.status === "pending")).toBe(true);
    /* القبول بكل وثيقة مقبولة بتاريخ انتهاء مستقبلي. */
    const detail = await apiGet(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/${candidate.driverProfileId}`,
    );
    const detailBody = (await detail.json()) as { application: { evidence: { id: string }[] } };
    const accept = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/${candidate.driverProfileId}/accept`,
      {
        evidence: detailBody.application.evidence.map(doc => ({
          evidenceId: doc.id,
          accepted: true,
          expiresAt: Date.now() + 400 * DAY,
        })),
      },
    );
    expect(accept.status).toBe(200);
    const after = await db
      .prepare("SELECT status FROM driver_vehicle WHERE driver_profile_id = ?")
      .bind(candidate.driverProfileId)
      .all<{ status: string }>();
    expect(after.results.length).toBe(before.results.length);
    expect(after.results.every(row => row.status === "approved")).toBe(true);
    const pendingCount = await db
      .prepare("SELECT COUNT(*) AS n FROM driver_vehicle WHERE driver_profile_id = ? AND status = 'pending'")
      .bind(candidate.driverProfileId)
      .first<{ n: number }>();
    expect(Number(pendingCount!.n)).toBe(0);
  });
});
