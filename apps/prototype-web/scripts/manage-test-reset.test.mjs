/**
 * H2 (أمر المالك) — اختبار سكربت مسح بيانات مانج للتجربة
 * (scripts/manage-test-reset.mjs) على قاعدة الاختبار المعزولة لكل ملف:
 *
 *  1) يرفض العمل كليًا بدون MANAGE_ALLOW_TEST_RESET=1 — ولا يمسّ صفًّا واحدًا.
 *  2) بالإيميل: يمسح كل جداول مانج (§3: العائلات الثلاث عشرة) + صف المشروع
 *     للحساب المستهدف وحده، ويكتب نسخة احتياطية بظرف §14.6 الصادق
 *     (export-first) قبل المسح.
 *  3) لا يلمس حسابًا آخر: مشروع الحساب الآخر وكل صفوفه كما هي بالضبط،
 *     وصفا الحسابين (network_identity) باقيان — مسح بيانات مانج لا حذف حساب.
 *  4) حساب مجهول (لا معرف ولا إيميل) يُرفض قبل أي مسّ.
 *  5) إيميل غامض (حسابان بالإيميل نفسه) يُرفض قبل أي مسّ.
 *  6) بمعرف الحساب (network_identity.id) يعمل كما بالإيميل نفسه.
 *
 * البذر كله عبر المسارات الحقيقية (harness + Miniflare على القاعدة المعزولة):
 * كل عائلة من العائلات الثلاث عشرة تُشهد بصفوف فعلًا قبل المسح — box وproduct
 * وproduct_component وsale وsale_line وbalance_line وoperation وledger_entry
 * وledger_posting وabsence_event وreconciliation وreconciliation_box
 * وmanage_v2_idempotency. تاريخ التسليم عبر المسار يُحسب من ساعة عمّان
 * الحقيقية + 1 (درس H1: لا قنابل تقويمية في اختبارات جديدة).
 */
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker } from "../worker/tests/harness.ts";
import { boxBalance, fileSqlUrl, scopedClient } from "../worker/tests/manage.v2.helpers.ts";
import { ammanDateString } from "../worker/clock.ts";
import { localDatePlusDays } from "../../../src/domain/shared/numeric.ts";
import { RESET_GUARD_ENV, runTestReset } from "./manage-test-reset.mjs";

let worker;
let dbUrl = "";
let backupDir = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
  backupDir = mkdtempSync(path.join(os.tmpdir(), "manage-reset-backup-"));
});

afterAll(async () => {
  delete process.env[RESET_GUARD_ENV];
  await worker.close();
});

/** عائلات §3 الثلاث عشرة (نفس عائلة خطاف §14.6) + صف المشروع نفسه. */
const MANAGE_DATA_TABLES = [
  "box",
  "product",
  "product_component",
  "sale",
  "sale_line",
  "balance_line",
  "operation",
  "ledger_entry",
  "ledger_posting",
  "absence_event",
  "reconciliation",
  "reconciliation_box",
  "manage_v2_idempotency",
];

function suffix() {
  return Math.random().toString(36).slice(2, 10);
}

async function withSql(run) {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** لقطة عددية كاملة: صف المشروع + كل عائلة مانج لمشروع واحد. */
async function snapshotOf(projectId) {
  return await withSql(async sql => {
    const counts = {};
    const project = await sql`SELECT count(*)::int AS n FROM project WHERE id = ${projectId}`;
    counts.project = Number(project[0].n);
    for (const table of MANAGE_DATA_TABLES) {
      const rows = await sql.unsafe(`SELECT count(*)::int AS n FROM ${table} WHERE project_id = $1`, [
        projectId,
      ]);
      counts[table] = Number(rows[0].n);
    }
    return counts;
  });
}

async function identityIdOf(email) {
  return await withSql(async sql => {
    const rows = await sql`SELECT id FROM network_identity WHERE email = ${email}`;
    return String(rows[0].id);
  });
}

async function identityExists(email) {
  return await withSql(async sql => {
    const rows = await sql`SELECT count(*)::int AS n FROM network_identity WHERE email = ${email}`;
    return Number(rows[0].n) === 1;
  });
}

/** موظف طلبات واحد: يبذر عبر المسارات الحقيقية حسابًا كامل البيانات
 * (كل عائلة فيها صف) ويعيد { session, email, projectId }. */
async function seedAccount(tag) {
  const sub = `h2-${tag}-${suffix()}`;
  const email = `${sub}@example.com`;
  const session = await signInAs(worker, { sub, email });
  const cookie = session.cookieHeader;
  const setup = await apiPost(worker, cookie, "/api/manage-v2/setup", {
    requestId: `h2-${crypto.randomUUID()}`,
    projectName: `مشروع ${tag}`,
    boxes: [
      { kind: "cash", opening: { openingFils: 200_000 } },
      { kind: "account", opening: { openingFils: 0 } },
    ],
  });
  expect(setup.status).toBe(200);
  const projectId = (await setup.json()).projectId;

  // product + product_component (M3.1)
  const productId = crypto.randomUUID();
  const product = await apiPost(worker, cookie, "/api/manage-v2/products", {
    projectId,
    productId,
    name: "منسف",
    unitPriceFils: 25_000,
    components: [{ name: "لحم", costFils: 18_000 }],
  });
  expect(product.status).toBe(200);

  // sale + sale_line + operation/entries (ساعة عمّان الحقيقية + 1 — H1)
  const planned = localDatePlusDays(ammanDateString(Date.now()), 1);
  const sale = await apiPost(worker, cookie, "/api/manage-v2/sale-create", {
    requestId: `h2-${crypto.randomUUID()}`,
    projectId,
    lines: [{ productId, quantityMilli: 1000 }],
    plannedDeliveryOn: planned,
    customerName: "سامي",
    finalPriceFils: 25_000,
  });
  expect(sale.status).toBe(200);
  const saleId = (await sale.json()).result.data.saleId;

  const prepay = await apiPost(worker, cookie, "/api/manage-v2/prepayment", {
    requestId: `h2-${crypto.randomUUID()}`,
    projectId,
    saleId,
    amountFils: 5_000,
    box: "cash",
  });
  expect(prepay.status).toBe(200);

  const deliver = await apiPost(worker, cookie, "/api/manage-v2/deliver", {
    requestId: `h2-${crypto.randomUUID()}`,
    projectId,
    saleId,
    collection: { amountFils: 20_000, box: "cash" },
  });
  expect(deliver.status).toBe(200);

  const expense = await apiPost(worker, cookie, "/api/manage-v2/expense", {
    requestId: `h2-${crypto.randomUUID()}`,
    projectId,
    amountFils: 3_000,
    category: "materials_packaging",
    payment: { type: "credit" },
    supplierName: "محل الأدوات",
  });
  expect(expense.status).toBe(200);

  const deposit = await apiPost(worker, cookie, "/api/manage-v2/owner-deposit", {
    requestId: `h2-${crypto.randomUUID()}`,
    projectId,
    amountFils: 10_000,
    box: "cash",
    source: { type: "borrowed", name: "أخي" },
  });
  expect(deposit.status).toBe(200);

  const prior = await apiPost(worker, cookie, "/api/manage-v2/add-prior-balance", {
    requestId: `h2-${crypto.randomUUID()}`,
    direction: "to_me",
    counterpartyName: "خالد",
    amountFils: 4_000,
  });
  expect(prior.status).toBe(200);

  // absence_event: آخر عملية قبل ٢٠ يومًا (فجوة تتجاوز عتبة الـ١٤) ثم الفحص
  await withSql(
    sql => sql`UPDATE operation SET created_at = now() - interval '20 days' WHERE project_id = ${projectId}`,
  );
  const absence = await apiPost(worker, cookie, "/api/manage-v2/absence-detect", {
    requestId: `h2-${crypto.randomUUID()}`,
    projectId,
  });
  expect(absence.status).toBe(200);
  expect((await absence.json()).absence).not.toBeNull();

  // reconciliation + reconciliation_box (وإقفال الانقطاع المفتوح) — كل
  // الصناديق النشطة تُحسب (§7.1-1: مجموعة الصناديق الفعالة بالضبط)
  const cashBalance = await withSql(sql => boxBalance(sql, projectId, "cash"));
  const accountBalance = await withSql(sql => boxBalance(sql, projectId, "account"));
  const reconcile = await apiPost(worker, cookie, "/api/manage-v2/reconcile", {
    requestId: `h2-${crypto.randomUUID()}`,
    projectId,
    context: "return_after_absence",
    boxes: [
      { box: "cash", countedFils: cashBalance, recordedAtStartFils: cashBalance },
      { box: "account", countedFils: accountBalance, recordedAtStartFils: accountBalance },
    ],
  });
  expect(reconcile.status).toBe(200);

  return { session, email, projectId };
}

describe("H2 — سكربت مسح بيانات مانج للتجربة (manage-test-reset.mjs)", () => {
  it("يرفض العمل كليًا بدون MANAGE_ALLOW_TEST_RESET=1 ولا يمسّ صفًّا واحدًا", async () => {
    const seeded = await seedAccount("refuse");
    const before = await snapshotOf(seeded.projectId);
    delete process.env[RESET_GUARD_ENV];
    const result = await runTestReset({
      account: seeded.email,
      databaseUrl: dbUrl,
      backupDir,
      env: process.env,
    });
    expect(result.ok).toBe(false);
    expect(result.refused).toBe("guard");
    expect(result.message).toContain(RESET_GUARD_ENV);
    // لا صف واحد تغيّر: البوابة قبل أي اتصال بالقاعدة أصلًا
    expect(await snapshotOf(seeded.projectId)).toEqual(before);
  });

  it("بالمتغير: يمسح كل جداول مانج الـ١٣ + المشروع للحساب وحده، والحساب الآخر وصفوف الحسابين باقية", async () => {
    process.env[RESET_GUARD_ENV] = "1";
    const target = await seedAccount("wipe");
    const other = await seedAccount("other");
    const targetBefore = await snapshotOf(target.projectId);
    const otherBefore = await snapshotOf(other.projectId);
    // البذر لمس كل عائلة من العائلات الثلاث عشرة فعلًا
    for (const table of MANAGE_DATA_TABLES) {
      expect(targetBefore[table]).toBeGreaterThan(0);
    }

    const result = await runTestReset({ account: target.email, databaseUrl: dbUrl, backupDir });
    expect(result.ok).toBe(true);
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0].projectId).toBe(target.projectId);
    expect(result.account.email).toBe(target.email);
    // حذف الخطاف نفسه (§14.6): مشروع + ١٣ جدولًا كلها صفر بعده (لا أيتام)
    const targetAfter = await snapshotOf(target.projectId);
    expect(targetAfter.project).toBe(0);
    for (const table of MANAGE_DATA_TABLES) {
      expect(targetAfter[table]).toBe(0);
    }
    // صف الحساب نفسه باقٍ — مسح بيانات مانج لا حذف حساب
    expect(await identityExists(target.email)).toBe(true);
    // الحساب الآخر: المشروع وكل صفوفه كما هي بالضبط
    expect(await identityExists(other.email)).toBe(true);
    expect(await snapshotOf(other.projectId)).toEqual(otherBefore);

    // النسخة الاحتياطية: ظرف §14.6 صادق كتب قبل المسح (export-first)
    const backup = JSON.parse(readFileSync(result.projects[0].backupPath, "utf8"));
    expect(backup.format).toBe("micro-manage-export");
    /* M-30 (أمر 26/12/2026): النسخة 3 — عائلتا مواعيد الدفع دخلتا المظروف
     * (كان الثابت الحرفي 2 قبل دخولهما). */
    /* أمر «المكونات المحفوظة» 31/12/2026 (م1/النقل والحذف): النسخة 4 — عائلة
     * savedComponents دخلت مظروف النسخة الاحتياطية (كان الثابت الحرفي 3
     * قبل عائلتَي مواعيد الدفع، ثم 4 بعد المكونات المحفوظة). */
    /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 31/12/2026 (DOC-078/WS-276، ذ7):
     * النسخة 5 — عائلة ذاكرة المساعد ask_memory دخلت مظروف النسخة الاحتياطية. */
    expect(backup.version).toBe(5);
    expect(backup.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(backup.project.id).toBe(target.projectId);
    expect(backup.operations.length).toBeGreaterThan(0);
    expect(backup.entries.length).toBeGreaterThan(0);
    expect(backup.absences.length).toBe(1);
    expect(backup.reconciliations.length).toBe(1);
    expect(backup.balanceLines.length).toBeGreaterThan(0);
  });

  it("حساب مجهول يُرفض قبل أي مسّ", async () => {
    process.env[RESET_GUARD_ENV] = "1";
    const seeded = await seedAccount("unknown");
    const before = await snapshotOf(seeded.projectId);
    const result = await runTestReset({
      account: "nobody@nowhere.test",
      databaseUrl: dbUrl,
      backupDir,
    });
    expect(result.ok).toBe(false);
    expect(result.refused).toBe("unknown_account");
    expect(await snapshotOf(seeded.projectId)).toEqual(before);
  });

  it("إيميل لأكثر من حساب واحد يُرفض بغموضه قبل أي مسّ", async () => {
    process.env[RESET_GUARD_ENV] = "1";
    const sharedEmail = `h2-ambiguous-${suffix()}@example.com`;
    await signInAs(worker, { sub: `h2-amb-a-${suffix()}`, email: sharedEmail });
    await signInAs(worker, { sub: `h2-amb-b-${suffix()}`, email: sharedEmail });
    const result = await runTestReset({ account: sharedEmail, databaseUrl: dbUrl, backupDir });
    expect(result.ok).toBe(false);
    expect(result.refused).toBe("ambiguous_account");
    expect(result.message).toContain("network_identity.id");
  });

  it("بمعرف الحساب (network_identity.id) يمسح كما بالإيميل نفسه", async () => {
    process.env[RESET_GUARD_ENV] = "1";
    const seeded = await seedAccount("byid");
    const identityId = await identityIdOf(seeded.email);
    const result = await runTestReset({ account: identityId, databaseUrl: dbUrl, backupDir });
    expect(result.ok).toBe(true);
    expect(result.account.id).toBe(identityId);
    expect(result.projects).toHaveLength(1);
    const after = await snapshotOf(seeded.projectId);
    expect(after.project).toBe(0);
    for (const table of MANAGE_DATA_TABLES) {
      expect(after[table]).toBe(0);
    }
    expect(await identityExists(seeded.email)).toBe(true);
  });
});
