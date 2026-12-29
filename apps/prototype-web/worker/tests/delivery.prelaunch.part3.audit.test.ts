/**
 * أمر ما قبل الإطلاق 3.5 — SYS-70/D-012: كل قراءة إدارية لبيانات مستلم
 * الحجز (عرض الحجز من البحث، وقضية A-09) تُسجَّل حدث تدقيق واحدًا قبل
 * الرد — الفاعل ووقت القراءة ومعرف الحجز والسطح حصرًا لا محتوى؛ والمستخدم
 * العادي يُرفض 403 كما كان بلا أي سطر تدقيق جديد.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting, type Db } from "../db/db.ts";
import { pngBytes } from "./mediaBytes.ts";

const DAY = 24 * 60 * 60 * 1000;
let worker: WorkerInstance;
let ownerCookie: string;
let driverCookie: string;
let adminCookie: string;
let userCookie: string;
let driverProfileId: string;
let projectId: string;
let adminIdentityId: string;

async function auditCount(db: Db, objectId: string, surface: string): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COUNT(*)::int AS n FROM network_audit_event WHERE action = 'delivery_admin_recipient_read' " +
        "AND object_id = ? AND meta_json LIKE '%' || ? || '%'",
    )
    .bind(objectId, surface)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

async function auditMeta(db: Db, objectId: string, surface: string): Promise<Record<string, unknown>> {
  const row = await db
    .prepare(
      "SELECT actor_identity_id, meta_json FROM network_audit_event WHERE action = 'delivery_admin_recipient_read' " +
        "AND object_id = ? AND meta_json LIKE '%' || ? || '%' ORDER BY created_at DESC LIMIT 1",
    )
    .bind(objectId, surface)
    .first<{ actor_identity_id: string; meta_json: string }>();
  expect(row).not.toBeNull();
  expect(row!.actor_identity_id).toBe(adminIdentityId);
  return JSON.parse(row!.meta_json) as Record<string, unknown>;
}

async function prepareDriver(): Promise<void> {
  const photo = await worker.fetch("/api/media?purpose=driver_photo", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie: driverCookie },
    body: pngBytes([1, 2, 3, 4]),
  });
  const photoId = ((await photo.json()) as { media: { id: string } }).media.id;
  const evidenceMap: Record<string, string> = {};
  for (const category of ["identity", "license", "vehicle_ownership"]) {
    const res = await worker.fetch("/api/media?purpose=driver_evidence", {
      method: "POST",
      headers: {
        "content-type": "image/png",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: driverCookie,
      },
      body: pngBytes([1, 2, 3, 4]),
    });
    evidenceMap[category] = ((await res.json()) as { media: { id: string } }).media.id;
  }
  const steps: Record<number, Record<string, unknown>> = {
    1: {
      displayName: "أحمد الخطيب",
      phone: "962790123456",
      nationalIdNo: "1000000001",
      photoMediaId: photoId,
    },
    2: { vehicleType: "sedan", plateNo: "12-10001" },
    3: {
      evidence: {
        identity: evidenceMap["identity"],
        license: evidenceMap["license"],
        vehicle_ownership: evidenceMap["vehicle_ownership"],
      },
    },
    4: { homeGovernorate: "عمان", homeArea: "ماركا", servingGovernorates: ["عمان", "الزرقاء"] },
    5: {
      prices: [
        { fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" },
        { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3500" },
      ],
    },
    6: {
      routes: [{ fromGovernorate: "عمان", toGovernorates: ["الزرقاء"], days: ["sat"], pickupTime: "08:30" }],
    },
    7: { fullDayEnabled: true, fullDayPriceMinor: "25000" },
  };
  for (const step of [1, 2, 3, 4, 5, 6, 7]) {
    const res = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/step", {
      step,
      data: steps[step],
    });
    expect(res.status).toBe(201);
  }
  const submit = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/submit", {
    consentMicro: true,
    consentPersonal: true,
  });
  expect(submit.status).toBe(201);
  const db0 = await rawDb(worker);
  const profileRow = await db0
    .prepare(
      "SELECT id FROM driver_profile WHERE identity_id = (SELECT id FROM network_identity WHERE email = 'pl3a-driver@example.test')",
    )
    .first<{ id: string }>();
  driverProfileId = String(profileRow!.id);
  const evidenceRows = await db0
    .prepare("SELECT id FROM driver_evidence WHERE driver_profile_id = ?")
    .bind(driverProfileId)
    .all<{ id: string }>();
  const evidence = evidenceRows.results.map(row => ({
    evidenceId: row.id,
    accepted: true,
    expiresAt: Date.now() + 365 * DAY,
  }));
  const accept = await apiPost(
    worker,
    adminCookie,
    `/api/admin/delivery-v2/applications/${driverProfileId}/accept`,
    {
      evidence,
      confirmCalled: true,
    },
  );
  expect(accept.status).toBe(200);
}

beforeAll(async () => {
  worker = await startWorker();
  const owner = await signInAs(worker, { sub: "pl3a-owner", email: "pl3a-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const driver = await signInAs(worker, { sub: "pl3a-driver", email: "pl3a-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const admin = await signInAs(worker, { sub: "pl3a-admin", email: "pl3a-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const user = await signInAs(worker, { sub: "pl3a-user", email: "pl3a-user@example.test" });
  userCookie = user.cookieHeader;
  const db = await rawDb(worker);
  const adminRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("pl3a-admin@example.test")
    .first<{ id: string }>();
  adminIdentityId = String(adminRow!.id);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentityId)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع التدقيق" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const profile = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(profile.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 للاختبار",
  });
  expect(consent.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

function draftPayload(now: number): Record<string, unknown> {
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر", phone: "962790123456" },
    readyFrom: now + 2 * DAY,
    arrivalStart: now + 2 * DAY,
    arrivalEnd: now + 2 * DAY + 5 * 60 * 60 * 1000,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
  };
}

describe("أمر ما قبل الإطلاق 3.5 (SYS-70/D-012) — تدقيق قراءة بيانات المستلم", () => {
  it("عرض الحجز من البحث: مدير → 200 وسطر تدقيق واحد بلا محتوى؛ مستخدم عادي → 403 بلا سطر جديد", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-pl3a-${now}`,
      draft: draftPayload(now),
    });
    expect(send.status).toBe(201);
    const booking = (await send.json()) as { bookingId: string; bookingNo: number };

    const view = await apiGet(worker, adminCookie, `/api/admin/booking-view/${booking.bookingNo}`);
    expect(view.status).toBe(200);
    const body = (await view.json()) as { booking: { payloadJson: string | null } };
    expect(body.booking.payloadJson).not.toBeNull();
    expect(await auditCount(db, booking.bookingId, "admin_booking_view")).toBe(1);
    /* السطر يحمل السطح حصرًا — لا محتوى (لا حمولة ولا أسماء ولا هواتف). */
    const meta = await auditMeta(db, booking.bookingId, "admin_booking_view");
    expect(Object.keys(meta)).toEqual(["surface"]);
    expect(meta.surface).toBe("admin_booking_view");

    /* المستخدم العادي يُرفض 403 كما كان — ولا سطر تدقيق جديد. */
    const denied = await apiGet(worker, userCookie, `/api/admin/booking-view/${booking.bookingNo}`);
    expect(denied.status).toBe(403);
    expect(await auditCount(db, booking.bookingId, "admin_booking_view")).toBe(1);
  });

  it("قضية A-09: مدير → 200 وسطر تدقيق واحد؛ مستخدم عادي → 403 بلا سطر جديد", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-pl3a-case-${now}`,
      draft: draftPayload(now),
    });
    const booking = (await send.json()) as { bookingId: string };
    const caseId = `cse-pl3a-${now}`;
    await db
      .prepare(
        "INSERT INTO delivery_admin_case (id, booking_id, kind, reporter_side, reason, opened_at, created_at) " +
          "VALUES (?, ?, 'report', 'owner', 'بلاغ اختبار', ?, ?)",
      )
      .bind(caseId, booking.bookingId, now, now)
      .run();

    const view = await apiGet(worker, adminCookie, `/api/admin/delivery-v2/cases/${caseId}`);
    expect(view.status).toBe(200);
    const body = (await view.json()) as { booking: { payloadJson: string } };
    expect(body.booking.payloadJson).not.toBe("{}");
    expect(await auditCount(db, booking.bookingId, "admin_case")).toBe(1);
    const meta = await auditMeta(db, booking.bookingId, "admin_case");
    expect(Object.keys(meta)).toEqual(["surface"]);
    expect(meta.surface).toBe("admin_case");

    const denied = await apiGet(worker, userCookie, `/api/admin/delivery-v2/cases/${caseId}`);
    expect(denied.status).toBe(403);
    expect(await auditCount(db, booking.bookingId, "admin_case")).toBe(1);
  });
});
