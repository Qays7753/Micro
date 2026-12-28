/**
 * Delivery v2 part 4أ acceptance (delivery plan part 4أ — خطة التنفيذ
 * §المرحلة 4/الجزء 4أ): real workerd over the real PostgreSQL target,
 * exercising the second-batch cycle end to end.
 *
 * Covered (each with its spec source):
 *  - the flag posture: every 4أ route fails closed while the flag is off.
 *  - G-08: owner proposes a price change on a confirmed booking and the
 *    driver accepts (the agreed fare updates, one-open-proposal 409, the
 *    proposer cannot answer, both notifications land); the driver proposes
 *    a schedule and the owner rejects (the first agreement stays);
 *    the return-fare variant (قرار 19) after «أرجعت الغرض» inside the 48h
 *    window; and ر-ص7: closing the booking drops the open proposal with a
 *    log line and no notification.
 *  - D-07 «وافق على الكل»: two same-project same-day requests with one
 *    pickup time — the matching price confirms directly and the other moves
 *    to price approval.
 *  - O-03 «أريد سائقاً لهذا الطريق»: recorded always, duplicate window,
 *    the invalid pairs rejected, and the administration notified.
 *  - O-14 «من يوصّل الطلب؟»: favorites and recent with the route price,
 *    unavailable and self excluded.
 *  - A-10: the rating-objection decision (remove) resolves the admin case,
 *    marks the rating not-counted, and notifies both parties.
 *  - A-11: the repeat-flags list threshold and ignore-until-new-signal.
 *  - A-12: the documents list (expired and expiring) ordered.
 *  - A-13: the route-requests aggregation with its day chips.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { pngBytes } from "./mediaBytes.ts";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
let worker: WorkerInstance;
let ownerCookie: string;
let driverCookie: string;
let secondDriverCookie: string;
let adminCookie: string;
let driverProfileId: string;
let secondDriverProfileId: string;
let projectId: string;
let ownerId: string;
let driverIdentityId: string;
let secondDriverIdentityId: string;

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

/** مشترك: تجهيز ملف سائق كامل مقبول (خط ثابت عمان←الزرقاء وسعر الخط 8000). */
async function prepareDriverProfile(
  cookie: string,
  identityId: string,
  displayName: string,
  plate: string,
): Promise<string> {
  const photo = await worker.fetch("/api/media?purpose=driver_photo", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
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
        cookie,
      },
      body: pngBytes([1, 2, 3, 4]),
    });
    const body = (await res.json()) as { media: { id: string } };
    evidenceMap[category] = body.media.id;
  }
  const steps: Record<number, Record<string, unknown>> = {
    1: {
      displayName,
      phone: "962790123456",
      nationalIdNo: Math.floor(Math.random() * 1e10)
        .toString()
        .padStart(10, "0"),
      photoMediaId: photoId,
    },
    2: { vehicleType: "sedan", plateNo: plate },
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
    6: {
      routes: [{ fromGovernorate: "عمان", toGovernorates: ["الزرقاء"], days: ["sat"], pickupTime: "09:00" }],
    },
    7: { fullDayEnabled: true, fullDayPriceMinor: "25000" },
  };
  for (const step of [1, 2, 3, 4, 5, 6, 7]) {
    const res = await apiPost(worker, cookie, "/api/delivery-v2/driver/step", {
      step,
      data: steps[step],
    });
    expect(res.status).toBe(201);
  }
  const submit = await apiPost(worker, cookie, "/api/delivery-v2/driver/submit", {
    consentMicro: true,
    consentPersonal: true,
  });
  expect(submit.status).toBe(201);
  const db = await rawDb(worker);
  const profileRow = await db
    .prepare("SELECT id FROM driver_profile WHERE identity_id = ?")
    .bind(identityId)
    .first<{ id: string }>();
  const driverId = String(profileRow!.id);
  const evidenceRows = await db
    .prepare("SELECT id FROM driver_evidence WHERE driver_profile_id = ?")
    .bind(driverId)
    .all<{ id: string }>();
  const evidence = evidenceRows.results.map(row => ({
    evidenceId: row.id,
    accepted: true,
    expiresAt: Date.now() + 365 * DAY,
  }));
  const accept = await apiPost(
    worker,
    adminCookie,
    `/api/admin/delivery-v2/applications/${driverId}/accept`,
    {
      evidence,
      confirmCalled: true,
    },
  );
  expect(accept.status).toBe(200);
  return driverId;
}

beforeAll(async () => {
  worker = await startWorker();
  const owner = await signInAs(worker, { sub: "dv2a-owner", email: "dv2a-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "dv2a-admin", email: "dv2a-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "dv2a-driver", email: "dv2a-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const secondDriver = await signInAs(worker, {
    sub: "dv2a-driver2",
    email: "dv2a-driver2@example.test",
  });
  secondDriverCookie = secondDriver.cookieHeader;
  const db = await rawDb(worker);
  ownerId = await identityIdByEmail(db, "dv2a-owner@example.test");
  driverIdentityId = await identityIdByEmail(db, "dv2a-driver@example.test");
  secondDriverIdentityId = await identityIdByEmail(db, "dv2a-driver2@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("dv2a-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await enableDeliveryV2();
  driverProfileId = await prepareDriverProfile(driverCookie, driverIdentityId, "أحمد الخطيب", "12-20001");
  secondDriverProfileId = await prepareDriverProfile(
    secondDriverCookie,
    secondDriverIdentityId,
    "سامر العمري",
    "12-20002",
  );
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع قيس" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 للاختبار",
  });
  expect(consent.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

async function notificationsOf(
  cookie: string,
): Promise<{ type: string; payload: Record<string, unknown> | null }[]> {
  const response = await apiGet(worker, cookie, "/api/notifications");
  const body = (await response.json()) as {
    notifications: { type: string; payload: Record<string, unknown> | null }[];
  };
  return body.notifications;
}

function draftPayload(now: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر", phone: "962790123456" },
    readyFrom: now,
    arrivalStart: now,
    arrivalEnd: now + 5 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
    ...overrides,
  };
}

/** إرسال طلب (awaiting_driver) لسائق محدد — سعر الخط 8000 يثبَّت لحظة الإرسال. */
async function sentBooking(
  driverId: string,
  arrivalStart: number,
): Promise<{ bookingId: string; bookingNo: number }> {
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId: driverId,
    draftId: `dft-4a-${driverId}-${arrivalStart}-${Math.random().toString(16).slice(2, 8)}`,
    draft: draftPayload(arrivalStart, {
      readyFrom: arrivalStart,
      arrivalStart,
      arrivalEnd: arrivalStart + 5 * HOUR,
    }),
  });
  expect(send.status).toBe(201);
  return (await send.json()) as { bookingId: string; bookingNo: number };
}

/** إرسال + موافقة السائق بالسعر المطابق (تأكيد مباشر) بنافذة مستقبلية. */
async function confirmedBooking(driverId: string): Promise<{ bookingId: string; bookingNo: number }> {
  const now = Date.now();
  const booking = await sentBooking(driverId, now + 2 * DAY);
  const approve = await apiPost(
    worker,
    driverId === driverProfileId ? driverCookie : secondDriverCookie,
    `/api/delivery-v2/driver/requests/${booking.bookingId}/approve`,
    { priceMinor: "8000", pickupAt: now + 2 * DAY },
  );
  expect(approve.status).toBe(200);
  return booking;
}

async function bookingRow(bookingId: string): Promise<Record<string, unknown>> {
  const db = await rawDb(worker);
  const row = await db.prepare("SELECT * FROM delivery_booking WHERE id = ?").bind(bookingId).first();
  if (row === null) throw new Error("booking not found");
  return row;
}

async function proposalRows(bookingId: string): Promise<Record<string, unknown>[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT * FROM delivery_proposal WHERE booking_id = ?")
    .bind(bookingId)
    .all<Record<string, unknown>>();
  return rows.results;
}

async function bookingEvents(bookingId: string): Promise<{ event_type: string }[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT event_type FROM delivery_booking_event WHERE booking_id = ? ORDER BY id")
    .bind(bookingId)
    .all<{ event_type: string }>();
  return rows.results;
}

describe("ديليفري v2 — الجزء 4أ: الدفعة الثانية", () => {
  it("المفتاح مغلق: مسارات الأطراف فاشلة مغلقة؛ ومسارات الإدارة تعمل (أ.9)", async () => {
    const db = await rawDb(worker);
    await putSetting(db, "delivery_v2", false, "test", 1);
    const closedProposal = await apiPost(worker, ownerCookie, "/api/delivery-v2/bookings/bk-x/proposal", {
      fareMinor: "9000",
    });
    expect(closedProposal.status).toBe(503);
    const closedAnswer = await apiPost(
      worker,
      ownerCookie,
      "/api/delivery-v2/bookings/bk-x/proposal-answer",
      { decision: "accept" },
    );
    expect(closedAnswer.status).toBe(503);
    const closedApproveAll = await apiPost(
      worker,
      driverCookie,
      "/api/delivery-v2/driver/requests/approve-all",
      {
        items: [],
        pickupAt: 1,
      },
    );
    expect(closedApproveAll.status).toBe(503);
    const closedRouteRequest = await apiPost(worker, ownerCookie, "/api/delivery-v2/route-request", {
      projectId,
      fromGovernorate: "عمان",
      toGovernorate: "إربد",
    });
    expect(closedRouteRequest.status).toBe(503);
    const closedPicker = await apiGet(
      worker,
      ownerCookie,
      `/api/delivery-v2/driver-picker?projectId=${projectId}`,
    );
    expect(closedPicker.status).toBe(503);
    /* أ.9 (لوحة الإدارة — D-008): الإدارة لا تمر على المفتاح — القرار
     * الإداري على حالة مجهولة صار 404 صادقاً (فحص المدير ناجح ثم الحالة
     * غير موجودة) لا 503 مفتاحاً. */
    const closedDecision = await apiPost(
      worker,
      adminCookie,
      "/api/admin/delivery-v2/cases/cs-x/rating-decision",
      { decision: "remove", note: "..." },
    );
    expect(closedDecision.status).toBe(404);
    const closedFlags = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/flags");
    expect(closedFlags.status).toBe(200);
    /* بقية مسارات الإدارة (أ.9): كلها تعمل والمفتاح مغلق — التجاهل بلا
     * معرف سائق يُرفض 400 صادقاً لا 503 مفتاحاً. */
    const closedIgnore = await apiPost(worker, adminCookie, "/api/admin/delivery-v2/flags/ignore", {
      side: "driver",
    });
    expect(closedIgnore.status).toBe(400);
    const closedDocuments = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/documents");
    expect(closedDocuments.status).toBe(200);
    const closedRouteRequests = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/route-requests");
    expect(closedRouteRequests.status).toBe(200);
    await enableDeliveryV2();
  });

  it("G-08: المشروع يقترح سعراً والسائق يقبل — الأجرة تتحدث، والاقتراح الوحيد والرد من المقابل حصراً، والإشعارات تصل", async () => {
    const booking = await confirmedBooking(driverProfileId);
    /* السعر نفسه الحالي مرفوض قبل أي اقتراح مفتوح («اكتب سعراً غير الحالي»). */
    const same = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal`,
      {
        fareMinor: "8000",
      },
    );
    expect(same.status).toBe(400);
    const create = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal`,
      {
        fareMinor: "9000",
      },
    );
    expect(create.status).toBe(200);
    const proposal = (await create.json()) as {
      proposal: { kind: string; fromSide: string; proposedFareMinor: string | null };
    };
    expect(proposal.proposal.kind).toBe("price");
    expect(proposal.proposal.fromSide).toBe("owner");
    expect(proposal.proposal.proposedFareMinor).toBe("9000");
    /* ر-ص7: اقتراح واحد مفتوح — الثاني مرفوض 409. */
    const second = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal`,
      {
        fareMinor: "9500",
      },
    );
    expect(second.status).toBe(409);
    /* المقترِح لا يرد على اقتراحه. */
    const selfAnswer = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal-answer`,
      { decision: "accept" },
    );
    expect(selfAnswer.status).toBe(403);
    /* القسم المفتوح يظهر لطرفي القراءة. */
    const driverView = await apiGet(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${booking.bookingId}`,
    );
    const driverBody = (await driverView.json()) as { booking: { openProposal: { kind: string } | null } };
    expect(driverBody.booking.openProposal?.kind).toBe("price");
    const answer = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal-answer`,
      { decision: "accept" },
    );
    expect(answer.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(String(row.agreed_fare_minor)).toBe("9000");
    /* الحالة المؤكدة باقية والرد مرة واحدة. */
    const answeredAgain = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal-answer`,
      { decision: "accept" },
    );
    /* تحديث موثّق (M-19/M-37، أمر 26/12/2026): الرد صار داخل قفل الحجز —
     * الرد الثاني (متوازياً أو بعده) يرى الاقتراح مُجاباً فيأخذ 409
     * already_answered بعقد SYS-72 نفسه، لا 404 «لا اقتراح» — عقد السباق
     * الموثق في 3.3 هو الأقدم والأشمل، وتغييره تغيير سلوك غير مطلوب. */
    expect(answeredAgain.status).toBe(409);
    const answeredAgainBody = (await answeredAgain.json()) as { error: { code: string } };
    expect(answeredAgainBody.error.code).toBe("already_answered");
    /* §12.2/12.3: وصل للسائق «اقترح {الطرف} تغيير السعر» ووصل للمشروع الرد. */
    const driverNotes = await notificationsOf(driverCookie);
    expect(driverNotes.some(n => n.type === "dv2_d_proposal_received")).toBe(true);
    const ownerNotes = await notificationsOf(ownerCookie);
    expect(ownerNotes.some(n => n.type === "dv2_o_proposal_answered_yes")).toBe(true);
  });

  it("G-08: السائق يقترح موعداً والمشروع يرفض — الاتفاق الأول يبقى حرفياً", async () => {
    const booking = await confirmedBooking(driverProfileId);
    const now = Date.now();
    const arrivalStart = now + 3 * DAY;
    const arrivalEnd = arrivalStart + 4 * HOUR;
    const create = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal`,
      {
        arrivalStart,
        arrivalEnd,
      },
    );
    expect(create.status).toBe(200);
    const answer = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal-answer`,
      { decision: "reject" },
    );
    expect(answer.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(Number(row.arrival_start)).not.toBe(arrivalStart);
    const proposals = await proposalRows(booking.bookingId);
    expect(String(proposals[0].status)).toBe("rejected");
    const ownerNotes = await notificationsOf(ownerCookie);
    expect(ownerNotes.some(n => n.type === "dv2_o_proposal_received")).toBe(true);
    const driverNotes = await notificationsOf(driverCookie);
    expect(driverNotes.some(n => n.type === "dv2_d_proposal_answered_no")).toBe(true);
  });

  it("قرار 19 — أجرة الإرجاع: بعد «أرجعت الغرض» وضمن 48 ساعة، اقتراح السائق وقبول المشروع يحدّثان الأجرة المسجّلة", async () => {
    const booking = await confirmedBooking(driverProfileId);
    const now = Date.now();
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`, {
      occurredAt: now - 2 * HOUR,
    });
    /* الإرجاع يتطلب «تعذّر» (11.4) أولاً — الدورة الصادقة للورقة D-10.4. */
    const fail = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/fail`,
      {
        reasonKey: "car_problem",
        occurredAt: now - 90 * 60 * 1000,
      },
    );
    expect(fail.status).toBe(200);
    const returned = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/return`,
      {
        occurredAt: now - 30 * 60 * 1000,
      },
    );
    expect(returned.status).toBe(200);
    /* النسخة للسائق وحده — المشروع مرفوض 403. */
    const ownerTry = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal`,
      { returnFare: true, fareMinor: "6000" },
    );
    expect(ownerTry.status).toBe(403);
    const create = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal`,
      {
        returnFare: true,
        fareMinor: "6000",
      },
    );
    expect(create.status).toBe(200);
    const proposal = (await create.json()) as { proposal: { kind: string; expiresAt: number | null } };
    expect(proposal.proposal.kind).toBe("return_fare");
    expect(proposal.proposal.expiresAt).not.toBeNull();
    const answer = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal-answer`,
      { decision: "accept" },
    );
    expect(answer.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(String(row.agreed_fare_minor)).toBe("6000");
  });

  it("ر-ص7: إغلاق الحجز يسقط الاقتراح المفتوح بسطر في السجل بلا إشعار", async () => {
    const booking = await confirmedBooking(driverProfileId);
    const create = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/proposal`,
      {
        fareMinor: "9000",
      },
    );
    expect(create.status).toBe(200);
    const ownerNotesBefore = (await notificationsOf(ownerCookie)).filter(
      n => n.type === "dv2_o_proposal_answered",
    ).length;
    const cancel = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/cancel`,
      {
        projectId,
        mode: "after_confirm",
        reasonKey: "schedule_changed",
      },
    );
    expect(cancel.status).toBe(200);
    const proposals = await proposalRows(booking.bookingId);
    expect(String(proposals[0].status)).toBe("dropped");
    const events = await bookingEvents(booking.bookingId);
    expect(events.some(e => e.event_type === "proposal_dropped")).toBe(true);
    const ownerNotesAfter = (await notificationsOf(ownerCookie)).filter(
      n => n.type === "dv2_o_proposal_answered",
    ).length;
    expect(ownerNotesAfter).toBe(ownerNotesBefore);
  });

  it("D-07 «وافق على الكل»: طلبان للمشروع نفسه في اليوم نفسه بوقت جلب واحد — المطابق يتأكد والآخر بانتظار المشروع", async () => {
    const now = Date.now();
    const b1 = await sentBooking(driverProfileId, now + 2 * DAY);
    const b2 = await sentBooking(driverProfileId, now + 2 * DAY + 2 * HOUR);
    /* داخل تقاطع الحدود: أقصى جاهز_من (b2) إلى أدنى نهاية_وصول (b1). */
    const pickup = now + 2 * DAY + 3 * HOUR;
    const approveAll = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/requests/approve-all", {
      items: [
        { bookingId: b1.bookingId, priceMinor: "8000" },
        { bookingId: b2.bookingId, priceMinor: "9000" },
      ],
      pickupAt: pickup,
    });
    expect(approveAll.status).toBe(200);
    const body = (await approveAll.json()) as {
      results: { bookingId: string; bookingNo: number; confirmedDirectly: boolean }[];
    };
    const byId = new Map(body.results.map(r => [r.bookingId, r.confirmedDirectly]));
    expect(byId.get(b1.bookingId)).toBe(true);
    expect(byId.get(b2.bookingId)).toBe(false);
    const row1 = await bookingRow(b1.bookingId);
    const row2 = await bookingRow(b2.bookingId);
    expect(String(row1.status)).toBe("confirmed");
    expect(String(row2.status)).toBe("awaiting_price_approval");
    expect(Number(row1.pickup_at)).toBe(pickup);
    expect(Number(row2.pickup_at)).toBe(pickup);
    /* السائق غير صاحب الطلب مرفوض. */
    const notYours = await apiPost(
      worker,
      secondDriverCookie,
      "/api/delivery-v2/driver/requests/approve-all",
      {
        items: [{ bookingId: b1.bookingId, priceMinor: "8000" }],
        pickupAt: pickup,
      },
    );
    expect(notYours.status).toBe(403);
  });

  it("O-03 «أريد سائقاً لهذا الطريق»: يسجّل دائماً ويخطر الإدارة، والتكرار داخل النافذة، والزوج الواحد واليوم غير الصحيح مرفوضان", async () => {
    const first = await apiPost(worker, ownerCookie, "/api/delivery-v2/route-request", {
      projectId,
      fromGovernorate: "عمان",
      toGovernorate: "إربد",
      dayOfWeek: "sat",
    });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { duplicate: boolean }).duplicate).toBe(false);
    const second = await apiPost(worker, ownerCookie, "/api/delivery-v2/route-request", {
      projectId,
      fromGovernorate: "عمان",
      toGovernorate: "إربد",
    });
    expect(second.status).toBe(200);
    expect(((await second.json()) as { duplicate: boolean }).duplicate).toBe(true);
    const sameGov = await apiPost(worker, ownerCookie, "/api/delivery-v2/route-request", {
      projectId,
      fromGovernorate: "عمان",
      toGovernorate: "عمان",
    });
    expect(sameGov.status).toBe(400);
    const badDay = await apiPost(worker, ownerCookie, "/api/delivery-v2/route-request", {
      projectId,
      fromGovernorate: "عمان",
      toGovernorate: "إربد",
      dayOfWeek: "holiday",
    });
    expect(badDay.status).toBe(400);
    const adminNotes = await notificationsOf(adminCookie);
    expect(adminNotes.filter(n => n.type === "dv2_a_route_request").length).toBeGreaterThanOrEqual(2);
  });

  it("O-14 «من يوصّل الطلب؟»: المفضلون واستعملتهم مؤخراً بسعر الطريق، بلا غير المتاحين", async () => {
    /* حجز مع السائق الثاني يملأ «استعملتهم مؤخراً» قبل قراءة القائمة. */
    await sentBooking(secondDriverProfileId, Date.now() + 3 * DAY);
    /* مفضلة: السائق الأول؛ مستعمل حديثاً: السائق الثاني. */
    const favorite = await apiPost(worker, ownerCookie, "/api/delivery-v2/directory/favorite", {
      projectId,
      driverProfileId,
      favorite: true,
    });
    expect(favorite.status).toBe(200);
    const picker = await apiGet(
      worker,
      ownerCookie,
      `/api/delivery-v2/driver-picker?projectId=${projectId}&from=عمان&to=الزرقاء`,
    );
    expect(picker.status).toBe(200);
    const body = (await picker.json()) as {
      favorites: { driverProfileId: string; routePriceMinor: string | null }[];
      recent: { driverProfileId: string; routePriceMinor: string | null }[];
    };
    expect(body.favorites.some(f => f.driverProfileId === driverProfileId)).toBe(true);
    const fav = body.favorites.find(f => f.driverProfileId === driverProfileId);
    expect(fav?.routePriceMinor).toBe("8000");
    expect(body.recent.some(r => r.driverProfileId === secondDriverProfileId)).toBe(true);
    expect(body.favorites.every(f => f.driverProfileId !== secondDriverProfileId)).toBe(true);
    /* الدليل نفسه بالطريق المعكوس يعطي الزوج الموحد نفسه (D-02.5). */
    const reverse = await apiGet(
      worker,
      ownerCookie,
      `/api/delivery-v2/driver-picker?projectId=${projectId}&from=الزرقاء&to=عمان`,
    );
    const reverseBody = (await reverse.json()) as {
      favorites: { driverProfileId: string; routePriceMinor: string | null }[];
    };
    const reverseFav = reverseBody.favorites.find(f => f.driverProfileId === driverProfileId);
    expect(reverseFav?.routePriceMinor).toBe("8000");
  });

  it("A-10: قرار الإدارة على اعتراض التقييم (أزل من المعدّل) يحل الحالة ويعلّم التقييم ويخطر الطرفين", async () => {
    /* حجز مكتمل بتقييم نجمة واحدة بسبب، ثم اعتراض السائق. */
    const now = Date.now();
    const booking = await confirmedBooking(driverProfileId);
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`, {
      occurredAt: now - HOUR,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${booking.bookingId}/deliver`, {
      occurredAt: now - 30 * 60 * 1000,
    });
    const confirm = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/confirm`,
      { projectId },
    );
    expect(confirm.status).toBe(200);
    const rate = await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}/rating`, {
      stars: 1,
      reasonKey: "late",
    });
    expect(rate.status).toBe(200);
    const object = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/object-rating`,
      {},
    );
    expect(object.status).toBe(200);
    const db = await rawDb(worker);
    const caseRow = await db
      .prepare(
        "SELECT id FROM delivery_admin_case WHERE kind = 'rating_objection' AND booking_id = ? AND resolved_at IS NULL",
      )
      .bind(booking.bookingId)
      .first<{ id: string }>();
    expect(caseRow).not.toBeNull();
    /* الملاحظة القصيرة مرفوضة (إلزامية 3-300). */
    const shortNote = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/cases/${caseRow!.id}/rating-decision`,
      { decision: "remove", note: "ا" },
    );
    expect(shortNote.status).toBe(400);
    const decide = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/cases/${caseRow!.id}/rating-decision`,
      { decision: "remove", note: "ثبت التأخير من ناحية السائق بحسب الجدول." },
    );
    expect(decide.status).toBe(200);
    const ratingRow = await db
      .prepare(
        "SELECT objection_removed, objection_resolved_at, objection_note FROM delivery_rating WHERE booking_id = ?",
      )
      .bind(booking.bookingId)
      .first<Record<string, unknown>>();
    expect(Number(ratingRow!.objection_removed)).toBe(1);
    expect(ratingRow!.objection_resolved_at).not.toBeNull();
    const resolved = await db
      .prepare("SELECT resolved_at FROM delivery_admin_case WHERE id = ?")
      .bind(caseRow!.id)
      .first<{ resolved_at: number | null }>();
    expect(resolved!.resolved_at).not.toBeNull();
    const ownerNotes = await notificationsOf(ownerCookie);
    expect(ownerNotes.some(n => n.type === "dv2_o_admin_decision")).toBe(true);
    const driverNotes = await notificationsOf(driverCookie);
    expect(driverNotes.some(n => n.type === "dv2_d_admin_decision")).toBe(true);
  });

  it("A-11: الإشارات المتكررة عند العتبة (3 خلال 30 يوماً) تظهر للإدارة، و«تجاهل» يخفيها حتى إشارة جديدة", async () => {
    const db = await rawDb(worker);
    /* ثلاث إشارات سائق حقيقية خلال 30 يوماً (بزجاج مباشر: القائمة تجميع
     * دفتري — إنشاء إشارات حقيقية ثلاث يتطلب ثلاثة تقييمات منخفضة كاملة).
     * العزل: الإشارات تُزرع على السائق الثاني المخصص (صفر إشارات سابقة
     * له في الملف) — السائق الأول تراكمت له إشارتان من الاختبارات
     * الأسبق في نفس ملف القاعدة (delivery_failed من قرار 19 وlow_rating
     * من A-10) فثبات العدد 3 لا يتحقق عليه. */
    for (let i = 0; i < 3; i += 1) {
      await db
        .prepare(
          "INSERT INTO delivery_flag (id, side, driver_profile_id, kind, reason, created_at) VALUES (?, 'driver', ?, 'low_rating', 'تأخير متكرر', ?)",
        )
        .bind(`flg-4a-${Date.now()}-${i}`, secondDriverProfileId, Date.now() - i * HOUR)
        .run();
    }
    const flags = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/flags");
    expect(flags.status).toBe(200);
    const body = (await flags.json()) as {
      flags: { side: string; driverProfileId: string | null; flags: number; bookings: number }[];
    };
    const mine = body.flags.find(f => f.driverProfileId === secondDriverProfileId);
    expect(mine).toBeDefined();
    expect(mine!.flags).toBe(3);
    const ignore = await apiPost(worker, adminCookie, "/api/admin/delivery-v2/flags/ignore", {
      side: "driver",
      driverProfileId: secondDriverProfileId,
    });
    expect(ignore.status).toBe(200);
    expect(((await ignore.json()) as { ignored: number }).ignored).toBe(3);
    const after = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/flags");
    const afterBody = (await after.json()) as { flags: { driverProfileId: string | null }[] };
    expect(afterBody.flags.some(f => f.driverProfileId === secondDriverProfileId)).toBe(false);
    /* ثلاث إشارات جديدة تعيد الصف للقائمة (التجاهل حتى إشارة جديدة، والعتبة للمجموع الجاري). */
    for (let i = 0; i < 3; i += 1) {
      await db
        .prepare(
          "INSERT INTO delivery_flag (id, side, driver_profile_id, kind, reason, created_at) VALUES (?, 'driver', ?, 'low_rating', 'إشارة جديدة', ?)",
        )
        .bind(`flg-4a-new-${Date.now()}-${i}`, secondDriverProfileId, Date.now() + i * 1000)
        .run();
    }
    const again = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/flags");
    const againBody = (await again.json()) as { flags: { driverProfileId: string | null; flags: number }[] };
    const returned = againBody.flags.find(f => f.driverProfileId === secondDriverProfileId);
    expect(returned).toBeDefined();
    expect(returned!.flags).toBe(3);
  });

  it("A-12: قائمة الوثائق — المنتهية وتنتهي خلال 30 يوماً بالأقرب أولاً", async () => {
    const db = await rawDb(worker);
    const evidenceRows = await db
      .prepare("SELECT id FROM driver_evidence WHERE driver_profile_id = ? LIMIT 2")
      .bind(secondDriverProfileId)
      .all<{ id: string }>();
    const [first, second] = evidenceRows.results;
    await db
      .prepare("UPDATE driver_evidence SET expires_at = ? WHERE id = ?")
      .bind(Date.now() - DAY, first.id)
      .run();
    await db
      .prepare("UPDATE driver_evidence SET expires_at = ? WHERE id = ?")
      .bind(Date.now() + 10 * DAY, second.id)
      .run();
    const documents = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/documents");
    expect(documents.status).toBe(200);
    const body = (await documents.json()) as {
      documents: {
        evidenceId: string;
        driverNo: number | null;
        expired: boolean;
        expiresAt: number;
        category: string;
      }[];
    };
    const expired = body.documents.find(d => d.evidenceId === first.id);
    const expiring = body.documents.find(d => d.evidenceId === second.id);
    expect(expired?.expired).toBe(true);
    expect(expiring?.expired).toBe(false);
    expect(expired!.expiresAt).toBeLessThan(expiring!.expiresAt);
  });

  it("A-13: طلبات الطرق مجمّعة بالطريق برقائق أيامها وعدد مشاريعها", async () => {
    const rows = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/route-requests");
    expect(rows.status).toBe(200);
    const body = (await rows.json()) as {
      routeRequests: {
        fromGovernorate: string;
        toGovernorate: string;
        requests: number;
        projects: number;
        days: { day: string | null; count: number }[];
        lastRequestAt: number;
        driversOnRoute: number;
      }[];
    };
    const ammanIrbid = body.routeRequests.find(
      r => r.fromGovernorate === "عمان" && r.toGovernorate === "إربد",
    );
    expect(ammanIrbid).toBeDefined();
    expect(ammanIrbid!.requests).toBeGreaterThanOrEqual(2);
    expect(ammanIrbid!.projects).toBe(1);
    expect(ammanIrbid!.days.some(d => d.day === "sat" && d.count === 1)).toBe(true);
    expect(ammanIrbid!.days.some(d => d.day === null && d.count === 1)).toBe(true);
  });
});
