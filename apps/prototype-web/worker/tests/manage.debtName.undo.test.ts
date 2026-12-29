/**
 * س5 (أمر المالك 29/12/2026 — customer-debt-name): «تراجع» السريع عن
 * تحصيل — cancel-operation بundo: true يعفي من الاسم فقط إن كانت العملية
 * تحصيلاً، وهي آخر عملية على الدين، وعمرها ≤60 ثانية بساعة السيرفر،
 * والدين كان مفتوحاً بلا اسم قبلها؛ وإلا يُعامل كإلغاء عادي بكل قواعده.
 *
 * ومعه الاختبار الناقص (نص الأمر): إلغاء قبض أو سداد، وتعديل مبلغ كل
 * منهما — الصندوق والدين يتغيران معاً بالمبلغ نفسه.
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
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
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
  const owner = `cdn5-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

interface Ctx {
  projectId: string;
  owner: string;
}

/** دين قديم مسلَّم بلا اسم (زرع مباشر — قائم قبل قاعدة س1). */
async function seedOldDebt(
  sql: postgres.Sql,
  ctx: Ctx,
  priceFils: number,
): Promise<{ saleId: string; lineId: string }> {
  const saleId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const entryId = crypto.randomUUID();
  /* الأمس حتماً قبل «الآن» — شرط «آخر عملية على الدين» في س5 يقارن
   * أعمار الحركات بساعة السيرفر، فلا يصح أن يسبق الزرعُ التحصيلَ زمنياً. */
  const createdAt = "2026-12-28T12:00:00.000Z";
  await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                              final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
            VALUES (${saleId}, ${ctx.projectId}, ${null}, ${AMMAN_TODAY},
                    ${AMMAN_TODAY}, ${priceFils}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, balance_line_id,
                                   amount_minor, payload, created_by_account_id, created_at)
            VALUES (${operationId}, ${ctx.projectId}, ${"OP-DELIVER"}, ${AMMAN_TODAY}, ${"active"},
                    ${saleId}, ${lineId}, ${priceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on,
                                      sale_id, origin_operation_id)
            VALUES (${lineId}, ${ctx.projectId}, ${"to_me"}, ${"sale_remainder"}, ${null},
                    ${AMMAN_TODAY}, ${saleId}, ${operationId})`;
  await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
            VALUES (${entryId}, ${ctx.projectId}, ${operationId}, ${"Q5"}, ${AMMAN_TODAY}, ${createdAt})`;
  await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, rev_kind, delta_minor)
            VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"REV"}, ${saleId}, ${"delivery"}, ${priceFils}),
                   (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"AR"}, ${lineId}, ${null}, ${priceFils})`;
  return { saleId, lineId };
}

async function collectOn(
  sql: postgres.Sql,
  ctx: Ctx,
  input: { lineId: string; amountFils: number; effectiveOn?: string },
) {
  return runPlan(sql, () =>
    planCollect({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `cdn5-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      amountFils: input.amountFils,
      box: "cash",
      balanceLineId: input.lineId,
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
    }),
  );
}

async function cancelOp(
  sql: postgres.Sql,
  ctx: Ctx,
  input: { operationId: string; customerName?: string; undo?: boolean; nowMs?: number },
) {
  return runPlan(sql, () =>
    planCancelOperation({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `cdn5-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      operationId: input.operationId,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.undo === true ? { undo: true as const } : {}),
      ...(input.nowMs === undefined ? {} : { nowMs: input.nowMs }),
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
      requestId: `cdn5-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      operationId: input.operationId,
      inputs: input.corrected,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    }),
  );
}

/** متبقي سطر واحد (لك ولعليك: ترحيلاته وحدها تلمسه بمعرّفه). */
async function lineOutstanding(sql: postgres.Sql, ctx: Ctx, lineId: string): Promise<number> {
  const rows = await sql`
    SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS outstanding
    FROM ledger_posting p WHERE p.project_id = ${ctx.projectId} AND p.ref_id = ${lineId}`;
  return Number(rows[0].outstanding);
}

describe("س5 — «تراجع» سريع عن تحصيل دين قديم بلا اسم (undo: true)", () => {
  it("داخل المهلة: ينجح بلا اسم ويعود الدين والصندوق كما كانا بالضبط", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, 30_000);
      const collect = resultOf(
        await collectOn(sql, ctx, { lineId: seeded.lineId, amountFils: 10_000 }),
        "applied",
      );
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(10_000);
      expect(await lineOutstanding(sql, ctx, seeded.lineId)).toBe(20_000);
      /* التراجع داخل المهلة — بلا اسم (الدين كان مفتوحاً بلا اسم قبلها). */
      const undone = await cancelOp(sql, ctx, {
        operationId: collect.operationId,
        undo: true,
        nowMs: Date.now(),
      });
      expect(resultOf(undone, "applied").kind).toBe("OP-CANCEL-OPERATION");
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(0);
      expect(await lineOutstanding(sql, ctx, seeded.lineId)).toBe(30_000);
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(30_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("بعد المهلة (أو على بيع مدفوع كاملاً لحظة تسليمه): يُطلب الاسم — إلغاء عادي بكل قواعده", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, 30_000);
      const collect = resultOf(
        await collectOn(sql, ctx, { lineId: seeded.lineId, amountFils: 10_000 }),
        "applied",
      );
      /* شيّخ الحركة أكثر من المهلة — ساعة السيرفر ترفض التراجع السريع. */
      await sql`UPDATE operation SET created_at = now() - interval '61 seconds' WHERE id = ${collect.operationId}`;
      await expect(
        cancelOp(sql, ctx, { operationId: collect.operationId, undo: true, nowMs: Date.now() }),
      ).rejects.toMatchObject({
        code: "E-NAME-REQUIRED-FOR-DEBT",
        details: { field: "customerName" },
      });
      /* مع الاسم يمر كإلغاء عادي. */
      const applied = await cancelOp(sql, ctx, {
        operationId: collect.operationId,
        undo: true,
        nowMs: Date.now(),
        customerName: "سامي",
      });
      expect(resultOf(applied, "applied").kind).toBe("OP-CANCEL-OPERATION");

      /* بيع مدفوع كاملاً لحظة تسليمه (بلا اسم): التراجع عن تحصيله الفوري
       * يُطلب له الاسم — لم يكن هناك دين مفتوح قبل التحصيل. */
      const created = resultOf(
        await runPlan(sql, () =>
          planSaleCreate({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cdn5-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 20_000 }],
            plannedDeliveryOn: AMMAN_TODAY,
            finalPriceFils: 20_000,
          }),
        ),
        "applied",
      );
      const saleId = String((created.data as { saleId: string }).saleId);
      const delivered = resultOf(
        await runPlan(sql, () =>
          planDeliver({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cdn5-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            saleId,
            collection: { amountFils: 20_000, box: "cash" },
          }),
        ),
        "applied",
      );
      const companionId = String(
        ((delivered.data as { companion?: { operationId?: string } }).companion ?? {}).operationId ?? "",
      );
      expect(companionId.length).toBeGreaterThan(0);
      await expect(
        cancelOp(sql, ctx, { operationId: companionId, undo: true, nowMs: Date.now() }),
      ).rejects.toMatchObject({ code: "E-NAME-REQUIRED-FOR-DEBT" });
      const named = await cancelOp(sql, ctx, {
        operationId: companionId,
        undo: true,
        nowMs: Date.now(),
        customerName: "سامي",
      });
      expect(resultOf(named, "applied").kind).toBe("OP-CANCEL-OPERATION");
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("ضغطتان لا تعكسان مرتين — والتراجع على غير التحصيل يُعامل كإلغاء عادي", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, 30_000);
      const collect = resultOf(
        await collectOn(sql, ctx, { lineId: seeded.lineId, amountFils: 10_000 }),
        "applied",
      );
      const first = await cancelOp(sql, ctx, {
        operationId: collect.operationId,
        undo: true,
        nowMs: Date.now(),
      });
      expect(resultOf(first, "applied").kind).toBe("OP-CANCEL-OPERATION");
      /* الضبطة الثانية: التحصيل معكوس أصلاً → الرفض العام (E-AMOUNT). */
      await expect(
        cancelOp(sql, ctx, { operationId: collect.operationId, undo: true, nowMs: Date.now() }),
      ).rejects.toMatchObject({ code: "E-AMOUNT" });
      expect(await lineOutstanding(sql, ctx, seeded.lineId)).toBe(30_000);

      /* شطب (لا تحصيل) بundo: true → إلغاء عادي: يعيد ديناً بلا اسم →
       * يُطلب الاسم (شرط «تحصيلاً» غير متحقق). */
      const seeded2 = await seedOldDebt(sql, ctx, 30_000);
      const writeOff = resultOf(
        await runPlan(sql, () =>
          planWriteOff({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cdn5-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            balanceLineId: seeded2.lineId,
            amountFils: 10_000,
          }),
        ),
        "applied",
      );
      expect(writeOff.kind).toBe("OP-WRITE-OFF");
      await expect(
        cancelOp(sql, ctx, { operationId: writeOff.operationId, undo: true, nowMs: Date.now() }),
      ).rejects.toMatchObject({ code: "E-NAME-REQUIRED-FOR-DEBT" });
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  /* الاختبار الناقص (نص الأمر): إلغاء قبض أو سداد، وتعديل مبلغ كل منهما —
   * الصندوق والدين يتغيران معاً بالمبلغ نفسه. */
  it("إلغاء القبض وتعديل مبلغه: الصندوق والدين يتغيران معاً بالمبلغ نفسه", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedOldDebt(sql, ctx, 30_000);
      /* تحصيل 10: الصندوق +10 والدين −10 معاً. */
      const collect = resultOf(
        await collectOn(sql, ctx, { lineId: seeded.lineId, amountFils: 10_000 }),
        "applied",
      );
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(10_000);
      expect(await lineOutstanding(sql, ctx, seeded.lineId)).toBe(20_000);
      /* إلغاؤه بالاسم: الصندوق −10 والدين +10 معاً. */
      await cancelOp(sql, ctx, { operationId: collect.operationId, customerName: "سامي" });
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(0);
      expect(await lineOutstanding(sql, ctx, seeded.lineId)).toBe(30_000);
      /* تعديل مبلغه بعد تحصيل جديد: من 10 إلى 4 — الصندوق والدين بالمبلغ
       * نفسه (−6 لكليهما). */
      const again = resultOf(
        await collectOn(sql, ctx, { lineId: seeded.lineId, amountFils: 10_000 }),
        "applied",
      );
      const corrected = resultOf(
        await correctOp(sql, ctx, {
          operationId: again.operationId,
          corrected: { amountFils: 4_000, box: "cash" },
          customerName: "سامي",
        }),
        "applied",
      );
      expect(corrected.kind).toBe("OP-COLLECT");
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(4_000);
      expect(await lineOutstanding(sql, ctx, seeded.lineId)).toBe(26_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("إلغاء السداد وتعديل مبلغه: الصندوق والالتزام يتغيران معاً بالمبلغ نفسه", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* مصروف آجل 30 (سطر مورّد) ثم سداد 10 ثم إلغاؤه وتعديله. */
      const expense = resultOf(
        await runPlan(sql, () =>
          planExpense({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cdn5-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            amountFils: 30_000,
            category: "materials_packaging",
            payment: { type: "credit" },
            supplierName: "مورد الأكياس",
          }),
        ),
        "applied",
      );
      expect(expense.kind).toBe("OP-EXPENSE");
      const line = await sql`
        SELECT id FROM balance_line WHERE project_id = ${ctx.projectId} AND kind = 'supplier' LIMIT 1`;
      const lineId = String(line[0].id);
      /* السداد 10: الصندوق −10 والالتزام −10 معاً. */
      const pay = resultOf(
        await runPlan(sql, () =>
          planPay({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cdn5-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            amountFils: 10_000,
            box: "cash",
            balanceLineId: lineId,
          }),
        ),
        "applied",
      );
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(-10_000);
      expect(await lineOutstanding(sql, ctx, lineId)).toBe(20_000);
      /* إلغاؤه: الصندوق +10 والالتزام +10 معاً. */
      const cancelled = await runPlan(sql, () =>
        planCancelOperation({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `cdn5-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          operationId: pay.operationId,
        }),
      );
      expect(resultOf(cancelled, "applied").kind).toBe("OP-CANCEL-OPERATION");
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(0);
      expect(await lineOutstanding(sql, ctx, lineId)).toBe(30_000);
      /* سداد جديد 10 ثم تعديله إلى 4: الصندوق والالتزام بالمبلغ نفسه. */
      const again = resultOf(
        await runPlan(sql, () =>
          planPay({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cdn5-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            amountFils: 10_000,
            box: "cash",
            balanceLineId: lineId,
          }),
        ),
        "applied",
      );
      const corrected = resultOf(
        await correctOp(sql, ctx, {
          operationId: again.operationId,
          corrected: { amountFils: 4_000, box: "cash" },
        }),
        "applied",
      );
      expect(corrected.kind).toBe("OP-PAY");
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(-4_000);
      expect(await lineOutstanding(sql, ctx, lineId)).toBe(26_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});
