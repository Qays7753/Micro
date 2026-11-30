/**
 * M5.9 acceptance (Manage v2 phase 5 — spec §5 OP-DELIVER/OP-COLLECT/
 * OP-CORRECT/OP-UNDO-DELIVERY, UX P-70/P-71/P-72/P-75/P-80): the situation
 * windows' SERVER side:
 *
 *  - POST /api/manage-v2/deliver-context (P-70): «المبلغ كاملاً» = السعر −
 *    الدفعات المقدمة (server subtraction) for the stored OR candidate
 *    price; §5's default actual date (today; the later of planned and last
 *    prepayment when overdue — T49/T57); remainingAfter for P-71's sentence.
 *  - OP-DELIVER with a partial immediate collection + shortfall: "write_off"
 *    (P-71's «لن يُحصَّل» button): the companion OP-COLLECT posts Q6 AND Q17
 *    in the same transaction; "keep_outstanding" posts Q6 only.
 *  - T23/P-72: the collection's S-OVERPAY-KEPT result now carries the kept
 *    amount and its ready text.
 *  - P-80: a correction that would break balances rejects with the dependent
 *    operations' ids in the details; P-75: undo-delivery blocked carries the
 *    blocking operations' ids.
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL; setup through
 * the real routes. Money is integer fils.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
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

const AMMAN_TODAY = "2026-11-27";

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

async function newProject() {
  const sub = `m59-owner-${suffix()}`;
  const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
  const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
    requestId: `m59-setup-${suffix()}`,
    projectName: "مشروع النوافذ",
    boxes: [
      { kind: "cash", opening: { openingFils: 500_000 } },
      { kind: "account", opening: { openingFils: 0 } },
    ],
  });
  expect(setup.status).toBe(200);
  const projectId = ((await setup.json()) as { projectId: string }).projectId;
  return { session, projectId };
}

async function createSale(
  ctx: { session: { cookieHeader: string }; projectId: string },
  input: { plannedDeliveryOn: string; finalPriceFils?: number; customerName?: string },
): Promise<string> {
  const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-create", {
    requestId: `m59-${crypto.randomUUID()}`,
    projectId: ctx.projectId,
    lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: input.finalPriceFils ?? 10_000 }],
    plannedDeliveryOn: input.plannedDeliveryOn,
    ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
    ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { result: { data: { saleId: string } } }).result.data.saleId;
}

async function prepay(
  ctx: { session: { cookieHeader: string }; projectId: string },
  saleId: string,
  amountFils: number,
): Promise<void> {
  const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/prepayment", {
    requestId: `m59-${crypto.randomUUID()}`,
    projectId: ctx.projectId,
    saleId,
    amountFils,
    box: "cash",
  });
  expect(response.status).toBe(200);
}

describe("M5.9 — POST /api/manage-v2/deliver-context (P-70)", () => {
  it("«المبلغ كاملاً» = السعر − الدفعات؛ والتاريخ الافتراضي بقاعدة OP-DELIVER", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: "2026-11-20",
      finalPriceFils: 50_000,
      customerName: "سامي",
    });
    await prepay(ctx, saleId, 10_000);
    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver-context", {
      projectId: ctx.projectId,
      saleId,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      collectFullFils: number | null;
      collectFullText: string | null;
      prepaymentsFils: number;
      prepaymentsText: string;
      defaultActualOn: string;
      latestPrepaymentOn: string | null;
      remainingAfterFils: number | null;
      remainingAfterText: string | null;
    };
    expect(body.collectFullFils).toBe(40_000);
    expect(body.collectFullText).toBe("40.000 د");
    expect(body.prepaymentsFils).toBe(10_000);
    expect(body.prepaymentsText).toBe("10.000 د");
    /* متأخر ودفعة اليوم أحدث من المخطط: الافتراضي تاريخ الدفعة (T57). */
    expect(body.latestPrepaymentOn).not.toBeNull();
    expect(body.defaultActualOn).toBe(body.latestPrepaymentOn);
    expect(body.latestPrepaymentOn! > "2026-11-20").toBe(true);
    /* P-71: المتبقي بعد تحصيل 30.000 = 10.000. */
    const partial = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver-context", {
      projectId: ctx.projectId,
      saleId,
      collectFils: 30_000,
    });
    const partialBody = (await partial.json()) as {
      remainingAfterFils: number | null;
      remainingAfterText: string | null;
    };
    expect(partialBody.remainingAfterFils).toBe(10_000);
    expect(partialBody.remainingAfterText).toBe("10.000 د");
  });

  it("بلا سعر مخزَّن: السعر المرشَّح يحرّك «الكامل»", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, { plannedDeliveryOn: AMMAN_TODAY });
    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver-context", {
      projectId: ctx.projectId,
      saleId,
      finalPriceFils: 25_000,
    });
    const body = (await response.json()) as { collectFullFils: number | null; defaultActualOn: string };
    expect(body.collectFullFils).toBe(25_000);
    expect(body.defaultActualOn).toBe(AMMAN_TODAY);
    /* غريب/مجهول: 404 الموحّد (R-24) و400 لمدخل فاسد. */
    const missing = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver-context", {
      projectId: ctx.projectId,
      saleId: crypto.randomUUID(),
    });
    expect(missing.status).toBe(404);
    const bad = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver-context", {
      projectId: ctx.projectId,
      saleId,
      finalPriceFils: -5,
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { details: { code: string } } }).error.details.code).toBe(
      "E-AMOUNT",
    );
  });
});

describe("M5.9 — P-71 «لن يُحصَّل» في التحصيل الفوري للتسليم", () => {
  it("write_off: Q6 وQ17 في معاملة التسليم نفسها؛ وkeep_outstanding: Q6 فقط", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: 50_000,
      customerName: "سامي",
    });
    const writeOff = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
      collection: { amountFils: 45_000, box: "cash", shortfall: "write_off" },
    });
    expect(writeOff.status).toBe(200);
    await withSql(async sql => {
      const q17 = (await sql`SELECT count(*)::int AS n FROM ledger_entry e
        JOIN operation o ON o.id = e.operation_id
        WHERE o.project_id = ${ctx.projectId} AND o.sale_id = ${saleId} AND e.entry_type = 'Q17'`) as Array<{
        n: number;
      }>;
      expect(Number(q17[0]!.n)).toBe(1);
      /* المتبقي (مجموع ترحيلات AR على الخط) صفّرته Q17 — لا مبلغ مفتوح. */
      const outstanding = (await sql`
        SELECT COALESCE(SUM(p.delta_minor), 0) AS total FROM ledger_posting p
        JOIN ledger_entry e ON e.id = p.entry_id
        JOIN balance_line l ON l.id = p.ref_id AND l.project_id = p.project_id
        WHERE p.project_id = ${ctx.projectId} AND p.account = 'AR' AND l.sale_id = ${saleId}`) as Array<{
        total: string | number;
      }>;
      expect(Number(outstanding[0]!.total)).toBe(0);
    });

    /* keep_outstanding (الوضع الافتراضي بلا جواب): Q6 فقط والباقي مفتوح. */
    const sale2 = await createSale(ctx, {
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: 50_000,
      customerName: "ليلى",
    });
    const keep = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId: sale2,
      collection: { amountFils: 45_000, box: "cash", shortfall: "keep_outstanding" },
    });
    expect(keep.status).toBe(200);
    await withSql(async sql => {
      const q17 = (await sql`SELECT count(*)::int AS n FROM ledger_entry e
        JOIN operation o ON o.id = e.operation_id
        WHERE o.project_id = ${ctx.projectId} AND o.sale_id = ${sale2} AND e.entry_type = 'Q17'`) as Array<{
        n: number;
      }>;
      expect(Number(q17[0]!.n)).toBe(0);
    });
  });
});

describe("M5.9 — P-80/P-75: تفاصيل الحركات المعتمِدة في رفض التعديل/الإلغاء", () => {
  it("تصحيح كاسر للتوازن يرفض بمعرفات الحركات المعتمِدة (T29)", async () => {
    const ctx = await newProject();
    /* مصروف آجل 120 على مورد، ثم سداد 50 — تصحيح المصروف إلى 40 يجعل
     * خط المورد سالبًا (120−50 معكوسًا + 40 = −10): الرفض يفصّل السداد
     * المعتمِد حركةً يعالجها المستخدم أولًا (P-80). */
    const expense = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/expense", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      amountFils: 120_000,
      category: "materials_packaging",
      payment: { type: "credit" },
      supplierName: "محل الأدوات",
    });
    expect(expense.status).toBe(200);
    const expenseOp = ((await expense.json()) as { result: { operationId: string } }).result.operationId;
    const lineId = (
      (await withSql(
        sql => sql`SELECT id FROM balance_line WHERE project_id = ${ctx.projectId} AND kind = 'supplier'`,
      )) as Array<{ id: string }>
    )[0]!.id;
    const pay = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/pay", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      amountFils: 50_000,
      box: "cash",
      balanceLineId: lineId,
    });
    expect(pay.status).toBe(200);

    const correct = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/correct", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      operationId: expenseOp,
      inputs: {
        amountFils: 40_000,
        category: "materials_packaging",
        payment: { type: "credit" },
      },
    });
    expect(correct.status).toBe(400);
    const details = ((await correct.json()) as { error: { details: unknown } }).error.details as {
      code: string;
      operations?: Array<{ operationId: string; kind: string; effectiveOn: string }>;
    };
    expect(details.code).toBe("E-CORRECTION-BREAKS-BALANCES");
    expect(Array.isArray(details.operations)).toBe(true);
    expect(details.operations!.length).toBeGreaterThan(0);
    expect(details.operations!.some(operation => operation.kind === "OP-PAY")).toBe(true);
  });

  it("إلغاء تسليم ممنوع بمرتجع فعّال يرفض بمعرفات الحركات المانعة", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: 25_000,
      customerName: "سامي",
    });
    const deliver = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
      collection: { amountFils: 25_000, box: "cash" },
    });
    expect(deliver.status).toBe(200);
    const ret = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/return", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
      amountFils: 5_000,
      refund: { mode: "later" },
    });
    expect(ret.status).toBe(200);

    const undo = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/undo-delivery", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
    });
    expect(undo.status).toBe(400);
    const details = ((await undo.json()) as { error: { details: unknown } }).error.details as {
      code: string;
      operations?: Array<{ operationId: string; kind: string; effectiveOn: string }>;
    };
    expect(details.code).toBe("E-UNDO-DELIVERY-BLOCKED");
    expect(details.operations?.length).toBeGreaterThan(0);
    expect(details.operations?.[0]?.kind).toBe("OP-RETURN");
  });
});

describe("M5.9 — P-72: نتيجة التحصيل تحمل مبلغ الزيادة ونصه", () => {
  it("collect 55 على متبقي 50: overpayKeptFils 5_000 ونصه جاهز", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: 50_000,
      customerName: "سامي",
    });
    await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
    });
    const lineId = (
      (await withSql(
        sql => sql`SELECT id FROM balance_line WHERE project_id = ${ctx.projectId} AND sale_id = ${saleId}`,
      )) as Array<{ id: string }>
    )[0]!.id;
    const collect = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/collect", {
      requestId: `m59-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      amountFils: 55_000,
      box: "cash",
      balanceLineId: lineId,
    });
    expect(collect.status).toBe(200);
    const data = ((await collect.json()) as { result: { data: unknown } }).result.data as {
      messages?: string[];
      overpayKeptFils?: number;
      overpayKeptText?: string;
    };
    expect(data.messages).toEqual(["S-OVERPAY-KEPT"]);
    expect(data.overpayKeptFils).toBe(5_000);
    expect(data.overpayKeptText).toBe("5.000 د");
    void apiGet;
  });
});

describe("M5.11 — تصحيح مرتجع (§5: RETURN ينضم للمصحِّحات)", () => {
  it("يُعاد بجسم مخططه وsaleId الأصل وبقائه refund-later محفوظًا", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: 25_000,
      customerName: "سامي",
    });
    await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m511-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
    });
    const ret = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/return", {
      requestId: `m511-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
      amountFils: 5_000,
      refund: { mode: "later" },
    });
    expect(ret.status).toBe(200);
    const retOp = ((await ret.json()) as { result: { operationId: string } }).result.operationId;

    /* التصحيح إلى 3.000 عبر المصحِّح العام — الهدف حقنه الأصل. */
    const correct = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/correct", {
      requestId: `m511-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      operationId: retOp,
      inputs: { amountFils: 3_000, refund: { mode: "later" } },
    });
    expect(correct.status).toBe(200);
    const corrected = (
      (await correct.json()) as {
        result: { kind: string; amountFils: number; effectiveOn: string };
      }
    ).result;
    expect(corrected.kind).toBe("OP-RETURN");
    expect(corrected.amountFils).toBe(3_000);
    await withSql(async sql => {
      const versions = (await sql`SELECT status, corrects_operation_id FROM operation
        WHERE project_id = ${ctx.projectId} AND kind = ${"OP-RETURN"}
        ORDER BY created_at`) as Array<{ status: string; corrects_operation_id: string | null }>;
      expect(versions.length).toBe(2);
      expect(versions[0]!.status).toBe("reversed");
      expect(versions[1]!.corrects_operation_id).toBe(retOp);
    });
  });
});
