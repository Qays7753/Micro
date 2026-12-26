/**
 * 4ج — قبول شرط الإطلاق (خطة التنفيذ §الجزء 4ج): زر «ابدأ من جديد» يمسح
 * بيانات مانج **على الخادم**. المساران الجديدان (GET /api/account/mange/
 * export وPOST /api/account/mange/reset) على الحقيقية فوق PostgreSQL:
 *  - حساب بلا مشروع مانج: التصدير exists:false والمسح alreadyClean:true
 *    (idempotent — إعادة الضغط بعد نجاح ليست خطأ).
 *  - حساب بمشروع مانج معبأ: التصدير يعيد المغلف والهضم؛ المسح بلا هضم
 *    يُرفض (export_required)، وبكلمة تأكيد غير «ابدأ من جديد» يُرفض
 *    (400)، وبتغيير البيانات بين التصدير والمسح يُرفض (هضم غير متطابق
 *    → export_required الصادقة)، وبالكلمة والهضم يمسح كل جداول مانج
 *    المشروع بلا يتيم، ويسجل سطر تدقيق، والمشروع الموحد network_project
 *    للحساب (حجوزات v2) يبقى كما هو — المسح مانجي محض.
 *  - العزل: مشروع الغير لا يظهر في تصدير الحساب الآخر (R-24)، والمجهول
 *    401، و«ابدأ من جديد» بعد المسح يعمل: OP-SETUP يعيد الإنشاء.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { MANAGE_EXPORT_VERSION } from "../application/manage/exportDelete.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

async function withSql<T>(run: (sql: import("postgres").Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** ينشئ مشروع مانج مباشرة (المسار الكنسي OP-SETUP أبطأ من اللازم هنا —
 * يغطيه اختبار المسح الختامي بند «ابدأ من جديد يعمل بعده»)؛
 * owner_account_id = معرّف الهوية (نفس ما تراه المسارات). */
async function seededProject(identityId: string): Promise<string> {
  const projectId = crypto.randomUUID();
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner: identityId,
      today: "2026-12-08",
      boxes: [
        { kind: "cash", opening: { openingFils: 500_000 } },
        { kind: "account", opening: { openingFils: 0 } },
      ],
    }),
  );
  return projectId;
}

/** معرّف الهوية بالبريد — نفس ما يرتبط به owner_account_id للمشروع. */
async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return String(row!.id);
}

describe("4ج — «ابدأ من جديد»: وجه الخادم لبيانات مانج", () => {
  it("حساب بلا مشروع مانج: exists=false وalreadyClean=true (idempotent)", async () => {
    const sub = `m4c-none-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });

    const exportEmpty = await worker.fetch("/api/account/mange/export", {
      headers: { cookie: session.cookieHeader },
    });
    expect(exportEmpty.status).toBe(200);
    expect(((await exportEmpty.json()) as { exists: boolean }).exists).toBe(false);

    const resetClean = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد",
    });
    expect(resetClean.status).toBe(200);
    const body = (await resetClean.json()) as { ok: boolean; alreadyClean?: boolean };
    expect(body.ok).toBe(true);
    expect(body.alreadyClean).toBe(true);
  });

  it("الدورة الكاملة: تصدير → كلمة التأكيد والهضم → مسح كل جداول مانج بلا يتيم + تدقيق + network_project يبقى", async () => {
    const sub = `m4c-full-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);

    /* مشروع موحد (network_project) للحساب أولاً — يجب أن يبقى بعد المسح:
     * المسح مانجي محض ولا يمس حجوزات v2 أو المشروع الموحد. */
    const db = await rawDb(worker);
    const networkProjectId = `np4c-${suffix()}`;
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at) VALUES (?, ?, 'مشروع موحد', TRUE, 1, ?, ?)",
      )
      .bind(networkProjectId, identityId, now, now)
      .run();

    const projectId = await seededProject(identityId);

    /* المسح بلا هضم يُرفض: لا مسح بلا تصدير مسبق. */
    const noDigest = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد",
    });
    expect(noDigest.status).toBe(409);
    expect(
      ((await noDigest.json()) as { error: { details?: { reason?: string } } }).error.details?.reason,
    ).toBe("export_required");

    /* كلمة تأكيد غير حرفية يُرفض — لا مسح بالخطأ. */
    const wrongConfirm = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد ",
      exportDigest: "0".repeat(64),
    });
    expect(wrongConfirm.status).toBe(400);

    /* التصدير: المغلف والهضم. */
    const exportResponse = await worker.fetch("/api/account/mange/export", {
      headers: { cookie: session.cookieHeader },
    });
    expect(exportResponse.status).toBe(200);
    const exported = (await exportResponse.json()) as {
      exists: boolean;
      digest: string;
      envelope: { format: string; version: number; project: { id: string } };
    };
    expect(exported.exists).toBe(true);
    expect(exported.envelope.format).toBe("micro-manage-export");
    /* M-30: النسخة من الثابت (3 بعد دخول جدولي مواعيد الدفع المظروف) —
     * التثبيت الحرفي على 2 كان يثبّت النسخة بلا المواعيد. */
    expect(exported.envelope.version).toBe(MANAGE_EXPORT_VERSION);
    expect(exported.envelope.project.id).toBe(projectId);

    /* المسح الحقيقي: الكلمة الحرفية + هضم التصدير الحالي. */
    const resetResponse = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد",
      exportDigest: exported.digest,
    });
    expect(resetResponse.status).toBe(200);
    const resetBody = (await resetResponse.json()) as {
      ok: boolean;
      deleted: Record<string, number>;
    };
    expect(resetBody.ok).toBe(true);
    /* كل جدول مانج للمشروع مُسح — الصناديق (2) والسجلات الدائمة للمجموعتين
     * وصف المشروع نفسه. */
    expect(resetBody.deleted["box"]).toBe(2);
    expect(resetBody.deleted["ledger_entry"]).toBeGreaterThan(0);
    expect(resetBody.deleted["ledger_posting"]).toBeGreaterThan(0);
    expect(resetBody.deleted["project"]).toBe(1);

    /* بلا يتيم: كل جداول مانج صفر صفوف للمشروع. */
    const leftovers = await withSql(
      sql => sql`
      SELECT
        (SELECT COUNT(*) FROM box WHERE project_id = ${projectId}) AS box,
        (SELECT COUNT(*) FROM ledger_entry WHERE project_id = ${projectId}) AS entry,
        (SELECT COUNT(*) FROM ledger_posting WHERE project_id = ${projectId}) AS posting,
        (SELECT COUNT(*) FROM project WHERE id = ${projectId}) AS project
    `,
    );
    expect(Number(leftovers[0]!.box)).toBe(0);
    expect(Number(leftovers[0]!.entry)).toBe(0);
    expect(Number(leftovers[0]!.posting)).toBe(0);
    expect(Number(leftovers[0]!.project)).toBe(0);

    /* التدقيق: سطر mange_reset للفاعل نفسه على المشروع نفسه. */
    const auditRows = await withSql(
      sql => sql`
      SELECT COUNT(*) AS n FROM network_audit_event
      WHERE action = 'mange_reset' AND actor_identity_id = ${identityId}
        AND object_id = ${projectId} AND result = 'success'
    `,
    );
    expect(Number(auditRows[0]!.n)).toBe(1);

    /* المشروع الموحد يبقى — المسح مانجي محض. */
    const unified = await withSql(
      sql => sql`
      SELECT COUNT(*) AS n FROM network_project WHERE id = ${networkProjectId}
    `,
    );
    expect(Number(unified[0]!.n)).toBe(1);

    /* بعد المسح: التصدير exists:false والمسح alreadyClean:true. */
    const exportAfter = await worker.fetch("/api/account/mange/export", {
      headers: { cookie: session.cookieHeader },
    });
    expect(((await exportAfter.json()) as { exists: boolean }).exists).toBe(false);
    const resetAgain = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد",
    });
    expect(((await resetAgain.json()) as { alreadyClean?: boolean }).alreadyClean).toBe(true);
  });

  it("هضم غير متطابق: البيانات تغيّرت بين التصدير والمسح → الرفض الصادق export_required", async () => {
    const sub = `m4c-stale-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    const projectId = await seededProject(identityId);

    const exportResponse = await worker.fetch("/api/account/mange/export", {
      headers: { cookie: session.cookieHeader },
    });
    const exported = (await exportResponse.json()) as { digest: string };

    /* بيانات جديدة بعد التصدير — الهضم تغيّر (حدث غياب جديد). */
    await withSql(
      sql => sql`
      INSERT INTO absence_event (id, project_id, started_on, ended_on, complete)
      VALUES (${crypto.randomUUID()}, ${projectId}, '2026-12-09', '2026-12-10', FALSE)
    `,
    );

    const stale = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد",
      exportDigest: exported.digest,
    });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { details?: { reason?: string } } }).error.details?.reason).toBe(
      "export_required",
    );
    /* والمشروع باقٍ لم يُمسح. */
    const stillThere = await withSql(
      sql => sql`SELECT COUNT(*) AS n FROM project WHERE owner_account_id = ${identityId}`,
    );
    expect(Number(stillThere[0]!.n)).toBe(1);
  });

  it("العزل: مشروع الغير لا يُرى ولا يُمسح من حساب آخر؛ المجهول 401؛ و«ابدأ من جديد» يعمل بعدها (OP-SETUP)", async () => {
    const ownerSub = `m4c-owner-${suffix()}`;
    const strangerSub = `m4c-stranger-${suffix()}`;
    const owner = await signInAs(worker, { sub: ownerSub, email: `${ownerSub}@example.com` });
    const stranger = await signInAs(worker, { sub: strangerSub, email: `${strangerSub}@example.com` });
    const projectId = await seededProject(await identityIdOf(`${ownerSub}@example.com`));

    /* الغير: لا يرى مشروع المالك في تصديره (له exists=false إن لم يكن له
     * مشروع — نطاق المتصل وحده). */
    const strangerExport = await worker.fetch("/api/account/mange/export", {
      headers: { cookie: stranger.cookieHeader },
    });
    const strangerBody = (await strangerExport.json()) as { exists: boolean };
    expect(strangerBody.exists).toBe(false);

    /* المجهول: 401 على المسارين. */
    const anonExport = await worker.fetch("/api/account/mange/export");
    expect(anonExport.status).toBe(401);
    const anonReset = await apiPost(worker, null, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد",
    });
    expect(anonReset.status).toBe(401);

    /* مسح الغير لم يمس مشروع المالك. */
    const strangerReset = await apiPost(worker, stranger.cookieHeader, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد",
    });
    expect(strangerReset.status).toBe(200);
    const ownerRows = await withSql(sql => sql`SELECT COUNT(*) AS n FROM project WHERE id = ${projectId}`);
    expect(Number(ownerRows[0]!.n)).toBe(1);

    /* «ابدأ من جديد» بعد المسح: OP-SETUP الكنسي يعيد إنشاء مشروع مانج
     * جديد للحساب — البدء النظيف يعمل. */
    const setup = await apiPost(worker, stranger.cookieHeader, "/api/manage-v2/setup", {
      requestId: `m4c-setup-${suffix()}`,
      projectName: "مشروع جديد بعد البدء من جديد",
      boxes: [{ kind: "cash", opening: { openingFils: 250_000 } }],
    });
    expect(setup.status).toBe(200);
    expect(((await setup.json()) as { projectId: string }).projectId).toBeTruthy();
  });
});
