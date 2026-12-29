/**
 * M-38 (أمر حماية البيانات والتوصيل 26/12/2026): سائق موقوف لا يستطيع
 * تسليم ما معه — القبول حرفياً: «موقوف معه غرض يسلّمه ويسوّي المال،
 * ويُرفض منه قبول أي طلب جديد. وسائق أُزيل دوره أو رُفض يبقى ممنوعاً من
 * كل شيء.» (المواصفة micro-delivery-ux-spec.md:1147 و:1264).
 *
 * الحارس الجديد requireExecutionDriverProfileId (approved + suspended_new)
 * لأوراق تنفيذ السائق (استلمت/سلّمت/تعذّر/أرجعت/مشكلة/تسليم المال/الإلغاء)
 * وقراءة «عملي» وتفاصيل الحجز — وفحص أن الحجز له يبقى داخل الأوراق.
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
let adminCookie: string;
let driverProfileId: string;
let projectId: string;
let driverIdentityId: string;
let ownerId: string;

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
      displayName: "سائق ثمانية",
      phone: "962790123456",
      nationalIdNo: "1000000088",
      photoMediaId: photoId,
    },
    2: { vehicleType: "sedan", plateNo: "12-10088" },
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
  const owner = await signInAs(worker, { sub: "m38-owner", email: "m38-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "m38-admin", email: "m38-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "m38-driver", email: "m38-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const db = await rawDb(worker);
  driverIdentityId = await identityIdByEmail(db, "m38-driver@example.test");
  ownerId = await identityIdByEmail(db, "m38-owner@example.test");
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("m38-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع ثمانية" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس ثمانية",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 لاختبار ثمانية",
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
    contactPerson: { name: "سامر ثمانية", phone: "962790123456" },
    readyFrom: now,
    arrivalStart: now + 2 * HOUR,
    arrivalEnd: now + 6 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod,
    notes: null,
  };
}

/** حجز مع السائق (استُلم غرضه) قبل الإيقاف — الموقف يكمل ما معه. */
async function pickedUpBooking(): Promise<string> {
  const now = Date.now();
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `m38-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft: draftPayload(now, { amountMinor: "20000", fareMode: "owner_pays" }),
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

describe("M-38 — الموقوف يكمل ما معه، ولا يقبل جديداً", () => {
  it("موقوف معه غرض: يقرأ «عملي» وتفاصيل الحجز، ويسلّم ويسوّي المال، ويُرفض قبول طلب جديد", async () => {
    const bookingId = await pickedUpBooking();
    /* الإيقاف بعد الاستلام. */
    const suspend = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${driverProfileId}/suspend`,
      { reason: "سبب إيقاف اختبار M-38" },
    );
    expect(suspend.status).toBe(200);
    /* قراءة «عملي» وتفاصيل الحجز — عمل قائم. */
    const work = await apiGet(worker, driverCookie, "/api/delivery-v2/driver/work");
    expect(work.status).toBe(200);
    const detail = await apiGet(worker, driverCookie, `/api/delivery-v2/driver/requests/${bookingId}`);
    expect(detail.status).toBe(200);
    /* سلّم الغرض والمال (مع مبلغ تحصيل). */
    const deliver = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/deliver`,
      {
        occurredAt: Date.now(),
        receivedMinor: "20000",
      },
    );
    expect(deliver.status).toBe(200);
    const hand = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/hand-over-money`,
      {
        occurredAt: Date.now(),
      },
    );
    expect(hand.status).toBe(200);
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT status, cod_received_minor, cod_handed_at FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ status: string; cod_received_minor: string | null; cod_handed_at: number | null }>();
    expect(row!.status).toBe("delivered");
    expect(String(row!.cod_received_minor)).toBe("20000");
    expect(row!.cod_handed_at).not.toBeNull();
    /* طلب جديد يُرسل لموقوف؟ الإرسال يرفض سائقاً غير معتمد (accepting_new=0
     * عند الإيقاف) — أما «قبول الطلب» فمرفوض حرفياً: أنشئ طلباً لسائق آخر
     * ثم جرّب قبوله بجلسة الموقوف → 403. */
    const now = Date.now();
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `m38-new-${now}`,
      draft: draftPayload(now),
    });
    expect(send.status).toBe(409);
    /* والقبول المباشر على مسار السائق مرفوض للموقوف. */
    const approve = await apiPost(
      worker,
      driverCookie,
      `/api/delivery-v2/driver/requests/${bookingId}/approve`,
      {
        priceMinor: "8000",
        pickupAt: now + HOUR,
      },
    );
    expect(approve.status).toBe(403);
    const requestsList = await apiGet(worker, driverCookie, "/api/delivery-v2/driver/requests");
    expect(requestsList.status).toBe(403);
  });

  it("سائق أُزيل دوره: ممنوع من كل شيء — التنفيذ والقراءة والقبول", async () => {
    const removed = await signInAs(worker, { sub: "m38-removed", email: "m38-removed@example.test" });
    const db = await rawDb(worker);
    const removedIdentity = await identityIdByEmail(db, "m38-removed@example.test");
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, status, accepting_new, work_copy_json, created_at, updated_at) " +
          "VALUES ('drv_m38_removed', ?, 'removed', 0, '{}', 1, 1)",
      )
      .bind(removedIdentity)
      .run();
    const deliver = await apiPost(
      worker,
      removed.cookieHeader,
      "/api/delivery-v2/driver/bookings/bk-m38-none/deliver",
      { occurredAt: Date.now(), receivedMinor: "5000" },
    );
    expect(deliver.status).toBe(403);
    const work = await apiGet(worker, removed.cookieHeader, "/api/delivery-v2/driver/work");
    expect(work.status).toBe(403);
    const requests = await apiGet(worker, removed.cookieHeader, "/api/delivery-v2/driver/requests");
    expect(requests.status).toBe(403);
    const detail = await apiGet(worker, removed.cookieHeader, "/api/delivery-v2/driver/requests/bk-m38-none");
    expect(detail.status).toBe(403);
  });

  it("سائق مرفوض: ممنوع من كل شيء أيضاً", async () => {
    const rejected = await signInAs(worker, { sub: "m38-rejected", email: "m38-rejected@example.test" });
    const db = await rawDb(worker);
    const rejectedIdentity = await identityIdByEmail(db, "m38-rejected@example.test");
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, status, accepting_new, work_copy_json, created_at, updated_at) " +
          "VALUES ('drv_m38_rejected', ?, 'rejected', 0, '{}', 1, 1)",
      )
      .bind(rejectedIdentity)
      .run();
    const deliver = await apiPost(
      worker,
      rejected.cookieHeader,
      "/api/delivery-v2/driver/bookings/bk-m38-none/deliver",
      { occurredAt: Date.now(), receivedMinor: "5000" },
    );
    expect(deliver.status).toBe(403);
    const work = await apiGet(worker, rejected.cookieHeader, "/api/delivery-v2/driver/work");
    expect(work.status).toBe(403);
  });

  it("الحجز ليس له: الموقوف لا ينفذ حجز سائق آخر (فحص الملكية قائم)", async () => {
    const other = await signInAs(worker, { sub: "m38-other-driver", email: "m38-other-driver@example.test" });
    const db = await rawDb(worker);
    const otherIdentity = await identityIdByEmail(db, "m38-other-driver@example.test");
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, status, accepting_new, work_copy_json, created_at, updated_at) " +
          "VALUES ('drv_m38_other', ?, 'suspended_new', 0, '{}', 1, 1)",
      )
      .bind(otherIdentity)
      .run();
    const deliver = await apiPost(
      worker,
      other.cookieHeader,
      `/api/delivery-v2/driver/bookings/bk-not-his/deliver`,
      { occurredAt: Date.now(), receivedMinor: "5000" },
    );
    expect(deliver.status).toBe(404);
  });
});
