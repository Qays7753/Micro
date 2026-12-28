/**
 * أمر ما قبل الإطلاق 3.3 — سباقات الحالة في التوصيل (SYS-71 + امتداداته،
 * SYS-72، وسباق تجميع إشعارات السائق): كل انتقال حالة حجز صار CAS ذريًا —
 * التحديث مشروط بالحالة المقروءة والسجل الدائم والإشعار في العبارة نفسها،
 * فطلبان متداخلان (تداخل مصمم بتأخير عبارة الانتقال لدى الخاسر حتى يلتزم
 * الفائز): واحد يعبر والآخر 409 booking_state_conflict بلا سجل ولا إشعار؛
 * وردّا الاقتراح المتسابقان: الأول يجيب والثاني 409 already_answered قبل
 * أي أثر؛ وإرسالان متوازيان لنفس السائق: صف إشعار واحد بعدّ صحيح (لا
 * إشعارين متوازيين ولا عدّ ناقص).
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting, type Db, type DbPreparedStatement } from "../db/db.ts";
import {
  driverApprove,
  driverApologize,
  ownerApprovePrice,
  ownerRejectPrice,
  ownerCancelBeforeReply,
  ownerCancelAfterConfirm,
} from "../application/delivery/bookingRespond.ts";
import { answerProposal } from "../application/delivery/proposals.ts";
import { pngBytes } from "./mediaBytes.ts";

const DAY = 24 * 60 * 60 * 1000;
const RACE_DELAY_MS = 200;
let worker: WorkerInstance;
let ownerCookie: string;
let driverCookie: string;
let adminCookie: string;
let driverProfileId: string;
let projectId: string;
let ownerId: string;
let driverIdentityId: string;

/** تأخير عبارة الانتقال عند الخاسر: قراءاته تمر فورًا (يرى الحالة القديمة)
 * وكتابته تصل بعد التزام الفائز — تداخل مصمم حتمي لا سباق صدفة. */
function delayedWriteDb(db: Db, prefixes: string[], ms = RACE_DELAY_MS): Db {
  const sleep = (): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
  const delayStmt = (stmt: DbPreparedStatement): DbPreparedStatement =>
    ({
      bind: (...values: unknown[]) => delayStmt(stmt.bind(...values)),
      first: async <T>(colName?: string) => {
        await sleep();
        return stmt.first<T>(colName);
      },
      all: async <T>() => {
        await sleep();
        return stmt.all<T>();
      },
      run: async () => {
        await sleep();
        return stmt.run();
      },
    }) as unknown as DbPreparedStatement;
  return {
    prepare: (query: string) => {
      const stmt = db.prepare(query);
      return prefixes.some(prefix => query.startsWith(prefix)) ? delayStmt(stmt) : stmt;
    },
    batch: statements => db.batch(statements),
    /* سوق-7: تفويض المعاملة التفاعلية كما تُفوَّض batch — هذا الغلاف لتأخير
     * عبارات محددة في اختبارات السباق، لا لتغيير سلوكها. M-19/M-20 (أمر
     * 26/12/2026): الأفعال صارت داخل معاملات، فيُمرَّر فرع المعاملة عبر
     * الغلاف نفسه كي يظل التأخير المصمم يعمل داخلها. */
    begin: fn => db.begin(async tx => fn(delayedWriteDb(tx, prefixes, ms))),
  };
}

const TRANSITION_PREFIXES = ["WITH transitioned"];
/* M-19/M-39 (أمر 26/12/2026): الرد صار داخل withLockedBooking — القفل
 * نفسه هو نقطة السباق، فتأخير الخاسر يقع على قراءة الحجل المقفلة (يرى
 * ما بعد فوز الفائز: الاقتراح مُجاب → 409 already_answered) وعلى عبارة
 * الرد معاً — نفس العقد، عبر القفل لا قبله. */
const PROPOSAL_ANSWER_PREFIXES = [
  "SELECT b.*, p.name AS project_name",
  "UPDATE delivery_proposal SET status = ?",
];

/** مهلة صغيرة تسمح لقراءات الخاسر (بلا تأخير) أن تتم قبل إطلاق الفائز —
 * فيصل الفائز ويلتزم والخاسر نائم عند عبارة انتقاله المؤجلة. */
const tick = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

async function expectConflict(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toMatchObject({ status: 409, code: "booking_state_conflict" });
}

async function expectHttpError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ status: 409, code });
}

async function countRows(db: Db, sql: string, bind: unknown[]): Promise<number> {
  const row = await db
    .prepare(sql)
    .bind(...bind)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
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

async function seedBooking(
  status: "awaiting_driver" | "awaiting_price_approval" | "confirmed",
): Promise<string> {
  const now = Date.now();
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `dft-pl3-${status}-${now}-${Math.random().toString(36).slice(2, 8)}`,
    draft: draftPayload(now),
  });
  expect(send.status).toBe(201);
  const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
  if (status === "awaiting_driver") return bookingId;
  const approve = await apiPost(
    worker,
    driverCookie,
    `/api/delivery-v2/driver/requests/${bookingId}/approve`,
    {
      priceMinor: status === "confirmed" ? "8000" : "9000",
      pickupAt: now + 2 * DAY,
    },
  );
  expect(approve.status).toBe(200);
  return bookingId;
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
    evidenceMap[category] = ((await res.json()) as { media: { id: string } }).media.id;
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
  const owner = await signInAs(worker, { sub: "pl3-owner", email: "pl3-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "pl3-admin", email: "pl3-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "pl3-driver", email: "pl3-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  const ownerRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("pl3-owner@example.test")
    .first<{ id: string }>();
  ownerId = String(ownerRow!.id);
  const driverRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("pl3-driver@example.test")
    .first<{ id: string }>();
  driverIdentityId = String(driverRow!.id);
  const adminRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("pl3-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminRow!.id)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع السباقات" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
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
});

afterAll(async () => {
  await worker.close();
});

describe("أمر ما قبل الإطلاق 3.3 — SYS-71: سباقات انتقالات الحجز (تداخل مصمم)", () => {
  it("إلغاء قبل الرد يتسابق مع موافقة السائق: الإلغاء يعبر والموافقة 409 بلا سجل ولا إشعار", async () => {
    const db = await rawDb(worker);
    const bookingId = await seedBooking("awaiting_driver");
    const now = Date.now();
    const loser = driverApprove(
      delayedWriteDb(db, TRANSITION_PREFIXES),
      driverProfileId,
      bookingId,
      { priceMinor: "8000", pickupAt: now + 2 * DAY },
      now,
    );
    /* تثبيت السباق (أمر live-trial-round1 29/12): معالج فوري يعلّم
     * الرفض متوقعًا — الوعد الخاسر قد يُرفض قبل أن يلحق به
     * expectConflict في عدّاد الأحداث فيسجَّل رفضًا طائراً يفشل
     * المجموعة (لا يُخفف توكيد الرفض نفسه — يبقى كما هو). */
    loser.catch(() => undefined);
    await tick(60);
    await ownerCancelBeforeReply(db, projectId, bookingId, now);
    await expectConflict(loser);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "request_cancelled"],
      ),
    ).toBe(1);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "driver_approved"],
      ),
    ).toBe(0);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM network_notification WHERE identity_id = ? AND type = ?",
        [driverIdentityId, "dv2_d_request_cancelled_before_reply"],
      ),
    ).toBe(1);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM network_notification WHERE identity_id = ? AND type = ?",
        [ownerId, "dv2_o_driver_confirmed"],
      ),
    ).toBe(0);
    const status = await db
      .prepare("SELECT status FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ status: string }>();
    expect(status!.status).toBe("cancelled");
  });

  it("موافقة السائق تتسابق مع اعتذاره: الموافقة تعبر والاعتذار 409 بلا سجل ولا إشعار", async () => {
    const db = await rawDb(worker);
    const bookingId = await seedBooking("awaiting_driver");
    const now = Date.now();
    const loser = driverApologize(
      delayedWriteDb(db, TRANSITION_PREFIXES),
      driverProfileId,
      bookingId,
      "ازدحام شديد على الطريق",
      now,
    );
    /* تثبيت السباق (أمر live-trial-round1 29/12): معالج فوري يعلّم
     * الرفض متوقعًا — الوعد الخاسر قد يُرفض قبل أن يلحق به
     * expectConflict في عدّاد الأحداث فيسجَّل رفضًا طائراً يفشل
     * المجموعة (لا يُخفف توكيد الرفض نفسه — يبقى كما هو). */
    loser.catch(() => undefined);
    await tick(60);
    const winner = await driverApprove(
      db,
      driverProfileId,
      bookingId,
      { priceMinor: "8000", pickupAt: now + 2 * DAY },
      now,
    );
    expect(winner.confirmedDirectly).toBe(true);
    await expectConflict(loser);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "driver_approved"],
      ),
    ).toBe(1);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "driver_apologized"],
      ),
    ).toBe(0);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM network_notification WHERE identity_id = ? AND type = ?",
        [ownerId, "dv2_o_driver_declined"],
      ),
    ).toBe(0);
  });

  it("موافقة السعر تتسابق مع رفضه: الموافقة تعبر والرفض 409 بلا سجل ولا إشعار", async () => {
    const db = await rawDb(worker);
    const bookingId = await seedBooking("awaiting_price_approval");
    const now = Date.now();
    const loser = ownerRejectPrice(delayedWriteDb(db, TRANSITION_PREFIXES), projectId, bookingId, now);
    /* تثبيت السباق (أمر live-trial-round1 29/12): معالج فوري يعلّم
     * الرفض متوقعًا — الوعد الخاسر قد يُرفض قبل أن يلحق به
     * expectConflict في عدّاد الأحداث فيسجَّل رفضًا طائراً يفشل
     * المجموعة (لا يُخفف توكيد الرفض نفسه — يبقى كما هو). */
    loser.catch(() => undefined);
    await tick(60);
    await ownerApprovePrice(db, projectId, bookingId, now);
    await expectConflict(loser);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "price_approved"],
      ),
    ).toBe(1);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "price_rejected"],
      ),
    ).toBe(0);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM network_notification WHERE identity_id = ? AND type = ?",
        [driverIdentityId, "dv2_d_price_rejected"],
      ),
    ).toBe(0);
    const status = await db
      .prepare("SELECT status FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ status: string }>();
    expect(status!.status).toBe("confirmed");
  });

  it("إلغاءان متسابقان بعد التأكيد: الأول يعبر والثاني 409 وسجل وإشعار واحدان", async () => {
    const db = await rawDb(worker);
    const bookingId = await seedBooking("confirmed");
    const now = Date.now();
    const loser = ownerCancelAfterConfirm(
      delayedWriteDb(db, TRANSITION_PREFIXES),
      projectId,
      bookingId,
      "schedule_changed",
      now,
    );
    /* تثبيت السباق (أمر live-trial-round1 29/12): معالج فوري يعلّم
     * الرفض متوقعًا — الوعد الخاسر قد يُرفض قبل أن يلحق به
     * expectConflict في عدّاد الأحداث فيسجَّل رفضًا طائراً يفشل
     * المجموعة (لا يُخفف توكيد الرفض نفسه — يبقى كما هو). */
    loser.catch(() => undefined);
    await tick(60);
    await ownerCancelAfterConfirm(db, projectId, bookingId, "schedule_changed", now);
    await expectConflict(loser);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "booking_cancelled"],
      ),
    ).toBe(1);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM network_notification WHERE identity_id = ? AND type = ?",
        [driverIdentityId, "dv2_d_booking_cancelled_after_reply"],
      ),
    ).toBe(1);
  });
});

describe("أمر ما قبل الإطلاق 3.3 — SYS-72: ردّا الاقتراح المتسابقان", () => {
  it("قبول ورفض متوازيان على الاقتراح المفتوح: الأول يجيب والثاني 409 already_answered بلا أثر مكرر", async () => {
    const db = await rawDb(worker);
    const bookingId = await seedBooking("confirmed");
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO delivery_proposal (id, booking_id, from_side, kind, proposed_fare_minor, status, created_at) " +
          "VALUES (?, ?, 'driver', 'price', '9500', 'open', ?)",
      )
      .bind(`prp-pl3-${now}`, bookingId, now)
      .run();
    /* M-19: القفل نقطة السباق — خاسرنا ينام عند قراءة الحجز المقفلة حتى
     * يفوز الفائز ويلتزم (مهلة أطول من دورة الفائز كاملة — سباق مصمم حتمي). */
    const loser = answerProposal(
      delayedWriteDb(db, PROPOSAL_ANSWER_PREFIXES, 400),
      ownerId,
      bookingId,
      "reject",
      now,
    );
    /* تثبيت السباق (أمر live-trial-round1 29/12): معالج فوري يعلّم
     * الرفض متوقعًا — الوعد الخاسر قد يُرفض قبل أن يلحق به
     * expectConflict في عدّاد الأحداث فيسجَّل رفضًا طائراً يفشل
     * المجموعة (لا يُخفف توكيد الرفض نفسه — يبقى كما هو). */
    loser.catch(() => undefined);
    await tick(50);
    const winner = await answerProposal(db, ownerId, bookingId, "accept", now);
    expect(winner.kind).toBe("price");
    await expectHttpError(loser, "already_answered");
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "proposal_accepted"],
      ),
    ).toBe(1);
    expect(
      await countRows(
        db,
        "SELECT COUNT(*)::int AS n FROM delivery_booking_event WHERE booking_id = ? AND event_type = ?",
        [bookingId, "proposal_rejected"],
      ),
    ).toBe(0);
    const booking = await db
      .prepare("SELECT status, agreed_fare_minor FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ status: string; agreed_fare_minor: string }>();
    expect(booking!.agreed_fare_minor).toBe("9500");
    const proposal = await db
      .prepare("SELECT status FROM delivery_proposal WHERE booking_id = ? ORDER BY created_at DESC LIMIT 1")
      .bind(bookingId)
      .first<{ status: string }>();
    expect(proposal!.status).toBe("accepted");
  });
});

describe("أمر ما قبل الإطلاق 3.3 — سباق تجميع إشعارات السائق (§12.1)", () => {
  it("إرسالان متوازيان لنفس السائق: صف إشعار واحد بعدّ يزيد بـ2 — لا إشعارين متوازيين ولا عدّ ناقص", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    /* العدد تراكمي داخل نافذة الخمس دقائق (إرسالات الاختبارات السابقة
     * لنفس السائق) — يُقاس قبل/بعد: الصف واحد والعدد يزيد بمقدار الإرسالين
     * المتوازيين بالضبط. */
    const before = await db
      .prepare(
        "SELECT payload_json FROM network_notification WHERE identity_id = ? AND " +
          "(type = 'dv2_d_new_request' OR type = 'dv2_d_new_requests_batch')",
      )
      .bind(driverIdentityId)
      .first<{ payload_json: string }>();
    const beforeCount =
      before === null ? 0 : Number((JSON.parse(before.payload_json) as { count?: number }).count ?? 1);
    const [first, second] = await Promise.all([
      apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
        projectId,
        driverProfileId,
        draftId: `dft-pl3-batch-a-${now}`,
        draft: draftPayload(now),
      }),
      apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
        projectId,
        driverProfileId,
        draftId: `dft-pl3-batch-b-${now}`,
        draft: draftPayload(now),
      }),
    ]);
    expect([first.status, second.status]).toEqual([201, 201]);
    const rows = await countRows(
      db,
      "SELECT COUNT(*)::int AS n FROM network_notification WHERE identity_id = ? AND " +
        "(type = 'dv2_d_new_request' OR type = 'dv2_d_new_requests_batch')",
      [driverIdentityId],
    );
    expect(rows).toBe(1);
    const batch = await db
      .prepare(
        "SELECT type, payload_json FROM network_notification WHERE identity_id = ? AND " +
          "(type = 'dv2_d_new_request' OR type = 'dv2_d_new_requests_batch')",
      )
      .bind(driverIdentityId)
      .first<{ type: string; payload_json: string }>();
    expect(batch!.type).toBe("dv2_d_new_requests_batch");
    expect(Number((JSON.parse(batch!.payload_json) as { count: number }).count)).toBe(beforeCount + 2);
  });
});
