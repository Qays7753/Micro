/**
 * Delivery v2 execution acceptance (delivery plan part 3ج — خطة التنفيذ
 * §المرحلة 3/الجزء 3ج): real workerd over the real PostgreSQL target,
 * exercising the execution/closure/money cycle end to end.
 *
 * Covered (each with its spec source):
 *  - the flag posture: every 3ج route fails closed while the flag is off.
 *  - the execution cycle: pickup with the DRIVER time (G-07 — the mark is
 *    the press time, not the arrival-at-server time, with bounds), delivery
 *    with the COD money half (استلمت المبلغ / لم أستلمه بـ11.5 وإشارة قرار
 *    20), failure with the 11.4 reason and its flag, return, and the
 *    owner's sheets (لم يحضر بعد الجلب+ساعة، وصل الغرض بقرار 6، الغرض لم
 *    يصل بقرار 5، هناك مشكلة، كل شيء سليم، استلمت المبلغ).
 *  - the settlement pair (ر-ص9): the balance closes only when BOTH pressed
 *    — either order — and O-15 lists positive and negative drivers (قرار 13)
 *    with the totals computed server-side.
 *  - no-show + objection + the administration decision (قرار 18 «ثبّت/ألغِ»)
 *    and «أغلق الحجز» with countedOn flags.
 *  - the scheduled tick's 3ج rules: no-show settle after 48h, auto-close of
 *    «وصل» after 24h (بلا إشعار بقرار 9) and its 4h reminder, «مؤكد بلا
 *    حركة» and the stuck transitions to with_admin, and the three driver
 *    reminders at Amman wall-clock times.
 *  - G-06 reports (both sides) inside the window and outside it (قرار 10),
 *  - A-16 notifications and the A-15 project read.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { runDeliveryScheduledTick } from "../application/delivery/scheduledTask.ts";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
let worker: WorkerInstance;
let ownerCookie: string;
let driverCookie: string;
let adminCookie: string;
let driverProfileId: string;
let projectId: string;
let ownerId: string;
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

async function prepareDriver(): Promise<void> {
  const photo = await worker.fetch("/api/media?purpose=driver_photo", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie: driverCookie },
    body: new Uint8Array([1, 2, 3, 4]),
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
      body: new Uint8Array([1, 2, 3, 4]),
    });
    const body = (await res.json()) as { media: { id: string } };
    evidenceMap[category] = body.media.id;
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
        { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3000" },
      ],
    },
    6: {
      routes: [{ fromGovernorate: "عمان", toGovernorates: ["الزرقاء"], days: ["sat"], pickupTime: "09:00" }],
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
  const owner = await signInAs(worker, { sub: "dv2c-owner", email: "dv2c-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "dv2c-admin", email: "dv2c-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "dv2c-driver", email: "dv2c-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  ownerId = await identityIdByEmail(db, "dv2c-owner@example.test");
  driverIdentityId = await identityIdByEmail(db, "dv2c-driver@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("dv2c-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await enableDeliveryV2();
  await prepareDriver();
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

/** إرسال + موافقة السائق بالسعر المطابق (تأكيد مباشر) بنافذة مستقبلية —
 * الأزمنة الماضية المطلوبة للاختبارات تُثبَّت مباشرة في الصف بعد التأكيد
 * (لا تمر المسودة: التحقق يتطلب نافذة مستقبلية وجلبًا داخلها). */
async function confirmedBooking(overrides: {
  cod?: { amountMinor: string; fareMode: "owner_pays" | "driver_deducts" } | null;
  arrivalStart?: number;
  arrivalEnd?: number;
  pickupAt?: number;
}): Promise<{ bookingId: string; bookingNo: number }> {
  const now = Date.now();
  const draft = draftPayload(now + 2 * DAY, {
    ...(overrides.cod === undefined ? {} : { cod: overrides.cod }),
    arrivalStart: now + 2 * DAY,
    arrivalEnd: now + 2 * DAY + 5 * HOUR,
  });
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `dft-3c-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft,
  });
  expect(send.status).toBe(201);
  const booking = (await send.json()) as { bookingId: string; bookingNo: number };
  const approve = await apiPost(
    worker,
    driverCookie,
    `/api/delivery-v2/driver/requests/${booking.bookingId}/approve`,
    { priceMinor: "8000", pickupAt: now + 2 * DAY },
  );
  expect(approve.status).toBe(200);
  const db = await rawDb(worker);
  const times: string[] = [];
  const values: unknown[] = [];
  if (overrides.pickupAt !== undefined) {
    times.push("pickup_at = ?");
    values.push(overrides.pickupAt);
  }
  if (overrides.arrivalStart !== undefined) {
    times.push("arrival_start = ?");
    values.push(overrides.arrivalStart);
  }
  if (overrides.arrivalEnd !== undefined) {
    times.push("arrival_end = ?");
    values.push(overrides.arrivalEnd);
  }
  if (times.length > 0) {
    await db
      .prepare(`UPDATE delivery_booking SET ${times.join(", ")} WHERE id = ?`)
      .bind(...values, booking.bookingId)
      .run();
  }
  return booking;
}

async function bookingRow(bookingId: string): Promise<Record<string, unknown>> {
  const db = await rawDb(worker);
  const row = await db.prepare("SELECT * FROM delivery_booking WHERE id = ?").bind(bookingId).first();
  if (row === null) throw new Error("booking not found");
  return row;
}

async function flagsOf(side: "driver" | "project"): Promise<{ kind: string; reason: string | null }[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT kind, reason FROM delivery_flag WHERE side = ?")
    .bind(side)
    .all<{ kind: string; reason: string | null }>();
  return rows.results;
}

async function openCases(): Promise<{ id: string; kind: string; booking_id: string }[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT id, kind, booking_id FROM delivery_admin_case WHERE resolved_at IS NULL")
    .all<{ id: string; kind: string; booking_id: string }>();
  return rows.results;
}

describe("ديليفري v2 — الجزء 3ج: التنفيذ والإغلاق والمال", () => {
  it("المفتاح مغلق: مسارات 3ج كلها فاشلة مغلقة (السائق والمال والإدارة)", async () => {
    const db = await rawDb(worker);
    await putSetting(db, "delivery_v2", false, "test", 1);
    const closedDriver = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/bookings/bk-x/pickup", {
      occurredAt: Date.now(),
    });
    expect(closedDriver.status).toBe(503);
    const closedMoney = await apiGet(worker, ownerCookie, "/api/delivery-v2/money/balances?projectId=p-x");
    expect(closedMoney.status).toBe(503);
    const closedCases = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/cases");
    expect(closedCases.status).toBe(503);
    await enableDeliveryV2();
  });

  it("دورة التنفيذ الكاملة بوقت الجهاز G-07: استلمت → وصّلت بمالها → كل شيء سليم، والمهلة تُحسب من وقت الضغط", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({
      cod: { amountMinor: "25000", fareMode: "driver_deducts" },
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
      pickupAt: now + HOUR,
    });
    // G-07: وقت الجهاز خارج الحدود المعقولة يُرفض صادقًا.
    const tooFuture = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`,
      {
        occurredAt: now + 30 * 60 * 1000,
      },
    );
    expect(tooFuture.status).toBe(400);
    const tooPast = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`,
      {
        occurredAt: now - 49 * HOUR,
      },
    );
    expect(tooPast.status).toBe(400);

    // الإرسال المتأخر بوقت الضغط الأصلي (المسافة بين الضغط والوصول دقائق).
    const deviceTime = now - 20 * 60 * 1000;
    const pickup = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`,
      {
        occurredAt: deviceTime,
      },
    );
    expect(pickup.status).toBe(200);
    const afterPickup = await bookingRow(booking.bookingId);
    expect(Number(afterPickup.pickup_recorded_at)).toBe(deviceTime); // «بوقته الأصلي» حرفيًا
    expect(String(afterPickup.status)).toBe("with_driver");
    // idempotent: إعادة الإرسال لا تكرر شيئًا.
    const pickupAgain = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`,
      {
        occurredAt: deviceTime,
      },
    );
    expect(((await pickupAgain.json()) as { duplicate: boolean }).duplicate).toBe(true);

    const deliveredAt = now - 30 * 60 * 1000;
    const deliver = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/deliver`,
      {
        occurredAt: deliveredAt,
        receivedMinor: "25000",
      },
    );
    expect(deliver.status).toBe(200);
    const deliverBody = (await deliver.json()) as { netMinor?: string };
    expect(deliverBody.netMinor).toBe("17000"); // 25000 − الأجرة المخصومة 8000
    const afterDeliver = await bookingRow(booking.bookingId);
    expect(String(afterDeliver.status)).toBe("delivered");
    expect(String(afterDeliver.cod_recorded_by)).toBe("driver");

    const ownerNotes = await notificationsOf(ownerCookie);
    const deliveredNote = ownerNotes.find(n => n.type === "dv2_o_delivered_recorded");
    expect(deliveredNote).toBeTruthy();
    expect(String(deliveredNote?.payload?.receivedMinor)).toBe("25000");
    expect(String(deliveredNote?.payload?.driver)).toBe("أحمد الخطيب"); // §12 الحرفي بأسمائه

    const confirm = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/confirm`,
      {
        projectId,
      },
    );
    expect(confirm.status).toBe(200);
    const closed = await bookingRow(booking.bookingId);
    expect(String(closed.status)).toBe("completed");
    expect(String(closed.closed_kind)).toBe("owner_confirm");
    expect(Number(closed.rating_window_until)).toBeGreaterThan(Date.now()); // تفتح التقييم (3د يستهلكها)
    const driverNotes = await notificationsOf(driverCookie);
    expect(driverNotes.some(n => n.type === "dv2_d_completion_confirmed")).toBe(true);
  });

  it("«لم أستلم المبلغ» بقرار 20: «سبب آخر» وحده يُحتسب على السائق، و«سمح لي المشروع» لا إشارة", async () => {
    const now = Date.now();
    const allowed = await confirmedBooking({
      cod: { amountMinor: "25000", fareMode: "owner_pays" },
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
      pickupAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${allowed.bookingId}/pickup`, {
      occurredAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${allowed.bookingId}/deliver`, {
      occurredAt: now - HOUR,
      notReceivedReasonKey: "project_allowed",
    });
    const flagsBefore = (await flagsOf("driver")).length;
    expect(flagsBefore).toBe(0);

    const other = await confirmedBooking({
      cod: { amountMinor: "25000", fareMode: "owner_pays" },
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
      pickupAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${other.bookingId}/pickup`, {
      occurredAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${other.bookingId}/deliver`, {
      occurredAt: now - HOUR,
      notReceivedReasonKey: "other",
    });
    const flags = await flagsOf("driver");
    expect(flags.some(flag => flag.kind === "cod_not_received" && flag.reason === "other")).toBe(true);
  });

  it("تعذّر بـ11.4 ثم الإرجاع: الإشارة على المشروع لـ«العنوان خاطئ»، والإرجاع يقفل «لم يكتمل»", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({ arrivalStart: now, arrivalEnd: now + 5 * HOUR, pickupAt: now });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`, {
      occurredAt: now,
    });
    const fail = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/fail`,
      {
        occurredAt: now - HOUR,
        reasonKey: "address_wrong",
      },
    );
    expect(fail.status).toBe(200);
    const projectFlags = await flagsOf("project");
    expect(
      projectFlags.some(flag => flag.kind === "delivery_failed" && flag.reason === "address_wrong"),
    ).toBe(true);
    const ownerNotes = await notificationsOf(ownerCookie);
    expect(ownerNotes.some(n => n.type === "dv2_o_delivery_failed_recorded")).toBe(true);

    const returned = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/return`,
      {
        occurredAt: now - 30 * 60 * 1000,
      },
    );
    expect(returned.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(String(row.status)).toBe("not_completed");
    expect(String(row.not_completed_reason)).toBe("returned");
  });

  it("التسوية ر-ص9: الرصيد لا يقفل إلا بضغط الاثنين بأي ترتيب، وO-15 بالموجب والسالب بقرار 13", async () => {
    const now = Date.now();
    // سائقان: موجب وسالب (الأجرة أكبر من المستلم).
    const positive = await confirmedBooking({
      cod: { amountMinor: "25000", fareMode: "driver_deducts" },
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
      pickupAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${positive.bookingId}/pickup`, {
      occurredAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${positive.bookingId}/deliver`, {
      occurredAt: now - HOUR,
      receivedMinor: "25000",
    });
    // المشروع أكّد أولاً (الترتيب الحر) — يبقى مفتوحًا حتى يسجّل السائق.
    const confirmedFirst = await apiPost(worker, ownerCookie, "/api/delivery-v2/money/received", {
      projectId,
      bookingIds: [positive.bookingId],
    });
    expect(confirmedFirst.status).toBe(200);
    const balances1 = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/money/balances?projectId=${projectId}`)
    ).json()) as { totalMinor: string; drivers: { netMinor: string }[]; negativeDrivers: unknown[] };
    // الرصيد يضم كل غير المسوّى (بينها حجز دورة التنفيذ السابقة) — المطلوب
    // أن يبقى حجزنا فيه: >= صافيه 17000.
    expect(BigInt(balances1.totalMinor)).toBeGreaterThanOrEqual(17000n);
    expect(balances1.drivers).toHaveLength(1);

    const hand = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${positive.bookingId}/hand-over-money`,
      {},
    );
    expect(hand.status).toBe(200);
    const handBody = (await hand.json()) as { netMinor?: string; settled: boolean };
    expect(handBody.settled).toBe(true); // الاثنان ضغطا — أُغلق
    expect(handBody.netMinor).toBe("17000");

    const balancesAfter = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/money/balances?projectId=${projectId}`)
    ).json()) as { totalMinor: string; drivers: unknown[]; recentlySettled: { bookingNo: number }[] };
    // حجزنا خرج من الرصيد (قد يبقى غيره من الاختبارات السابقة).
    expect(balancesAfter.recentlySettled.some(row => row.bookingNo === positive.bookingNo)).toBe(true);
    const driverPage = (await (
      await apiGet(
        worker,
        ownerCookie,
        `/api/delivery-v2/money/balances/${driverProfileId}?projectId=${projectId}`,
      )
    ).json()) as { bookings: { bookingNo: number }[]; netMinor: string };
    expect(driverPage.bookings.some(row => row.bookingNo === positive.bookingNo)).toBe(false);
    expect(BigInt(driverPage.netMinor)).toBeLessThan(BigInt(balances1.totalMinor));

    // رصيد سالب: الأجرة المخصومة أكبر من المستلم — القسم المنفصل (قرار 13).
    const negative = await confirmedBooking({
      cod: { amountMinor: "6000", fareMode: "driver_deducts" },
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
      pickupAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${negative.bookingId}/pickup`, {
      occurredAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${negative.bookingId}/deliver`, {
      occurredAt: now - HOUR,
      receivedMinor: "6000",
    });
    const balancesFinal = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/money/balances?projectId=${projectId}`)
    ).json()) as {
      totalMinor: string;
      drivers: { netMinor: string }[];
      negativeDrivers: { netMinor: string }[];
    };
    // قرار 13: حجز صافيه سالب (الأجرة المخصومة أكبر من المستلم) يظهر في صفحة
    // السائق بحجزه — وقسم «مبالغ عليك» في القائمة يظهر فقط حين يكون إجمالي
    // السائق نفسه سالبًا (الإجمالي هنا تراكمي موجب من حجوزات سابقة).
    const driverPageFinal = (await (
      await apiGet(
        worker,
        ownerCookie,
        `/api/delivery-v2/money/balances/${driverProfileId}?projectId=${projectId}`,
      )
    ).json()) as { bookings: { netMinor: string }[] };
    expect(driverPageFinal.bookings.some(row => BigInt(row.netMinor) < 0n)).toBe(true);
    // المجموع في القائمة بالموجب: لا يحوي صافيات سالبة في قسمه الموجب.
    expect(balancesFinal.drivers.every(row => BigInt(row.netMinor) > 0n)).toBe(true);
  });

  it("«لم يحضر» بعد الجلب+ساعة ثم اعتراض السائق ثم قرار الإدارة «ألغِ» (قرار 18)", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({ arrivalStart: now, arrivalEnd: now + 5 * HOUR });
    const tooEarly = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/no-show`,
      {
        projectId,
      },
    );
    expect(tooEarly.status).toBe(409); // الخادم يفرض الجلب+ساعة (الجلب بعد يومين)

    // ننقل وقت الجلب إلى الماضي في الخادم مباشرة (اختبار النافذة) ثم نسجّل.
    const db = await rawDb(worker);
    const pickupAt = now - 2 * HOUR; // مضى وقت الجلب أكثر من ساعة
    await db
      .prepare("UPDATE delivery_booking SET pickup_at = ? WHERE id = ?")
      .bind(pickupAt, booking.bookingId)
      .run();
    const noShow = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/no-show`,
      {
        projectId,
      },
    );
    expect(noShow.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(String(row.status)).toBe("not_completed");
    expect(String(row.not_completed_reason)).toBe("owner_no_show");
    const driverNotes = await notificationsOf(driverCookie);
    expect(driverNotes.some(n => n.type === "dv2_d_no_show_recorded")).toBe(true);

    const objection = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/object-no-show`,
      {},
    );
    expect(objection.status).toBe(200);
    const cases = await openCases();
    const objectionCase = cases.find(
      c => c.kind === "no_show_objection" && c.booking_id === booking.bookingId,
    );
    expect(objectionCase).toBeTruthy();
    const adminNotes = await notificationsOf(adminCookie);
    expect(adminNotes.some(n => n.type === "dv2_a_objection")).toBe(true);

    const cancel = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/cases/${objectionCase!.id}/no-show-decision`,
      { decision: "cancel", note: "أكد السائق بالاتصال أنه حضر وسُجل الخطأ" },
    );
    expect(cancel.status).toBe(200);
    const decided = await bookingRow(booking.bookingId);
    expect(String(decided.admin_counted_on)).toBe("none"); // «ألغِ»: لا يُحتسب على أحد
    expect(String(decided.admin_note)).toContain("أكد السائق");
    const driverFlags = (await flagsOf("driver")).filter(flag => flag.kind === "no_show");
    expect(driverFlags).toHaveLength(0); // لا إشارة بالإلغاء
  });

  it("«لم يحضر» ثم تثبيت الإدارة: إشارة على السائق وفتح التقييم", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({
      pickupAt: now - 2 * HOUR,
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
    });
    await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}/no-show`, {
      projectId,
    });
    await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/object-no-show`,
      {},
    );
    const cases = await openCases();
    const objectionCase = cases.find(
      c => c.kind === "no_show_objection" && c.booking_id === booking.bookingId,
    );
    expect(objectionCase).toBeTruthy();
    const uphold = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/cases/${objectionCase!.id}/no-show-decision`,
      { decision: "uphold", note: "لم يصل السائق ولم يرد" },
    );
    expect(uphold.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(String(row.admin_counted_on)).toBe("driver");
    expect(Number(row.rating_window_until)).toBeGreaterThan(now);
    const driverFlags = await flagsOf("driver");
    expect(driverFlags.some(flag => flag.kind === "no_show")).toBe(true);
  });

  it("«الغرض لم يصل» بقرار 5: من مع السائق وبعد نهاية الوصول → لدى الإدارة بإخطار الطرفين", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({
      pickupAt: now,
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`, {
      occurredAt: now,
    });
    const tooEarly = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/not-arrived`,
      {
        projectId,
        reasonKey: "customer_says_not_received",
      },
    );
    expect(tooEarly.status).toBe(409); // قبل نهاية الوصول يُرفض
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE delivery_booking SET arrival_end = ? WHERE id = ?")
      .bind(now - HOUR, booking.bookingId)
      .run();
    const report = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/not-arrived`,
      {
        projectId,
        reasonKey: "customer_says_not_received",
      },
    );
    expect(report.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(String(row.status)).toBe("with_admin");
    const cases = await openCases();
    expect(cases.some(c => c.kind === "not_arrived" && c.booking_id === booking.bookingId)).toBe(true);
    const ownerNotes = await notificationsOf(ownerCookie);
    expect(ownerNotes.some(n => n.type === "dv2_o_moved_to_admin")).toBe(true);
    const driverNotes = await notificationsOf(driverCookie);
    expect(driverNotes.some(n => n.type === "dv2_d_moved_to_admin")).toBe(true);
    const adminNotes = await notificationsOf(adminCookie);
    expect(adminNotes.some(n => n.type === "dv2_a_booking_moved_to_admin")).toBe(true);
  });

  it("«هناك مشكلة» بعد وصل ثم «أغلق الحجز» بالملاحظة الإلزامية و«على من يُحتسب»", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({
      pickupAt: now,
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${booking.bookingId}/pickup`, {
      occurredAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${booking.bookingId}/deliver`, {
      occurredAt: now - HOUR,
    });
    const problem = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/problem`,
      {
        projectId,
        reasonKey: "goods_damaged",
      },
    );
    expect(problem.status).toBe(200);
    const cases = await openCases();
    const problemCase = cases.find(c => c.kind === "problem" && c.booking_id === booking.bookingId);
    expect(problemCase).toBeTruthy();

    // الملاحظة إلزامية.
    const noNote = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/bookings/${booking.bookingId}/close`,
      {
        result: "completed",
        countedOn: "project",
        note: "",
      },
    );
    expect(noNote.status).toBe(400);

    const close = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/bookings/${booking.bookingId}/close`,
      {
        result: "not_completed",
        countedOn: "project",
        note: "الغرض وصل متضررًا واتفق الطرفان على تعويض خارج التطبيق",
      },
    );
    expect(close.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(String(row.status)).toBe("not_completed");
    expect(String(row.admin_counted_on)).toBe("project");
    expect(Number(row.rating_window_until ?? 0)).toBe(0); // «لم يكتمل» لا يفتح التقييم
    const projectFlags = await flagsOf("project");
    expect(projectFlags.some(flag => flag.kind === "admin_decision")).toBe(true);
    const ownerNotes = await notificationsOf(ownerCookie);
    expect(
      ownerNotes.some(n => n.type === "dv2_o_admin_decision" && String(n.payload?.note).includes("تعويض")),
    ).toBe(true);
    const resolved = await openCases();
    expect(resolved.some(c => c.booking_id === booking.bookingId && c.kind === "problem")).toBe(false);
  });

  it("وصل الغرض بقرار 6: مبلغ العميل بحسب المشروع يقفل مكتملًا ويدخل الرصيد، وإخطار السائق بالمبلغ", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({
      cod: { amountMinor: "25000", fareMode: "driver_deducts" },
      pickupAt: now,
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
    });
    const noAmount = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/arrived`,
      {
        projectId,
        amountMinor: null,
      },
    );
    expect(noAmount.status).toBe(400); // الحجز بمبلغ — السؤال إلزامي
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE delivery_booking SET arrival_start = ? WHERE id = ?")
      .bind(now - HOUR, booking.bookingId)
      .run();
    const arrived = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/arrived`,
      {
        projectId,
        amountMinor: "20000",
      },
    );
    expect(arrived.status).toBe(200);
    const arrivedBody = (await arrived.json()) as { netMinor: string | null };
    expect(arrivedBody.netMinor).toBe("12000"); // بحسب المشروع: 20000 − 8000
    const row = await bookingRow(booking.bookingId);
    expect(String(row.status)).toBe("completed");
    expect(String(row.closed_kind)).toBe("owner_arrived");
    expect(String(row.cod_recorded_by)).toBe("owner");
    const driverNotes = await notificationsOf(driverCookie);
    expect(
      driverNotes.some(
        n =>
          n.type === "dv2_d_owner_recorded_delivery_and_payment" &&
          String(n.payload?.amountMinor) === "20000",
      ),
    ).toBe(true);
  });

  it("G-06 البلاغ: للطرفين ما دام مفتوحًا وحتى 48 ساعة بعد الإغلاق (قرار 10)، وخارجها يُرفض", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({ pickupAt: now, arrivalStart: now, arrivalEnd: now + 5 * HOUR });
    const report = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/report`,
      {
        reasonKey: "goods_not_as_described",
        note: "الغرض قطعتان لا ثلاث",
      },
    );
    expect(report.status).toBe(200);
    const cases = await openCases();
    expect(cases.some(c => c.kind === "report" && c.booking_id === booking.bookingId)).toBe(true);
    const adminNotes = await notificationsOf(adminCookie);
    expect(adminNotes.some(n => n.type === "dv2_a_report")).toBe(true);
    // البلاغ لا يغيّر حالة الحجز.
    const row = await bookingRow(booking.bookingId);
    expect(String(row.status)).toBe("confirmed");

    // حجز مقفل: البلاغ جائز خلال 48 ساعة فقط.
    const closed = await confirmedBooking({ pickupAt: now, arrivalStart: now, arrivalEnd: now + 5 * HOUR });
    const db = await rawDb(worker);
    await db
      .prepare(
        "UPDATE delivery_booking SET status = 'cancelled', status_reason = 'owner_cancelled', updated_at = ? WHERE id = ?",
      )
      .bind(now, closed.bookingId)
      .run();
    const inWindow = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${closed.bookingId}/report`,
      {
        projectId,
        reasonKey: "rude_behavior",
        note: null,
      },
    );
    expect(inWindow.status).toBe(200);
    const db2 = await rawDb(worker);
    await db2
      .prepare("UPDATE delivery_booking SET updated_at = ? WHERE id = ?")
      .bind(now - 49 * HOUR, closed.bookingId)
      .run();
    const outOfWindow = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${closed.bookingId}/report`,
      {
        projectId,
        reasonKey: "rude_behavior",
        note: null,
      },
    );
    expect(outOfWindow.status).toBe(409);
  });

  it("المهمة المجدولة 3ج: تثبيت «لم يحضر» بعد 48 ساعة، والإغلاق التلقائي بلا إشعار (قرار 9) وتذكيره قبل 4 ساعات", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    // (أ) تثبيت تلقائي لحجز «لم يحضر» بلا اعتراض بعد 48 ساعة + إشارة على السائق.
    const booking = await confirmedBooking({ pickupAt: now, arrivalStart: now, arrivalEnd: now + 5 * HOUR });
    await db
      .prepare("UPDATE delivery_booking SET pickup_at = ? WHERE id = ?")
      .bind(now - 2 * HOUR, booking.bookingId)
      .run();
    await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}/no-show`, {
      projectId,
    });
    const settled = await runDeliveryScheduledTick(db, now);
    expect(settled.transitionsApplied).toBe(0); // قبل انقضاء المهلة لا شيء
    const late = now + 49 * HOUR;
    const settledLate = await runDeliveryScheduledTick(db, late);
    expect(settledLate.transitionsApplied).toBeGreaterThanOrEqual(1);
    const row = await bookingRow(booking.bookingId);
    expect(Number(row.no_show_settled_at)).toBeGreaterThan(0);
    expect(Number(row.rating_window_until)).toBeGreaterThan(late);
    const flags = await flagsOf("driver");
    expect(flags.some(flag => flag.kind === "no_show")).toBe(true);

    // (ب) الإغلاق التلقائي لـ«وصل» بعد 24 ساعة بلا إشعار، والتذكير قبلها بـ4.
    const delivered = await confirmedBooking({
      pickupAt: now,
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${delivered.bookingId}/pickup`, {
      occurredAt: now,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${delivered.bookingId}/deliver`, {
      occurredAt: now,
    });
    const notifiedBefore = (await notificationsOf(ownerCookie)).filter(
      n => n.type === "dv2_o_auto_close_reminder",
    ).length;
    const tick20h = await runDeliveryScheduledTick(db, now + 20 * HOUR);
    expect(tick20h.notificationsSent).toBeGreaterThanOrEqual(1); // تذكير +4 ساعات
    const reminders = (await notificationsOf(ownerCookie)).filter(
      n => n.type === "dv2_o_auto_close_reminder",
    );
    expect(reminders.length).toBe(notifiedBefore + 1);
    const remindersRow = await bookingRow(delivered.bookingId);
    expect(Number(remindersRow.auto_close_reminded_at)).toBeGreaterThan(0);

    const tick25h = await runDeliveryScheduledTick(db, now + 25 * HOUR);
    expect(tick25h.transitionsApplied).toBeGreaterThanOrEqual(1);
    const closedRow = await bookingRow(delivered.bookingId);
    expect(String(closedRow.status)).toBe("completed");
    expect(String(closedRow.closed_kind)).toBe("auto");
    const afterClose = (await notificationsOf(ownerCookie)).filter(
      n => n.type === "dv2_o_auto_close_reminder",
    ).length;
    expect(afterClose).toBe(reminders.length); // الإغلاق التلقائي بلا إشعار جديد (قرار 9)
  });

  it("المهمة المجدولة 3ج: «مؤكد بلا حركة» → لم يكتمل، و«مع السائق» → لدى الإدارة بحالة عالقة", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const stale = await confirmedBooking({ pickupAt: now, arrivalStart: now, arrivalEnd: now + 5 * HOUR });
    const tick = await runDeliveryScheduledTick(db, now + 30 * HOUR);
    expect(tick.transitionsApplied).toBeGreaterThanOrEqual(1);
    const staleRow = await bookingRow(stale.bookingId);
    expect(String(staleRow.status)).toBe("not_completed");
    expect(String(staleRow.not_completed_reason)).toBe("no_progress");
    expect(String(staleRow.closed_kind)).toBe("auto");

    const withDriver = await confirmedBooking({
      pickupAt: now,
      arrivalStart: now,
      arrivalEnd: now + 5 * HOUR,
    });
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${withDriver.bookingId}/pickup`, {
      occurredAt: now,
    });
    await runDeliveryScheduledTick(db, now + 30 * HOUR);
    const stuckRow = await bookingRow(withDriver.bookingId);
    expect(String(stuckRow.status)).toBe("with_admin");
    const cases = await openCases();
    expect(cases.some(c => c.kind === "stuck" && c.booking_id === withDriver.bookingId)).toBe(true);
  });

  it("تذكيرات السائق الثلاثة بوقت جدار عمّان: الجلب 8 م بالأمس (لا تذكير إن تأكد بعده) ويوم التوصيل 7:30 ص والمساء 9 م", async () => {
    const db = await rawDb(worker);
    // عمّان = UTC+3. التواريخ تُحسب من «الآن» لا كقيم مطلقة: موعد التأكيد هو
    // لحظة الإنشاء، فيجب أن يسبق نافذة التذكير المسائية وإلا سقط التذكير
    // بقاعدة «إن تأكد الحجز بعد هذا الوقت فلا تذكير» (قنبلة تاريخ من نفس
    // صنف D-08 — ظهرت عند تشغيل البوابة على PostgreSQL 18 بعد تجاوز التاريخ
    // المطلق، وليست فرقًا سلوكيًا بين 17 و18). لذلك: نافذة الأمس المسائية =
    // غدًا 20:30 عمّان (مستقبلية دائمًا)، والجلب = بعده بيوم 10:00 عمّان.
    const ammanNow = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const ammanDay = (dayOffset: number, hour: number, minute: number): number =>
      Date.UTC(
        ammanNow.getUTCFullYear(),
        ammanNow.getUTCMonth(),
        ammanNow.getUTCDate() + dayOffset,
        hour - 3,
        minute,
      );
    const pickupAtUtc = ammanDay(2, 10, 0); // بعد غد 10:00 عمّان
    const eveningBeforeUtc = ammanDay(1, 20, 30); // غدًا 20:30 عمّان
    const booking = await confirmedBooking({
      pickupAt: pickupAtUtc,
      arrivalStart: pickupAtUtc,
      arrivalEnd: pickupAtUtc + 5 * HOUR,
    });
    const before = (await notificationsOf(driverCookie)).filter(
      n => n.type === "dv2_d_pickup_reminder",
    ).length;
    const tickEvening = await runDeliveryScheduledTick(db, eveningBeforeUtc);
    expect(tickEvening.notificationsSent).toBeGreaterThanOrEqual(1);
    const pickupReminders = (await notificationsOf(driverCookie)).filter(
      n => n.type === "dv2_d_pickup_reminder",
    );
    expect(pickupReminders.length).toBe(before + 1);
    expect(Number(pickupReminders[pickupReminders.length - 1].payload?.count ?? 1)).toBeGreaterThanOrEqual(1);

    // 7:30 ص يوم التوصيل: تذكير اليوم مجمّعًا.
    const morningUtc = ammanDay(2, 7, 45); // 07:45 عمّان
    const dayBefore = (await notificationsOf(driverCookie)).filter(
      n => n.type === "dv2_d_delivery_day_reminder",
    ).length;
    await runDeliveryScheduledTick(db, morningUtc);
    const dayReminders = (await notificationsOf(driverCookie)).filter(
      n => n.type === "dv2_d_delivery_day_reminder",
    );
    expect(dayReminders.length).toBe(dayBefore + 1);

    // 9 م: «حجوزات تحتاج تحديثاً» مجمّعة لكل سائق (هذا الحجز مضى جلبه).
    const nightUtc = ammanDay(2, 21, 15); // 21:15 عمّان
    const eveningBeforeCount = (await notificationsOf(driverCookie)).filter(
      n => n.type === "dv2_d_evening_reminder",
    ).length;
    const tickNight = await runDeliveryScheduledTick(db, nightUtc);
    expect(tickNight.notificationsSent).toBeGreaterThanOrEqual(1);
    const eveningReminders = (await notificationsOf(driverCookie)).filter(
      n => n.type === "dv2_d_evening_reminder",
    );
    expect(eveningReminders.length).toBe(eveningBeforeCount + 1);
    expect(Number(eveningReminders[eveningReminders.length - 1].payload?.count ?? 0)).toBeGreaterThanOrEqual(
      1,
    );
  });

  it("إلغاء السائق بعد التأكيد بـ11.3 بإشارته، وA-16 التنبيه، وقراءة A-15 للمشروع", async () => {
    const now = Date.now();
    const booking = await confirmedBooking({
      pickupAt: now + 2 * HOUR,
      arrivalStart: now + 2 * HOUR,
      arrivalEnd: now + 7 * HOUR,
    });
    const cancel = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/cancel`,
      {
        reasonKey: "car_broke_down",
      },
    );
    expect(cancel.status).toBe(200);
    const row = await bookingRow(booking.bookingId);
    expect(String(row.status)).toBe("cancelled");
    const driverFlags = await flagsOf("driver");
    expect(driverFlags.some(flag => flag.kind === "cancellation" && flag.reason === "car_broke_down")).toBe(
      true,
    );
    const ownerNotes = await notificationsOf(ownerCookie);
    expect(ownerNotes.some(n => n.type === "dv2_o_driver_cancelled_after_confirm")).toBe(true);

    // A-16 للسائق بإشعار من الإدارة.
    const alert = await apiPost(worker, adminCookie, "/api/admin/delivery-v2/notify", {
      target: "driver",
      targetId: driverProfileId,
      text: "راجع جدولك اليوم قبل الجلب",
    });
    expect(alert.status).toBe(200);
    const driverNotes = await notificationsOf(driverCookie);
    expect(
      driverNotes.some(n => n.type === "dv2_d_admin_alert" && String(n.payload?.text).includes("جدولك")),
    ).toBe(true);

    // A-15 قراءة المشروع: الحجوزات ودفتر الإشارات والسجل.
    const projectView = (await (
      await apiGet(worker, adminCookie, `/api/admin/delivery-v2/projects/${projectId}`)
    ).json()) as {
      projectName: string;
      bookings: { bookingId: string }[];
      flags: { kind: string }[];
      log: { kind: string }[];
    };
    expect(projectView.projectName).toBe("مشروع قيس");
    expect(projectView.bookings.some(row => row.bookingId === booking.bookingId)).toBe(true);
    expect(projectView.flags.length).toBeGreaterThan(0);
    expect(projectView.log.length).toBeGreaterThan(0);
  });
});
