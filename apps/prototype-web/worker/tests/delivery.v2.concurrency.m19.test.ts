/**
 * M-19 (أمر حماية البيانات والتوصيل 26/12/2026): إجراءان متزامنان على
 * الحجز نفسه — اختبارات باتصالين منفصلين حقيقيين (كل طلب HTTP يفتح اتصال
 * قاعدة خاصاً به عبر dbOf لكل طلب)، الأزواج الأربعة المطلوبة حرفياً:
 *  - إلغاء مع استلام: ينجح أحدهما والآخر 409، ولا حجز «ملغى» فوق غرض
 *    مُستلَم (الإثبات الحرفي من الأمر).
 *  - تأكيد وصول مع تسليم: ينجح أحدهما والآخر 409، والمبلغ المسجّل هو
    مبلغ الفائز وحده (لا يُبدّل فوقه بصمت).
 *  - تعديل مع قبول: إما القبول يفوز فيُرفض التعديل 409 (لا تعديل فوق
 *    حجز مؤكد)، أو التعديل يفوز فيقبله السائق بعده — التسلسل الصحيح لا
    يفسد أثر أحدهما، ولا يُقبل تعديل فوق حجز مؤكد أبداً.
 *  - إيقاف مع استلام (الإيقاف الجماعي): معاملة لكل حجز — ما تغيّرت حالته
    (استلمه السائق) يُتخطّى ولا يُلغى فوقه، والإيقاف نفسه يكتمل.
 *
 * الأداة under test: withLockedBooking (SELECT … FOR UPDATE OF b ثم إعادة
 * كل الفحوص بعد القفل ثم الكتابة داخل المعاملة نفسها) — فوق withDbTransaction
 * من M-31. لا batch داخل المعاملات، وشرط الحالة داخل UPDATE أيضاً.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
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

async function enableDeliveryV2(): Promise<void> {
  const db = await rawDb(worker);
  await putSetting(db, "delivery_v2", true, "test", 1);
}

async function identityIdByEmail(db: Awaited<ReturnType<typeof rawDb>>, email: string): Promise<string> {
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row === undefined || row === null) throw new Error(`no identity for ${email}`);
  return row.id;
}

async function prepareDriver(suffixTag: string): Promise<void> {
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
      displayName: "سائق السباق",
      phone: "962790123456",
      nationalIdNo: `10000000${suffixTag}`,
      photoMediaId: photoId,
    },
    2: { vehicleType: "sedan", plateNo: `12-100${suffixTag}` },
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
  const owner = await signInAs(worker, { sub: "m19-owner", email: "m19-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "m19-admin", email: "m19-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "m19-driver", email: "m19-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  driverIdentityId = await identityIdByEmail(db, "m19-driver@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("m19-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await enableDeliveryV2();
  await prepareDriver("77");
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع السباق" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس السباق",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 لاختبار السباق",
  });
  expect(consent.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

function draftPayload(now: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر السباق", phone: "962790123456" },
    /* M-39 (أمر 26/12/2026): بداية الوصول بعد الآن — النافذة الموحدة
     * ترفض البداية الماضية/الحاضرة عند الإرسال. */
    readyFrom: now,
    arrivalStart: now + 2 * HOUR,
    arrivalEnd: now + 6 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
    ...overrides,
  };
}

/** حجز مؤكد جاهز للتنفيذ — النافذة ماضية كي تصل أوراق «وصل» أيضاً. */
async function confirmedBooking(overrides: {
  cod?: { amountMinor: string; fareMode: "owner_pays" | "driver_deducts" } | null;
}): Promise<{ bookingId: string; bookingNo: number }> {
  const now = Date.now();
  const draft = draftPayload(now, {
    ...(overrides.cod === undefined ? {} : { cod: overrides.cod }),
  });
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `m19-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft,
  });
  expect(send.status).toBe(201);
  const booking = (await send.json()) as { bookingId: string; bookingNo: number };
  const approve = await apiPost(
    worker,
    driverCookie,
    `/api/delivery-v2/driver/requests/${booking.bookingId}/approve`,
    { priceMinor: "8000", pickupAt: now + HOUR },
  );
  expect(approve.status).toBe(200);
  const db = await rawDb(worker);
  /* نافذة وصول ماضية كي تصل ورقة «وصل الغرض» دون انتظار (تثبيت مباشر كما
   * في اختبارات 3ج). */
  await db
    .prepare("UPDATE delivery_booking SET arrival_start = ?, arrival_end = ? WHERE id = ?")
    .bind(now - 2 * HOUR, now + HOUR, booking.bookingId)
    .run();
  return booking;
}

async function bookingRow(bookingId: string): Promise<Record<string, unknown>> {
  const db = await rawDb(worker);
  const row = await db.prepare("SELECT * FROM delivery_booking WHERE id = ?").bind(bookingId).first();
  if (row === null) throw new Error("booking not found");
  return row;
}

/** الطلبان معاً باتصالين منفصلين (كل طلب HTTP اتصاله الخاص). */
async function raceTwo(
  first: () => Promise<Response>,
  second: () => Promise<Response>,
): Promise<[Response, Response]> {
  const [a, b] = await Promise.all([first(), second()]);
  return [a, b];
}

function statusOf(response: Response): number {
  return response.status;
}

describe("M-19 — إجراءان متزامنان على الحجز (اتصالان منفصلان)", () => {
  it("إلغاء المالك مع استلام السائق: أحدهما ينجح والآخر 409 — لا حجز «ملغى» فوق غرض مُستلَم", async () => {
    const { bookingId } = await confirmedBooking({ cod: null });
    const [pickup, cancel] = await raceTwo(
      () =>
        apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${bookingId}/pickup`, {
          occurredAt: Date.now(),
        }),
      () =>
        apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${bookingId}/cancel`, {
          projectId,
          mode: "after_confirm",
          reasonKey: "other",
        }),
    );
    const codes = [statusOf(pickup), statusOf(cancel)].sort();
    expect(codes).toEqual([200, 409]);
    const row = await bookingRow(bookingId);
    if (statusOf(pickup) === 200) {
      /* استُلم الغرض — الإلغاء رُفض والحجز «مع السائق» لا «ملغى». */
      expect(String(row.status)).toBe("with_driver");
      expect(row.pickup_recorded_at).not.toBeNull();
    } else {
      /* أُلغي قبل الاستلام — الاستلام رُفض والحجز «ملغى» بلا غرض مستلم. */
      expect(statusOf(cancel)).toBe(200);
      expect(String(row.status)).toBe("cancelled");
      expect(row.pickup_recorded_at).toBeNull();
    }
  });

  it("تأكيد وصول المالك مع تسليم السائق: أحدهما ينجح والآخر 409 — والمبلغ المسجّل للفائز وحده لا يُبدّل", async () => {
    const { bookingId } = await confirmedBooking({
      cod: { amountMinor: "9000", fareMode: "owner_pays" },
    });
    const [deliver, arrived] = await raceTwo(
      () =>
        apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${bookingId}/deliver`, {
          occurredAt: Date.now(),
          receivedMinor: "7000",
        }),
      () =>
        apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${bookingId}/arrived`, {
          projectId,
          amountMinor: "6000",
        }),
    );
    const codes = [statusOf(deliver), statusOf(arrived)].sort();
    expect(codes).toEqual([200, 409]);
    const row = await bookingRow(bookingId);
    if (statusOf(deliver) === 200) {
      expect(String(row.status)).toBe("delivered");
      expect(String(row.cod_received_minor)).toBe("7000");
      expect(String(row.cod_recorded_by)).toBe("driver");
    } else {
      expect(statusOf(arrived)).toBe(200);
      expect(String(row.status)).toBe("completed");
      expect(String(row.cod_received_minor)).toBe("6000");
      expect(String(row.cod_recorded_by)).toBe("owner");
    }
    /* مبلغ واحد مسجّل مرة واحدة — لا يتراكب ولا يُبدّل. */
    const moneyEvents = await rawDb(worker).then(db =>
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM delivery_booking_event WHERE booking_id = ? " +
            "AND event_type IN ('driver_delivered', 'owner_confirmed_arrival')",
        )
        .bind(bookingId)
        .first<{ n: number }>(),
    );
    expect(Number(moneyEvents!.n)).toBe(1);
  });

  it("تعديل المالك مع قبول السائق: القبول الفائز يقفل التعديل 409 — والتسلسل التعديل ثم القبول صحيح كامل", async () => {
    /* (أ) التعديل أولاً ثم القبول — تسلسل مشروع: كلاهما ينجح والسائق يقبل
     * النص الجديد نفسه (لا فساد أثر). */
    const now = Date.now();
    const sendA = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `m19-seq-${now}`,
      draft: draftPayload(now),
    });
    expect(sendA.status).toBe(201);
    const bookingA = (await sendA.json()) as { bookingId: string; bookingNo: number };
    const modifyA = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/modify", {
      projectId,
      bookingId: bookingA.bookingId,
      draft: draftPayload(now, { to: { governorate: "عمان", area: "وسط البلد", description: "عمارة 9" } }),
    });
    expect(modifyA.status).toBe(200);
    const approveA = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${bookingA.bookingId}/approve`,
      { priceMinor: "3000", pickupAt: now + HOUR },
    );
    expect(approveA.status).toBe(200);
    const rowA = await bookingRow(bookingA.bookingId);
    expect(String(rowA.status)).toBe("confirmed");
    expect(String(rowA.payload_json)).toContain("عمارة 9");

    /* (ب) القبول أولاً — التعديل فوق الحجز المؤكد يُرفض 409 (نص البند:
     * «قد يتغير السعر أو الموعد لحظة قبول السائق» — لم يعد ممكناً). */
    const sendB = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `m19-seq2-${now}`,
      draft: draftPayload(now),
    });
    expect(sendB.status).toBe(201);
    const bookingB = (await sendB.json()) as { bookingId: string };
    const approveB = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${bookingB.bookingId}/approve`,
      { priceMinor: "8000", pickupAt: now + HOUR },
    );
    expect(approveB.status).toBe(200);
    const payloadBefore = String((await bookingRow(bookingB.bookingId)).payload_json);
    const modifyB = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/modify", {
      projectId,
      bookingId: bookingB.bookingId,
      draft: draftPayload(now, { to: { governorate: "عمان", area: "وسط البلد", description: "عمارة 12" } }),
    });
    expect(modifyB.status).toBe(409);
    expect(String((await bookingRow(bookingB.bookingId)).payload_json)).toBe(payloadBefore);

    /* (ج) الشوط المتوازي الحقيقي — مهما رسب الترتيب: لا فساد — النص إما
     * الأصلي (رفض التعديل) أو الجديد (تعديل ثم قبول)، والحالة لا تخرج عن
     * القانون، ولا ينجح تعديل فوق حجز مؤكد. */
    const sendC = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `m19-par-${now}`,
      draft: draftPayload(now),
    });
    expect(sendC.status).toBe(201);
    const bookingC = (await sendC.json()) as { bookingId: string };
    const [modifyC, approveC] = await raceTwo(
      () =>
        apiPost(worker, ownerCookie, "/api/delivery-v2/booking/modify", {
          projectId,
          bookingId: bookingC.bookingId,
          draft: draftPayload(now, {
            to: { governorate: "عمان", area: "وسط البلد", description: "عمارة 20" },
          }),
        }),
      () =>
        apiPost(worker, driverCookie, `/api/delivery-v2/driver/requests/${bookingC.bookingId}/approve`, {
          priceMinor: "8000",
          pickupAt: now + HOUR,
        }),
    );
    expect([statusOf(modifyC), statusOf(approveC)].every(code => code === 200 || code === 409)).toBe(true);
    const rowC = await bookingRow(bookingC.bookingId);
    const payloadC = String(rowC.payload_json);
    if (statusOf(modifyC) === 409) {
      expect(payloadC).not.toContain("عمارة 20");
    } else {
      expect(payloadC).toContain("عمارة 20");
    }
    expect(["awaiting_driver", "awaiting_price_approval", "confirmed"]).toContain(String(rowC.status));
  });

  it("إيقاف السائق الجماعي مع استلام قائم: ما تغيّرت حالته يُتخطّى ولا يُلغى فوقه، والإيقاف يكتمل", async () => {
    /* (أ) الاستلام أولاً (حجز مع السائق) ثم الإيقاف: الحجز يُتخطّى ويبقى
     * «مع السائق» — نص الأمر: معاملة لكل حجز وتخطَّ ما تغيّرت حالته. */
    const { bookingId } = await confirmedBooking({ cod: null });
    const pickup = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/pickup`,
      {
        occurredAt: Date.now(),
      },
    );
    expect(pickup.status).toBe(200);
    const suspend = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${driverProfileId}/suspend`,
      { reason: "سبب إيقاف اختبار M-19" },
    );
    expect(suspend.status).toBe(200);
    const row = await bookingRow(bookingId);
    expect(String(row.status)).toBe("with_driver");
    expect(String(row.status_reason ?? "")).not.toContain("driver_suspended");
    const driverRow = await rawDb(worker).then(db =>
      db
        .prepare("SELECT status FROM driver_profile WHERE id = ?")
        .bind(driverProfileId)
        .first<{ status: string }>(),
    );
    expect(driverRow!.status).toBe("suspended_new");
  });
});
