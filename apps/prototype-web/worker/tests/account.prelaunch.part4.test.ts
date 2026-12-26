/**
 * أمر ما قبل الإطلاق — الجزء 4.1 (امتداد SYS-19) ثم M-31 (أمر حماية
 * البيانات والتوصيل 26/12/2026): حذف الحساب ذري كلياً — معاملة واحدة.
 * ما يُختبر بالمسارات نفسها فوق PostgreSQL حقيقية عبر workerd كامل:
 *  - **فشل مصمم في خطوة مانج (آخر الخطوات)**: مشغّل يفشل حذف مانج داخل
 *    المعاملة الكلية → الرد 500، والهوية غير معلّمة، والجلسات كلها
 *    باقية حية (المستخدم يستطيع إعادة المحاولة فوراً بلا إحياء بGoogle)،
 *    وبيانات مانج المالية سليمة بلا أي ضياع، ولا سطر تدقيق — التراجع
 *    الكامل (M-31: أي فشل يتراجع بالكل — إما حُذف كل شيء أو بقي
 *    الحساب يعمل وبياناته كاملة).
 *  - **الإعادة آمنة (idempotent)**: إعادة الحذف بالهضم نفسه وبالجلسة
 *    نفسها تكمل: بيانات مانج تُمس بعد تحقق الهضم، والعلامة تعود، وسطر
 *    التدقيق واحد، والجلسة ميتة بعدها.
 *  - **الهوية المحذوفة موقوفة بين الحذف والدخول التالي**: جلسة مسرّبة
 *    (صف حي بيد الاختبار مباشرة بعد الحذف) لا تفتح طلبًا — resolveSession
 *    يرشّح الهوية المعلّمة (حاجز احتياط صارم لا مصدر الحقيقة).
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiPost, apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { sha256Hex } from "../crypto.ts";

let worker: WorkerInstance;

async function identityIdByEmail(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row === null || row === undefined) throw new Error(`no identity for ${email}`);
  return row.id;
}

/** يمنع حذف صف المشروع — الفشل المصمم داخل معاملة deleteManageProject
 * (المشروع آخر ما يُحذف فيها، فالفشل يتراجع بكل ما قبله). */
async function armDesignedFailure(): Promise<void> {
  const db = await rawDb(worker);
  await db
    .prepare(
      "CREATE FUNCTION micro_prelaunch_41_fail() RETURNS trigger AS $fn$ " +
        "BEGIN RAISE EXCEPTION 'designed failure after step 1 (pre-launch 4.1)'; END $fn$ LANGUAGE plpgsql",
    )
    .run();
  await db
    .prepare(
      "CREATE TRIGGER micro_prelaunch_41_fail_trigger BEFORE DELETE ON project " +
        "FOR EACH ROW EXECUTE FUNCTION micro_prelaunch_41_fail()",
    )
    .run();
}

async function disarmDesignedFailure(): Promise<void> {
  const db = await rawDb(worker);
  await db.prepare("DROP TRIGGER IF EXISTS micro_prelaunch_41_fail_trigger ON project").run();
  await db.prepare("DROP FUNCTION IF EXISTS micro_prelaunch_41_fail()").run();
}

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

describe("أمر ما قبل الإطلاق 4.1 + M-31 — حذف الحساب ذري كلياً (امتداد SYS-19)", () => {
  it("فشل مصمم في خطوة مانج: الهوية غير معلّمة والجلسات حية وبيانات مانج سليمة، والإعادة بالجلسة نفسها تكمل بلا ضياع", async () => {
    const sub = "prelaunch-41-owner";
    const email = `${sub}@example.test`;
    const session = await signInAs(worker, { sub, email });
    const identityId = await identityIdByEmail(email);
    const db = await rawDb(worker);

    /* مشروع مانج معبأ (بذر مباشر كما في ملف 4ج الأول) + جلسة ثانية
     * (جهاز آخر) حتى يُثبت الإبطال كل الجلسات لا جلستها الحالية. */
    const mangeProjectId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO project (id, name, owner_account_id, created_at) VALUES (?, ?, ?, now())")
      .bind(mangeProjectId, "مشروع مانج 4.1", identityId)
      .run();
    await db
      .prepare(
        "INSERT INTO box (id, project_id, kind, status, opening_status, created_on, created_at) VALUES (?, ?, 'cash', 'active', 'known', CURRENT_DATE, now())",
      )
      .bind(crypto.randomUUID(), mangeProjectId)
      .run();
    const secondDevice = await signInAs(worker, { sub, email });

    /* التصدير أولاً (هضم حال) — المسار الكنوني. */
    const exportResponse = await worker.fetch("/api/account/mange/export", {
      headers: { cookie: session.cookieHeader },
    });
    expect(exportResponse.status).toBe(200);
    const exported = (await exportResponse.json()) as { digest: string };

    /* الفشل المصمم: فشل حذف مانج (آخر الخطوات داخل المعاملة الكلية —
     * M-31) → 500 صادقة، لا نصف حذف صامت ولا حساب مقفول. */
    await armDesignedFailure();
    let failed: Response;
    try {
      failed = await apiPost(worker, session.cookieHeader, "/api/account/delete", {
        confirm: "حذف حسابي",
        mangeExportDigest: exported.digest,
      });
    } finally {
      await disarmDesignedFailure();
    }
    expect(failed!.status).toBe(500);

    /* M-31: التراجع الكلي — (1) لم يثبت أيضاً: كل الجلسات حية (الجهازان
     * معاً) والهوية غير معلّمة، والمستخدم يستطيع إعادة المحاولة فوراً. */
    const sessionsRow = await db
      .prepare("SELECT COUNT(*) AS live FROM network_session WHERE identity_id = ? AND revoked_at IS NULL")
      .bind(identityId)
      .first<{ live: number }>();
    expect(Number(sessionsRow!.live)).toBe(2);
    const identityRow = await db
      .prepare("SELECT deleted_at FROM network_identity WHERE id = ?")
      .bind(identityId)
      .first<{ deleted_at: Date | null }>();
    expect(identityRow!.deleted_at).toBeNull();

    /* الجلسة الحالية ما زالت صالحة خادميًا (M-31: بقاء الجلسة بعد فشل
     * أي خطوة — بلا إحياء بGoogle). */
    const sessionAfter = await worker.fetch("/api/auth/session", {
      headers: { cookie: session.cookieHeader },
    });
    expect(((await sessionAfter.json()) as { authenticated: boolean }).authenticated).toBe(true);

    /* بيانات مانج المالية سليمة — المعاملة الكلية تراجعت (لا ضياع). */
    const mangeRow = await db
      .prepare("SELECT COUNT(*) AS n FROM project WHERE id = ? AND owner_account_id = ?")
      .bind(mangeProjectId, identityId)
      .first<{ n: number }>();
    expect(Number(mangeRow!.n)).toBe(1);
    const boxRow = await db
      .prepare("SELECT COUNT(*) AS n FROM box WHERE project_id = ?")
      .bind(mangeProjectId)
      .first<{ n: number }>();
    expect(Number(boxRow!.n)).toBe(1);

    /* الحذف لم يكتمل: لا سطر تدقيق، والمشروع الموحد لم يُقبّر (الترتيب
     * الجديد: القبر جزء المعاملة الواحدة فيتراجع معها). */
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'account_deleted' AND actor_identity_id = ?",
      )
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(0);

    /* الإعادة (M-31): بالجلسة نفسها والهضم نفسه (البيانات لم تتغير)
     * تكمل: 200 وبيانات مانج ممسوسة بعد تحقق الهضم، والعلامة موضوعة،
     * وسطر التدقيق واحد، والجلسة ميتة بعدها، والجهاز الثاني بقيت جلسته
     * ميتة أيضاً (إبطال الجلسات كلها داخل المعاملة الناجحة). */
    const retry = await apiPost(worker, session.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
      mangeExportDigest: exported.digest,
    });
    expect(retry.status).toBe(200);
    const mangeLeft = await db
      .prepare("SELECT COUNT(*) AS n FROM project WHERE owner_account_id = ?")
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(mangeLeft!.n)).toBe(0);
    const finalIdentity = await db
      .prepare("SELECT deleted_at FROM network_identity WHERE id = ?")
      .bind(identityId)
      .first<{ deleted_at: Date | null }>();
    expect(finalIdentity!.deleted_at).not.toBeNull();
    const auditFinal = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'account_deleted' AND actor_identity_id = ? AND result = 'success'",
      )
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(auditFinal!.n)).toBe(1);
    const sessionAfterRetry = await worker.fetch("/api/auth/session", {
      headers: { cookie: session.cookieHeader },
    });
    expect(((await sessionAfterRetry.json()) as { authenticated: boolean }).authenticated).toBe(false);
    const secondDeviceAfter = await worker.fetch("/api/auth/session", {
      headers: { cookie: secondDevice.cookieHeader },
    });
    expect(((await secondDeviceAfter.json()) as { authenticated: boolean }).authenticated).toBe(false);
  }, 120_000);

  it("الهوية المحذوفة موقوفة بين الحذف والدخول التالي — جلسة مسرّبة لا تفتح طلبًا", async () => {
    const sub = "prelaunch-41-leak";
    const email = `${sub}@example.test`;
    const session = await signInAs(worker, { sub, email });
    const identityId = await identityIdByEmail(email);
    const db = await rawDb(worker);

    /* حذف كامل (لا مانج → لا هضم) — نجاح واحد يكفي. */
    const deleted = await apiPost(worker, session.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deleted.status).toBe(200);

    /* جلسة «مسرّبة»: صف حي بيد الاختبار مباشرة (بلا revoked_at وبصلاحية
     * آتية) — الحاجز الاحتياطي في resolveSession يجب أن يرشّح الهوية
     * المعلّمة deleted_at مهما بقيت جلسة حية. */
    const leakedToken = `leaked-${crypto.randomUUID()}`;
    await db
      .prepare(
        "INSERT INTO network_session (id, identity_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        `ses_${crypto.randomUUID().slice(0, 12)}`,
        identityId,
        await sha256Hex(leakedToken),
        Date.now(),
        Date.now() + 60 * 60 * 1000,
      )
      .run();
    const leakedSession = await worker.fetch("/api/auth/session", {
      headers: { cookie: `micro_session=${leakedToken}` },
    });
    expect(((await leakedSession.json()) as { authenticated: boolean }).authenticated).toBe(false);

    /* الدخول الصريح بGoogle نفسها هو الإحياء الوحيد — يعمل كما كان. */
    const revived = await signInAs(worker, { sub, email });
    const revivedInfo = await apiGet(worker, revived.cookieHeader, "/api/auth/session");
    expect(((await revivedInfo.json()) as { authenticated: boolean }).authenticated).toBe(true);
  });
});
