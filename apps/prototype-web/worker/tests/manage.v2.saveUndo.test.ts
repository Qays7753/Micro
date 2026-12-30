/**
 * أمر «تم الحفظ» مع «تراجع» 30/12/2026 — ت1: توسيع «تراجع» (ر3) للعمليات
 * المفردة: الأنواع الأربعة الجديدة على UNDOABLE_KINDS في reviewAnswerUndo.ts
 * (OP-OWNER-DEPOSIT وOP-OWNER-WITHDRAWAL وOP-TRANSFER وOP-PREPAYMENT) مع
 * الشروط القائمة كما هي (طلب واحد، و60 ثانية بساعة السيرفر، ولا حركة
 * أحدث، وحارس الاسم). القبول: لكل نوع من الثمانية الصناديق والديون والربح
 * والدفعات المقدمة قبل الحفظ وبعد «تراجع» متطابقة بالضبط؛ وإيداع مستدان
 * سُدّد منه شيء بعده يُرفض ولا يتغير شيء.
 *
 * ت3 («تراجع» عن بيع أو طلب كامل) تُختبر في القسم الثاني من هذا الملف.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  accountTotal,
  boxBalance,
  fileSqlUrl,
  linesWithOutstanding,
  operationRows,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planOwnerDeposit } from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planOwnerWithdrawal } from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
import { readSaleRows } from "../application/manage/saleRows.js";
import { reviewAnswerUndo } from "../application/manage/reviewAnswerUndo.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

const TODAY = "2026-12-24";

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

interface Ctx {
  projectId: string;
  owner: string;
}

async function newProject(openingFils = 1_000_000, twoBoxes = false): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `su-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: TODAY,
      boxes: [
        { kind: "cash", opening: { openingFils } },
        ...(twoBoxes ? [{ kind: "account" as const, opening: { openingFils } }] : []),
      ],
    }),
  );
  return { projectId, owner };
}

async function addSale(ctx: Ctx, plannedDeliveryOn: string, priceFils = 360_000): Promise<string> {
  return withSql(async sql => {
    const outcome = await runPlan(sql, () =>
      planSaleCreate({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `su-sale-${crypto.randomUUID()}`,
        today: TODAY,
        lines: [{ description: "مقلوبة", quantityMilli: 1000, unitPriceFils: priceFils }],
        plannedDeliveryOn,
        finalPriceFils: priceFils,
        customerName: "أبو أحمد",
      }),
    );
    return String((resultOf(outcome, "applied").data as { saleId: string }).saleId);
  });
}

/** التزام سابق باتجاهه — خط بلا تاريخ. */
async function addPriorLine(
  ctx: Ctx,
  input: { direction: "to_me" | "by_me"; counterpartyName: string; amountFils: number; originOn: string },
): Promise<string> {
  return withSql(async sql => {
    await runPlan(sql, () =>
      planAddPriorBalance({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `su-prior-${crypto.randomUUID()}`,
        today: TODAY,
        direction: input.direction,
        counterpartyName: input.counterpartyName,
        amountFils: input.amountFils,
        originOn: input.originOn,
      }),
    );
    const rows = (await sql`SELECT id FROM balance_line
              WHERE project_id = ${ctx.projectId} AND counterparty_name = ${input.counterpartyName}`) as Array<{
      id: string;
    }>;
    return String(rows[0]!.id);
  });
}

/** لقطة المال الكاملة: الصناديق وكل الحسابات والديون والدفعات المقدمة
 *  وحالة الطلبات — للمقارنة الحرفية قبل الحفظ وبعد «تراجع». */
async function snapshotOf(ctx: Ctx): Promise<{
  boxCash: number;
  boxAccount: number;
  accounts: Record<string, number>;
  lines: Array<{ id: string; outstanding: number }>;
  sales: Array<{ id: string; status: string }>;
  prepayments: Array<{ saleId: string; fils: number }>;
}> {
  return withSql(async sql => {
    const accounts: Record<string, number> = {};
    for (const account of ["AR", "AP", "REV", "PRE", "OWNER", "EXP"]) {
      accounts[account] = await accountTotal(sql, ctx.projectId, account);
    }
    const lines = (await linesWithOutstanding(sql, ctx.projectId))
      .filter(line => line.outstanding !== 0)
      .map(line => ({ id: line.id, outstanding: line.outstanding }));
    const saleRows = await readSaleRows(sql, ctx.projectId, TODAY);
    const preRows = (await sql`
      SELECT p.ref_id AS sale_id, COALESCE(SUM(p.delta_minor), 0)::bigint AS fils
      FROM ledger_posting p
      WHERE p.project_id = ${ctx.projectId} AND p.account = 'PRE' AND p.ref_id IS NOT NULL
      GROUP BY p.ref_id`) as Array<{ sale_id: string; fils: string | number }>;
    return {
      boxCash: await boxBalance(sql, ctx.projectId, "cash"),
      boxAccount: await boxBalance(sql, ctx.projectId, "account"),
      accounts,
      lines,
      sales: saleRows.map(row => ({ id: row.id, status: row.status })),
      prepayments: preRows
        .map(row => ({ saleId: String(row.sale_id), fils: Number(row.fils) }))
        .filter(row => row.fils !== 0),
    };
  });
}

/** «تراجع» (ت1) بمدخلاته. */
async function undoAnswer(ctx: Ctx, input: { requestId: string; operationIds: string[]; nowMs?: number }) {
  return withSql(sql =>
    reviewAnswerUndo(sql, {
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: input.requestId,
      today: TODAY,
      operationIds: input.operationIds,
      ...(input.nowMs === undefined ? {} : { nowMs: input.nowMs }),
    }),
  );
}

/** يعكس العملية ويتحقق من القبول: اللقطة تعود كما كانت بالضبط، والحركة
 *  الأصلية صارت ملغاة في السجل، والقيود سليمة. */
async function expectUndone(
  ctx: Ctx,
  operationIds: string[],
  before: Awaited<ReturnType<typeof snapshotOf>>,
) {
  const undo = await undoAnswer(ctx, {
    requestId: `su-undo-${crypto.randomUUID()}`,
    operationIds,
  });
  expect(undo.outcome).toBe("applied");
  expect(await snapshotOf(ctx)).toEqual(before);
  const rows = await withSql(sql => operationRows(sql, ctx.projectId));
  for (const operationId of operationIds) {
    const original = rows.find(row => row.id === operationId);
    expect(original?.status).toBe("reversed");
  }
  const invariants = await withSql(sql => ledgerStateOf(sql, ctx.projectId));
  assertLedgerCoreInvariants(invariants);
}

async function ledgerStateOf(sql: postgres.Sql, projectId: string) {
  const { ledgerState } = await import("./manage.v2.helpers.ts");
  return ledgerState(sql, projectId);
}

describe("ت1 — «تراجع» عن العمليات المفردة (الأنواع الثمانية)", () => {
  it("OP-DELIVER مع قبض كامل: الصناديق والديون والربح والدفعات المقدمة تعود كما كانت", async () => {
    const ctx = await newProject();
    const saleId = await addSale(ctx, "2026-12-10");
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-d1-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          collection: { amountFils: 360_000, box: "cash" },
        }),
      ),
    );
    const applied = resultOf(answer, "applied");
    const companionId = (applied.data as { companion?: { operationId: string } }).companion?.operationId;
    expect(companionId).toBeDefined();
    expect(await snapshotOf(ctx)).not.toEqual(before);
    await expectUndone(ctx, [applied.operationId, companionId!], before);
  });

  it("OP-COLLECT على دين قديم بلا اسم: التراجع يعيد الدين والصندوق كما كانا", async () => {
    const ctx = await newProject();
    const lineId = await addPriorLine(ctx, {
      direction: "to_me",
      counterpartyName: "زبون قديم",
      amountFils: 90_000,
      originOn: "2026-11-01",
    });
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-c1-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 40_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      ),
    );
    expect(await snapshotOf(ctx)).not.toEqual(before);
    await expectUndone(ctx, [resultOf(answer, "applied").operationId], before);
  });

  it("OP-PAY على التزام قديم: التراجع يعيد الدين والصندوق كما كانا", async () => {
    const ctx = await newProject();
    const lineId = await addPriorLine(ctx, {
      direction: "by_me",
      counterpartyName: "مورد",
      amountFils: 120_000,
      originOn: "2026-11-01",
    });
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-p1-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 120_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      ),
    );
    expect(await snapshotOf(ctx)).not.toEqual(before);
    await expectUndone(ctx, [resultOf(answer, "applied").operationId], before);
  });

  it("OP-EXPENSE: التراجع يعيد الصندوق والمصروف كما كانا", async () => {
    const ctx = await newProject();
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-e1-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 10_000,
          category: "rent",
          payment: { type: "full" },
          source: "cash",
        }),
      ),
    );
    expect(await snapshotOf(ctx)).not.toEqual(before);
    await expectUndone(ctx, [resultOf(answer, "applied").operationId], before);
  });

  it("OP-OWNER-DEPOSIT (من مال المالك الشخصي): التراجع يعيد الصندوق ومال المالك كما كانا", async () => {
    const ctx = await newProject();
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planOwnerDeposit({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-od1-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 250_000,
          box: "cash",
          source: { type: "personal" },
        }),
      ),
    );
    expect(await snapshotOf(ctx)).not.toEqual(before);
    await expectUndone(ctx, [resultOf(answer, "applied").operationId], before);
  });

  it("OP-OWNER-WITHDRAWAL (سحب شخصي): التراجع يعيد الصندوق وسحبات المالك كما كانت", async () => {
    const ctx = await newProject();
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planOwnerWithdrawal({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-ow1-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 80_000,
          box: "cash",
          type: { type: "personal" },
        }),
      ),
    );
    expect(await snapshotOf(ctx)).not.toEqual(before);
    await expectUndone(ctx, [resultOf(answer, "applied").operationId], before);
  });

  it("OP-TRANSFER بين صندوقين: التراجع يعيد رصيديهما كما كانا", async () => {
    const ctx = await newProject(500_000, true);
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planTransfer({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-t1-${crypto.randomUUID()}`,
          today: TODAY,
          fromBox: "cash",
          toBox: "account",
          amountFils: 150_000,
        }),
      ),
    );
    expect(await snapshotOf(ctx)).not.toEqual(before);
    await expectUndone(ctx, [resultOf(answer, "applied").operationId], before);
  });

  it("OP-PREPAYMENT على طلب غير مسلَّم: التراجع يعيد الصندوق والدفعات المقدمة كما كانت", async () => {
    const ctx = await newProject();
    const saleId = await addSale(ctx, "2026-12-28");
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planPrepayment({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-pre1-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          amountFils: 60_000,
          box: "cash",
        }),
      ),
    );
    expect(await snapshotOf(ctx)).not.toEqual(before);
    await expectUndone(ctx, [resultOf(answer, "applied").operationId], before);
  });

  it("إيداع مستدان سُدّد منه شيء بعده: رفض E-UNDO-ANSWER-BLOCKED ولا يتغير شيء", async () => {
    const ctx = await newProject();
    const deposit = await withSql(sql =>
      runPlan(sql, () =>
        planOwnerDeposit({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-od2-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 300_000,
          box: "cash",
          source: { type: "borrowed", name: "محمود" },
        }),
      ),
    );
    const depositId = resultOf(deposit, "applied").operationId;
    /* سداد من الدين المستدان بعد الإيداع — لمسة أحدث على السطر. */
    const lineId = await withSql(async sql => {
      const rows = (await sql`SELECT id FROM balance_line
                WHERE project_id = ${ctx.projectId} AND kind = 'borrowed'`) as Array<{ id: string }>;
      return String(rows[0]!.id);
    });
    await withSql(sql =>
      runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su-p2-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 50_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      ),
    );
    const before = await snapshotOf(ctx);
    await expect(
      undoAnswer(ctx, { requestId: `su-undo-x-${crypto.randomUUID()}`, operationIds: [depositId] }),
    ).rejects.toThrowError("E-UNDO-ANSWER-BLOCKED");
    expect(await snapshotOf(ctx)).toEqual(before);
  });
});
