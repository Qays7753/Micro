/**
 * مركز التحكم (أمر 2/1/2027) — البند 7: حذف حساب موقوف بقرار من الإدارة.
 *  - (أ) صفحة الدخول للموقوف تحمل جملة الطلب بالبريد.
 *  - (ب) الفعل في صفحة الشخص للموقوف وحده: غير الموقوف 409، وكلمة التأكيد
 *    «حذف الحساب» والسبب إلزاميان، وبلاغ مفتوح عنه يمنع الحذف حتى يُعالج،
 *    والعوائق نفسها (حجز جارٍ) تمنعه ثم ينجح بعد زوالها؛ والكود هو كود
 *    حذف صاحب الحساب نفسه (deleteIdentityData) بلا نسخة ثانية.
 *  - (ج) تأكيد البيانات المالية إلزامي، ورد الإدارة يحمل أعداداً فقط (لا
 *    بيانات مالية تُرى ولا تُنزَّل).
 *  - (د) الحذف ليس مخرجاً من الإيقاف: الدخول بGoogle نفسها بعده يبقى مرفوضاً.
 *  - حذف الشخص حسابه بنفسه كما كان: اختبارات account.delete.test.ts
 *    وaccount.delete.r2photos.test.ts تُشغَّل بلا أي تعديل.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const ADMIN_EMAIL = "cc-del-admin@example.test";
let worker: WorkerInstance;
let adminCookie: string;
let targetCookie: string;
let targetIdentityId: string;
let plainCookie: string;
let plainIdentityId: string;

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db.prepare("SELECT id FROM network_identity WHERE email = ?").bind(email).first<{
    id: string;
  }>();
  if (row === null) throw new Error(`no identity ${email}`);
  return row.id;
}

async function adminDelete(identityId: string, body: Record<string, unknown>): Promise<Response> {
  return apiPost(worker, adminCookie, `/api/admin/panel/identities/${identityId}/delete`, body);
}

async function errorOf(response: Response): Promise<{ code: string; reason: string; message: string }> {
  const body = (await response.json()) as {
    error: { code: string; details?: { reason?: string; message?: string } };
  };
  return {
    code: body.error.code,
    reason: body.error.details?.reason ?? "",
    message: body.error.details?.message ?? "",
  };
}

/** محاولة دخول Google sub معيناً وإرجاع ردّ صفحة الدخول (لا يجلس جلسة). */
async function googleSignInAttempt(sub: string, email: string): Promise<Response> {
  const startResponse = await worker.fetch("/api/auth/google/start");
  const flowCookie = /micro_flow=([^;]+)/.exec(startResponse.headers.get("set-cookie") ?? "")?.[1] ?? "";
  const location = new URL(startResponse.headers.get("location") ?? "");
  const state = location.searchParams.get("state") ?? "";
  const nonce = location.searchParams.get("nonce") ?? "";
  worker.googleMock.nextPayload = {
    iss: "https://accounts.google.com",
    aud: "test-client-id",
    exp: Math.floor(Date.now() / 1000) + 3600,
    nonce,
    sub,
    email,
    email_verified: true,
    name: "اسم",
    picture: null,
  };
  return worker.fetch(`/api/auth/google/callback?code=c&state=${encodeURIComponent(state)}`, {
    headers: { cookie: `micro_flow=${flowCookie}` },
  });
}

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: ADMIN_EMAIL } });
  adminCookie = (await signInAs(worker, { sub: "cc-del-admin", email: ADMIN_EMAIL, name: "مدير الحذف" }))
    .cookieHeader;
  targetCookie = (
    await signInAs(worker, { sub: "cc-del-target", email: "cc-del-target@example.test", name: "موقوف" })
  ).cookieHeader;
  targetIdentityId = await identityIdOf("cc-del-target@example.test");
  plainCookie = (
    await signInAs(worker, { sub: "cc-del-plain", email: "cc-del-plain@example.test", name: "عادي" })
  ).cookieHeader;
  plainIdentityId = await identityIdOf("cc-del-plain@example.test");
  const suspended = await apiPost(
    worker,
    adminCookie,
    `/api/admin/panel/identities/${targetIdentityId}/suspend`,
    {
      reason: "مخالفة موثقة",
    },
  );
  expect(suspended.status).toBe(201);
});

afterAll(async () => {
  await worker.close();
});

describe("البند 7أ — صفحة الدخول للموقوف", () => {
  it("تحمل جملة طلب الحذف بالبريد مع سبب الإيقاف", async () => {
    const page = await googleSignInAttempt("cc-del-target", "cc-del-target@example.test");
    expect(page.status).toBe(403);
    const html = await page.text();
    expect(html).toContain("حسابك موقوف حاليًا بقرار إداري. السبب المسجل: مخالفة موثقة");
    expect(html).toContain("لطلب حذف حسابك، راسلنا على البريد المذكور في صفحة الخصوصية.");
  });
});

describe("البند 7ب — فعل الحذف من الإدارة", () => {
  it("غير المدير 403، وحساب غير موقوف 409، وحساب الإدارة 403", async () => {
    const notAdmin = await apiPost(
      worker,
      plainCookie,
      `/api/admin/panel/identities/${targetIdentityId}/delete`,
      {
        reason: "محاولة",
        confirm: "حذف الحساب",
        financialDataConfirmed: true,
      },
    );
    expect(notAdmin.status).toBe(403);
    const notSuspended = await adminDelete(plainIdentityId, {
      reason: "ليس موقوفاً",
      confirm: "حذف الحساب",
      financialDataConfirmed: true,
    });
    expect(notSuspended.status).toBe(409);
    expect((await errorOf(notSuspended)).reason).toBe("identity_not_suspended");
    const adminId = await identityIdOf(ADMIN_EMAIL);
    const adminTarget = await adminDelete(adminId, {
      reason: "حساب إدارة",
      confirm: "حذف الحساب",
      financialDataConfirmed: true,
    });
    expect(adminTarget.status).toBe(403);
    /* لم يُحذف شيء. */
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT deleted_at FROM network_identity WHERE id = ?")
      .bind(plainIdentityId)
      .first<{
        deleted_at: string | null;
      }>();
    expect(row!.deleted_at).toBeNull();
  });

  it("كلمة التأكيد «حذف الحساب» والسبب وتأكيد البيانات المالية كلها إلزامية", async () => {
    const wrongWords = await adminDelete(targetIdentityId, {
      reason: "طلب صاحب الحساب",
      confirm: "حذف حسابي",
      financialDataConfirmed: true,
    });
    expect(wrongWords.status).toBe(400);
    expect((await errorOf(wrongWords)).reason).toBe("confirmation_token_required");
    const shortReason = await adminDelete(targetIdentityId, {
      reason: "م",
      confirm: "حذف الحساب",
      financialDataConfirmed: true,
    });
    expect(shortReason.status).toBe(400);
    /* (ج) بدون تأكيد البيانات المالية لا حذف. */
    const noConfirmation = await adminDelete(targetIdentityId, {
      reason: "طلب صاحب الحساب",
      confirm: "حذف الحساب",
    });
    expect(noConfirmation.status).toBe(400);
    const noConfirmationError = await errorOf(noConfirmation);
    expect(noConfirmationError.reason).toBe("financial_data_confirmation_required");
    expect(noConfirmationError.message).toBe(
      "أكّد صاحب الحساب أنه لا يريد نسخة من بياناته المالية، أو أنه استلمها.",
    );
  });

  it("بلاغ مفتوح عنه في السوق يمنع الحذف (409)، وبعد معالجته يُكمَل", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, created_at, updated_at) VALUES ('vnd_del', ?, 'متجر', 'shop', ?, ?)",
      )
      .bind(targetIdentityId, now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, status, created_at, updated_at) VALUES ('lst_del', 'vnd_del', 'إعلان', 'published', ?, ?)",
      )
      .bind(now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, status, created_at) VALUES (?, 'lst_del', 'spam', 'open', ?)",
      )
      .bind(plainIdentityId, now)
      .run();
    const blocked = await adminDelete(targetIdentityId, {
      reason: "طلب صاحب الحساب",
      confirm: "حذف الحساب",
      financialDataConfirmed: true,
    });
    expect(blocked.status).toBe(409);
    expect((await errorOf(blocked)).reason).toBe("open_report_blocks_deletion");
    await db.prepare("UPDATE mk_report SET status = 'no_violation' WHERE listing_id = 'lst_del'").run();
  });

  it("العوائق نفسها: حجز جارٍ يمنع الحذف (409)، وبعد إلغائه يُحذف بالكود نفسه", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    /* سائق ومشروع وحجز جارٍ للحساب الموقوف (طلب من صاحبه). */
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, work_copy_json, status, created_at, updated_at) VALUES ('drv_del', ?, '{}', 'draft', ?, ?)",
      )
      .bind(plainIdentityId, now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at) VALUES ('prj_del', ?, 'مشروع', 1, ?, ?)",
      )
      .bind(targetIdentityId, now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO delivery_booking (id, booking_no, project_id, driver_profile_id, requester_identity_id, need_type, payload_json, ready_from, arrival_start, arrival_end, status, created_at, updated_at) " +
          "VALUES ('bkg_del', 990001, 'prj_del', 'drv_del', ?, 'deliver_to_customer', '{}', ?, ?, ?, 'awaiting_driver', ?, ?)",
      )
      .bind(targetIdentityId, now, now, now, now, now)
      .run();
    const blocked = await adminDelete(targetIdentityId, {
      reason: "طلب صاحب الحساب",
      confirm: "حذف الحساب",
      financialDataConfirmed: true,
    });
    expect(blocked.status).toBe(409);
    expect((await errorOf(blocked)).reason).toBe("ongoing_booking_blocks_deletion");
    const stillThere = await db
      .prepare("SELECT deleted_at FROM network_identity WHERE id = ?")
      .bind(targetIdentityId)
      .first<{
        deleted_at: string | null;
      }>();
    expect(stillThere!.deleted_at).toBeNull();

    await db.prepare("UPDATE delivery_booking SET status = 'cancelled' WHERE id = 'bkg_del'").run();
    /* بلاغ مفتوح عنه في التوصيل (حالة إدارية غير محلولة محسوبة عليه كصاحب
     * مشروع) يمنع الحذف مثله كمثال السوق؛ وبعد حلّه يُحذف. */
    await db
      .prepare(
        "INSERT INTO delivery_admin_case (id, booking_id, kind, reporter_identity_id, reporter_side, opened_at, counted_on, created_at) " +
          "VALUES ('case_del', 'bkg_del', 'problem', ?, 'owner', ?, 'project', ?)",
      )
      .bind(plainIdentityId, now, now)
      .run();
    const blockedByCase = await adminDelete(targetIdentityId, {
      reason: "طلب صاحب الحساب",
      confirm: "حذف الحساب",
      financialDataConfirmed: true,
    });
    expect(blockedByCase.status).toBe(409);
    const caseError = await errorOf(blockedByCase);
    expect(caseError.reason).toBe("open_report_blocks_deletion");
    expect(caseError.message).toContain("في التوصيل");
    await db.prepare("UPDATE delivery_admin_case SET resolved_at = ? WHERE id = 'case_del'").bind(now).run();
    /* وإشارة غير متجاهَلة ضده (على مشروعه) تمنع مثله حتى تُتجاهَل الإدارة. */
    await db
      .prepare(
        "INSERT INTO delivery_flag (id, side, project_id, booking_id, kind, created_at) VALUES ('flag_del', 'project', 'prj_del', 'bkg_del', 'late', ?)",
      )
      .bind(now)
      .run();
    const blockedByFlag = await adminDelete(targetIdentityId, {
      reason: "طلب صاحب الحساب",
      confirm: "حذف الحساب",
      financialDataConfirmed: true,
    });
    expect(blockedByFlag.status).toBe(409);
    expect((await errorOf(blockedByFlag)).reason).toBe("open_report_blocks_deletion");
    await db.prepare("UPDATE delivery_flag SET ignored_at = ? WHERE id = 'flag_del'").bind(now).run();
    const deleted = await adminDelete(targetIdentityId, {
      reason: "طلب صاحب الحساب بالبريد",
      confirm: "حذف الحساب",
      financialDataConfirmed: true,
    });
    expect(deleted.status).toBe(200);
    const body = (await deleted.json()) as Record<string, unknown>;
    /* (ج) رد الإدارة أعداد وحالة فقط — لا بيانات مالية تُرى ولا تنزيل. */
    expect(Object.keys(body).sort()).toEqual(["deleted", "deletedAt", "identityId", "ok"]);
    const counts = body.deleted as Record<string, unknown>;
    /* جلساته سُحبت جميعاً وقت الإيقاف، فلا جلسة حية يُسحبها الحذف (0 صادق). */
    expect(counts.sessionsRevoked).toBe(0);
    expect(counts.projectsTombstoned).toBe(1);
    for (const value of Object.values(counts)) expect(typeof value).toBe("number");

    /* الحساب محذوف (شاهد قبر) وإيقافه باقٍ، والسجل بفاعل الإدارة وسببه. */
    const after = await db
      .prepare("SELECT deleted_at FROM network_identity WHERE id = ?")
      .bind(targetIdentityId)
      .first<{ deleted_at: string | null }>();
    expect(after!.deleted_at).not.toBeNull();
    const suspension = await db
      .prepare("SELECT COUNT(*) AS n FROM identity_suspension WHERE identity_id = ? AND lifted_at IS NULL")
      .bind(targetIdentityId)
      .first<{ n: number }>();
    expect(Number(suspension!.n)).toBe(1);
    const audits = await db
      .prepare(
        "SELECT action, actor_identity_id, meta_json FROM network_audit_event WHERE object_id = ? AND action IN ('admin_account_deleted', 'account_deleted') ORDER BY id",
      )
      .bind(targetIdentityId)
      .all<{ action: string; actor_identity_id: string; meta_json: string }>();
    expect(audits.results.map(row => row.action)).toEqual(["admin_account_deleted"]);
    expect(audits.results[0]!.actor_identity_id).toBe(await identityIdOf(ADMIN_EMAIL));
    expect((JSON.parse(audits.results[0]!.meta_json) as { reason: string }).reason).toBe(
      "طلب صاحب الحساب بالبريد",
    );
  });
});

describe("البند 7د — الحذف ليس مخرجاً من الإيقاف", () => {
  it("الدخول بGoogle نفسها بعد الحذف يبقى مرفوضاً بالإيقاف (403) ولا تُفتح جلسة", async () => {
    const page = await googleSignInAttempt("cc-del-target", "cc-del-target@example.test");
    expect(page.status).toBe(403);
    expect(await page.text()).toContain("حسابك موقوف حاليًا بقرار إداري");
    expect(page.headers.get("set-cookie")).toBeNull();
    const db = await rawDb(worker);
    const sessions = await db
      .prepare("SELECT COUNT(*) AS n FROM network_session WHERE identity_id = ? AND revoked_at IS NULL")
      .bind(targetIdentityId)
      .first<{ n: number }>();
    expect(Number(sessions!.n)).toBe(0);
    /* الجلسة القديمة ماتت أيضاً. */
    const dead = await apiGet(worker, targetCookie, "/api/auth/session");
    expect(((await dead.json()) as { authenticated: boolean }).authenticated).toBe(false);
  });
});
