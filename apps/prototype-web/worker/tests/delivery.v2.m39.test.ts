/**
 * M-39 (أمر حماية البيانات والتوصيل 26/12/2026): مواعيد مضى وقتها تُقبل —
 * القبول حرفياً: «كل وقت غير صالح يعطي 400 باسم الحقل في الأماكن الأربعة.
 * وقبول اقتراح مضى وقته 409، والحجز لا يتغير.»
 *
 * النافذة الموحدة requireArrivalWindow: البداية بعد الآن (كانت النهاية
 * وحدها تفحص فمرّت بداية ماضية أو صفر ثم أنهتها المهمة المجدولة)، والساعة
 * الدنيا القائمة، والجاهزية/الجلب قبل النهاية — في الإرسال والتعديل وإنشاء
 * الاقتراح، والقبول 409 عند مضي الموعد.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import {
  modifyBookingRequest,
  sendBookingRequest,
  type BookingDraft,
} from "../application/delivery/bookingDraft.ts";
import { pngBytes } from "./mediaBytes.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
let worker: WorkerInstance;
let ownerCookie: string;
let driverCookie: string;
let adminCookie: string;
let driverProfileId: string;
let projectId: string;
let ownerId: string;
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
    1: { displayName: "سائق تسعة", phone: "962790123456", nationalIdNo: "1000000099", photoMediaId: photoId },
    2: { vehicleType: "sedan", plateNo: "12-10099" },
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
  const owner = await signInAs(worker, { sub: "m39-owner", email: "m39-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "m39-admin", email: "m39-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "m39-driver", email: "m39-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  driverIdentityId = await identityIdByEmail(db, "m39-driver@example.test");
  ownerId = await identityIdByEmail(db, "m39-owner@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("m39-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع تسعة" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس تسعة",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 لاختبار تسعة",
  });
  expect(consent.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

function draft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Date.now();
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر تسعة", phone: "962790123456" },
    readyFrom: now,
    arrivalStart: now + 2 * HOUR,
    arrivalEnd: now + 6 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
    ...overrides,
  };
}

async function sendTry(overrides: Record<string, unknown>): Promise<Response> {
  const now = Date.now();
  return apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `m39-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft: draft(overrides),
  });
}

function fieldOf(response: Promise<Response> | Response): Promise<string> {
  return (async () => {
    const body = (await (await response).json()) as {
      error: { details: { field?: string; reason?: string } };
    };
    return `${body.error.details.field ?? ""}:${body.error.details.reason ?? ""}`;
  })();
}

describe("M-39 — مواعيد مضى وقتها تُرفض في الأماكن الأربعة", () => {
  it("الإرسال: بداية ماضية أو صفر أو نافذة أقل من ساعة → 400 باسم الحقل", async () => {
    /* بداية ماضية. */
    const past = await sendTry({ arrivalStart: Date.now() - DAY, arrivalEnd: Date.now() + 6 * HOUR });
    expect(past.status).toBe(400);
    expect(await fieldOf(past)).toBe("arrivalStart:past");
    /* بداية صفر (من نص الأمر حرفياً). */
    const zero = await sendTry({ arrivalStart: 0, arrivalEnd: Date.now() + 6 * HOUR });
    expect(zero.status).toBe(400);
    expect(await fieldOf(zero)).toBe("arrivalStart:past");
    /* بداية الآن (لا «بعد الآن»). */
    const now0 = await sendTry({ arrivalStart: Date.now(), arrivalEnd: Date.now() + 6 * HOUR });
    expect(now0.status).toBe(400);
    expect(await fieldOf(now0)).toBe("arrivalStart:past");
    /* نافذة أقل من ساعة. */
    const short = await sendTry({
      arrivalStart: Date.now() + 2 * HOUR,
      arrivalEnd: Date.now() + 2 * HOUR + 30 * 60 * 1000,
    });
    expect(short.status).toBe(400);
    expect(await fieldOf(short)).toBe("arrivalWindow:hour_minimum");
    /* صالح يمر. */
    const ok = await sendTry({});
    expect(ok.status).toBe(201);
  });

  it("التعديل: بداية ماضية → 400 باسم الحقل، والحجز لا يتغير", async () => {
    const send = await sendTry({});
    expect(send.status).toBe(201);
    const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
    const bad = { ...draft({ arrivalStart: Date.now() - DAY, arrivalEnd: Date.now() + 6 * HOUR }) };
    const modify = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/modify", {
      projectId,
      bookingId,
      draft: bad,
    });
    expect(modify.status).toBe(400);
    expect(await fieldOf(modify)).toBe("arrivalStart:past");
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT payload_json FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ payload_json: string }>();
    const payload = JSON.parse(row!.payload_json) as { draft: { arrivalStart: number } };
    expect(payload.draft.arrivalStart).toBeGreaterThan(Date.now());
  });

  it("إنشاء اقتراح: بداية ماضية أو جلب بعد النهاية → 400 باسم الحقل", async () => {
    const send = await sendTry({});
    expect(send.status).toBe(201);
    const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
    const approve = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${bookingId}/approve`,
      {
        priceMinor: "8000",
        pickupAt: Date.now() + HOUR,
      },
    );
    expect(approve.status).toBe(200);
    const pastProposal = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/bookings/${bookingId}/proposal`,
      {
        arrivalStart: Date.now() - 5 * DAY,
        arrivalEnd: Date.now() - 5 * DAY + 4 * HOUR,
      },
    );
    expect(pastProposal.status).toBe(400);
    expect(await fieldOf(pastProposal)).toBe("arrivalStart:past");
    const shortProposal = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/bookings/${bookingId}/proposal`,
      {
        arrivalStart: Date.now() + 2 * HOUR,
        arrivalEnd: Date.now() + 2 * HOUR + 30 * 60 * 1000,
      },
    );
    expect(shortProposal.status).toBe(400);
    expect(await fieldOf(shortProposal)).toBe("arrivalWindow:hour_minimum");
    /* اقتراح صالح يمر (سيُجاب لاحقاً في اختبار القبول). */
    const good = await apiPost(worker, driverCookie, `/api/delivery-v2/bookings/${bookingId}/proposal`, {
      arrivalStart: Date.now() + 2 * HOUR,
      arrivalEnd: Date.now() + 6 * HOUR,
    });
    expect(good.status).toBe(200);
    return bookingId;
  });

  it("قبول اقتراح مضى وقته → 409 والحجز لا يتغير", async () => {
    const send = await sendTry({});
    expect(send.status).toBe(201);
    const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
    const approve = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${bookingId}/approve`,
      {
        priceMinor: "8000",
        pickupAt: Date.now() + HOUR,
      },
    );
    expect(approve.status).toBe(200);
    const now = Date.now();
    const propose = await apiPost(worker, driverCookie, `/api/delivery-v2/bookings/${bookingId}/proposal`, {
      arrivalStart: now + 2 * HOUR,
      arrivalEnd: now + 6 * HOUR,
    });
    expect(propose.status).toBe(200);
    /* مرّت الأيام الخمسة (من الأمر: اقتراح موعد قبل 5 أيام قُبل) — نافذة
     * الاقتراح صارت ماضية بلا تدخل في القاعدة مباشرة: تثبيت بداية
     * الاقتراح على الماضي كما تُثبَّت أزمنة الحجز في اختبارات 3ب. */
    const db = await rawDb(worker);
    await db
      .prepare(
        "UPDATE delivery_proposal SET proposed_arrival_start = ?, proposed_arrival_end = ? WHERE booking_id = ? AND status = 'open'",
      )
      .bind(now - 5 * DAY, now - 5 * DAY + 4 * HOUR, bookingId)
      .run();
    const beforeRow = await db
      .prepare("SELECT arrival_start, arrival_end, agreed_fare_minor FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ arrival_start: number; arrival_end: number; agreed_fare_minor: string }>();
    const answer = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${bookingId}/proposal-answer`,
      {
        decision: "accept",
      },
    );
    expect(answer.status).toBe(409);
    const afterRow = await db
      .prepare("SELECT arrival_start, arrival_end, agreed_fare_minor FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ arrival_start: number; arrival_end: number; agreed_fare_minor: string }>();
    expect(Number(afterRow!.arrival_start)).toBe(Number(beforeRow!.arrival_start));
    expect(Number(afterRow!.arrival_end)).toBe(Number(beforeRow!.arrival_end));
    expect(afterRow!.agreed_fare_minor).toBe(beforeRow!.agreed_fare_minor);
    /* الاقتراح نفسه ما زال مفتوحاً (لم يُجب) — الحجز كما هو تماماً. */
    const proposalRow = await db
      .prepare("SELECT status FROM delivery_proposal WHERE booking_id = ? AND status = 'open'")
      .bind(bookingId)
      .first<{ status: string }>();
    expect(proposalRow!.status).toBe("open");
  });

  it("الحجم المباشر: النافذة الموحدة تُرفض من الإرسال المباشر أيضاً (بلا مسار HTTP مرتين)", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    await expect(
      sendBookingRequest(
        db,
        ownerId,
        projectId,
        driverProfileId,
        `m39-direct-${now}`,
        { ...draft({ arrivalStart: 0, arrivalEnd: now + 6 * HOUR }) } as unknown as BookingDraft,
        now,
      ),
    ).rejects.toMatchObject({ status: 400, details: { field: "arrivalStart" } });
    await expect(
      modifyBookingRequest(
        db,
        ownerId,
        `bk-m39-none-${now}`,
        { ...draft({ arrivalStart: now - DAY }) } as unknown as BookingDraft,
        now,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});
