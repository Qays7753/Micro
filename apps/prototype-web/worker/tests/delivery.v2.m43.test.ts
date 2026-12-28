/**
 * M-43 (أمر حماية البيانات والتوصيل 26/12/2026): مبلغ يُقبل عند الحجز
 * ويُرفض عند التسليم، وخطأ واحد يوقف المهمة المجدولة — القبول حرفياً:
 * «كل مبلغ مقبول عند الحجز مقبول عند التسليم. وحجز معطوب لا يمنع غيره،
 * ويظهر في الملخص.»
 *
 *  1) الحد نفسه (maxFareMinor) يُفحص عند الإرسال والتعديل (فوقه 400
 *     باسم الحقل cod.amountMinor) — لا مسألة تُقبل ثم يستحيل تسجيلها.
 *  2) المهمة المجدولة: معاملة لكل حجز + try/catch لكل حجز ولكل قاعدة —
 *     الحجز المعطوب يُسجَّل رقمه بلا بيانات شخصية ويُكمل الباقي، وعدد
 *     الفاشل ظاهر في ملخص الدورة (failedBookings/failedRules).
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { runDeliveryScheduledTick } from "../application/delivery/scheduledTask.ts";
import { pngBytes } from "./mediaBytes.ts";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
let worker: WorkerInstance;
let ownerCookie: string;
let driverCookie: string;
let adminCookie: string;
let driverProfileId: string;
let projectId: string;
let driverIdentityId: string;

async function identityIdByEmail(db: Awaited<ReturnType<typeof rawDb>>, email: string): Promise<string> {
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row === undefined || row === null) throw new Error(`no identity for ${email}`);
  return row.id;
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
    const body = (await res.json()) as { media: { id: string } };
    evidenceMap[category] = body.media.id;
  }
  const steps: Record<number, Record<string, unknown>> = {
    1: {
      displayName: "سائق ثلاثة",
      phone: "962790123456",
      nationalIdNo: "1000000033",
      photoMediaId: photoId,
    },
    2: { vehicleType: "sedan", plateNo: "12-10033" },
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
        { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3000" },
      ],
    },
    6: { routes: [] },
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
    .prepare("SELECT id FROM driver_profile WHERE identity_id = ?")
    .bind(driverIdentityId)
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
  const owner = await signInAs(worker, { sub: "m43-owner", email: "m43-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "m43-admin", email: "m43-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "m43-driver", email: "m43-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  driverIdentityId = await identityIdByEmail(db, "m43-driver@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("m43-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع ثلاثة" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس ثلاثة",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 لاختبار ثلاثة",
  });
  expect(consent.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

function draftPayload(now: number, cod: unknown = null): Record<string, unknown> {
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر ثلاثة", phone: "962790123456" },
    readyFrom: now,
    arrivalStart: now + 2 * HOUR,
    arrivalEnd: now + 6 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod,
    notes: null,
  };
}

/** حجز مؤكد مع مبلغ تحصيل مقداره المطلوب — جاهز للتسليم. */
async function confirmedBookingWithCod(amountMinor: string): Promise<string> {
  const now = Date.now();
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `m43-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft: draftPayload(now, { amountMinor, fareMode: "owner_pays" }),
  });
  expect(send.status).toBe(201);
  const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
  const approve = await apiPost(
    worker,
    driverCookie,
    `/api/delivery-v2/driver/requests/${bookingId}/approve`,
    {
      priceMinor: "8000",
      pickupAt: now + HOUR,
    },
  );
  expect(approve.status).toBe(200);
  return bookingId;
}

describe("M-43 — الحد نفسه عند الحجز والتسليم", () => {
  it("مبلغ فوق الحد يُرفض عند الإرسال والتعديل باسم الحقل؛ وما يُقبل يُقبل عند التسليم", async () => {
    /* فوق الحد (maxFareMinor = 10,000,000): رفض عند الإرسال. */
    const over = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `m43-over-${Date.now()}`,
      draft: draftPayload(Date.now(), { amountMinor: "10000001", fareMode: "owner_pays" }),
    });
    expect(over.status).toBe(400);
    const overBody = (await over.json()) as { error: { details: { field?: string; reason?: string } } };
    expect(overBody.error.details.field).toBe("cod.amountMinor");
    expect(overBody.error.details.reason).toBe("above_max");

    /* عند الحد تماماً (10,000,000): مقبول عند الحجز. */
    const bookingId = await confirmedBookingWithCod("10000000");
    /* …ومقبول عند التسليم بالقيمة نفسها (كان 400 قبلاً). */
    const deliver = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/deliver`,
      {
        occurredAt: Date.now(),
        receivedMinor: "10000000",
      },
    );
    expect(deliver.status).toBe(200);
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT cod_received_minor FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ cod_received_minor: string }>();
    expect(String(row!.cod_received_minor)).toBe("10000000");
  });

  it("المهمة المجدولة: حجز معطوب لا يمنع غيره ويظهر في الملخص", async () => {
    const now = Date.now();
    /* طلبان بلا رد بنافذة ماضية — الأول معطوب بمشغل يفشل تحديثه وحده. */
    const db = await rawDb(worker);
    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
        projectId,
        driverProfileId,
        draftId: `m43-tick-${now}-${i}`,
        draft: draftPayload(now),
      });
      expect(send.status).toBe(201);
      const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
      await db
        .prepare("UPDATE delivery_booking SET arrival_start = ?, arrival_end = ? WHERE id = ?")
        .bind(now - 3 * HOUR, now - 2 * HOUR, bookingId)
        .run();
      ids.push(bookingId);
    }
    /* مشغل يفشل تحديث الحجز الأول وحده (WHEN id = الأول) — معطوب مصمم. */
    await db
      .prepare(
        "CREATE FUNCTION m43_corrupt() RETURNS trigger AS $fn$ BEGIN RAISE EXCEPTION 'designed corrupt booking m43'; END $fn$ LANGUAGE plpgsql",
      )
      .run();
    /* المعرّف UUID من الخادم — حرفي داخل DDL (Postgres لا يستنتج نوع معامل في WHEN). */
    await db
      .prepare(
        `CREATE TRIGGER m43_corrupt_trigger BEFORE UPDATE ON delivery_booking FOR EACH ROW WHEN (NEW.id = '${ids[0]}') EXECUTE FUNCTION m43_corrupt()`,
      )
      .run();
    /* الدورة: لا ترمي استثناء (M-43: لا يوقف حجزٌ الدورة)، والمعطوب في
     * الملخص، والسليم انتهى. */
    const summary = await runDeliveryScheduledTick(db, now + HOUR);
    expect(Number(summary.failedBookings)).toBeGreaterThanOrEqual(1);
    const healthy = await db
      .prepare("SELECT status FROM delivery_booking WHERE id = ?")
      .bind(ids[1])
      .first<{ status: string }>();
    expect(healthy!.status).toBe("expired");
    const corrupt = await db
      .prepare("SELECT status FROM delivery_booking WHERE id = ?")
      .bind(ids[0])
      .first<{ status: string }>();
    expect(corrupt!.status).toBe("awaiting_driver");
    /* إزالة المشغل وإعادة الدورة: المعطوب يُعالج هو أيضاً. */
    await db.prepare("DROP TRIGGER IF EXISTS m43_corrupt_trigger ON delivery_booking").run();
    await db.prepare("DROP FUNCTION IF EXISTS m43_corrupt()").run();
    const retry = await runDeliveryScheduledTick(db, now + 2 * HOUR);
    expect(Number(retry.failedBookings)).toBe(0);
    const fixed = await db
      .prepare("SELECT status FROM delivery_booking WHERE id = ?")
      .bind(ids[0])
      .first<{ status: string }>();
    expect(fixed!.status).toBe("expired");
  });
});
