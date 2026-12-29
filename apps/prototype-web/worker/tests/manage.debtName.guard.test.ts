/**
 * س1 (أمر المالك 29/12/2026 — customer-debt-name): الفحص المشترك — كل
 * عملية تزيد ديناً مفتوحاً على بيع مسلَّم بلا اسم تُرفض بـ
 * E-NAME-REQUIRED-FOR-DEBT (مع field: customerName) ما لم يصل الاسم معها؛
 * الرفض لا يترك أثراً (عمليات وقيود وأرصدة واسم وسعر كما كانت بالضبط،
 * ولا حجز request_id)، والطلب نفسه مع الاسم ينجح بعدها.
 *
 * جدول الأمر (قرار المالك 28/12/2026) صفاً صفاً — بالاسم وبلا اسم:
 *  1. بيع مدفوع كاملاً → الاسم اختياري.
 *  2. طلب لم يُسلَّم (ولو عليه عربون) → اختياري.
 *  3. تسليم بقي بعده مبلغ → مطلوب.
 *  4. تصحيح سعر إلى أعلى فبقي مبلغ → مطلوب.
 *  5. إلغاء قبض فعاد المبلغ ديناً → مطلوب.
 *  6. تعديل قبض إلى أقل فعاد الفرق ديناً → مطلوب.
 *  7. إلغاء شطب فعاد المبلغ ديناً → مطلوب.
 *  8. تحصيل دين قديم بلا اسم وشطبه ومرتجع عليه → يعمل بلا اسم.
 *
 * الدين القديم بلا اسم (موجود ومقبول قبل الأمر وبعده) يُزرع زرعاً
 * مباشراً كما في collectPay — القاعدة لا تُطبَّق بأثر رجعي على الموجود.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  accountTotal,
  boxBalance,
  fileSqlUrl,
  ledgerState,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planPriceCorrection } from "../../../../src/domain/manage/operations/priceCorrection.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

const AMMAN_TODAY = "2026-12-29";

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

async function newProject(boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 0 } }]) {
  const projectId = crypto.randomUUID();
  const owner = `cdn-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

interface Ctx {
  projectId: string;
  owner: string;
}

async function createSale(
  sql: postgres.Sql,
  ctx: Ctx,
  seed: { plannedDeliveryOn: string; finalPriceFils: number; customerName?: string; prepaymentFils?: number },
): Promise<string> {
  const outcome = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `cdn-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: seed.finalPriceFils }],
      plannedDeliveryOn: seed.plannedDeliveryOn,
      finalPriceFils: seed.finalPriceFils,
      ...(seed.customerName === undefined ? {} : { customerName: seed.customerName }),
    }),
  );
  const saleId = String((resultOf(outcome, "applied").data as { saleId: string }).saleId);
  if ((seed.prepaymentFils ?? 0) > 0) {
    await runPlan(sql, () =>
      planPrepayment({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `cdn-${crypto.randomUUID()}`,
        today: AMMAN_TODAY,
        saleId,
        amountFils: seed.prepaymentFils!,
        box: "cash",
      }),
    );
  }
  return saleId;
}

interface DeliverInput {
  saleId: string;
  collectFils?: number;
  customerName?: string;
  requestId?: string;
}

async function deliver(sql: postgres.Sql, ctx: Ctx, input: DeliverInput) {
  return runPlan(sql, () =>
    planDeliver({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: input.requestId ?? `cdn-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      saleId: input.saleId,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.collectFils === undefined
        ? {}
        : { collection: { amountFils: input.collectFils, box: "cash" as const } }),
    }),
  );
}

async function priceCorrect(
  sql: postgres.Sql,
  ctx: Ctx,
  input: { saleId: string; newPriceFils: number; customerName?: string; requestId?: string },
) {
  return runPlan(sql, () =>
    planPriceCorrection({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: input.requestId ?? `cdn-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      saleId: input.saleId,
      newPriceFils: input.newPriceFils,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    }),
  );
}

async function collectOnLine(
  sql: postgres.Sql,
  ctx: Ctx,
  input: { balanceLineId: string; amountFils: number },
) {
  return runPlan(sql, () =>
    planCollect({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `cdn-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      amountFils: input.amountFils,
      box: "cash",
      balanceLineId: input.balanceLineId,
    }),
  );
}

async function writeOffLine(
  sql: postgres.Sql,
  ctx: Ctx,
  input: { balanceLineId: string; amountFils: number },
) {
  return runPlan(sql, () =>
    planWriteOff({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `cdn-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      balanceLineId: input.balanceLineId,
      amountFils: input.amountFils,
    }),
  );
}

async function cancelOp(sql: postgres.Sql, ctx: Ctx, input: { operationId: string; customerName?: string }) {
  return runPlan(sql, () =>
    planCancelOperation({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `cdn-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      operationId: input.operationId,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    }),
  );
}

async function correctOp(
  sql: postgres.Sql,
  ctx: Ctx,
  input: { operationId: string; corrected: Record<string, unknown>; customerName?: string },
) {
  return runPlan(sql, () =>
    planCorrect({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `cdn-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      operationId: input.operationId,
      inputs: input.corrected,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    }),
  );
}

/** زرع دين قديم مسلَّم بلا اسم (كما كان قبل الأمر — موجود ومقبول): بيع
 * مسلَّم بسطر بقية مفتوح، بلا أي عملية تحصيل بعده. */
async function seedOldDebt(
  sql: postgres.Sql,
  ctx: Ctx,
  seed: { priceFils: number; customerName?: string | null },
): Promise<{ saleId: string; lineId: string; operationId: string }> {
  const saleId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const entryId = crypto.randomUUID();
  const createdAt = `${AMMAN_TODAY}T12:00:00.000Z`;
  await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                              final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
            VALUES (${saleId}, ${ctx.projectId}, ${seed.customerName ?? null}, ${AMMAN_TODAY},
                    ${AMMAN_TODAY}, ${seed.priceFils}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, balance_line_id,
                                   amount_minor, payload, created_by_account_id, created_at)
            VALUES (${operationId}, ${ctx.projectId}, ${"OP-DELIVER"}, ${AMMAN_TODAY}, ${"active"},
                    ${saleId}, ${lineId}, ${seed.priceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on,
                                      sale_id, origin_operation_id)
            VALUES (${lineId}, ${ctx.projectId}, ${"to_me"}, ${"sale_remainder"}, ${null},
                    ${AMMAN_TODAY}, ${saleId}, ${operationId})`;
  await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
            VALUES (${entryId}, ${ctx.projectId}, ${operationId}, ${"Q5"}, ${AMMAN_TODAY}, ${createdAt})`;
  await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, rev_kind, delta_minor)
            VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"REV"}, ${saleId}, ${"delivery"}, ${seed.priceFils}),
                   (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"AR"}, ${lineId}, ${null}, ${seed.priceFils})`;
  return { saleId, lineId, operationId };
}

/** لقطة الحالة الكاملة للتراجع الدقيق بعد أي رفض. */
async function stateSnapshot(sql: postgres.Sql, ctx: Ctx, saleId: string) {
  const counts = await sql`
    SELECT
      (SELECT COUNT(*)::int FROM operation WHERE project_id = ${ctx.projectId}) AS operations,
      (SELECT COUNT(*)::int FROM ledger_entry WHERE project_id = ${ctx.projectId}) AS entries,
      (SELECT COUNT(*)::int FROM ledger_posting WHERE project_id = ${ctx.projectId}) AS postings,
      (SELECT COUNT(*)::int FROM balance_line WHERE project_id = ${ctx.projectId}) AS lines`;
  const sale = await sql`
    SELECT customer_name, final_price_minor FROM sale WHERE id = ${saleId} AND project_id = ${ctx.projectId}`;
  return {
    operations: counts[0].operations,
    entries: counts[0].entries,
    postings: counts[0].postings,
    lines: counts[0].lines,
    cash: await boxBalance(sql, ctx.projectId, "cash"),
    customerName: sale[0] === undefined ? null : sale[0].customer_name,
    finalPriceFils: sale[0] === undefined ? null : Number(sale[0].final_price_minor),
  };
}

const REJECTED = { code: "E-NAME-REQUIRED-FOR-DEBT" };

/* ── س1: صفوف الجدول بالاسم وبلا اسم ─────────────────────────────────── */

describe("س1 — الفحص المشترك داخل العملية (جدول الأمر 28/12/2026)", () => {
  it("بيع مدفوع كاملاً: التسليم مع قبض كامل بلا اسم يمر (الاسم اختياري)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await createSale(sql, ctx, {
        plannedDeliveryOn: AMMAN_TODAY,
        finalPriceFils: 30_000,
      });
      const outcome = await deliver(sql, ctx, { saleId, collectFils: 30_000 });
      expect(resultOf(outcome, "applied").kind).toBe("OP-DELIVER");
      expect((resultOf(outcome, "applied").data as { status: string }).status).toBe("completed");
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(0);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("التسليم مع «لن يُحصَّل» لكامل الباقي بلا اسم يمر (لا دين يبقى)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await createSale(sql, ctx, {
        plannedDeliveryOn: AMMAN_TODAY,
        finalPriceFils: 30_000,
        prepaymentFils: 10_000,
      });
      const outcome = await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `cdn-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
          collection: { amountFils: 20_000, box: "cash", shortfall: "write_off" },
        }),
      );
      expect(resultOf(outcome, "applied").kind).toBe("OP-DELIVER");
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(0);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("طلب لم يُسلَّم ولو عليه عربون: الإنشاء والعربون بلا اسم يعملان (اختياري)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await createSale(sql, ctx, {
        plannedDeliveryOn: "2026-12-31",
        finalPriceFils: 30_000,
        prepaymentFils: 10_000,
      });
      expect(saleId.length).toBeGreaterThan(0);
      expect(await accountTotal(sql, ctx.projectId, "PRE")).toBe(10_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("تسليم بقي بعده مبلغ بلا اسم: مرفوض E-NAME-REQUIRED-FOR-DEBT بfield=customerName وبلا أي أثر، والطلب نفسه بالاسم ينجح", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await createSale(sql, ctx, { plannedDeliveryOn: AMMAN_TODAY, finalPriceFils: 30_000 });
      const before = await stateSnapshot(sql, ctx, saleId);

      // بلا اسم — رفض تام بالرمز وfield.
      const requestId = `cdn-${crypto.randomUUID()}`;
      await expect(deliver(sql, ctx, { saleId, requestId })).rejects.toMatchObject({
        code: "E-NAME-REQUIRED-FOR-DEBT",
        details: { field: "customerName" },
      });

      // لا أثر: لا عمليات ولا قيود ولا أرصدة تغيرت، ولا حجز request_id.
      expect(await stateSnapshot(sql, ctx, saleId)).toEqual(before);
      const reserved = await sql`
        SELECT COUNT(*)::int AS n FROM manage_v2_idempotency
        WHERE project_id = ${ctx.projectId} AND request_id = ${requestId}`;
      expect(reserved[0].n).toBe(0);

      // الطلب نفسه بالمفتاح نفسه مع الاسم ينجح (لا حجز متبقٍ يعيقه).
      const applied = await deliver(sql, ctx, { saleId, requestId, customerName: "سامي" });
      expect(resultOf(applied, "applied").kind).toBe("OP-DELIVER");
      const sale = await sql`SELECT customer_name FROM sale WHERE id = ${saleId}`;
      expect(sale[0].customer_name).toBe("سامي");
      const line = await sql`
        SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS ar FROM ledger_posting p
        JOIN balance_line l ON l.id = p.ref_id AND l.project_id = p.project_id
        WHERE p.project_id = ${ctx.projectId} AND p.account = 'AR' AND l.sale_id = ${saleId}`;
      expect(Number(line[0].ar)).toBe(30_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("تسليم بقي مبلغ مع تحصيل جزئي بلا اسم: مرفوض؛ وبالاسم يبقى الباقي ديناً بالاسم", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await createSale(sql, ctx, { plannedDeliveryOn: AMMAN_TODAY, finalPriceFils: 30_000 });
      await expect(deliver(sql, ctx, { saleId, collectFils: 10_000 })).rejects.toMatchObject(REJECTED);
      const applied = await deliver(sql, ctx, { saleId, collectFils: 10_000, customerName: "سامي" });
      expect((resultOf(applied, "applied").data as { status: string }).status).toBe("delivered_unpaid");
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(20_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("تصحيح سعر إلى أعلى فبقي مبلغ (دين قديم بلا اسم): مرفوض، وبالاسم يُقبل ويحمل الاسم", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, { priceFils: 30_000 });
      const before = await stateSnapshot(sql, ctx, seeded.saleId);
      await expect(
        priceCorrect(sql, ctx, { saleId: seeded.saleId, newPriceFils: 40_000 }),
      ).rejects.toMatchObject(REJECTED);
      expect(await stateSnapshot(sql, ctx, seeded.saleId)).toEqual(before);
      const applied = await priceCorrect(sql, ctx, {
        saleId: seeded.saleId,
        newPriceFils: 40_000,
        customerName: "سامي",
      });
      expect(resultOf(applied, "applied").kind).toBe("OP-PRICE-CORRECTION");
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(40_000);
      const sale = await sql`SELECT customer_name FROM sale WHERE id = ${seeded.saleId}`;
      expect(sale[0].customer_name).toBe("سامي");
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("إلغاء قبض فعاد المبلغ ديناً (دين قديم بلا اسم): مرفوض، وبالاسم يُقبل", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, { priceFils: 30_000 });
      const collect = resultOf(
        await collectOnLine(sql, ctx, { balanceLineId: seeded.lineId, amountFils: 10_000 }),
        "applied",
      );
      const before = await stateSnapshot(sql, ctx, seeded.saleId);
      await expect(cancelOp(sql, ctx, { operationId: collect.operationId })).rejects.toMatchObject(REJECTED);
      expect(await stateSnapshot(sql, ctx, seeded.saleId)).toEqual(before);
      const applied = await cancelOp(sql, ctx, { operationId: collect.operationId, customerName: "سامي" });
      expect(resultOf(applied, "applied").kind).toBe("OP-CANCEL-OPERATION");
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(30_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("تعديل قبض إلى أقل فعاد الفرق ديناً (دين قديم بلا اسم): مرفوض، وبالاسم يُقبل", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, { priceFils: 30_000 });
      const collect = resultOf(
        await collectOnLine(sql, ctx, { balanceLineId: seeded.lineId, amountFils: 10_000 }),
        "applied",
      );
      const before = await stateSnapshot(sql, ctx, seeded.saleId);
      await expect(
        correctOp(sql, ctx, {
          operationId: collect.operationId,
          corrected: { amountFils: 5_000, box: "cash" },
        }),
      ).rejects.toMatchObject(REJECTED);
      expect(await stateSnapshot(sql, ctx, seeded.saleId)).toEqual(before);
      const applied = await correctOp(sql, ctx, {
        operationId: collect.operationId,
        corrected: { amountFils: 5_000, box: "cash" },
        customerName: "سامي",
      });
      expect(resultOf(applied, "applied").kind).toBe("OP-COLLECT");
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(25_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("إلغاء شطب فعاد المبلغ ديناً (دين قديم بلا اسم): مرفوض، وبالاسم يُقبل", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, { priceFils: 30_000 });
      const writeOff = resultOf(
        await writeOffLine(sql, ctx, { balanceLineId: seeded.lineId, amountFils: 10_000 }),
        "applied",
      );
      const before = await stateSnapshot(sql, ctx, seeded.saleId);
      await expect(cancelOp(sql, ctx, { operationId: writeOff.operationId })).rejects.toMatchObject(REJECTED);
      expect(await stateSnapshot(sql, ctx, seeded.saleId)).toEqual(before);
      const applied = await cancelOp(sql, ctx, { operationId: writeOff.operationId, customerName: "سامي" });
      expect(resultOf(applied, "applied").kind).toBe("OP-CANCEL-OPERATION");
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(30_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("تحصيل دين قديم بلا اسم وشطبه يعملان بلا اسم (لا زيادة في الدين)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, { priceFils: 30_000 });
      await collectOnLine(sql, ctx, { balanceLineId: seeded.lineId, amountFils: 10_000 });
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(20_000);
      await writeOffLine(sql, ctx, { balanceLineId: seeded.lineId, amountFils: 20_000 });
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(0);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("الاسم مع العملية لا يستبدل اسماً موجوداً على البيع", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await createSale(sql, ctx, {
        plannedDeliveryOn: AMMAN_TODAY,
        finalPriceFils: 30_000,
        customerName: "محمد",
      });
      await deliver(sql, ctx, { saleId, customerName: "سامي" });
      const sale = await sql`SELECT customer_name FROM sale WHERE id = ${saleId}`;
      expect(sale[0].customer_name).toBe("محمد");
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});
