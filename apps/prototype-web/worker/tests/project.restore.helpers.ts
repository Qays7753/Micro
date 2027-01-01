/**
 * أمر «استرجاع المشروع» (1/1/2027) — أدوات اختبارات الاسترجاع المشتركة:
 * مشروع بالطريق الحقيقية، الملف كما تنزّله الشاشة، المسح بالطريق الحقيقية،
 * وبصمة القاعدة كلها قبل الطلب وبعده.
 */
import type postgres from "postgres";
import { expect } from "vitest";
import { apiPost, signInAs, type WorkerInstance } from "./harness.ts";
import { scopedClient } from "./manage.v2.helpers.ts";

let worker: WorkerInstance;
let dbUrl = "";

/** يُستدعى مرة في beforeAll لكل ملف اختبار بعد startWorker. */
export function useRestoreDatabase(instance: WorkerInstance, url: string): void {
  worker = instance;
  dbUrl = url;
}

export function restoreWorker(): WorkerInstance {
  return worker;
}

export function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

export async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** كل جداول القاعدة العامة، مرتبة. */
export async function publicTables(sql: postgres.Sql): Promise<string[]> {
  const rows = await sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
  return rows.map(row => String(row.tablename));
}

/**
 * بصمة القاعدة كلها: لكل جدول عدد صفوفه وخلاصة md5 لصفوفه كما هي (بترتيب
 * ثابت). تساوي البصمة قبل الطلب وبعده معناه أن الطلب لم يكتب شيئاً.
 */
export async function databaseFingerprint(sql: postgres.Sql): Promise<string> {
  const parts: string[] = [];
  // جدول idempotency هو دفتر تكرار الطلبات نفسه (يُكتب فيه سطر لكل طلب
  // أمر، مرفوضاً كان أو ناجحاً) وليس بيانات مشروع أو حساب، فلا يدخل البصمة.
  for (const table of (await publicTables(sql)).filter(name => name !== "idempotency")) {
    const rows = (await sql.unsafe(
      `SELECT count(*)::int AS n, md5(coalesce(string_agg(t::text, '|' ORDER BY t.ctid), '')) AS h FROM "public"."${table}" t`,
    )) as Array<{ n: number; h: string }>;
    parts.push(`${table}:${rows[0]!.n}:${rows[0]!.h}`);
  }
  return parts.join("\n");
}

export interface Owner {
  sub: string;
  cookie: string;
  projectId: string;
  accountId: string;
}

/** مشروع بالطريق الحقيقية: OP-SETUP (صندوق نقدي برصيد افتتاحي 100_000 فلس)
 * ثم مصروف واحد 30_000 فلس مدفوع كاملاً من النقدي. */
export async function ownerWithProject(): Promise<Owner> {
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
export async function downloadedFile(cookie: string): Promise<Record<string, unknown>> {
  const response = await worker.fetch("/api/account/mange/export", { headers: { cookie } });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { exists: boolean; envelope: Record<string, unknown> };
  expect(body.exists).toBe(true);
  return body.envelope;
}

/** مسح بيانات المشروع بالطريق الحقيقية (كلمة التأكيد = اسم المشروع + هضم النسخة). */
export async function wipeProject(owner: Owner, file: Record<string, unknown>): Promise<void> {
  const response = await apiPost(worker, owner.cookie, "/api/account/mange/reset", {
    confirmName: "مشروع الاسترجاع",
    exportDigest: String(file["digest"]),
  });
  expect(response.status).toBe(200);
}

export async function preview(cookie: string, file: unknown): Promise<Response> {
  return worker.fetch("/api/account/mange/restore/preview", {
    method: "POST",
    headers: { cookie, "content-type": "application/json", "x-micro-api": "1" },
    body: JSON.stringify(file),
  });
}

export async function previewJson(
  cookie: string,
  file: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await preview(cookie, file);
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}
