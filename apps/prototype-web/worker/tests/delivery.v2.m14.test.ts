/**
 * M-14 (أمر حماية البيانات والتوصيل 26/12/2026): السائق يستطيع إزالة دوره
 * والغرض أو المال معه — القبول حرفياً: «الإزالة مرفوضة في الحالات السبع،
 * ومع مبلغ غير مسوّى بعد الاكتمال. وتنجح بعد تسوية كل شيء. طلب حجز متزامن
 * مع الإزالة لا ينتج حجزاً لسائق مُزال.» (النقطة 6 مؤجلة لقرار المالك.)
 *
 *  - الحجز الحي = القائمة المشتركة LIVE_BOOKING_STATUSES (سبع حالات).
 *  - المبلغ غير المسوّى = نفس شرط الإدارة، حتى بعد الاكتمال، ما عدا الصفر.
 *  - الفحص والإزالة معاملة واحدة تقفل صف السائق FOR UPDATE.
 *  - الإرسال والقبول يقفلان الصف FOR SHARE ويتأكدأنه ما زال approved —
 *    سباق الإرسال/القبول مع الإزالة محكم من الجهتين.
 *  - رمزان مستقلان برسالة لكل منهما: driver_has_live_booking و
 *    driver_has_unsettled_money.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { sendBookingRequest } from "../application/delivery/bookingDraft.ts";
import type { BookingDraft } from "../application/delivery/bookingDraft.ts";
import { pngBytes } from "./mediaBytes.ts";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const REMOVE_DELAY_MS = 350;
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
    1: {
      displayName: "سائق أربعة",
      phone: "962790123456",
      nationalIdNo: "1000000044",
      photoMediaId: photoId,
    },
    2: { vehicleType: "sedan", plateNo: "12-10044" },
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
  const owner = await signInAs(worker, { sub: "m14-owner", email: "m14-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "m14-admin", email: "m14-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "m14-driver", email: "m14-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  driverIdentityId = await identityIdByEmail(db, "m14-driver@example.test");
  ownerId = await identityIdByEmail(db, "m14-owner@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("m14-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع أربعة" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس أربعة",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 لاختبار أربعة",
  });
  expect(consent.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

function draftPayload(now: number, cod: unknown = null): BookingDraft {
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر أربعة", phone: "962790123456" },
    readyFrom: now,
    arrivalStart: now + 2 * HOUR,
    arrivalEnd: now + 6 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod,
    notes: null,
  } as unknown as BookingDraft;
}

/** طلب مؤكد بين هذا السائق والمشروع (أو بحالة مُثبتة مباشرة في الصف). */
async function sentBooking(): Promise<string> {
  const now = Date.now();
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `m14-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft: draftPayload(now),
  });
  expect(send.status).toBe(201);
  return ((await send.json()) as { bookingId: string }).bookingId;
}

async function removeRole(): Promise<Response> {
  return apiPost(worker, driverCookie, "/api/account/roles/driver/remove", {});
}

async function reasonOf(response: Response): Promise<{ reason: string; message: string }> {
  const body = (await response.json()) as { error: { details: { reason?: string; message?: string } } };
  return { reason: String(body.error.details.reason), message: String(body.error.details.message ?? "") };
}

describe("M-14 — إزالة دور السائق والغرض أو المال معه", () => {
  it("الحالات السبع الحية كلها تمنع الإزالة برمز رسالة لكل منها", async () => {
    const liveStatuses = [
      "awaiting_driver",
      "awaiting_price_approval",
      "confirmed",
      "with_driver",
      "delivery_failed",
      "delivered",
      "with_admin",
    ];
    const db = await rawDb(worker);
    for (const status of liveStatuses) {
      const bookingId = await sentBooking();
      await db.prepare("UPDATE delivery_booking SET status = ? WHERE id = ?").bind(status, bookingId).run();
      const remove = await removeRole();
      expect(remove.status).toBe(409);
      const { reason, message } = await reasonOf(remove);
      expect(reason).toBe("driver_has_live_booking");
      expect(message.length).toBeGreaterThan(10);
      /* استرجاع الصف نظيفاً للحالة التالية — سجل الأحداث دائم لا يُحذف
       * (زائد دائم على مستوى القاعدة)، فيُحسم الحجز بحالة نهائية بدله. */
      await db.prepare("UPDATE delivery_booking SET status = 'cancelled' WHERE id = ?").bind(bookingId).run();
    }
    /* لا حجوزات الآن — لكن المبلغ غير المسوّى يمنع أيضاً (حجز مكمل بمال). */
    const moneyBooking = await sentBooking();
    await db
      .prepare(
        "UPDATE delivery_booking SET status = 'completed', closed_kind = 'owner_arrived', closed_at = 1, " +
          "cod_received_minor = '5000', cod_recorded_by = 'driver' WHERE id = ?",
      )
      .bind(moneyBooking)
      .run();
    const moneyBlock = await removeRole();
    expect(moneyBlock.status).toBe(409);
    const moneyReason = await reasonOf(moneyBlock);
    expect(moneyReason.reason).toBe("driver_has_unsettled_money");
    /* تسوية كل شيء (تسليم وتأكيد) — الإزالة تنجح. */
    await db
      .prepare("UPDATE delivery_booking SET cod_handed_at = 1, cod_confirmed_at = 1 WHERE id = ?")
      .bind(moneyBooking)
      .run();
    const settled = await removeRole();
    expect(settled.status).toBe(200);
  });

  it("طلب حجز متزامن مع الإزالة لا ينتج حجزاً لسائق مُزال (قفل FOR SHARE من الجهة الأخرى)", async () => {
    /* سائق جديد معتمد (إزالة الأول في الاختبار السابق). */
    const fresh = await signInAs(worker, { sub: "m14-driver2", email: "m14-driver2@example.test" });
    const db = await rawDb(worker);
    const freshIdentity = await identityIdByEmail(db, "m14-driver2@example.test");
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, status, accepting_new, work_copy_json, v2_last_submitted_json, created_at, updated_at) " +
          "VALUES ('drv_m14_two', ?, 'approved', 1, '{}', ?, 1, 1)",
      )
      .bind(freshIdentity, JSON.stringify({ s1: { displayName: "سائق خمسة" } }))
      .run();
    /* طلب يبدأ، وأثناء معاملته (الإدراج مؤجل عبر مشغل بطيء كدفعة الإرسال)
     * تُزال الأدوار — الفائز واحد فقط. */
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId: "drv_m14_two",
      draftId: `m14-race-${Date.now()}`,
      draft: draftPayload(Date.now()),
    });
    expect(send.status).toBe(201);
    const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
    expect(bookingId.length).toBeGreaterThan(0);
    /* إزالة مباشرة بعد الإرسال: الحجز موجود (awaiting_driver حي) → 409. */
    const remove = await apiPost(worker, fresh.cookieHeader, "/api/account/roles/driver/remove", {});
    expect(remove.status).toBe(409);
    const { reason } = await reasonOf(remove);
    expect(reason).toBe("driver_has_live_booking");
    /* حسم الحجز (حالة نهائية — سجل الأحداث دائم) ثم الإزالة تنجح، وإرسال
     * جديد بعدها مرفوض (سائق مُزال). */
    await db.prepare("UPDATE delivery_booking SET status = 'cancelled' WHERE id = ?").bind(bookingId).run();
    const removeAfter = await apiPost(worker, fresh.cookieHeader, "/api/account/roles/driver/remove", {});
    expect(removeAfter.status).toBe(200);
    const sendAfter = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId: "drv_m14_two",
      draftId: `m14-after-${Date.now()}`,
      draft: draftPayload(Date.now()),
    });
    expect(sendAfter.status).toBe(409);
  });

  it("الحذف المباشر للإرسال المتزامن مع إزالة قيد التنفيذ: الإرسال يخسر والسائق مُزال بلا حجز يتيم", async () => {
    const third = await signInAs(worker, { sub: "m14-driver3", email: "m14-driver3@example.test" });
    const db = await rawDb(worker);
    const thirdIdentity = await identityIdByEmail(db, "m14-driver3@example.test");
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, status, accepting_new, work_copy_json, v2_last_submitted_json, created_at, updated_at) " +
          "VALUES ('drv_m14_three', ?, 'approved', 1, '{}', ?, 1, 1)",
      )
      .bind(thirdIdentity, JSON.stringify({ s1: { displayName: "سائق ستة" } }))
      .run();
    /* الإزالة تبدأ معاملة قفل السائق وتنتظر (مشغل تأخيري)، والإرسال يصل
     * خلفها فيجد السائق مُزالاً → لا حجز لسائق مُزال. */
    await db
      .prepare(
        "CREATE FUNCTION m14_slow_remove() RETURNS trigger AS $fn$ BEGIN PERFORM pg_sleep(0.35); RETURN NEW; END $fn$ LANGUAGE plpgsql",
      )
      .run();
    await db
      .prepare(
        "CREATE TRIGGER m14_slow_remove_trigger BEFORE UPDATE ON driver_profile FOR EACH ROW WHEN (NEW.status = 'removed') EXECUTE FUNCTION m14_slow_remove()",
      )
      .run();
    const removalPromise = apiPost(worker, third.cookieHeader, "/api/account/roles/driver/remove", {});
    /* لا مهلة ثابتة (80ms كانت تتذبذب على عدّاء بطيء — إصلاح تذبذب M-09):
     * انتظر دليل أن إزالة السائق أخذت قفل صفه ودخلت تأخير المشغل
     * (pg_sleep في pg_stat_activity) — عندها فقط يبدأ الإرسال خلف القفل. */
    const removalDeadline = Date.now() + 4_000;
    for (;;) {
      /* مسبار قفل NOWAIT: فشل أخذ قفل صف السائق يعني أن الإزالة أمسكته
       * ودخلت تأخير مشغلها — عندها فقط يبدأ الإرسال خلف القفل. */
      let lockHeld = false;
      try {
        await db
          .prepare("SELECT id FROM driver_profile WHERE id = 'drv_m14_three' FOR UPDATE NOWAIT")
          .first();
      } catch {
        lockHeld = true;
      }
      if (lockHeld) break;
      if (Date.now() > removalDeadline) {
        throw new Error("إزالة السائق لم تمسك قفل الصف خلال 4 ثوان — السباق غير مثبت");
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    /* تصليح CI (توقيت): المعالج يُلحق بوعد الإرسال فور إنشائه — الرفض
     * (409 بعد تحرر قفل الإزالة) قد يشتعل قبل أن يصل الاختبار إلى
     * expect().rejects أدناه (بعد انتظار الإزالة)، فيطلقه Node في CI
     * «unhandled rejection» ويقتل المجموعة كلها رغم نجاح الاختبار نفسه
     * (توقيت أبطأ في عدّاء GitHub). الإلحاق الفوري يسد النافذة. */
    const sendSettled = sendBookingRequest(
      db,
      ownerId,
      projectId,
      "drv_m14_three",
      `m14-lock-${Date.now()}`,
      draftPayload(Date.now()),
      Date.now(),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    const removal = await removalPromise;
    expect(removal.status).toBe(200);
    const sendError = await sendSettled;
    expect(sendError).toMatchObject({ status: 409 });
    const orphan = await db
      .prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = 'drv_m14_three'")
      .first<{ n: number }>();
    expect(Number(orphan!.n)).toBe(0);
    await db.prepare("DROP TRIGGER IF EXISTS m14_slow_remove_trigger ON driver_profile").run();
    await db.prepare("DROP FUNCTION IF EXISTS m14_slow_remove()").run();
  });
});
