/**
 * M-37 (أمر حماية البيانات والتوصيل 26/12/2026): السعر يتغيّر بعد التسليم
 * — القبول حرفياً: «الرد بعد التسليم 409 برسالة واضحة، والأجرة والصافي لا
 * يتغيران، والاقتراح dropped. وأجرة الإرجاع ما زالت تعمل خلال نافذتها.»
 *
 * السيناريو المُصلَح (من الأمر): اقتراح سعر قديم يبقى مفتوحاً فوق حجز
 * مُسلَّم ومال مُسلَّم — قَبِله صاحب المشروع فتغيّر الصافي بعد التسليم.
 * اليوم: التسليم (وتأكيد الوصول والانتقال إلى الإدارة والإلغاء) يسقط
 * الاقتراح المفتوح (ر-ص7)، والرد مسموح فقط في الحالات المسموحة بعد قفل
 * الحجز وقبل تغيير حالة الاقتراح.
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
let ownerIdentityId: string;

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
    1: { displayName: "سائق سبعة", phone: "962790123456", nationalIdNo: "1000000077", photoMediaId: photoId },
    2: { vehicleType: "sedan", plateNo: "12-10077" },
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
  const owner = await signInAs(worker, { sub: "m37-owner", email: "m37-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "m37-admin", email: "m37-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "m37-driver", email: "m37-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  driverIdentityId = await identityIdByEmail(db, "m37-driver@example.test");
  ownerIdentityId = await identityIdByEmail(db, "m37-owner@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("m37-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع سبعة" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس سبعة",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 لاختبار سبعة",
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
    contactPerson: { name: "سامر سبعة", phone: "962790123456" },
    /* M-39 (أمر 26/12/2026): بداية الوصول بعد الآن — النافذة الموحدة
     * ترفض البداية الماضية/الحاضرة عند الإرسال. */
    readyFrom: now,
    arrivalStart: now + 2 * HOUR,
    arrivalEnd: now + 6 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod,
    notes: null,
  };
}

/** حجز مؤكد مع مبلغ تحصيل، ثم استلام السائق — جاهز لسيناريو «التسليم فوق
 *  اقتراح قديم». */
async function pickedUpBookingWithCod(): Promise<string> {
  const now = Date.now();
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `m37-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft: draftPayload(now, { amountMinor: "30000", fareMode: "owner_pays" }),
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
  const pickup = await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${bookingId}/pickup`, {
    occurredAt: Date.now(),
  });
  expect(pickup.status).toBe(200);
  return bookingId;
}

async function bookingFacts(
  bookingId: string,
): Promise<{ fare: string; cod: string | null; proposal: string }> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT agreed_fare_minor, cod_received_minor FROM delivery_booking WHERE id = ?")
    .bind(bookingId)
    .first<{ agreed_fare_minor: string; cod_received_minor: string | null }>();
  const proposal = await db
    .prepare("SELECT status FROM delivery_proposal WHERE booking_id = ? ORDER BY created_at DESC LIMIT 1")
    .bind(bookingId)
    .first<{ status: string }>();
  return {
    fare: String(row!.agreed_fare_minor),
    cod: row!.cod_received_minor === null ? null : String(row!.cod_received_minor),
    proposal: proposal === null ? "" : proposal.status,
  };
}

describe("M-37 — الاقتراح القديم لا يُقبل بعد التسليم", () => {
  it("التسليم يسقط الاقتراح المفتوح، والرد بعده 409 والأجرة والصافي لا يتغيران، والاقتراح dropped", async () => {
    const bookingId = await pickedUpBookingWithCod();
    /* اقتراح سعر قديم مفتوح من السائق (يغيّر الأجرة إلى 5000 لو قُبل). */
    const propose = await apiPost(worker, driverCookie, `/api/delivery-v2/bookings/${bookingId}/proposal`, {
      fareMinor: "5000",
    });
    expect(propose.status).toBe(200);
    /* السائق يسلّم بغرض ومال: الصافي المسجل 27000 (30000 − الأجرة 8000
     * owner_pays) — الأرقام كما يفعلها الكود نفسه (codNetMinor). */
    const deliver = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/deliver`,
      {
        occurredAt: Date.now(),
        receivedMinor: "27000",
      },
    );
    expect(deliver.status).toBe(200);
    const beforeAnswer = await bookingFacts(bookingId);
    expect(beforeAnswer.fare).toBe("8000");
    expect(beforeAnswer.cod).toBe("27000");
    expect(beforeAnswer.proposal).toBe("dropped");
    /* قَبول الاقتراح القديم بعد التسليم: 409 برسالة واضحة. */
    const answer = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${bookingId}/proposal-answer`,
      {
        decision: "accept",
      },
    );
    expect(answer.status).toBe(409);
    const answerBody = (await answer.json()) as { error: { details: { reason?: string; message?: string } } };
    expect(answerBody.error.details.reason).toBe("proposal_states");
    /* الأجرة والصافي كما هما — لا يتغيران. */
    const afterAnswer = await bookingFacts(bookingId);
    expect(afterAnswer.fare).toBe("8000");
    expect(afterAnswer.cod).toBe("27000");
    expect(afterAnswer.proposal).toBe("dropped");
  });

  it("الرد قبل التسليم (الحالة مسموحة) يعمل كالمعتاد — الأجرة تتغير والاقتراح accepted", async () => {
    const bookingId = await pickedUpBookingWithCod();
    const propose = await apiPost(worker, driverCookie, `/api/delivery-v2/bookings/${bookingId}/proposal`, {
      fareMinor: "6000",
    });
    expect(propose.status).toBe(200);
    const answer = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${bookingId}/proposal-answer`,
      {
        decision: "accept",
      },
    );
    expect(answer.status).toBe(200);
    const facts = await bookingFacts(bookingId);
    expect(facts.fare).toBe("6000");
    expect(facts.proposal).toBe("accepted");
    /* التسليم بعد القبول يسقط المفتوح (لا شيء) ويكمل سليماً. */
    const deliver = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/deliver`,
      {
        occurredAt: Date.now(),
        receivedMinor: "27000",
      },
    );
    expect(deliver.status).toBe(200);
  });

  it("تأكيد الوصول (إغلاق «وصل») يسقط الاقتراح، والرد بعده 409 والأجرة لا تتغير", async () => {
    const bookingId = await pickedUpBookingWithCod();
    const propose = await apiPost(worker, driverCookie, `/api/delivery-v2/bookings/${bookingId}/proposal`, {
      fareMinor: "5000",
    });
    expect(propose.status).toBe(200);
    const now = Date.now();
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE delivery_booking SET arrival_start = ?, arrival_end = ? WHERE id = ?")
      .bind(now - 2 * HOUR, now + HOUR, bookingId)
      .run();
    const arrived = await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${bookingId}/arrived`, {
      projectId,
      amountMinor: "27000",
    });
    expect(arrived.status).toBe(200);
    const facts = await bookingFacts(bookingId);
    expect(facts.proposal).toBe("dropped");
    expect(facts.fare).toBe("8000");
    const answer = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${bookingId}/proposal-answer`,
      {
        decision: "accept",
      },
    );
    expect(answer.status).toBe(409);
    const after = await bookingFacts(bookingId);
    expect(after.fare).toBe("8000");
    expect(after.proposal).toBe("dropped");
  });
});
