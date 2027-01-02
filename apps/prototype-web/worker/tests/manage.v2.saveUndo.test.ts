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
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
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
import { MANAGE_STRINGS_AR } from "../../client/src/application/manage/strings/index.js";
import { reviewAnswerUndo } from "../application/manage/reviewAnswerUndo.js";
import { saleSaveUndo } from "../application/manage/saleSaveUndo.js";
import { saveDeliveredSale } from "../application/manage/saveDeliveredSale.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";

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

/* ── ت3: «تراجع» عن بيع أو طلب كامل ──────────────────────────────────── */

/** «حفظ وتم التسليم» بمدخلاته — الفعل القائم نفسه الذي تستعمله الشاشة. */
async function saveDelivered(
  ctx: Ctx,
  input: {
    requestId: string;
    customerName?: string;
    collectFils?: number;
    shortfall?: "write_off";
    deliveryCost?: { amountFils: number; source: "cash" | "account" | "personal" };
  },
) {
  return withSql(sql =>
    saveDeliveredSale(sql, {
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: input.requestId,
      today: TODAY,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 500_000 }],
      plannedDeliveryOn: TODAY,
      finalPriceFils: 500_000,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      deliver:
        input.collectFils === undefined
          ? {}
          : {
              collection: {
                amountFils: input.collectFils,
                box: "cash" as const,
                ...(input.shortfall === undefined ? {} : { shortfall: input.shortfall }),
              },
            },
      ...(input.deliveryCost === undefined ? {} : { deliveryCost: input.deliveryCost }),
    }),
  );
}

/** معرّف البيع من نتيجة «حفظ وتم التسليم» — التعارض خطأ اختبار صريح. */
function saleIdOfSaved(outcome: Awaited<ReturnType<typeof saveDelivered>>): string {
  if (outcome.outcome === "conflict") throw new Error(`save conflict: ${outcome.reason}`);
  return outcome.result.saleId;
}

/** لقطة المال وحده (بلا حالة الطلب): الصناديق وكل الحسابات والديون
 *  والدفعات المقدمة — فالبيع يبقى ملغياً في السجل بعد «تراجع». */
async function moneyOf(ctx: Ctx): Promise<{
  boxCash: number;
  boxAccount: number;
  accounts: Record<string, number>;
  lines: Array<{ id: string; outstanding: number }>;
  prepayments: Array<{ saleId: string; fils: number }>;
}> {
  const full = await snapshotOf(ctx);
  return {
    boxCash: full.boxCash,
    boxAccount: full.boxAccount,
    accounts: full.accounts,
    lines: full.lines,
    prepayments: full.prepayments,
  };
}

/** «تراجع» البيع (ت3) بمدخلاته. */
async function undoSaleSaveCall(
  ctx: Ctx,
  input: {
    requestId: string;
    saleId: string;
    requestIds: string[];
    nowMs?: number;
    operationIds?: string[];
  },
) {
  return withSql(sql =>
    saleSaveUndo(sql, {
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: input.requestId,
      today: TODAY,
      saleId: input.saleId,
      requestIds: input.requestIds,
      ...(input.nowMs === undefined ? {} : { nowMs: input.nowMs }),
      ...(input.operationIds === undefined ? {} : { operationIds: input.operationIds }),
    }),
  );
}

async function saleStatusOf(ctx: Ctx, saleId: string): Promise<string> {
  return withSql(async sql => {
    const rows = await readSaleRows(sql, ctx.projectId, TODAY);
    return String(rows.find(row => row.id === saleId)?.status);
  });
}

describe("ت3 — «تراجع» عن بيع أو طلب كامل", () => {
  it("بيع 5 نقداً ثم «تراجع»: الصندوق والمبيعات والربح والديون كما كانت بالضبط", async () => {
    const ctx = await newProject();
    const before = await moneyOf(ctx);
    const requestId = `su3-sd1-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
    });
    expect(saved.outcome).toBe("applied");
    const saleId = saleIdOfSaved(saved);
    expect(await moneyOf(ctx)).not.toEqual(before);
    const undo = await undoSaleSaveCall(ctx, {
      requestId: `su3-u1-${crypto.randomUUID()}`,
      saleId,
      requestIds: [requestId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await moneyOf(ctx)).toEqual(before);
    expect(await saleStatusOf(ctx, saleId)).toBe("cancelled");
    const invariants = await withSql(sql => ledgerStateOf(sql, ctx.projectId));
    assertLedgerCoreInvariants(invariants);
  });

  it("بيع بقبض جزئي مع اسم وبشطب الباقي ثم «تراجع»: كل شيء كما كان", async () => {
    const ctx = await newProject();
    const before = await moneyOf(ctx);
    const requestId = `su3-sd2-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 200_000,
      shortfall: "write_off",
      customerName: "أبو أحمد",
    });
    const undo = await undoSaleSaveCall(ctx, {
      requestId: `su3-u2-${crypto.randomUUID()}`,
      saleId: saleIdOfSaved(saved),
      requestIds: [requestId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await moneyOf(ctx)).toEqual(before);
    expect(await saleStatusOf(ctx, saleIdOfSaved(saved))).toBe("cancelled");
  });

  it("مع تكلفة توصيل من الصندوق ثم «تراجع»: كل شيء كما كان", async () => {
    const ctx = await newProject();
    const before = await moneyOf(ctx);
    const requestId = `su3-sd3-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
      deliveryCost: { amountFils: 30_000, source: "cash" },
    });
    const undo = await undoSaleSaveCall(ctx, {
      requestId: `su3-u3-${crypto.randomUUID()}`,
      saleId: saleIdOfSaved(saved),
      requestIds: [requestId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await moneyOf(ctx)).toEqual(before);
  });

  it("مع تكلفة توصيل من المال الشخصي ثم «تراجع»: كل شيء كما كان", async () => {
    const ctx = await newProject();
    const before = await moneyOf(ctx);
    const requestId = `su3-sd4-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
      deliveryCost: { amountFils: 30_000, source: "personal" },
    });
    const undo = await undoSaleSaveCall(ctx, {
      requestId: `su3-u4-${crypto.randomUUID()}`,
      saleId: saleIdOfSaved(saved),
      requestIds: [requestId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await moneyOf(ctx)).toEqual(before);
  });

  it("طلب بدفعة مقدمة («حفظ فقط» بطلبَي إنشاء ودفعة) ثم «تراجع»: كل شيء كما كان", async () => {
    const ctx = await newProject();
    const before = await moneyOf(ctx);
    const createRequestId = `su3-c1-${crypto.randomUUID()}`;
    const moneyRequestId = `su3-m1-${crypto.randomUUID()}`;
    const saleId = await withSql(async sql => {
      const created = await runPlan(sql, () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: createRequestId,
          today: TODAY,
          lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 300_000 }],
          plannedDeliveryOn: "2026-12-28",
          finalPriceFils: 300_000,
          customerName: "أبو أحمد",
        }),
      );
      const id = String((resultOf(created, "applied").data as { saleId: string }).saleId);
      await runPlan(sql, () =>
        planPrepayment({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: moneyRequestId,
          today: TODAY,
          saleId: id,
          amountFils: 120_000,
          box: "cash",
        }),
      );
      return id;
    });
    expect(await moneyOf(ctx)).not.toEqual(before);
    const undo = await undoSaleSaveCall(ctx, {
      requestId: `su3-u5-${crypto.randomUUID()}`,
      saleId,
      requestIds: [createRequestId, moneyRequestId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await moneyOf(ctx)).toEqual(before);
    expect(await saleStatusOf(ctx, saleId)).toBe("cancelled");
  });

  it("بيع بلا سعر («حفظ فقط») ثم «تراجع»: كل شيء كما كان", async () => {
    const ctx = await newProject();
    const before = await moneyOf(ctx);
    const createRequestId = `su3-c2-${crypto.randomUUID()}`;
    const saleId = await withSql(async sql => {
      const created = await runPlan(sql, () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: createRequestId,
          today: TODAY,
          lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 0 }],
          plannedDeliveryOn: "2026-12-28",
          customerName: "أبو أحمد",
        }),
      );
      return String((resultOf(created, "applied").data as { saleId: string }).saleId);
    });
    const undo = await undoSaleSaveCall(ctx, {
      requestId: `su3-u6-${crypto.randomUUID()}`,
      saleId,
      requestIds: [createRequestId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await moneyOf(ctx)).toEqual(before);
    expect(await saleStatusOf(ctx, saleId)).toBe("cancelled");
  });

  it("فشل في منتصف العكس لا يترك أثراً: المعاملة كلها والحجز يرجعان", async () => {
    const ctx = await newProject();
    const requestId = `su3-sd5-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
    });
    const saleId = saleIdOfSaved(saved);
    /* فساد مقصود في الحالة: قيد تسليم ثانٍ فعّال على عملية التسليم نفسها —
     * يمرّ عبر فحوص الأنواع والمهلة والتماس، ثم يرفض إلغاء الإنشاء الأخير
     * (E-CANCEL-DELIVERED) بعد أن انعكست التحصيلات والتسليم داخل المعاملة. */
    await withSql(async sql => {
      const deliver = (
        await sql`SELECT id FROM operation
                  WHERE project_id = ${ctx.projectId} AND sale_id = ${saleId} AND kind = 'OP-DELIVER'`
      )[0] as { id: string };
      const line = (
        await sql`SELECT id FROM balance_line
                  WHERE project_id = ${ctx.projectId} AND sale_id = ${saleId} AND kind = 'sale_remainder'`
      )[0] as { id: string };
      /* قيد Q5 صالح الشكل (REV = AR — معادلة §3.8) لكنه ثانٍ على التسليم. */
      const entryId = crypto.randomUUID();
      await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
                VALUES (${entryId}, ${ctx.projectId}, ${deliver.id}, 'Q5', ${TODAY}, now())`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, rev_kind, delta_minor)
                VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, 'REV', ${saleId}, 'delivery', ${1})`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, delta_minor)
                VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, 'AR', ${line.id}, ${1})`;
    });
    const before = await moneyOf(ctx);
    const undoRequestId = `su3-u7-${crypto.randomUUID()}`;
    await expect(
      undoSaleSaveCall(ctx, { requestId: undoRequestId, saleId, requestIds: [requestId] }),
    ).rejects.toThrowError("E-CANCEL-DELIVERED");
    expect(await moneyOf(ctx)).toEqual(before);
    /* ولا أثر للحجز: الطلب نفسه قابل لأن يُحجز من جديد بعد الفشل. */
    const reservations = await withSql(async sql => {
      const rows = await sql`SELECT request_id FROM manage_v2_idempotency
                             WHERE project_id = ${ctx.projectId} AND request_id = ${undoRequestId}`;
      return rows.length;
    });
    expect(reservations).toBe(0);
  });

  it("ضغطتان لا تعكسان مرتين: الإرسال نفسه بالمفتاح نفسه يعيد الرد المخزون", async () => {
    const ctx = await newProject();
    const requestId = `su3-sd6-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
    });
    const undoRequestId = `su3-u8-${crypto.randomUUID()}`;
    const input = { requestId: undoRequestId, saleId: saleIdOfSaved(saved), requestIds: [requestId] };
    const first = await undoSaleSaveCall(ctx, input);
    const second = await undoSaleSaveCall(ctx, input);
    expect(first.outcome).toBe("applied");
    expect(second.outcome).toBe("replay");
    const invariants = await withSql(sql => ledgerStateOf(sql, ctx.projectId));
    assertLedgerCoreInvariants(invariants);
  });

  it("بيع أُضيف له تحصيل بعد الحفظ: رفض ولا يتغير شيء", async () => {
    const ctx = await newProject();
    const requestId = `su3-sd7-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 200_000,
      customerName: "أبو أحمد",
    });
    const saleId = saleIdOfSaved(saved);
    /* تحصيل لاحق على متبقي الطلب — طلب مستقل ليس من حفظ البيع. */
    await withSql(async sql => {
      const line = (
        await sql`SELECT id FROM balance_line
                  WHERE project_id = ${ctx.projectId} AND sale_id = ${saleId} AND kind = 'sale_remainder'`
      )[0] as { id: string };
      await runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su3-c3-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 100_000,
          box: "cash",
          balanceLineId: line.id,
        }),
      );
    });
    const before = await moneyOf(ctx);
    await expect(
      undoSaleSaveCall(ctx, {
        requestId: `su3-u9-${crypto.randomUUID()}`,
        saleId,
        requestIds: [requestId],
      }),
    ).rejects.toThrowError("E-UNDO-ANSWER-INVALID");
    expect(await moneyOf(ctx)).toEqual(before);
  });

  it("بيع أُضيف له مرتجع بعد الحفظ: رفض ولا يتغير شيء", async () => {
    const ctx = await newProject();
    const requestId = `su3-sd8-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
    });
    const saleId = saleIdOfSaved(saved);
    await withSql(sql =>
      runPlan(sql, () =>
        planReturn({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su3-r1-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          amountFils: 50_000,
          refund: { mode: "now", box: "cash" },
        }),
      ),
    );
    const before = await moneyOf(ctx);
    await expect(
      undoSaleSaveCall(ctx, {
        requestId: `su3-u10-${crypto.randomUUID()}`,
        saleId,
        requestIds: [requestId],
      }),
    ).rejects.toThrowError("E-UNDO-ANSWER-INVALID");
    expect(await moneyOf(ctx)).toEqual(before);
  });

  it("بعد 60 ثانية: رفض ولا يتغير شيء", async () => {
    const ctx = await newProject();
    const requestId = `su3-sd9-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
    });
    const before = await moneyOf(ctx);
    await expect(
      undoSaleSaveCall(ctx, {
        requestId: `su3-u11-${crypto.randomUUID()}`,
        saleId: saleIdOfSaved(saved),
        requestIds: [requestId],
        nowMs: Date.now() + 61_000,
      }),
    ).rejects.toThrowError("E-UNDO-ANSWER-EXPIRED");
    expect(await moneyOf(ctx)).toEqual(before);
  });

  it("رفض «تراجع» عن بيع يعرض نصاً عربياً من الكتالوج (رمزه من نصوص §11)", async () => {
    const ctx = await newProject();
    const requestId = `su3-sd11-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
    });
    let code: unknown;
    try {
      await undoSaleSaveCall(ctx, {
        requestId: `su3-u15-${crypto.randomUUID()}`,
        saleId: saleIdOfSaved(saved),
        requestIds: [requestId],
        nowMs: Date.now() + 61_000,
      });
    } catch (error) {
      code = (error as { code?: unknown }).code;
    }
    /* رمز الرفض مفتاح كتالوج له نص عربي — فالشاشة تعرض نصاً عربياً لا رمزاً. */
    expect(typeof code).toBe("string");
    expect(Object.keys(MANAGE_STRINGS_AR)).toContain(code);
    expect(MANAGE_STRINGS_AR[code as keyof typeof MANAGE_STRINGS_AR]).toMatch(/[\u0600-\u06FF]/);
  });

  it("بيع عُدّل بعد حفظه (تعديل الحقول بلا عملية): رفض ولا يتغير شيء", async () => {
    const ctx = await newProject();
    const requestId = `su3-sd10-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId,
      collectFils: 500_000,
      customerName: "أبو أحمد",
    });
    const saleId = saleIdOfSaved(saved);
    /* تعديل لاحق لأحد حقول البيع (R-17 بلا عملية) — يُؤرَّخ بعد الحفظ. */
    await withSql(sql => sql`UPDATE sale SET updated_at = now() + interval '1 hour' WHERE id = ${saleId}`);
    const before = await moneyOf(ctx);
    await expect(
      undoSaleSaveCall(ctx, {
        requestId: `su3-u12-${crypto.randomUUID()}`,
        saleId,
        requestIds: [requestId],
      }),
    ).rejects.toThrowError("E-UNDO-ANSWER-INVALID");
    expect(await moneyOf(ctx)).toEqual(before);
  });

  it("المسار: بيع حساب آخر 404، وبيع المشروع نفسه يعمل عبر المسار", async () => {
    const sub = `su3-route-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `su3-setup-${crypto.randomUUID()}`,
      projectName: "مشروع الطريق",
      boxes: [{ kind: "cash", opening: { openingFils: 1_000_000 } }],
    });
    expect(setup.status).toBe(200);
    const saveRequestId = `su3-route-sd-${crypto.randomUUID()}`;
    const saved = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-deliver", {
      requestId: saveRequestId,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 500_000 }],
      plannedDeliveryOn: TODAY,
      finalPriceFils: 500_000,
      customerName: "أبو أحمد",
      collection: { amountFils: 500_000, box: "cash" },
    });
    expect(saved.status).toBe(200);
    const saleId = String(((await saved.json()) as { result: { saleId: string } }).result.saleId);
    /* حساب آخر له مشروع خاص به: بيع غير متاح لحسابه = 404 الموحد. */
    const otherSub = `su3-other-${suffix()}`;
    const other = await signInAs(worker, { sub: otherSub, email: `${otherSub}@example.com` });
    const otherSetup = await apiPost(worker, other.cookieHeader, "/api/manage-v2/setup", {
      requestId: `su3-setup2-${crypto.randomUUID()}`,
      projectName: "مشروع آخر",
      boxes: [{ kind: "cash", opening: { openingFils: 1_000_000 } }],
    });
    expect(otherSetup.status).toBe(200);
    const foreign = await apiPost(worker, other.cookieHeader, "/api/manage-v2/sale-save-undo", {
      requestId: `su3-u13-${crypto.randomUUID()}`,
      saleId,
      requestIds: [saveRequestId],
    });
    expect(foreign.status).toBe(404);
    /* وبيع المشروع نفسه يعمل عبر المسار فيُلغى البيع. */
    const own = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-save-undo", {
      requestId: `su3-u14-${crypto.randomUUID()}`,
      saleId,
      requestIds: [saveRequestId],
    });
    expect(own.status).toBe(200);
    expect(((await own.json()) as { outcome: string }).outcome).toBe("applied");
  });
});

describe("ت4 — بطاقة «اسأل» ببيع وتحصيل: «تراجع» يعيد الكل أو لا شيء (أمر 1/1/2027، البند 4)", () => {
  /** سامر عليه دين قديم 20.000؛ ثم بطاقة: بيع نقداً 500.000 وتحصيل 20.000 من سامر. */
  async function cardOfSaleAndCollection(
    ctx: Ctx,
    lineId: string,
  ): Promise<{
    saleRequestId: string;
    collectRequestId: string;
    saleId: string;
    collectOperationId: string;
    lineId: string;
  }> {
    const saleRequestId = `su4-sale-${crypto.randomUUID()}`;
    const saved = await saveDelivered(ctx, {
      requestId: saleRequestId,
      collectFils: 500_000,
      customerName: "خالد",
    });
    const collectRequestId = `su4-collect-${crypto.randomUUID()}`;
    const collected = await withSql(sql =>
      runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: collectRequestId,
          today: TODAY,
          amountFils: 20_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      ),
    );
    return {
      saleRequestId,
      collectRequestId,
      saleId: saleIdOfSaved(saved),
      collectOperationId: resultOf(collected, "applied").operationId,
      lineId,
    };
  }

  /** سامر عليه دين قديم 25.000 قبل البطاقة (يبقى منه 5.000 بعد تحصيلها). */
  async function samersDebt(ctx: Ctx): Promise<string> {
    return addPriorLine(ctx, {
      direction: "to_me",
      counterpartyName: "سامر",
      amountFils: 25_000,
      originOn: "2026-11-01",
    });
  }

  it("بيع وتحصيل في بطاقة واحدة: «تراجع» يعيد الصناديق والديون والمبيعات كما كانت بالضبط، ويسمّي ما أعاده", async () => {
    const ctx = await newProject();
    const lineId = await samersDebt(ctx);
    const before = await moneyOf(ctx);
    /* الديون المفتوحة فقط: البيع الملغى يترك سطراً بمتروك صفر كما في كل إلغاء بيع (ت3). */
    const openLines = async () =>
      (await withSql(sql => linesWithOutstanding(sql, ctx.projectId))).filter(line => line.outstanding > 0);
    const beforeLines = await openLines();
    const card = await cardOfSaleAndCollection(ctx, lineId);
    expect(await moneyOf(ctx)).not.toEqual(before);
    const undo = await undoSaleSaveCall(ctx, {
      requestId: `su4-u1-${crypto.randomUUID()}`,
      saleId: card.saleId,
      requestIds: [card.saleRequestId, card.collectRequestId],
      operationIds: [card.collectOperationId],
    });
    expect(undo.outcome).toBe("applied");
    if (undo.outcome !== "applied") return;
    /* «ويقول أيّها»: العمليات التي انعكست مذكورة كلها — بيعُ البطاقة وتحصيلُها. */
    const kinds = undo.result.undone.map(entry => entry.kind).sort();
    expect(kinds).toContain("OP-COLLECT");
    expect(kinds).toContain("OP-SALE-CREATE");
    expect(undo.result.undone.map(entry => entry.operationId)).toContain(card.collectOperationId);
    expect(await moneyOf(ctx)).toEqual(before);
    expect(await openLines()).toEqual(beforeLines);
    expect(await saleStatusOf(ctx, card.saleId)).toBe("cancelled");
    const invariants = await withSql(sql => ledgerStateOf(sql, ctx.projectId));
    assertLedgerCoreInvariants(invariants);
  });

  it("ضغطتان على «تراجع»: الثانية تعيد الرد المخزون ولا يتغير شيء", async () => {
    const ctx = await newProject();
    const lineId = await samersDebt(ctx);
    const before = await moneyOf(ctx);
    const card = await cardOfSaleAndCollection(ctx, lineId);
    const input = {
      requestId: `su4-u2-${crypto.randomUUID()}`,
      saleId: card.saleId,
      requestIds: [card.saleRequestId, card.collectRequestId],
      operationIds: [card.collectOperationId],
    };
    const first = await undoSaleSaveCall(ctx, input);
    const afterFirst = await moneyOf(ctx);
    const second = await undoSaleSaveCall(ctx, input);
    expect(first.outcome).toBe("applied");
    expect(second.outcome).toBe("replay");
    expect(await moneyOf(ctx)).toEqual(afterFirst);
    expect(await moneyOf(ctx)).toEqual(before);
  });

  it("حركة أحدث لمست تحصيل البطاقة: رفض الكل ولا يتغير شيء (لا بيع بلا تحصيل ولا عكسه)", async () => {
    const ctx = await newProject();
    const lineId = await samersDebt(ctx);
    const card = await cardOfSaleAndCollection(ctx, lineId);
    const before = await moneyOf(ctx);
    /* حركة أحدث على الدين نفسه: تحصيل آخر من سامر بعد الحفظ (1.000). */
    await withSql(sql =>
      runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su4-later-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 1_000,
          box: "cash",
          balanceLineId: card.lineId,
        }),
      ),
    );
    const undo = undoSaleSaveCall(ctx, {
      requestId: `su4-u3-${crypto.randomUUID()}`,
      saleId: card.saleId,
      requestIds: [card.saleRequestId, card.collectRequestId],
      operationIds: [card.collectOperationId],
    });
    /* الرفض: نتيجة تعارض أو رمز مرفوض — وكلاهما بلا تغيير. */
    const outcome = await undo.then(
      value => value.outcome,
      (error: unknown) => String(error),
    );
    expect(String(outcome)).not.toBe("applied");
    expect(await saleStatusOf(ctx, card.saleId)).not.toBe("cancelled");
    const stillActive = (await withSql(sql => operationRows(sql, ctx.projectId))).find(
      row => row.id === card.collectOperationId,
    );
    expect(stillActive?.status).toBe("active");
    expect(await moneyOf(ctx)).not.toEqual(before);
  });

  it("عملية مفردة ليست من الحفظ نفسه: رفض ولا يتغير شيء", async () => {
    const ctx = await newProject();
    /* تحصيل آخر سابق للحفظ: ليس من الحفظ نفسه، فلا ينعكس معه. */
    const otherLine = await addPriorLine(ctx, {
      direction: "to_me",
      counterpartyName: "سلمى",
      amountFils: 30_000,
      originOn: "2026-11-01",
    });
    const other = await withSql(sql =>
      runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `su4-other-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 10_000,
          box: "cash",
          balanceLineId: otherLine,
        }),
      ),
    );
    const card = await cardOfSaleAndCollection(ctx, await samersDebt(ctx));
    const before = await moneyOf(ctx);
    const undo = undoSaleSaveCall(ctx, {
      requestId: `su4-u4-${crypto.randomUUID()}`,
      saleId: card.saleId,
      /* طلبا الحفظ لا يلمان معرّف طلب التحصيل الآخر. */
      requestIds: [card.saleRequestId, card.collectRequestId],
      operationIds: [resultOf(other, "applied").operationId],
    });
    await expect(undo).rejects.toThrow(/E-UNDO-ANSWER-INVALID/u);
    expect(await saleStatusOf(ctx, card.saleId)).not.toBe("cancelled");
    expect(await moneyOf(ctx)).toEqual(before);
  });
});
