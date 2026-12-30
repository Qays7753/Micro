/**
 * أمر دفعة السيرفر 30/12/2026 — س1: «امسح بيانات المشروع» في السيرفر
 * (docs/system/orders/server-batch-2026-12-30.md). قرار المالك: المشروع
 * واسمه يبقيان بعد المسح، وكل رفض أو فشل لا يمسح شيئاً.
 *
 * القبول المثبت هنا على PostgreSQL الحقيقي (قاعدة اختبار محلية — لا
 * اتصال بقاعدة الإنتاج):
 *  - حساب بلا مشروع مانج: alreadyClean (مسح الهاتف وحده متاح كما هو).
 *  - العميل القديد الذي يرسل `confirm` يُرفض بلا مسح.
 *  - `name_mismatch` (400) و`export_required` (409) و`changed_since_export`
 *    (409): أسباب منفصلة، وكل رفض لا يمسح شيئاً. والاسم يُقارن داخل القفل
 *    بعد توحيد NFC وحذف المسافات الزائدة.
 *  - المسح الناجح: كل جداول المشروع صفر، وصف المشروع باقٍ بمعرّفه واسمه،
 *    وnext_order_no=1001، والربط network_project.manage_project_id باقٍ،
 *    وسطر تدقيق واحد، ومشروع حساب آخر لم يُلمس، وOP-SETUP يعمل بعده على
 *    المشروع نفسه.
 *  - إعادة الطلب بعد مسح ناجح ترجع alreadyClean ولا تغيّر شيئاً.
 *  - فشل مزروع في منتصف الحذف، وفشل سطر التدقيق (في المعاملة نفسها)،
 *    يُبقيان كل شيء.
 *
 * تعديل اختبار سابق موثق (قاعدة الأمر 5): اختبار 4ج القديم كان يثبت
 * حذف صف المشروع نفسه وتأكيد «ابدأ من جديد» — وقرار المالك في هذا الأمر
 * غيّر السلوك إلى إبقاء الصف والاسم وتأكيد باسم المشروع، فعدُّلت الحالات
 * المعنية بذلك وذكر سببه هنا.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { deleteManageProjectInTransaction } from "../application/manage/exportDelete.js";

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

/** مشروع مانج باسم معروف — owner_account_id = معرّف الهوية (كما تراه المسارات). */
async function seededProject(identityId: string, name = "مشروع اختبار"): Promise<string> {
  const projectId = crypto.randomUUID();
  await withSql(async sql => {
    await setupProject(sql, {
      projectId,
      owner: identityId,
      today: "2026-12-08",
      boxes: [
        { kind: "cash", opening: { openingFils: 500_000 } },
        { kind: "account", opening: { openingFils: 0 } },
      ],
    });
    await sql`UPDATE project SET name = ${name}, next_order_no = 1042 WHERE id = ${projectId}`;
  });
  return projectId;
}

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return String(row!.id);
}

/** كل جداول مانج + صف المشروع + رقم الطلب التالي + الربط الموحد. */
async function projectState(projectId: string) {
  return withSql(async sql => {
    const rows = await sql`
      SELECT
        (SELECT COUNT(*) FROM box WHERE project_id = ${projectId}) AS box,
        (SELECT COUNT(*) FROM ledger_entry WHERE project_id = ${projectId}) AS entry,
        (SELECT COUNT(*) FROM ledger_posting WHERE project_id = ${projectId}) AS posting,
        (SELECT COUNT(*) FROM operation WHERE project_id = ${projectId}) AS operation,
        (SELECT COUNT(*) FROM project WHERE id = ${projectId}) AS project,
        (SELECT name FROM project WHERE id = ${projectId}) AS name,
        (SELECT next_order_no FROM project WHERE id = ${projectId}) AS next_order_no`;
    return rows[0] as Record<string, string | number>;
  });
}

async function auditCount(identityId: string, projectId: string): Promise<number> {
  return withSql(async sql => {
    const rows = await sql`
      SELECT COUNT(*) AS n FROM network_audit_event
      WHERE action = 'mange_reset' AND actor_identity_id = ${identityId}
        AND object_id = ${projectId} AND result = 'success'`;
    return Number(rows[0]!.n);
  });
}

describe("س1 — «امسح بيانات المشروع» في السيرفر", () => {
  it("حساب بلا مشروع مانج: alreadyClean — مسح الهاتف وحده متاح كما هو", async () => {
    const sub = `sb1-none-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const reset = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirmName: "أي اسم",
    });
    expect(reset.status).toBe(200);
    expect(((await reset.json()) as { ok: boolean; alreadyClean?: boolean }).alreadyClean).toBe(true);
  });

  it("العميل القديد الذي يرسل confirm يُرفض بلا مسح", async () => {
    const sub = `sb1-old-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    const projectId = await seededProject(identityId);
    const reset = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirm: "ابدأ من جديد",
      exportDigest: "0".repeat(64),
    });
    expect(reset.status).toBe(400);
    const state = await projectState(projectId);
    expect(Number(state.box)).toBe(2);
    expect(Number(state.project)).toBe(1);
    expect(await auditCount(identityId, projectId)).toBe(0);
  });

  it("اسم مختلف: name_mismatch 400 ولا يمسح شيئاً", async () => {
    const sub = `sb1-name-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    const projectId = await seededProject(identityId, "ورشة أبو أحمد");
    const reset = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirmName: "ورشة أخرى",
      exportDigest: "0".repeat(64),
    });
    expect(reset.status).toBe(400);
    expect(((await reset.json()) as { error: { details?: { reason?: string } } }).error.details?.reason).toBe(
      "name_mismatch",
    );
    const state = await projectState(projectId);
    expect(Number(state.box)).toBe(2);
    expect(String(state.name)).toBe("ورشة أبو أحمد");
    expect(await auditCount(identityId, projectId)).toBe(0);
  });

  it("الاسم بلا قيمة: رفض 400 (name_required) ولا يمسح شيئاً", async () => {
    const sub = `sb1-empty-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    const projectId = await seededProject(identityId);
    const reset = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirmName: "   ",
      exportDigest: "0".repeat(64),
    });
    expect(reset.status).toBe(400);
    expect(Number((await projectState(projectId)).box)).toBe(2);
  });

  it("بلا بصمة نسخة: export_required 409 ولا يمسح شيئاً", async () => {
    const sub = `sb1-nodigest-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    const projectId = await seededProject(identityId);
    const reset = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirmName: "مشروع اختبار",
    });
    expect(reset.status).toBe(409);
    expect(((await reset.json()) as { error: { details?: { reason?: string } } }).error.details?.reason).toBe(
      "export_required",
    );
    expect(Number((await projectState(projectId)).box)).toBe(2);
  });

  it("عملية بعد النسخة: changed_since_export 409 ولا يمسح شيئاً", async () => {
    const sub = `sb1-stale-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    const projectId = await seededProject(identityId);
    const exported = (await (
      await worker.fetch("/api/account/mange/export", { headers: { cookie: session.cookieHeader } })
    ).json()) as { digest: string };
    await withSql(
      sql => sql`
      INSERT INTO absence_event (id, project_id, started_on, ended_on, complete)
      VALUES (${crypto.randomUUID()}, ${projectId}, '2026-12-09', '2026-12-10', FALSE)`,
    );
    const reset = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirmName: "مشروع اختبار",
      exportDigest: exported.digest,
    });
    expect(reset.status).toBe(409);
    expect(((await reset.json()) as { error: { details?: { reason?: string } } }).error.details?.reason).toBe(
      "changed_since_export",
    );
    expect(Number((await projectState(projectId)).box)).toBe(2);
  });

  it("المسح الناجح: كل الجداول صفر والمشروع واسمه ورقم الطلب والربط والتدقيق — والغير لم يُلمس، وOP-SETUP يعمل بعده", async () => {
    const sub = `sb1-ok-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    /* مشروع موحد مربوط بالمشروع المالي — يجب أن يبقى ربطه كما هو. */
    const db = await rawDb(worker);
    const networkProjectId = `npsb1-${suffix()}`;
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at) VALUES (?, ?, 'مشروع موحد', TRUE, 1, ?, ?)",
      )
      .bind(networkProjectId, identityId, now, now)
      .run();
    const projectId = await seededProject(identityId, "ورشة النور");
    await db
      .prepare("UPDATE network_project SET manage_project_id = ? WHERE id = ?")
      .bind(projectId, networkProjectId)
      .run();

    /* مشروع حساب آخر — لا يُمس. */
    const otherSub = `sb1-other-${suffix()}`;
    const other = await signInAs(worker, { sub: otherSub, email: `${otherSub}@example.com` });
    const otherProject = await seededProject(await identityIdOf(`${otherSub}@example.com`), "مشروع الغير");

    /* الاسم بمسافات زائدة يُقبل — المقارنة بعد توحيد NFC وحذف المسافات. */
    const exported = (await (
      await worker.fetch("/api/account/mange/export", { headers: { cookie: session.cookieHeader } })
    ).json()) as { digest: string };
    const reset = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirmName: "  ورشة   النور  ",
      exportDigest: exported.digest,
    });
    expect(reset.status).toBe(200);
    const body = (await reset.json()) as { ok: boolean; deleted: Record<string, number> };
    expect(body.ok).toBe(true);
    expect(body.deleted["box"]).toBe(2);
    expect(body.deleted["project"]).toBeUndefined();

    const state = await projectState(projectId);
    expect(Number(state.box)).toBe(0);
    expect(Number(state.entry)).toBe(0);
    expect(Number(state.posting)).toBe(0);
    expect(Number(state.operation)).toBe(0);
    /* المشروع باقٍ بمعرّفه واسمه، ورقم الطلب التالي عاد إلى 1001. */
    expect(Number(state.project)).toBe(1);
    expect(String(state.name)).toBe("ورشة النور");
    expect(Number(state.next_order_no)).toBe(1001);
    /* الربط الموحد باقٍ كما هو. */
    const link = await withSql(
      sql => sql`SELECT manage_project_id AS link FROM network_project WHERE id = ${networkProjectId}`,
    );
    expect(String(link[0]!.link)).toBe(projectId);
    /* سطر تدقيق واحد للفاعل نفسه على المشروع نفسه. */
    expect(await auditCount(identityId, projectId)).toBe(1);
    /* مشروع الغير لم يُلمس. */
    const otherState = await projectState(otherProject);
    expect(Number(otherState.box)).toBe(2);
    expect(String(otherState.name)).toBe("مشروع الغير");
    void other;

    /* إعادة الطلب بعد مسح ناجح: alreadyClean ولا تغيّر (ولا سطر تدقيق جديد). */
    const again = await apiPost(worker, session.cookieHeader, "/api/account/mange/reset", {
      confirmName: "ورشة النور",
      exportDigest: exported.digest,
    });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { alreadyClean?: boolean }).alreadyClean).toBe(true);
    expect(Number((await projectState(projectId)).box)).toBe(0);
    expect(await auditCount(identityId, projectId)).toBe(1);

    /* الإعداد الأول يعمل بعده على المشروع نفسه — والاسم باقٍ فيه. */
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `sb1-setup-${suffix()}`,
      projectName: "ورشة النور",
      boxes: [{ kind: "cash", opening: { openingFils: 250_000 } }],
    });
    expect(setup.status).toBe(200);
    expect(((await setup.json()) as { projectId: string }).projectId).toBe(projectId);
    const afterSetup = await projectState(projectId);
    expect(Number(afterSetup.box)).toBe(1);
    expect(String(afterSetup.name)).toBe("ورشة النور");
  });

  it("فشل مزروع في منتصف الحذف يُبقي كل شيء — والحارسان مسلّحان بعده", async () => {
    const sub = `sb1-inject-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    const projectId = await seededProject(identityId);
    void session;
    await expect(
      withSql(sql =>
        sql.begin(tx =>
          deleteManageProjectInTransaction(tx, projectId, {
            keepProjectRow: true,
            expectedName: "مشروع اختبار",
            expectedDigest: undefined,
            requireDigest: false,
            injectFailureAfterFirstTable: true,
          }),
        ),
      ),
    ).rejects.toThrow(/injected failure/);
    const state = await projectState(projectId);
    expect(Number(state.box)).toBe(2);
    expect(Number(state.entry)).toBeGreaterThan(0);
    expect(Number(state.project)).toBe(1);
    expect(String(state.name)).toBe("مشروع اختبار");
  });

  it("فشل سطر التدقيق داخل المعاملة نفسها يُبقي المسح كله — لا مسح بلا تدقيق", async () => {
    const sub = `sb1-audit-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const identityId = await identityIdOf(`${sub}@example.com`);
    const projectId = await seededProject(identityId);
    void session;
    /* المسار يكتب سطر التدقيق في المعاملة نفسها بعد جسم الحذف؛ فشلُه
     * يرمي فيتراجع كل شيء — يُحاكى هنا برمي بعد جسم الحذف داخل المعاملة
     * نفسها (نفس الحد الذي يكتبه المسار). */
    await expect(
      withSql(sql =>
        sql.begin(async tx => {
          await deleteManageProjectInTransaction(tx, projectId, {
            keepProjectRow: true,
            expectedName: "مشروع اختبار",
            requireDigest: false,
          });
          throw new Error("audit failure injected");
        }),
      ),
    ).rejects.toThrow(/audit failure injected/);
    const state = await projectState(projectId);
    expect(Number(state.box)).toBe(2);
    expect(Number(state.entry)).toBeGreaterThan(0);
    expect(Number(state.project)).toBe(1);
    expect(String(state.name)).toBe("مشروع اختبار");
    expect(await auditCount(identityId, projectId)).toBe(0);
  });
});
