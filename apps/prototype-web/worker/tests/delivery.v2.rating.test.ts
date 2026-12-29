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
import { pngBytes } from "./mediaBytes.ts";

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
  const owner = await signInAs(worker, { sub: "dv2d-owner", email: "dv2d-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "dv2d-admin", email: "dv2d-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "dv2d-driver", email: "dv2d-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  ownerId = await identityIdByEmail(db, "dv2d-owner@example.test");
  driverIdentityId = await identityIdByEmail(db, "dv2d-driver@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("dv2d-admin@example.test")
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

describe("ديليفري v2 — الجزء 3د: التقييم والسمعة", () => {
  /** حجز مكتمل جاهز للتقييم (ودورة كاملة مصغرة). */
  async function completedBooking(): Promise<{ bookingId: string; bookingNo: number }> {
    const now = Date.now();
    const booking = await confirmedBooking({ pickupAt: now, arrivalStart: now, arrivalEnd: now + 5 * HOUR });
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
      {
        projectId,
      },
    );
    expect(confirm.status).toBe(200);
    return booking;
  }

  it("المفتاح مغلق: مسارات 3د الثلاثة فاشلة مغلقة", async () => {
    const db = await rawDb(worker);
    await putSetting(db, "delivery_v2", false, "test", 1);
    const closedRating = await apiPost(worker, ownerCookie, "/api/delivery-v2/bookings/bk-x/rating", {
      stars: 5,
    });
    expect(closedRating.status).toBe(503);
    const closedLog = await apiGet(worker, driverCookie, "/api/delivery-v2/driver/log");
    expect(closedLog.status).toBe(503);
    const closedObjection = await apiPost(
      worker,
      driverCookie,
      "/api/delivery-v2/driver/bookings/bk-x/object-rating",
      {},
    );
    expect(closedObjection.status).toBe(503);
    await enableDeliveryV2();
  });

  it("O-12: خمس نجوم بلا سبب تُقبل مرة واحدة ولا تتغير، وتصل للسائق بإشعارها", async () => {
    const booking = await completedBooking();
    const rate = await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}/rating`, {
      stars: 5,
    });
    expect(rate.status).toBe(200);
    const again = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/rating`,
      {
        stars: 4,
      },
    );
    expect(again.status).toBe(409); // «مرة واحدة، ولا يتغير»
    const driverNotes = await notificationsOf(driverCookie);
    const rated = driverNotes.find(n => n.type === "dv2_d_new_rating");
    expect(rated).toBeTruthy();
    expect(String(rated?.payload?.stars)).toBe("5");
    expect(String(rated?.payload?.project)).toBe("مشروع قيس");
    const row = await bookingRow(booking.bookingId);
    // c14: سطر «قيّمت {السائق} {النجوم} من 5.» في O-10.
    const detail = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}`)
    ).json()) as { booking: { ratedStars: number | null } };
    expect(detail.booking.ratedStars).toBe(5);
    void row;
  });

  it("O-12: نجمة أو نجمتان بلا سبب مرفوضة (400)، وبسبب من 11.9 تُقبل وتُسجَّل إشارتها على السائق", async () => {
    const booking = await completedBooking();
    const noReason = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/rating`,
      {
        stars: 1,
      },
    );
    expect(noReason.status).toBe(400);
    const badReason = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/rating`,
      {
        stars: 2,
        reasonKey: "not_a_key",
      },
    );
    expect(badReason.status).toBe(400);
    const rate = await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}/rating`, {
      stars: 2,
      reasonKey: "late",
    });
    expect(rate.status).toBe(200);
    const db = await rawDb(worker);
    const flags = await db
      .prepare("SELECT kind, reason FROM delivery_flag WHERE booking_id = ? AND side = 'driver'")
      .bind(booking.bookingId)
      .all<{ kind: string; reason: string | null }>();
    expect(flags.results.some(f => f.kind === "low_rating" && f.reason === "late")).toBe(true);
  });

  it("O-12: التقييم فوق نجمتين يرفض السبب، والحالة غير المكتملة والنافذة المغلقة تُرفض", async () => {
    const booking = await completedBooking();
    const reasonForbidden = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/rating`,
      {
        stars: 4,
        reasonKey: "late",
      },
    );
    expect(reasonForbidden.status).toBe(400);
    const starsRange = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/rating`,
      {
        stars: 6,
      },
    );
    expect(starsRange.status).toBe(400);
    // حجز غير مكتمل: رفض 409.
    const open = await confirmedBooking({
      pickupAt: Date.now(),
      arrivalStart: Date.now(),
      arrivalEnd: Date.now() + 5 * HOUR,
    });
    const notCompleted = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${open.bookingId}/rating`,
      {
        stars: 5,
      },
    );
    expect(notCompleted.status).toBe(409);
    // نافذة مغلقة: أعد نافذة الحجز المكتمل إلى الماضي.
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE delivery_booking SET rating_window_until = ? WHERE id = ?")
      .bind(Date.now() - 1000, booking.bookingId)
      .run();
    const closed = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking.bookingId}/rating`,
      {
        stars: 5,
      },
    );
    expect(closed.status).toBe(409);
  });

  it("2.2.9: السمعة بالمعدّل والعدد و«من كم مشروعاً» و«سائق جديد» دون 3 — و«أزالته الإدارة» يخرجه من المعدّل (قرار 15)", async () => {
    const repBefore = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/directory/profile/${driverProfileId}`)
    ).json()) as {
      profile: {
        reputation: { isNew: boolean; ratingCount: number; projectCount: number; averageText: string | null };
      };
    };
    const before = repBefore.profile.reputation;

    // تقييم جديد: العدّ يزيد واحدًا والمشروع نفسه (مشروع واحد قيّم).
    const booking = await completedBooking();
    await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}/rating`, { stars: 5 });
    const after = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/directory/profile/${driverProfileId}`)
    ).json()) as { profile: { reputation: { isNew: boolean; ratingCount: number; projectCount: number } } };
    expect(after.profile.reputation.ratingCount).toBe(before.ratingCount + 1);
    expect(after.profile.reputation.projectCount).toBe(1); // مشروع واحد في هذا الملف كله
    // القاعدة الحرفية: «سائق جديد» دون 3 تقييمات.
    expect(after.profile.reputation.isNew).toBe(after.profile.reputation.ratingCount < 3);

    // قرار 15: إزالة الإدارة تخرج التقييم من المعدّل والعدد (الباقي محسوب).
    const db = await rawDb(worker);
    await db
      .prepare(
        "UPDATE delivery_rating SET objection_at = 1, objection_resolved_at = 2, objection_removed = TRUE WHERE booking_id = ?",
      )
      .bind(booking.bookingId)
      .run();
    const removed = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/directory/profile/${driverProfileId}`)
    ).json()) as { profile: { reputation: { ratingCount: number; averageText: string | null } } };
    expect(removed.profile.reputation.ratingCount).toBe(after.profile.reputation.ratingCount - 1);
    // المعدّل يعاد اشتقاقه من النجوم الباقية (نجوم السجل بالضبط).
    const starsRows = await db
      .prepare(
        "SELECT stars FROM delivery_rating WHERE driver_profile_id = ? AND objection_removed IS NOT TRUE",
      )
      .bind(driverProfileId)
      .all<{ stars: number }>();
    const expected =
      starsRows.results.length === 0
        ? null
        : (starsRows.results.reduce((sum, row) => sum + row.stars, 0) / starsRows.results.length).toFixed(1);
    expect(removed.profile.reputation.averageText).toBe(expected);
  });

  it("D-11: السجل بمقاييسه وأقسامه الثلاثة وفترات الأجور", async () => {
    const log = (await (await apiGet(worker, driverCookie, "/api/delivery-v2/driver/log")).json()) as {
      log: {
        reputation: { ratingCount: number };
        earnings: { totalMinor: string; period: string };
        deliveries: { bookingNo: number; projectName: string }[];
        ratings: { stars: number; objectionState: string }[];
        money: { projects: unknown[] };
      };
    };
    expect(log.log.reputation.ratingCount).toBeGreaterThanOrEqual(2);
    expect(log.log.deliveries.some(row => row.projectName === "مشروع قيس")).toBe(true);
    expect(log.log.ratings.length).toBeGreaterThanOrEqual(2);
    expect(log.log.earnings.period).toBe("month");
    const all = (await (
      await apiGet(worker, driverCookie, "/api/delivery-v2/driver/log?period=all")
    ).json()) as {
      log: { earnings: { totalMinor: string; period: string } };
    };
    expect(all.log.earnings.period).toBe("all");
    // غير السائق: ممنوع.
    const notDriver = await apiGet(worker, ownerCookie, "/api/delivery-v2/driver/log");
    expect(notDriver.status).toBe(403);
  });

  it("D-12: الاعتراض داخل 7 أيام مقبول مرة واحدة، وخارجها وفي تقييم غيرك مرفوض", async () => {
    const booking = await completedBooking();
    await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}/rating`, {
      stars: 1,
      reasonKey: "rude",
    });
    // صاحب المشروع لا يعترض على تقييم السائق.
    const ownerAttempt = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/object-rating`,
      {},
    );
    expect(ownerAttempt.status).toBe(403);
    const objection = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/object-rating`,
      {},
    );
    expect(objection.status).toBe(200);
    const twice = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${booking.bookingId}/object-rating`,
      {},
    );
    expect(twice.status).toBe(409);
    // الاعتراض معلق والإدارة تقرر (A-10 في 4أ) — يبقى محسوبًا (قرار 15).
    const log = (await (await apiGet(worker, driverCookie, "/api/delivery-v2/driver/log")).json()) as {
      log: { ratings: { bookingId: string; objectionState: string }[]; reputation: { ratingCount: number } };
    };
    const mine = log.log.ratings.find(row => row.bookingId === booking.bookingId);
    expect(mine?.objectionState).toBe("pending");
    // خارج النافذة: تقييم قديم مباشرة في القاعدة.
    const old = await completedBooking();
    await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${old.bookingId}/rating`, { stars: 3 });
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE delivery_rating SET created_at = ? WHERE booking_id = ?")
      .bind(Date.now() - 8 * 24 * 60 * 60 * 1000, old.bookingId)
      .run();
    const late = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${old.bookingId}/object-rating`,
      {},
    );
    expect(late.status).toBe(409);
  });

  it("تذكير التقييم بعد 24 ساعة داخل النافذة: مرة واحدة، وبلا تذكير بعد التقييم", async () => {
    const booking = await completedBooking();
    const db = await rawDb(worker);
    const before = (await notificationsOf(ownerCookie)).filter(n => n.type === "dv2_o_rate_reminder").length;
    const tickEarly = await runDeliveryScheduledTick(db, Date.now() + 5 * HOUR);
    expect((await notificationsOf(ownerCookie)).filter(n => n.type === "dv2_o_rate_reminder").length).toBe(
      before,
    );
    const tick24 = await runDeliveryScheduledTick(db, Date.now() + 25 * HOUR);
    expect(tick24.notificationsSent).toBeGreaterThanOrEqual(1);
    const reminders = (await notificationsOf(ownerCookie)).filter(n => n.type === "dv2_o_rate_reminder");
    expect(reminders.length).toBe(before + 1);
    const remindedRow = await bookingRow(booking.bookingId);
    expect(Number(remindedRow.rating_reminded_at)).toBeGreaterThan(0);
    // idempotent: إعادة التشغيل لا تكرر.
    await runDeliveryScheduledTick(db, Date.now() + 26 * HOUR);
    expect((await notificationsOf(ownerCookie)).filter(n => n.type === "dv2_o_rate_reminder").length).toBe(
      before + 1,
    );
    // بعد التقييم لا تذكير جديد (حجز جديد قُيّم فورًا).
    const rated = await completedBooking();
    await apiPost(worker, ownerCookie, `/api/delivery-v2/bookings/${rated.bookingId}/rating`, { stars: 5 });
    await runDeliveryScheduledTick(db, Date.now() + 30 * HOUR);
    expect((await notificationsOf(ownerCookie)).filter(n => n.type === "dv2_o_rate_reminder").length).toBe(
      before + 1,
    );
  });
});
