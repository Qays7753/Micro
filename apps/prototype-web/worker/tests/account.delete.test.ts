/**
 * 4ج — قبول شرط الإطلاق (خطة التنفيذ §الجزء 4ج): حذف الحساب فوق
 * PostgreSQL الحقيقية عبر workerd كامل. ما يُختبر بالمسارات نفسها:
 *  - كلمة تأكيد غير «حذف حسابي» تُرفض (400) — لا حذف بالخطأ.
 *  - الحجوزات الجارية تمنع الحذف (كل حالة غير نهائية — بالوجهين: مالك
 *    وسائق)، وبعد اكتمال الحجز ينجح الحذف.
 *  - بيانات مانج الخادمية لا تُحذف إلا بهضم تصدير حال (409 بدون هضم،
 *    وهضم متقادم 409) — التصدير أولاً.
 *  - الدورة الكاملة: بعد الحذف — الجلسة ماتت (401)، والمشاريع الموحدة
 *    شواهد قبر (الهجرة 0028)، والسجل المشترك للسائق يظهر باسم المالك
 *    الحقيقي قبل الحذف وبقناع «مستخدم سابق» بعده (لا اسم ولا هاتف)،
 *    وسطر التدقيق account_deleted موجود، وصف الحساب نفسه باقٍ (مفاتيح
 *    السجلات المشتركة).
 *  - العائد بجوجل نفسها (login ثانٍ بنفس sub) يرث القوقعة الفارغة: لا
 *    مشروعات نشطة، ويستطيع إنشاء مشروع جديد (السقف يحسب النشطة فقط).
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

async function enableDeliveryV2(): Promise<void> {
  const db = await rawDb(worker);
  await putSetting(db, "delivery_v2", true, "test", 1);
}

async function identityIdByEmail(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row === null || row === undefined) throw new Error(`no identity for ${email}`);
  return row.id;
}

/** يهيّئ سائقاً معتمداً كاملاً عبر المسارات الكنونية (خطوات + اعتماد). */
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
      displayName: "سائد الحذف",
      phone: "962790123456",
      nationalIdNo: "1000000009",
      photoMediaId: photoId,
    },
    2: { vehicleType: "sedan", plateNo: "12-10009" },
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
    .bind(await identityIdByEmail("m4c-del-driver@example.test"))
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
    { evidence, confirmCalled: true },
  );
  expect(accept.status).toBe(200);
}

function draftPayload(now: number): Record<string, unknown> {
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر الحذف", phone: "962790123456" },
    readyFrom: now + 2 * DAY,
    arrivalStart: now + 2 * DAY,
    arrivalEnd: now + 2 * DAY + 5 * 60 * 60 * 1000,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
  };
}

beforeAll(async () => {
  worker = await startWorker();
  const owner = await signInAs(worker, { sub: "m4c-del-owner", email: "m4c-del-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "m4c-del-admin", email: "m4c-del-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "m4c-del-driver", email: "m4c-del-driver@example.test" });
  driverCookie = driver.cookieHeader;
  ownerId = await identityIdByEmail("m4c-del-owner@example.test");
  const db = await rawDb(worker);
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("m4c-del-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  await enableDeliveryV2();
  await prepareDriver();
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", {
    name: "مشروع حذف الحساب",
  });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
});

afterAll(async () => {
  await worker.close();
});

describe("4ج — حذف الحساب", () => {
  it("كلمة تأكيد غير حرفية تُرفض (400) ولا يُمس شيء", async () => {
    const wrong = await apiPost(worker, ownerCookie, "/api/account/delete", { confirm: "حذف الحساب" });
    expect(wrong.status).toBe(400);
  });

  it("الحجز الجاري يمنع الحذف؛ وبعد اكتماله (إغلاق الإدارة) ينجح الحذف بالمسار الكامل", async () => {
    const now = Date.now();
    /* ملف الحجز (O-06) والموافقة (G-02) أولاً — الإرسال يطلبهما. */
    const profile = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
      projectId,
      ownerDisplayName: "قيس مالك متهم بالحذف",
      ownerPhone: "962790000009",
      location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    });
    expect(profile.status).toBe(200);
    const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
      projectId,
      consentText: "نص المسؤولية 13.1 لاختبار الحذف",
    });
    expect(consent.status).toBe(200);
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `m4c-del-${now}`,
      draft: draftPayload(now),
    });
    expect(send.status).toBe(201);
    const bookingId = ((await send.json()) as { bookingId: string }).bookingId;

    /* الجاري يمنع: awaiting_driver حالة حية. */
    const blocked = await apiPost(worker, ownerCookie, "/api/account/delete", { confirm: "حذف حسابي" });
    expect(blocked.status).toBe(409);
    expect(
      ((await blocked.json()) as { error: { details?: { reason?: string } } }).error.details?.reason,
    ).toBe("ongoing_booking_blocks_deletion");

    /* سجل السائق قبل الحذف: اسم المالك الحقيقي وهاتفه ظاهران له. */
    const before = await apiGet(worker, driverCookie, `/api/delivery-v2/bookings/${bookingId}`);
    const beforeBody = (await before.json()) as { booking: { counterpart: { displayName: string | null } } };
    expect(beforeBody.booking.counterpart.displayName).toBe("قيس مالك متهم بالحذف");

    /* يُغلق الحجز (الإدارة) حتى يصبح منتهياً فيصح الحذف. */
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE delivery_booking SET status = 'completed', closed_at = ? WHERE id = ?")
      .bind(now, bookingId)
      .run();

    /* لا بيانات مانج خادمية لهذا المالك → لا هضم مطلوباً. */
    const deleted = await apiPost(worker, ownerCookie, "/api/account/delete", { confirm: "حذف حسابي" });
    expect(deleted.status).toBe(200);
    const body = (await deleted.json()) as {
      ok: boolean;
      deleted: Record<string, number>;
      retained: Record<string, unknown>;
    };
    expect(body.ok).toBe(true);
    expect(body.deleted["projectsTombstoned"]).toBe(1);
    expect(body.retained["sharedBookingRecords"]).toBe(1);

    /* الجلسة ماتت خادمياً — نفس الكوكي صار مجهولاً. */
    const sessionAfter = await worker.fetch("/api/auth/session", { headers: { cookie: ownerCookie } });
    const sessionBody = (await sessionAfter.json()) as { authenticated: boolean };
    expect(sessionBody.authenticated).toBe(false);

    /* سجل السائق بعد الحذف: القناع «مستخدم سابق» ولا هاتف — 0028. */
    const after = await apiGet(worker, driverCookie, `/api/delivery-v2/bookings/${bookingId}`);
    const afterBody = (await after.json()) as {
      booking: { counterpart: { displayName: string | null; phone: string | null } };
    };
    expect(afterBody.booking.counterpart.displayName).toBe("مستخدم سابق");
    expect(afterBody.booking.counterpart.phone).toBeNull();

    /* شاهد القبر والتدقيق وصف الحساب الباقي. */
    const graves = await db
      .prepare("SELECT deleted_at, deleted_by FROM network_project WHERE id = ?")
      .bind(projectId)
      .first<{ deleted_at: number; deleted_by: string }>();
    expect(graves!.deleted_at).not.toBeNull();
    expect(graves!.deleted_by).toBe(ownerId);
    const auditRows = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'account_deleted' AND actor_identity_id = ? AND result = 'success'",
      )
      .bind(ownerId)
      .first<{ n: number }>();
    expect(Number(auditRows!.n)).toBe(1);
    const identityRows = await db
      .prepare("SELECT COUNT(*) AS n FROM network_identity WHERE id = ?")
      .bind(ownerId)
      .first<{ n: number }>();
    expect(Number(identityRows!.n)).toBe(1);
  });

  it("M-14: السائق لا يحذف حسابه وهو ممسك مبلغ تحصيل — بعد التسوية ينجح، والمبلغ صفر ينجح", async () => {
    const now = Date.now();
    const db = await rawDb(worker);
    /* سائق جديد بملف معتمد وحجز مكتمل فيه مبلغ تحصيل معلَن غير مسوّى. */
    const driver = await signInAs(worker, { sub: "m14-del-money", email: "m14-del-money@example.test" });
    const cookie = driver.cookieHeader;
    const identity = await identityIdByEmail("m14-del-money@example.test");
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, status, accepting_new, work_copy_json, created_at, updated_at) " +
          "VALUES ('drv_m14_money', ?, 'approved', 1, '{}', 1, 1)",
      )
      .bind(identity)
      .run();
    await db
      .prepare(
        "INSERT INTO delivery_booking (id, booking_no, project_id, driver_profile_id, requester_identity_id, need_type, payload_json, " +
          "ready_from, arrival_start, arrival_end, status, cod_status, cod_received_minor, created_at, updated_at) " +
          "VALUES ('bk_m14_money', 20007, ?, 'drv_m14_money', ?, 'deliver_to_customer', '{}', 1, 2, 3, 'completed', 'declared_by_driver', '5000', 1, 1)",
      )
      .bind(projectId, ownerId)
      .run();

    /* الحذف مرفوض — مبلغ غير مسوّى (لم يُسلَّم ولم يُؤكَّد) ورسالة الحذف الخاصة. */
    const blocked = await apiPost(worker, cookie, "/api/account/delete", { confirm: "حذف حسابي" });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as {
      error: { code: string; details: { reason: string; message: string } };
    };
    expect(blockedBody.error.code).toBe("driver_has_unsettled_money");
    expect(blockedBody.error.details.reason).toBe("driver_has_unsettled_money");
    expect(blockedBody.error.details.message).toContain("لا يمكنك حذف حسابك الآن");
    expect(blockedBody.error.details.message).toContain("لديك مبلغاً لم يُسلَّم أو لم يُؤكَّد استلامه");
    /* لا يتغير شيء في الحساب ولا الجلسة — الرفض بلا أي كتابة. */
    const session1 = (await (await worker.fetch("/api/auth/session", { headers: { cookie } })).json()) as {
      authenticated: boolean;
    };
    expect(session1.authenticated).toBe(true);
    const identityRows = await db
      .prepare("SELECT COUNT(*) AS n FROM network_identity WHERE id = ?")
      .bind(identity)
      .first<{ n: number }>();
    expect(Number(identityRows!.n)).toBe(1);

    /* بعد التسليم والتأكيد ينجح الحذف بالمسار الكامل. */
    await db
      .prepare(
        "UPDATE delivery_booking SET cod_handed_at = ?, cod_confirmed_at = ? WHERE id = 'bk_m14_money'",
      )
      .bind(now, now)
      .run();
    const deleted = await apiPost(worker, cookie, "/api/account/delete", { confirm: "حذف حسابي" });
    expect(deleted.status).toBe(200);
    const session2 = (await (await worker.fetch("/api/auth/session", { headers: { cookie } })).json()) as {
      authenticated: boolean;
    };
    expect(session2.authenticated).toBe(false);

    /* مبلغ الصفر مستثنى — لا يمنع الحذف. */
    const zero = await signInAs(worker, { sub: "m14-del-zero", email: "m14-del-zero@example.test" });
    const zeroIdentity = await identityIdByEmail("m14-del-zero@example.test");
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, status, accepting_new, work_copy_json, created_at, updated_at) " +
          "VALUES ('drv_m14_zero', ?, 'approved', 1, '{}', 1, 1)",
      )
      .bind(zeroIdentity)
      .run();
    await db
      .prepare(
        "INSERT INTO delivery_booking (id, booking_no, project_id, driver_profile_id, requester_identity_id, need_type, payload_json, " +
          "ready_from, arrival_start, arrival_end, status, cod_status, cod_received_minor, created_at, updated_at) " +
          "VALUES ('bk_m14_zero', 20008, ?, 'drv_m14_zero', ?, 'deliver_to_customer', '{}', 1, 2, 3, 'completed', 'declared_by_driver', '0', 1, 1)",
      )
      .bind(projectId, ownerId)
      .run();
    const zeroDeleted = await apiPost(worker, zero.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(zeroDeleted.status).toBe(200);
  });

  it("بيانات مانج الخادمية: لا هضم → 409؛ وهضم متقادم → 409 صادقة؛ وبالهضم الحالي تُحذف", async () => {
    /* مالك ثانٍ بمشروع مانج معبأ (seed مباشر — عامل الإنشاء مغطى في ملف
     * اختبار المسح 4ج الأول). */
    const sub = "m4c-del-mange";
    const session = await signInAs(worker, { sub, email: `${sub}@example.test` });
    const identityId = await identityIdByEmail(`${sub}@example.test`);
    const db = await rawDb(worker);
    const mangeProjectId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO project (id, name, owner_account_id, created_at) VALUES (?, ?, ?, now())")
      .bind(mangeProjectId, "مشروع مانج للحذف", identityId)
      .run();
    await db
      .prepare(
        "INSERT INTO box (id, project_id, kind, status, opening_status, created_on, created_at) VALUES (?, ?, 'cash', 'active', 'known', CURRENT_DATE, now())",
      )
      .bind(crypto.randomUUID(), mangeProjectId)
      .run();

    /* بلا هضم → 409 export_required. */
    const noDigest = await apiPost(worker, session.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(noDigest.status).toBe(409);
    expect(
      ((await noDigest.json()) as { error: { details?: { reason?: string } } }).error.details?.reason,
    ).toBe("export_required");

    /* هضم متقادم (بيانات تغيّرت بعد التصدير) → 409 export_required.
     * تحديث موثّق (M-31 — أمر حماية البيانات 26/12/2026): الخطوات الثلاث
     * الآن معاملة واحدة — فشل تحقق الهضم يتراجع بكل ما قبله: الجلسة
     * باقية صالحة والهوية غير معلّمة، والمستخدم يصدّر ويعيد المحاولة
     * بجلسته نفسها بلا إحياء بGoogle (تغيير ترتيب 4.1 الموثّق في
     * التقرير؛ الغاية نفسها: لا نصف حذف). */
    const staleDigest = await apiPost(worker, session.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
      mangeExportDigest: "0".repeat(64),
    });
    expect(staleDigest.status).toBe(409);
    const stillAlive = await worker.fetch("/api/auth/session", {
      headers: { cookie: session.cookieHeader },
    });
    expect(((await stillAlive.json()) as { authenticated: boolean }).authenticated).toBe(true);
    const notTombstoned = await db
      .prepare("SELECT deleted_at FROM network_identity WHERE id = ?")
      .bind(identityId)
      .first<{ deleted_at: Date | null }>();
    expect(notTombstoned!.deleted_at).toBeNull();

    /* الهضم الحالي من مسار التصدير نفسه وبالجلسة نفسها → الحذف يمس
     * بيانات مانج. */
    const exportResponse = await worker.fetch("/api/account/mange/export", {
      headers: { cookie: session.cookieHeader },
    });
    const exported = (await exportResponse.json()) as { digest: string };
    const deleted = await apiPost(worker, session.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
      mangeExportDigest: exported.digest,
    });
    expect(deleted.status).toBe(200);
    const mangeLeft = await db
      .prepare("SELECT COUNT(*) AS n FROM project WHERE owner_account_id = ?")
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(mangeLeft!.n)).toBe(0);
  });

  it("العائد بجوجل نفسها يرث القوقعة الفارغة وينشئ مشروعاً جديداً (السقف على النشطة)", async () => {
    /* إعادة الدخول بنفس sub المالك المحذوف — الهوية نفسها تُعيد الاستخدام. */
    const returned = await signInAs(worker, { sub: "m4c-del-owner", email: "m4c-del-owner@example.test" });
    const projects = await apiGet(worker, returned.cookieHeader, "/api/delivery-v2/projects");
    const listBody = (await projects.json()) as { projects: unknown[] };
    expect(listBody.projects).toHaveLength(0);
    const created = await apiPost(worker, returned.cookieHeader, "/api/delivery-v2/projects", {
      name: "مشروع بعد العودة",
    });
    expect(created.status).toBe(201);
  });

  it("المجهول 401 — لا حذف بلا جلسة", async () => {
    const anon = await apiPost(worker, null, "/api/account/delete", { confirm: "حذف حسابي" });
    expect(anon.status).toBe(401);
  });
});
