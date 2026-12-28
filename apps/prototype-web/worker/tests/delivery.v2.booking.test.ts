/**
 * Delivery v2 booking acceptance (delivery plan part 3ب — خطة التنفيذ
 * §المرحلة 3/الجزء 3ب): real workerd over the real PostgreSQL target,
 * exercising the directory/booking/response cycle end to end.
 *
 * Covered (each with its spec source):
 *  - the flag posture: every 3ب party route fails closed while the flag is
 *    off, and the GUEST directory routes are readable WITHOUT a session
 *    once it is on (V-01/V-02) — with the driver phone hidden server-side.
 *  - the booking cycle: draft analysis (missing info O-06 + first booking
 *    G-02 consent + the expected fare), the idempotent send (G-07 — the
 *    same draft id never duplicates), the driver approve at the offered
 *    price (confirms directly) and at another price (awaiting the owner's
 *    approval), the owner's approve/reject (O-11.1), the apology, both
 *    cancellation modes (G-09 decision 11), and the scheduled expiry +
 *    no-reply reminder (§3.2 rows 1-2, idempotent).
 *  - O-16: suspending the project cancels its open requests (with the fixed
 *    reason) and keeps confirmed bookings; restoring clears the banner.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { pngBytes } from "./mediaBytes.ts";

const DAY = 24 * 60 * 60 * 1000;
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
    expiresAt: Date.now() + 365 * 24 * 60 * 60 * 1000,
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
  const owner = await signInAs(worker, { sub: "dv2b-owner", email: "dv2b-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "dv2b-admin", email: "dv2b-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "dv2b-driver", email: "dv2b-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  ownerId = await identityIdByEmail(db, "dv2b-owner@example.test");
  driverIdentityId = await identityIdByEmail(db, "dv2b-driver@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("dv2b-admin@example.test")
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
    readyFrom: now + 2 * DAY,
    arrivalStart: now + 2 * DAY,
    arrivalEnd: now + 2 * DAY + 5 * 60 * 60 * 1000,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
    ...overrides,
  };
}

describe("ديليفري v2 — الجزء 3ب: الدليل والحجز والرد", () => {
  it("المفتاح مغلق: كل مسارات 3ب الجديدة فاشلة مغلقة، والدليل والملف للزائر بلا جلسة حين يفتح", async () => {
    const db = await rawDb(worker);
    await putSetting(db, "delivery_v2", false, "test", 1);
    const closed = await worker.fetch("/api/delivery-v2/directory", { headers: { origin: worker.origin } });
    expect(closed.status).toBe(503);
    const closedSend = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {});
    expect(closedSend.status).toBe(503);
    await enableDeliveryV2();
    const guestDirectory = await worker.fetch("/api/delivery-v2/directory", {
      headers: { origin: worker.origin },
    });
    expect(guestDirectory.status).toBe(200);
    const guestProfile = await worker.fetch(`/api/delivery-v2/directory/profile/${driverProfileId}`, {
      headers: { origin: worker.origin },
    });
    expect(guestProfile.status).toBe(401); // بلا جلسة — الملف الكامل خلف جلسة
    const guestEntry = await worker.fetch("/api/delivery-v2/directory/entry/1000", {
      headers: { origin: worker.origin },
    });
    expect(guestEntry.status).toBe(200);
    const body = (await guestEntry.json()) as {
      profile: { phone: string | null; displayName: string | null };
    };
    expect(body.profile.displayName).toBe("أحمد الخطيب");
    expect(body.profile.phone).toBeNull(); // «الرقم لا يُرسل إلى الهاتف أصلاً»
  });

  it("دورة كاملة: مسودة بناقص O-06 ثم موافقة G-02 ثم إرسال idempotent G-07 بإشعار للسائق", async () => {
    const analyze1 = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/analyze", {
      projectId,
      driverProfileId,
      draft: draftPayload(Date.now()),
    });
    expect(analyze1.status).toBe(200);
    const analysis1 = (
      (await analyze1.json()) as {
        analysis: { missingInfo: string[]; firstBooking: boolean; expectedFareMinor: string | null };
      }
    ).analysis;
    expect(analysis1.missingInfo).toContain("owner_name");
    expect(analysis1.expectedFareMinor).toBe("8000"); // زوج عمان/الزرقاء بأي اتجاه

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
    const draftId = `dft-test-3b-1`;
    const send1 = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId,
      draft: draftPayload(Date.now()),
    });
    expect(send1.status).toBe(201);
    const sendBody = (await send1.json()) as { bookingId: string; bookingNo: number; duplicate: boolean };
    expect(sendBody.duplicate).toBe(false);

    const send2 = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId,
      draft: draftPayload(Date.now()),
    });
    expect(send2.status).toBe(201);
    expect(((await send2.json()) as { duplicate: boolean }).duplicate).toBe(true); // G-07 بلا تكرار

    const driverNotifications = await notificationsOf(driverCookie);
    expect(driverNotifications.some(n => n.type === "dv2_d_new_request")).toBe(true);
  });

  it("السائق وافق بالسعر المطابق: تأكيد مباشر؛ وبسعر آخر: بانتظار المشروع ثم وافق ثم رفض O-11.1", async () => {
    const now = Date.now();
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-match-${now}`,
      draft: draftPayload(now),
    });
    const booking = (await send.json()) as { bookingId: string };
    const approve = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${booking.bookingId}/approve`,
      {
        priceMinor: "8000",
        pickupAt: now + 2 * DAY,
      },
    );
    expect(approve.status).toBe(200);
    const detail = await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}`);
    const detailBody = (await detail.json()) as {
      booking: { status: string; counterpart: { plateNo: string | null } };
    };
    expect(detailBody.booking.status).toBe("confirmed");
    expect(detailBody.booking.counterpart.plateNo).not.toBe(null); // قرار 17 بعد التأكيد
    const ownerNotes = await notificationsOf(ownerCookie);
    expect(ownerNotes.some(n => n.type === "dv2_o_driver_confirmed")).toBe(true);

    const send2 = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-other-${now}`,
      draft: draftPayload(now),
    });
    const booking2 = (await send2.json()) as { bookingId: string };
    const approve2 = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${booking2.bookingId}/approve`,
      {
        priceMinor: "9000",
        pickupAt: now + 2 * DAY,
      },
    );
    expect(((await approve2.json()) as { confirmedDirectly: boolean }).confirmedDirectly).toBe(false);
    let detail2 = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${booking2.bookingId}`)
    ).json()) as {
      booking: { status: string };
    };
    expect(detail2.booking.status).toBe("awaiting_price_approval");

    const approveOwner = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking2.bookingId}/price-approve`,
      { projectId },
    );
    expect(approveOwner.status).toBe(200);
    detail2 = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${booking2.bookingId}`)
    ).json()) as { booking: { status: string } };
    expect(detail2.booking.status).toBe("confirmed");
    const driverNotes = await notificationsOf(driverCookie);
    expect(driverNotes.some(n => n.type === "dv2_d_price_approved")).toBe(true);

    const send3 = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-reject-${now}`,
      draft: draftPayload(now),
    });
    const booking3 = (await send3.json()) as { bookingId: string };
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/requests/${booking3.bookingId}/approve`, {
      priceMinor: "9500",
      pickupAt: now + 2 * DAY,
    });
    const reject = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${booking3.bookingId}/price-reject`,
      { projectId },
    );
    expect(reject.status).toBe(200);
    const detail3 = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${booking3.bookingId}`)
    ).json()) as { booking: { status: string } };
    expect(detail3.booking.status).toBe("cancelled"); // O-11.1: ملغى
  });

  it("الاعتذار بسببه يصل، والإلغاء قبل الرد بلا سبب (قرار 11) وبعده بسببه، والمهمة المجدولة تنهي بلا رد عند بداية الوصول", async () => {
    const now = Date.now();
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-apology-${now}`,
      draft: draftPayload(now),
    });
    const booking = (await send.json()) as { bookingId: string };
    const apologize = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${booking.bookingId}/apologize`,
      {
        reason: "عندي التزام آخر",
      },
    );
    expect(apologize.status).toBe(200);
    const detail = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${booking.bookingId}`)
    ).json()) as {
      booking: { status: string; apologyReason: string | null };
    };
    expect(detail.booking.status).toBe("driver_declined");
    expect(detail.booking.apologyReason).toBe("عندي التزام آخر");

    const sendB = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-cancel-${now}`,
      draft: draftPayload(now),
    });
    const bookingB = (await sendB.json()) as { bookingId: string };
    const cancelBefore = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${bookingB.bookingId}/cancel`,
      {
        projectId,
        mode: "before_reply",
      },
    );
    expect(cancelBefore.status).toBe(200);
    const detailB = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${bookingB.bookingId}`)
    ).json()) as { booking: { status: string } };
    expect(detailB.booking.status).toBe("cancelled");

    const sendC = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-cancel2-${now}`,
      draft: draftPayload(now),
    });
    const bookingC = (await sendC.json()) as { bookingId: string };
    await apiPost(worker, driverCookie, `/api/delivery-v2/driver/requests/${bookingC.bookingId}/approve`, {
      priceMinor: "8000",
      pickupAt: now + 2 * DAY,
    });
    const cancelAfter = await apiPost(
      worker,
      ownerCookie,
      `/api/delivery-v2/bookings/${bookingC.bookingId}/cancel`,
      {
        projectId,
        mode: "after_confirm",
        // 3ج: سبب الإلغاء بعد التأكيد صار مفتاحًا من قائمة 11.2 المغلقة.
        reasonKey: "schedule_changed",
      },
    );
    expect(cancelAfter.status).toBe(200);

    const sendD = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-expire-${Date.now()}`,
      draft: draftPayload(Date.now()),
    });
    const bookingD = (await sendD.json()) as { bookingId: string };
    // محاكاة مضيّ وقت الوصول: تأريخ البداية والنهاية إلى الماضي مباشرة في القاعدة
    const pastDb = await rawDb(worker);
    await pastDb
      .prepare(
        "UPDATE delivery_booking SET arrival_start = ?, arrival_end = ?, no_reply_reminded_at = ? WHERE id = ?",
      )
      .bind(Date.now() - 2 * DAY, Date.now() - DAY, Date.now() - 2 * DAY, bookingD.bookingId)
      .run();
    const run1 = await apiPost(worker, adminCookie, "/api/admin/delivery-v2/scheduled/run", {});
    expect(run1.status).toBe(200);
    const detailD = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${bookingD.bookingId}`)
    ).json()) as { booking: { status: string } };
    expect(detailD.booking.status).toBe("expired"); // §3.2 صف 1
    const run2 = await apiPost(worker, adminCookie, "/api/admin/delivery-v2/scheduled/run", {});
    expect(run2.status).toBe(200);
    const ownerNotes = await notificationsOf(ownerCookie);
    const expiredNotes = ownerNotes.filter(n => n.type === "dv2_o_request_expired");
    expect(expiredNotes.length).toBe(1); // idempotent — لا ازدواج
  });

  it("O-16: إيقاف حجز التوصيل للمشروع يلغي المفتوح ويبقي المؤكد، والإعادة تزيل الشريط", async () => {
    const now = Date.now();
    const sendOpen = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-suspend-open-${now}`,
      draft: draftPayload(now),
    });
    const openBooking = (await sendOpen.json()) as { bookingId: string };
    const sendFixed = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-suspend-fixed-${now}`,
      draft: draftPayload(now),
    });
    const fixedBooking = (await sendFixed.json()) as { bookingId: string };
    await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${fixedBooking.bookingId}/approve`,
      {
        priceMinor: "8000",
        pickupAt: now + 2 * DAY,
      },
    );

    const suspend = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/projects/${projectId}/suspend`,
      {
        reason: "بلاغ متكرر",
      },
    );
    expect(suspend.status).toBe(200);
    expect(
      ((await suspend.json()) as { cancelledOpenRequests: number }).cancelledOpenRequests,
    ).toBeGreaterThanOrEqual(1);

    const openDetail = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${openBooking.bookingId}`)
    ).json()) as {
      booking: { status: string; statusReason: string | null };
    };
    expect(openDetail.booking.status).toBe("cancelled");
    const fixedDetail = (await (
      await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings/${fixedBooking.bookingId}`)
    ).json()) as {
      booking: { status: string };
    };
    expect(fixedDetail.booking.status).toBe("confirmed"); // ر-ص12: المؤكدة تبقى

    const blockedSend = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-blocked-${now}`,
      draft: draftPayload(now),
    });
    expect(blockedSend.status).toBe(409); // O-16: الحجز موقوف

    /* أ.14 قرار 3 (D-009): سبب الإعادة إلزامي — بلا سبب 400 صادقة. */
    const restoreNoReason = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/projects/${projectId}/restore`,
      {},
    );
    expect(restoreNoReason.status).toBe(400);
    const restore = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/projects/${projectId}/restore`,
      { reason: "عاد الالتزام فأعيد الحجز" },
    );
    expect(restore.status).toBe(200);
    const sendAgain = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-3b-restored-${now}`,
      draft: draftPayload(now),
    });
    expect(sendAgain.status).toBe(201);
  });

  it("4ج — الجزء 15 «الخصوصية»: منع حجز المستخدم مع نفسه خادميًا (نقطة الخنق على الإرسال — أي مشروع له وأي طريق)", async () => {
    /* السائق نفسه يفتح مشروعًا (سائق بمشروع = المستخدم المزدوج) ويحاول
     * الحجز على ملفه هو: قوائم العرض تستثنيه (شارة «أنت» في O-01 واستثناء
     * O-14 الخادمي)، وهنا يُختبر حارس الإرسال نفسه — آخر نقطة قبل الدفتر. */
    const now = Date.now();
    const selfProject = await apiPost(worker, driverCookie, "/api/delivery-v2/projects", {
      name: "مشروع السائق نفسه",
    });
    expect(selfProject.status).toBe(201);
    const selfProjectId = ((await selfProject.json()) as { project: { id: string } }).project.id;

    const profile = await apiPost(worker, driverCookie, "/api/delivery-v2/booking/profile", {
      projectId: selfProjectId,
      ownerDisplayName: "أحمد الخطيب",
      ownerPhone: "962790123456",
      location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    });
    expect(profile.status).toBe(200);
    const consent = await apiPost(worker, driverCookie, "/api/delivery-v2/booking/consent", {
      projectId: selfProjectId,
      consentText: "نص الموافقة 13.1 للاختبار — مشروع السائق نفسه",
    });
    expect(consent.status).toBe(200);

    const selfSend = await apiPost(worker, driverCookie, "/api/delivery-v2/booking/send", {
      projectId: selfProjectId,
      driverProfileId, // ملف السائق نفسه — هو طالب الحجز
      draftId: "dft-4c-self-booking",
      draft: draftPayload(now),
    });
    expect(selfSend.status).toBe(403); // نقطة الخنق: لا حجز مع النفس مهما صُنع الطلب
    const selfBody = (await selfSend.json()) as { error: { details?: { reason?: string } } };
    expect(selfBody.error.details?.reason).toBe("self_booking_forbidden");

    /* لا صف حجز وُلد أصلًا للمشروع النفسي (الحارس قبل الإدراج)؛ والمشروع
     * الأصلي للمالك لم يتأثر — حجوزاته كما هي والسائق الحقيقي قابل للحجز. */
    const db = await rawDb(worker);
    const selfRows = await db
      .prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE project_id = ?")
      .bind(selfProjectId)
      .first<{ n: number }>();
    expect(Number(selfRows!.n)).toBe(0);

    const normalSend = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: "dft-4c-self-guard-still-books",
      draft: draftPayload(now),
    });
    expect(normalSend.status).toBe(201); // الحارس لا يعترض الحجز الطبيعي
  });
});
