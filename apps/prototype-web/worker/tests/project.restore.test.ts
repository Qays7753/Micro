/**
 * أمر «استرجاع المشروع» (1/1/2027) — البنود 2 إلى 5: مسار المعاينة، مسار
 * الاسترجاع، الرفوض، والأمان.
 *
 * المشهد: مالك ينشئ مشروعه بالطريق الحقيقية (دخول ثم OP-SETUP ثم عملية)،
 * ينزّل نسخة بيانات مشروده من المسار الحقيقي (GET /api/account/mange/export —
 * الملف نفسه الذي تنزّله الشاشة)، ثم يمسح بياناته بالمسار الحقيقي
 * (POST /api/account/mange/reset)، ثم يسترجع الملف.
 */
import { appendFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import { RESTORE_FILE_MAX_BYTES } from "../application/manage/restoreTransfer.js";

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

/* ── 3. مسار الاسترجاع ─────────────────────────────────────────────────── */

async function restore(cookie: string, file: unknown, idempotencyKey?: string): Promise<Response> {
  const headers: Record<string, string> = { cookie, "content-type": "application/json", "x-micro-api": "1" };
  if (idempotencyKey !== undefined) headers["idempotency-key"] = idempotencyKey;
  return worker.fetch("/api/account/mange/restore", {
    method: "POST",
    headers,
    body: JSON.stringify(file),
  });
}

interface ReasonBody {
  error: { details?: { reason?: string } };
}

async function operationCount(projectId: string): Promise<number> {
  const rows = await withSql(
    sql => sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${projectId}`,
  );
  return Number(rows[0]!.n);
}

/** أرصدة الشاشة الرئيسية من المسار الحقيقي نفسه (GET /api/manage-v2/figures). */
async function mainScreenBalances(
  cookie: string,
): Promise<{ boxes: Record<string, number | null>; total: number }> {
  const response = await worker.fetch("/api/manage-v2/figures?period=since_start", { headers: { cookie } });
  expect(response.status).toBe(200);
  const figures = (await response.json()) as {
    boxes: Array<{ kind: string; balanceFils: number | null }>;
    totalBalance: { fils: number };
  };
  // رصيد كل صندوق باسمه (ترتيب الصناديق في الرد يخص الشاشة ولا يخص الاسترجاع).
  const boxes: Record<string, number | null> = {};
  for (const box of figures.boxes) boxes[box.kind] = box.balanceFils;
  return { boxes, total: figures.totalBalance.fils };
}

describe("استرجاع المشروع — مسار الاسترجاع", () => {
  it("تصدير ثم مسح ثم استرجاع ثم تصدير يعطي الهضم نفسه، وأرصدة الشاشة الرئيسية بالفلس", async () => {
    const owner = await ownerWithProject();
    // طلب واحد برقم 1003 والعداد على 1004 (كما يتركه إنشاء الطلبات): يُختبر
    // أن الاسترجاع يعيد الرقم والعداد، وإلا اختلف الهضم.
    await withSql(async sql => {
      await sql`INSERT INTO sale (id, project_id, order_no, customer_name, registered_on, planned_delivery_on,
                                  final_price_minor, tracked, created_at)
                VALUES (${crypto.randomUUID()}, ${owner.projectId}, ${1003}, ${"أم عمر"}, ${"2026-12-30"},
                        ${"2027-01-05"}, ${90_000}, ${true}, ${"2026-12-30T10:00:00.000Z"})`;
      await sql`UPDATE project SET next_order_no = 1004 WHERE id = ${owner.projectId}`;
    });
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    expect(await operationCount(owner.projectId)).toBe(0);

    const response = await restore(owner.cookie, file, `restore-${suffix()}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      projectId: string;
      counts: Record<string, number>;
    };
    // المشروع نفسه (صفه بقي بعد المسح) بعمليته وطلبه.
    expect(body.ok).toBe(true);
    expect(body.projectId).toBe(owner.projectId);
    expect(body.counts["operation"]).toBe(2);
    expect(body.counts["sale"]).toBe(1);

    // الهضم نفسه: كل صف وكل عمود عاد كما كان، والعداد عاد إلى 1004.
    const again = await downloadedFile(owner.cookie);
    expect(again["digest"]).toBe(file["digest"]);
    // الحساب اليدوي: النقدي = 100_000 − 30_000 = 70_000 فلس، والحساب = 0،
    // والمجموع = 70_000 — من مسار الشاشة الرئيسية نفسه.
    expect(await mainScreenBalances(owner.cookie)).toEqual({
      boxes: { account: 0, cash: 70_000 },
      total: 70_000,
    });
  });

  it("تكرار الطلب نفسه يسترجع مرة واحدة، ومفتاح جديد بعده لا يكرر شيئاً", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    const key = `restore-${suffix()}`;
    const first = await restore(owner.cookie, file, key);
    expect(first.status).toBe(200);
    const replay = await restore(owner.cookie, file, key);
    expect(replay.status).toBe(200);
    expect(replay.headers.get("x-idempotent-replay")).toBe("1");
    expect(await operationCount(owner.projectId)).toBe(2);

    // مفتاح جديد بعد نجاح الاسترجاع: المشروع لم يعد فارغاً، فرفض بلا تغيير.
    const freshKey = await restore(owner.cookie, file, `restore-${suffix()}`);
    expect(freshKey.status).toBe(409);
    expect(((await freshKey.json()) as ReasonBody).error.details?.reason).toBe("project_not_empty");
    expect(await operationCount(owner.projectId)).toBe(2);

    // بلا مفتاح تكرار: الطلب غير مقبول أصلاً.
    expect((await restore(owner.cookie, file)).status).toBe(400);
  });

  it("يرفض المشروع الذي فيه عمليات ولا يغيّر شيئاً", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    const before = await withSql(sql => databaseFingerprint(sql));
    const response = await restore(owner.cookie, file, `restore-${suffix()}`);
    expect(response.status).toBe(409);
    expect(((await response.json()) as ReasonBody).error.details?.reason).toBe("project_not_empty");
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(before);
  });

  it("الاسترجاع للمتصل وحده أياً كان مالك المشروع أو معرّفه في الملف", async () => {
    // المالك A: نسخة ثم مسح ثم حذف صف المشروع (كما يحذفه حذف الحساب).
    const a = await ownerWithProject();
    const file = await downloadedFile(a.cookie);
    await wipeProject(a, file);
    await withSql(sql => sql`DELETE FROM project WHERE id = ${a.projectId}`);

    // المالك B بلا مشروع: يُنشأ مشروعه بمعرّف الملف، ومالكه B وحده.
    const bSub = `restore-b-${suffix()}`;
    const bSession = await signInAs(worker, { sub: bSub, email: `${bSub}@example.com` });
    const response = await restore(bSession.cookieHeader, file, `restore-${suffix()}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { projectId: string };
    expect(body.projectId).toBe(a.projectId);
    const bIdentity = await withSql(
      sql => sql`SELECT id FROM network_identity WHERE email = ${`${bSub}@example.com`}`,
    );
    const ownerRow = await withSql(
      sql => sql`SELECT owner_account_id FROM project WHERE id = ${a.projectId}`,
    );
    expect(String(ownerRow[0]!.owner_account_id)).toBe(String(bIdentity[0]!.id));
    expect(await operationCount(a.projectId)).toBe(2);
    expect(await mainScreenBalances(bSession.cookieHeader)).toEqual({
      boxes: { account: 0, cash: 70_000 },
      total: 70_000,
    });

    // المالك C له صف مشروع بلا بيانات بمعرّف آخر واسم آخر: تُكتب البيانات في
    // مشروعه هو (المعرّف والاسم يبقيان)، لا بمعرّف الملف. الملف من مالك رابع
    // مسح بياناته وحُذف صف مشروعه، لأن معرّفات ملف واحد تعيش في مشروع واحد
    // (ملف B مستخدم في مشروع B الآن).
    const d = await ownerWithProject();
    const fileD = await downloadedFile(d.cookie);
    await wipeProject(d, fileD);
    await withSql(sql => sql`DELETE FROM project WHERE id = ${d.projectId}`);
    const cSub = `restore-c-${suffix()}`;
    const cSession = await signInAs(worker, { sub: cSub, email: `${cSub}@example.com` });
    const cProjectId = crypto.randomUUID();
    const cIdentity = await withSql(
      sql => sql`SELECT id FROM network_identity WHERE email = ${`${cSub}@example.com`}`,
    );
    await withSql(
      sql => sql`INSERT INTO project (id, name, owner_account_id, created_at)
                             VALUES (${cProjectId}, ${"مشروع آخر"}, ${String(cIdentity[0]!.id)}, now())`,
    );
    const cResponse = await restore(cSession.cookieHeader, fileD, `restore-${suffix()}`);
    expect(cResponse.status).toBe(200);
    const cBody = (await cResponse.json()) as { projectId: string };
    expect(cBody.projectId).toBe(cProjectId);
    const cRow = await withSql(sql => sql`SELECT name FROM project WHERE id = ${cProjectId}`);
    expect(String(cRow[0]!.name)).toBe("مشروع آخر");
    const cRows = await withSql(
      sql => sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${cProjectId}`,
    );
    expect(Number(cRows[0]!.n)).toBe(2);
    // A's old rows are still A's (B's restore did not touch another project).
    expect(await operationCount(a.projectId)).toBe(2);
  });
});

/* ── 4. الرفوض وحد الحجم ───────────────────────────────────────────────── */

/** مشروع كبير بالقياس المطلوب في الأمر: 5000 عملية (مصروف كاش لكل منها)،
 * مع 5000 قيد و10000 حركة و5000 سطر تكرار و1000 منتج و500 طلب — أقرب إلى
 * مشروع حقيقي كبير. يُزرع مباشرة في القاعدة لأن المسار الحقيقي أبطأ من
 * أن يُستدعى 5000 مرة، والصفوف بشكل ما يكتبه هو. */
async function seedLargeProject(owner: Owner, clones = 5000): Promise<void> {
  await withSql(async sql => {
    await sql.begin(async tx => {
      const createdAt = "2026-06-01T08:00:00.000Z";
      const products = Array.from({ length: 1000 }, (_, index) => ({
        id: crypto.randomUUID(),
        project_id: owner.projectId,
        name: `منتج ${index + 1}`,
        unit_label: "قطعة",
        unit_price_minor: 10_000 + index,
        archived: false,
        created_at: createdAt,
        updated_at: null,
      }));
      await tx`INSERT INTO product ${tx(products)}`;
      const sales = Array.from({ length: 500 }, (_, index) => ({
        id: crypto.randomUUID(),
        project_id: owner.projectId,
        order_no: 1001 + index,
        customer_name: `عميل ${index + 1}`,
        title: null,
        registered_on: "2026-06-01T00:00:00.000Z",
        planned_delivery_on: "2026-06-10T00:00:00.000Z",
        final_price_minor: 50_000,
        cancelled_on: null,
        tracked: true,
        hidden_from_tracker: false,
        note: null,
        planned_time_minutes: null,
        planned_duration_minutes: null,
        created_at: createdAt,
        updated_at: null,
      }));
      await tx`INSERT INTO sale ${tx(sales)}`;
      // المصروف الحقيقي (OP-EXPENSE) الذي كتبه المسار في ownerWithProject يُستنسخ
      // 4999 مرة بمعرّفات جديدة: شكل الدفتر نفسه الذي تكتبه مايكرو، فتنجح
      // فحوص INV على الملف كما في مشروع حقيقي.
      const cashBox = (
        await tx`SELECT id FROM box WHERE project_id = ${owner.projectId} AND kind = 'cash'`
      )[0]!.id;
      const template = (
        await tx`SELECT * FROM operation WHERE project_id = ${owner.projectId} AND kind = 'OP-EXPENSE'`
      )[0]!;
      const templateEntries = await tx`SELECT * FROM ledger_entry WHERE operation_id = ${template.id}`;
      const templatePostings =
        await tx`SELECT * FROM ledger_posting WHERE entry_id IN ${tx(templateEntries.map(e => e.id))}`;
      const operations: Array<Record<string, unknown>> = [];
      const entries: Array<Record<string, unknown>> = [];
      const postings: Array<Record<string, unknown>> = [];
      const idempotency: Array<Record<string, unknown>> = [];
      for (let index = 0; index < clones; index += 1) {
        const operationId = crypto.randomUUID();
        const entryIds = new Map(templateEntries.map(e => [String(e.id), crypto.randomUUID()]));
        operations.push({ ...template, id: operationId });
        for (const entry of templateEntries) {
          entries.push({ ...entry, id: entryIds.get(String(entry.id)), operation_id: operationId });
        }
        for (const posting of templatePostings) {
          postings.push({
            ...posting,
            id: crypto.randomUUID(),
            entry_id: entryIds.get(String(posting.entry_id)),
          });
        }
        idempotency.push({
          project_id: owner.projectId,
          request_id: `large-${index}`,
          request_hash: "0".repeat(64),
          response_status: 200,
          response_body: JSON.stringify({ operationId, kind: template.kind, effectiveOn: "2026-06-01" }),
          created_at: 1_780_000_000_000 + index,
          reserved_at: 1_780_000_000_000 + index,
        });
      }
      for (const [table, rows] of [
        ["operation", operations],
        ["ledger_entry", entries],
        ["ledger_posting", postings],
        ["manage_v2_idempotency", idempotency],
      ] as const) {
        for (let start = 0; start < rows.length; start += 1000) {
          await tx`INSERT INTO ${tx(table)} ${tx(rows.slice(start, start + 1000))}`;
        }
      }
    });
  });
}

describe("استرجاع المشروع — الرفوض وحد الحجم", () => {
  it("ملف مشروع بـ5000 عملية داخل الحد، ويُسترجع كاملاً بالمسار الحقيقي", async () => {
    const owner = await ownerWithProject();
    const clones = Number(process.env.RESTORE_MEASURE_CLONES ?? "5000");
    await seedLargeProject(owner, clones);
    // القياس بالمسار الحقيقي: التنزيل (HTTP) ثم المسح ثم الاسترجاع (HTTP).
    const file = await downloadedFile(owner.cookie);
    const text = JSON.stringify(file);
    const bytes = Buffer.byteLength(text, "utf8");
    const operationsInFile = (file["operations"] as unknown[]).length;
    await wipeProject(owner, file);
    const started = Date.now();
    const response = await restore(owner.cookie, file, `restore-${suffix()}`);
    const restoreMs = Date.now() - started;
    expect(response.status).toBe(200);
    const body = (await response.json()) as { counts: Record<string, number> };
    const again = await downloadedFile(owner.cookie);
    // القياس يُكتب في التقرير؛ الحد مشتق منه (راجع RESTORE_FILE_MAX_BYTES).
    appendFileSync(
      "/tmp/restore-measure.txt",
      JSON.stringify({
        bytes,
        operationsInFile,
        restoreMs,
        counts: body.counts,
        sameDigest: again["digest"] === file["digest"],
      }) + "\n",
    );
    expect(again["digest"]).toBe(file["digest"]);
    expect(operationsInFile).toBe(clones + 2);
    expect(body.counts["operation"]).toBe(clones + 2);
    expect(body.counts["ledger_posting"]).toBeGreaterThan(10_000);
    expect(bytes).toBeLessThan(RESTORE_FILE_MAX_BYTES);
    expect(restoreMs).toBeLessThan(60_000);
  });

  it("ليس ملف Micro، أو ملف تغيّر، أو ملف مقطوع، أو نسخة أحدث: رفض برمز سبب ولا تغيير", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    const before = await withSql(sql => databaseFingerprint(sql));
    const cases: Array<[string, string, string]> = [
      ["not_micro_file", "JSON آخر", JSON.stringify({ hello: "world" })],
      ["not_micro_file", "نص ليس JSON", "هذا ليس ملفاً"],
      [
        "not_micro_file",
        "مغلف النسخة 1 القديم",
        JSON.stringify({
          format: "micro-project-export",
          version: 1,
          digest: "x",
          data: { project: {}, boxes: [] },
        }),
      ],
      [
        "file_cut",
        "ملف مقطوع من آخره",
        JSON.stringify(file).slice(0, Math.floor(JSON.stringify(file).length / 2)),
      ],
      [
        "file_changed",
        "مبلغ غُيّر بعد التصدير",
        (() => {
          const changed = structuredClone(file) as { operations: Array<Record<string, unknown>> };
          changed.operations[0]!.amount_minor = 999_999;
          return JSON.stringify(changed);
        })(),
      ],
      ["newer_version", "نسخة أحدث", JSON.stringify({ ...file, version: 99 })],
    ];
    for (const [reason, label, text] of cases) {
      for (const path of ["preview", "restore"] as const) {
        const headers: Record<string, string> = {
          cookie: owner.cookie,
          "content-type": "application/json",
          "x-micro-api": "1",
          "idempotency-key": `restore-${suffix()}`,
        };
        const response = await worker.fetch(
          `/api/account/mange/restore${path === "restore" ? "" : "/preview"}`,
          {
            method: "POST",
            headers,
            body: text,
          },
        );
        expect(response.status, `${label} (${path})`).toBe(400);
        const body = (await response.json()) as ReasonBody;
        expect(body.error.details?.reason, `${label} (${path})`).toBe(reason);
      }
    }
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(before);
  });

  it("ملف أكبر من حد الخادم يُرفض قبل تحليله ولا يغيّر شيئاً", async () => {
    const owner = await ownerWithProject();
    const before = await withSql(sql => databaseFingerprint(sql));
    const oversized = JSON.stringify({ padding: "x".repeat(RESTORE_FILE_MAX_BYTES) });
    expect(Buffer.byteLength(oversized)).toBeGreaterThan(RESTORE_FILE_MAX_BYTES);
    for (const path of ["preview", "restore"] as const) {
      const response = await worker.fetch(
        `/api/account/mange/restore${path === "restore" ? "" : "/preview"}`,
        {
          method: "POST",
          headers: {
            cookie: owner.cookie,
            "content-type": "application/json",
            "x-micro-api": "1",
            "idempotency-key": `restore-${suffix()}`,
          },
          body: oversized,
        },
      );
      expect(response.status).toBe(400);
      expect(((await response.json()) as ReasonBody).error.details?.reason).toBe("file_too_large");
    }
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(before);
  });
});
