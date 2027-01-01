/**
 * أمر «استرجاع المشروع» (1/1/2027) — البنود 2 إلى 5: مسار المعاينة، مسار
 * الاسترجاع، الرفوض، والأمان.
 *
 * المشهد: مالك ينشئ مشروعه بالطريق الحقيقية (دخول ثم OP-SETUP ثم عملية)،
 * ينزّل نسخة بيانات مشروده من المسار الحقيقي (GET /api/account/mange/export —
 * الملف نفسه الذي تنزّله الشاشة)، ثم يمسح بياناته بالمسار الحقيقي
 * (POST /api/account/mange/reset)، ثم يسترجع الملف.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";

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

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** كل جداول القاعدة العامة، مرتبة. */
async function publicTables(sql: postgres.Sql): Promise<string[]> {
  const rows = await sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
  return rows.map(row => String(row.tablename));
}

/**
 * بصمة القاعدة كلها: لكل جدول عدد صفوفه وخلاصة md5 لصفوفه كما هي (بترتيب
 * ثابت). تساوي البصمة قبل الطلب وبعده معناه أن الطلب لم يكتب شيئاً.
 */
async function databaseFingerprint(sql: postgres.Sql): Promise<string> {
  const parts: string[] = [];
  for (const table of await publicTables(sql)) {
    const rows = (await sql.unsafe(
      `SELECT count(*)::int AS n, md5(coalesce(string_agg(t::text, '|' ORDER BY t.ctid), '')) AS h FROM "public"."${table}" t`,
    )) as Array<{ n: number; h: string }>;
    parts.push(`${table}:${rows[0]!.n}:${rows[0]!.h}`);
  }
  return parts.join("\n");
}

interface Owner {
  sub: string;
  cookie: string;
  projectId: string;
  accountId: string;
}

/** مشروع بالطريق الحقيقية: OP-SETUP (صندوق نقدي برصيد افتتاحي 100_000 فلس)
 * ثم مصروف واحد 30_000 فلس مدفوع كاملاً من النقدي. */
async function ownerWithProject(): Promise<Owner> {
  const sub = `restore-${suffix()}`;
  const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
  const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
    requestId: `restore-setup-${suffix()}`,
    projectName: "مشروع الاسترجاع",
    boxes: [
      { kind: "cash", opening: { openingFils: 100_000 } },
      { kind: "account", opening: { openingFils: 0 } },
    ],
  });
  expect(setup.status).toBe(200);
  const projectId = String(((await setup.json()) as { projectId: string }).projectId);
  const expense = await apiPost(worker, session.cookieHeader, "/api/manage-v2/expense", {
    requestId: `restore-expense-${suffix()}`,
    amountFils: 30_000,
    category: "materials_packaging",
    payment: { type: "full" },
    source: "cash",
    supplierName: "مكتب الأدوات",
  });
  expect(expense.status).toBe(200);
  const ownerRow = await withSql(sql => sql`SELECT owner_account_id FROM project WHERE id = ${projectId}`);
  return { sub, cookie: session.cookieHeader, projectId, accountId: String(ownerRow[0]!.owner_account_id) };
}

/** الملف كما تنزّله الشاشة: مغلف مسار تصدير بيانات الحساب (العائلات في المستوى الأعلى). */
async function downloadedFile(cookie: string): Promise<Record<string, unknown>> {
  const response = await worker.fetch("/api/account/mange/export", { headers: { cookie } });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { exists: boolean; envelope: Record<string, unknown> };
  expect(body.exists).toBe(true);
  return body.envelope;
}

/** مسح بيانات المشروع بالطريق الحقيقية (كلمة التأكيد = اسم المشروع + هضم النسخة). */
async function wipeProject(owner: Owner, file: Record<string, unknown>): Promise<void> {
  const response = await apiPost(worker, owner.cookie, "/api/account/mange/reset", {
    confirmName: "مشروع الاسترجاع",
    exportDigest: String(file["digest"]),
  });
  expect(response.status).toBe(200);
}

async function preview(cookie: string, file: unknown): Promise<Response> {
  return worker.fetch("/api/account/mange/restore/preview", {
    method: "POST",
    headers: { cookie, "content-type": "application/json", "x-micro-api": "1" },
    body: JSON.stringify(file),
  });
}

async function previewJson(
  cookie: string,
  file: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await preview(cookie, file);
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

/* ── 2. مسار المعاينة ─────────────────────────────────────────────────── */

describe("استرجاع المشروع — مسار المعاينة", () => {
  it("يعيد محتوى الملف بأرقامه ولا يكتب شيئاً في القاعدة", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    const before = await withSql(sql => databaseFingerprint(sql));

    const { status, body } = await previewJson(owner.cookie, file);
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    const view = body.preview as Record<string, unknown>;
    // الحساب اليدوي: OP-SETUP + مصروف واحد = عمليتان؛ لا طلبات ولا منتجات؛
    // شخص واحد («مكتب الأدوات»)؛ النقدي = 100_000 − 30_000 = 70_000 فلس،
    // والحساب = 0.
    expect(view.projectName).toBe("مشروع الاسترجاع");
    expect(view.exportedAt).toBe(file["exportedAt"]);
    expect(view.counts).toEqual({ operations: 2, orders: 0, products: 0, people: 1 });
    // ترتيب الصناديق ثابت بترتيب kind (account ثم cash).
    expect(view.boxes).toEqual([
      { kind: "account", balanceFils: 0 },
      { kind: "cash", balanceFils: 70_000 },
    ]);
    // للمشروع فيه عمليات اليوم: الملف صالح لكن الاسترجاع غير ممكن الآن.
    expect(view.canRestore).toBe(false);
    expect(view.reason).toBe("project_not_empty");

    const after = await withSql(sql => databaseFingerprint(sql));
    expect(after).toBe(before);
  });

  it("بعد مسح بيانات المشروع يقول إن الملف يمكن استرجاعه، ومعاينة من لا حساب له مرفوضة", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    const { status, body } = await previewJson(owner.cookie, file);
    expect(status).toBe(200);
    const view = body.preview as Record<string, unknown>;
    expect(view.canRestore).toBe(true);
    expect(view.counts).toEqual({ operations: 2, orders: 0, products: 0, people: 1 });

    const anonymous = await worker.fetch("/api/account/mange/restore/preview", {
      method: "POST",
      headers: { "content-type": "application/json", "x-micro-api": "1" },
      body: JSON.stringify(file),
    });
    expect(anonymous.status).toBe(401);
  });
});
