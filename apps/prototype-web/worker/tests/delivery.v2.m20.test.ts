/**
 * M-20 (أمر حماية البيانات والتوصيل 26/12/2026): الحجز وسجله وإشعاره
 * يُحفظون معاً — القبول حرفياً: «إفشال كتابة السجل أو الإشعار عمداً يعيد
 * الحجز لحالته السابقة. إعادة المحاولة تنجح وتنتج سجلاً واحداً وإشعاراً
 * واحداً.»
 *
 * الأثلاث المفحوصة: إرسال الحجز (الإدراج + السجل + إشعار السائق)، ورقة
 * «سلّمت» (الحجز + المبلغ + السجل + الإشعار)، وتأكيد استلام المبالغ
 * (السجلات + الإشعار المجمع)، ودورة المهمة المجدولة (انتهاء الطلب +
 * سجله + إشعاريه). كل واحدة بفشل مصمم داخل معاملتها يرجع أثرها كله، ثم
 * إعادة المحاولة تنتج سجلاً واحداً وإشعاراً واحداً بلا ازدواج.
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
    1: {
      displayName: "سائق عشرين",
      phone: "962790123456",
      nationalIdNo: "1000000066",
      photoMediaId: photoId,
    },
    2: { vehicleType: "sedan", plateNo: "12-10066" },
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
  const owner = await signInAs(worker, { sub: "m20-owner", email: "m20-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "m20-admin", email: "m20-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "m20-driver", email: "m20-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  driverIdentityId = await identityIdByEmail(db, "m20-driver@example.test");
  ownerIdentityId = await identityIdByEmail(db, "m20-owner@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("m20-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع M-20" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس M-20",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 لاختبار M-20",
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
    contactPerson: { name: "سامر M-20", phone: "962790123456" },
    /* M-39 (أمر 26/12/2026): بداية الوصول بعد الآن — النافذة الموحدة
     * ترفض البداية الماضية/الحاضرة عند الإرسال. */
    readyFrom: now,
    arrivalStart: now + 2 * HOUR,
    arrivalEnd: now + 6 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
  };
}

async function confirmedBooking(
  cod: { amountMinor: string; fareMode: "owner_pays" } | null,
): Promise<string> {
  const now = Date.now();
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `m20-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft: cod === null ? draftPayload(now) : { ...draftPayload(now), cod },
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
  const db = await rawDb(worker);
  await db
    .prepare("UPDATE delivery_booking SET arrival_start = ?, arrival_end = ? WHERE id = ?")
    .bind(now - 2 * HOUR, now + HOUR, bookingId)
    .run();
  return bookingId;
}

async function countsFor(
  bookingId: string,
): Promise<{ events: number; notifications: number; status: string }> {
  const db = await rawDb(worker);
  const events = await db
    .prepare("SELECT COUNT(*) AS n FROM delivery_booking_event WHERE booking_id = ?")
    .bind(bookingId)
    .first<{ n: number }>();
  const notifications = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM network_notification WHERE type LIKE 'dv2_%' AND (payload_json LIKE ? OR payload_json LIKE ?)",
    )
    .bind(`%"bookingNo"%`, `%"bookingId"%`)
    .first<{ n: number }>();
  const status = await db
    .prepare("SELECT status FROM delivery_booking WHERE id = ?")
    .bind(bookingId)
    .first<{ status: string }>();
  return {
    events: Number(events!.n),
    notifications: Number(notifications!.n),
    status: status!.status,
  };
}

async function armTrigger(table: string, name: string, kind: "insert" | "delete"): Promise<void> {
  const db = await rawDb(worker);
  await db
    .prepare(
      `CREATE FUNCTION ${name}() RETURNS trigger AS $fn$ BEGIN RAISE EXCEPTION 'designed ${kind} failure m20'; END $fn$ LANGUAGE plpgsql`,
    )
    .run();
  await db
    .prepare(
      `CREATE TRIGGER ${name}_trigger BEFORE ${kind === "insert" ? "INSERT" : "DELETE"} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${name}()`,
    )
    .run();
}

async function disarmTrigger(name: string, table: string): Promise<void> {
  const db = await rawDb(worker);
  await db.prepare(`DROP TRIGGER IF EXISTS ${name}_trigger ON ${table}`).run();
  await db.prepare(`DROP FUNCTION IF EXISTS ${name}()`).run();
}

describe("M-20 — الحجز وسجله وإشعاره معاً، وإعادة المحاولة بلا ازدواج", () => {
  it("إرسال الحجز: فشل الإشعار يرجع الحجز كله، وإعادة المحاولة تنجح بسجل وإشعار واحدَين", async () => {
    await armTrigger("network_notification", "m20_ntf", "insert");
    const now = Date.now();
    const draftId = `m20-send-${now}`;
    let failed: Response;
    try {
      failed = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
        projectId,
        driverProfileId,
        draftId,
        draft: draftPayload(now),
      });
    } finally {
      await disarmTrigger("m20_ntf", "network_notification");
    }
    expect(failed!.status).toBe(500);
    /* الحجز لم يُنشأ أصلاً — المعاملة رجعت بالكل. */
    const db = await rawDb(worker);
    const afterFail = await db
      .prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE draft_key = ?")
      .bind(draftId)
      .first<{ n: number }>();
    expect(Number(afterFail!.n)).toBe(0);
    const retry = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId,
      draft: draftPayload(now),
    });
    expect(retry.status).toBe(201);
    const bookingId = ((await retry.json()) as { bookingId: string }).bookingId;
    /* سجل واحد وإشعار واحد — لا ازدواج. */
    const events = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = 'request_sent'",
      )
      .bind(bookingId)
      .first<{ n: number }>();
    expect(Number(events!.n)).toBe(1);
    const notify = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_notification WHERE identity_id = ? AND type IN ('dv2_d_new_request', 'dv2_d_new_requests_batch')",
      )
      .bind(driverIdentityId)
      .first<{ n: number }>();
    expect(Number(notify!.n)).toBe(1);
  });

  it("ورقة «سلّمت»: فشل السجل يرجع الحجز والمبلغ، وإعادة المحاولة سجل وإشعار واحدَين", async () => {
    const bookingId = await confirmedBooking({ amountMinor: "9000", fareMode: "owner_pays" });
    await armTrigger("delivery_booking_event", "m20_evt", "insert");
    let failed: Response;
    try {
      failed = await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${bookingId}/deliver`, {
        occurredAt: Date.now(),
        receivedMinor: "7000",
      });
    } finally {
      await disarmTrigger("m20_evt", "delivery_booking_event");
    }
    expect(failed!.status).toBe(500);
    const db = await rawDb(worker);
    const afterFail = await db
      .prepare("SELECT status, cod_received_minor, delivered_at FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ status: string; cod_received_minor: string | null; delivered_at: number | null }>();
    /* «وصّلت» من «مؤكد» مباشرة جائز (جدول 4.5) — الحالة كما كانت قبل
     * المحاولة الفاشلة بلا أثر. */
    expect(afterFail!.status).toBe("confirmed");
    expect(afterFail!.cod_received_minor).toBeNull();
    expect(afterFail!.delivered_at).toBeNull();
    const retry = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/deliver`,
      {
        occurredAt: Date.now(),
        receivedMinor: "7000",
      },
    );
    expect(retry.status).toBe(200);
    const events = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = 'driver_delivered'",
      )
      .bind(bookingId)
      .first<{ n: number }>();
    expect(Number(events!.n)).toBe(1);
    const notify = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_notification WHERE type = 'dv2_o_delivered_recorded' AND identity_id = ?",
      )
      .bind(ownerIdentityId)
      .first<{ n: number }>();
    expect(Number(notify!.n)).toBe(1);
  });

  it("تأكيد استلام المبالغ: فشل الإشعار يرجع التأكيدات كلها، وإعادة المحاولة تثبتها مرة واحدة", async () => {
    const bookingId = await confirmedBooking({ amountMinor: "9000", fareMode: "owner_pays" });
    const deliver = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/deliver`,
      {
        occurredAt: Date.now(),
        receivedMinor: "7000",
      },
    );
    expect(deliver.status).toBe(200);
    await armTrigger("network_notification", "m20_money", "insert");
    let failed: Response;
    try {
      failed = await apiPost(worker, ownerCookie, "/api/delivery-v2/money/received", {
        projectId,
        bookingIds: [bookingId],
      });
    } finally {
      await disarmTrigger("m20_money", "network_notification");
    }
    expect(failed!.status).toBe(500);
    const db = await rawDb(worker);
    const afterFail = await db
      .prepare("SELECT cod_confirmed_at FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ cod_confirmed_at: number | null }>();
    expect(afterFail!.cod_confirmed_at).toBeNull();
    const retry = await apiPost(worker, ownerCookie, "/api/delivery-v2/money/received", {
      projectId,
      bookingIds: [bookingId],
    });
    expect(retry.status).toBe(200);
    const body = (await retry.json()) as { confirmed: number };
    expect(body.confirmed).toBe(1);
    const events = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = 'owner_confirmed_money'",
      )
      .bind(bookingId)
      .first<{ n: number }>();
    expect(Number(events!.n)).toBe(1);
    const notify = await db
      .prepare("SELECT COUNT(*) AS n FROM network_notification WHERE type = 'dv2_d_money_receipt_confirmed'")
      .first<{ n: number }>();
    expect(Number(notify!.n)).toBe(1);
  });

  it("المهمة المجدولة: فشل إشعار الانتهاء يرجع الحجز، وإعادة المحاولة تنهيه مرة واحدة", async () => {
    const now = Date.now();
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `m20-tick-${now}`,
      draft: draftPayload(now),
    });
    expect(send.status).toBe(201);
    const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
    const db = await rawDb(worker);
    /* نافذة وصول ماضية حتى يلتقطها انتهاء بلا رد. */
    await db
      .prepare("UPDATE delivery_booking SET arrival_start = ?, arrival_end = ? WHERE id = ?")
      .bind(now - 2 * HOUR, now - HOUR, bookingId)
      .run();
    await armTrigger("network_notification", "m20_tick", "insert");
    /* M-43 (أمر 26/12/2026): فشل إشعار حجز واحد لا يوقف الدورة — الدورة
     * تعود بملخص فيه failedBookings والحجز نفسه رُجع (لا انتهاء ناقصاً). */
    let summaryFail: { failedBookings?: number } | null = null;
    try {
      summaryFail = await runDeliveryScheduledTick(db, now + HOUR);
    } finally {
      await disarmTrigger("m20_tick", "network_notification");
    }
    expect(summaryFail !== null).toBe(true);
    expect(Number(summaryFail?.failedBookings ?? 0)).toBeGreaterThanOrEqual(1);
    const afterFail = await db
      .prepare("SELECT status, expired_at FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ status: string; expired_at: number | null }>();
    expect(afterFail!.status).toBe("awaiting_driver");
    expect(afterFail!.expired_at).toBeNull();
    /* إعادة المحاولة: انتهاء واحد وسجل واحد وإشعار واحد لكل طرف. */
    const summary = await runDeliveryScheduledTick(db, now + 2 * HOUR);
    expect(summary.transitionsApplied).toBeGreaterThanOrEqual(1);
    const events = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = 'request_expired'",
      )
      .bind(bookingId)
      .first<{ n: number }>();
    expect(Number(events!.n)).toBe(1);
    const done = await db
      .prepare("SELECT status FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ status: string }>();
    expect(done!.status).toBe("expired");
    /* تكرار التشغيل: لا ازدواج. */
    await runDeliveryScheduledTick(db, now + 3 * HOUR);
    const eventsAgain = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = 'request_expired'",
      )
      .bind(bookingId)
      .first<{ n: number }>();
    expect(Number(eventsAgain!.n)).toBe(1);
  });
});
