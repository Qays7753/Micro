/**
 * #3 + #40 + #2 (المرحلة 2-ب — أمر المالك 26/12/2026، معاً كما أمر):
 *
 * #3 — المرتجع يُرفض بعد تصحيح السعر أو إعادة التسليم: استعلاما
 * netRevenueFils (saleReturn) وtotalActiveReturnsFils (priceCorrection)
 * كانا يجمعان قيد العكس Q20 نفسه مع استبعاد أصله المعكوس — فتُحسب
 * المبالغ مرتين بالسالب. القيد الفعّال = غير معكوس وليس هو نفسه قيد
 * عكس (entry_type <> 'Q20').
 *
 * #40 — تصحيح السعر لفوق على طلب غطته دفعة مقدمة كان ينهار (باني Q5
 * يطلب remainderLineId ولا سطر)؛ والحل المعتمد (M-27): أثر Q5 القديم
 * الفعلي على سطر الباقي (Σ AR فيه بما أضافه تصحيح سابق)، وإنشاء سطر
 * sale_remainder بتاريخ التسليم عند اللزوم، والناتج = المتبقي الحالي −
 * أثر Q5 القديم + max(السعر الجديد − الدفعة، 0) بزوج §5 المتوازن عند
 * السالب، واستدعاء assertCorrectionKeepsBalances بعد الكتابة (رد مدفوع
 * يلغيه التصحيح ← E-CORRECTION-BREAKS-BALANCES مع العملية المانعة).
 *
 * #2 — بعد التراجع وإعادة التسليم كان الطلب يظهر «مدفوعاً»: كل تسليم
 * يفتح سطر sale_remainder خاصاً به والكود يأخذ الأول (القديم الميت) —
 * المتبقي = مجموع كل السطور (readModel والشاشة)، وسطر المرتجع من قيد
 * AR داخل Q5 الفعّال، وتراجع التسليم يربط Q6/Q17 على كل السطور.
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL — العامل
 * الحقيقي وPostgreSQL حقيقية، والفلوس فلس صحيح، وINV-1/INV-2 ختام كل
 * مسار.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  accountTotal,
  boxBalance,
  fileSqlUrl,
  ledgerState,
  linesWithOutstanding,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planUndoDelivery } from "../../../../src/domain/manage/operations/undoDelivery.js";
import { planPriceCorrection } from "../../../../src/domain/manage/operations/priceCorrection.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { OperationRejected } from "../../../../src/domain/manage/operations/support.js";
import { computeManageFigures } from "../application/manage/readModel.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

const AMMAN_TODAY = "2026-12-27";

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

async function newProject(): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `p2b-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: AMMAN_TODAY,
      boxes: [{ kind: "cash", opening: { openingFils: 500_000 } }],
    }),
  );
  return { projectId, owner };
}

function ctx(ctx0: Ctx) {
  return {
    projectId: ctx0.projectId,
    createdByAccountId: ctx0.owner,
    requestId: `p2b-${crypto.randomUUID()}`,
    today: AMMAN_TODAY,
  };
}

/** بيع بسعر نهائي صريح (كما يرسله النموذج). */
async function sale(ctx0: Ctx, sql: postgres.Sql, priceFils: number): Promise<string> {
  const outcome = await runPlan(sql, () =>
    planSaleCreate({
      ...ctx(ctx0),
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: priceFils }],
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: priceFils,
      customerName: "سامي",
    }),
  );
  return String((resultOf(outcome, "applied").data as { saleId: string }).saleId);
}

async function deliver(ctx0: Ctx, sql: postgres.Sql, saleId: string, collectionFils?: number) {
  return runPlan(sql, () =>
    planDeliver({
      ...ctx(ctx0),
      saleId,
      ...(collectionFils === undefined ? {} : { collection: { amountFils: collectionFils, box: "cash" } }),
    }),
  );
}

async function correctPrice(ctx0: Ctx, sql: postgres.Sql, saleId: string, newPriceFils: number) {
  return runPlan(sql, () => planPriceCorrection({ ...ctx(ctx0), saleId, newPriceFils }));
}

async function attemptReturn(ctx0: Ctx, sql: postgres.Sql, saleId: string, amountFils: number) {
  try {
    const outcome = await runPlan(sql, () =>
      planReturn({ ...ctx(ctx0), saleId, amountFils, refund: { mode: "later" } }),
    );
    return { applied: true, operationId: resultOf(outcome, "applied").operationId };
  } catch (error) {
    if (error instanceof OperationRejected && error.code === "E-RETURN-AMOUNT") {
      return { applied: false, operationId: null };
    }
    throw error;
  }
}

/** متبقي كل سطور sale_remainder للطلب (كما يجمعها موديول القراءة #2). */
async function remainderTotal(sql: postgres.Sql, ctx0: Ctx, saleId: string): Promise<number> {
  const lines = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
    l => l.saleId === saleId && l.direction === "to_me" && l.kind === "sale_remainder",
  );
  return lines.reduce((sum, l) => sum + l.outstanding, 0);
}

/* ── #3: المرتجع بعد تصحيح السعر / إعادة التسليم / تعديل مرتجع ────────── */

describe("#3 — القيد الفعّال غير معكوس وليس هو نفسه قيد عكس", () => {
  it("(أ) بيع 10 ← تصحيح 12 ← مرتجع 12 يُقبل و12.001 يُرفض", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 10_000);
      await deliver(ctx0, sql, saleId);
      await correctPrice(ctx0, sql, saleId, 12_000);
      /* قبل الإصلاح: المجموع كان −10+12 = 2 فيُرفض حتى المرتجع الصحيح. */
      expect((await attemptReturn(ctx0, sql, saleId, 12_000)).applied).toBe(true);
      expect((await attemptReturn(ctx0, sql, saleId, 12_001)).applied).toBe(false);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("(ب) تسليم ← تراجع ← تسليم ← مرتجع بالحد الصحيح (لا صفراً بعد العكس)", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 10_000);
      await deliver(ctx0, sql, saleId);
      await runPlan(sql, () => planUndoDelivery({ ...ctx(ctx0), saleId }));
      await deliver(ctx0, sql, saleId);
      /* قبل الإصلاح: −10 (عكس الأول) + 10 (الثاني) = 0 فيُرفض كل مرتجع. */
      expect((await attemptReturn(ctx0, sql, saleId, 10_000)).applied).toBe(true);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("(ج) مرتجع ← تعديله ← مرتجع ثانٍ بالحد الصحيح", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 12_000);
      await deliver(ctx0, sql, saleId);
      const first = await attemptReturn(ctx0, sql, saleId, 3_000);
      expect(first.applied).toBe(true);
      /* تعديل المرتجع 3 ← 4 (OP-CORRECT). */
      await runPlan(sql, () =>
        planCorrect({
          ...ctx(ctx0),
          operationId: first.operationId!,
          inputs: { saleId, amountFils: 4_000, refund: { mode: "later" } },
        }),
      );
      /* مجموع المرتجعات الفعّالة = 4 (لا 4−3=1 كما كان يحسب العكس مرتين)
       * — الحد للمرتجع الثاني = 12 − 4 = 8. */
      expect((await attemptReturn(ctx0, sql, saleId, 8_000)).applied).toBe(true);
      expect((await attemptReturn(ctx0, sql, saleId, 8_001)).applied).toBe(false);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("(د) تصحيح سعر بعد تعديل مرتجع: السعر الجديد ≥ مجموع المرتجعات الفعّالة", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 12_000);
      await deliver(ctx0, sql, saleId);
      const first = await attemptReturn(ctx0, sql, saleId, 3_000);
      expect(first.applied).toBe(true);
      await runPlan(sql, () =>
        planCorrect({
          ...ctx(ctx0),
          operationId: first.operationId!,
          inputs: { saleId, amountFils: 4_000, refund: { mode: "later" } },
        }),
      );
      /* المرتجعات الفعّالة 4: تصحيح إلى 4 يمر، وإلى 3 يُرفض (كان يحسب
       * 4−3=1 فيمر الاثنان). */
      await correctPrice(ctx0, sql, saleId, 4_000);
      await expect(correctPrice(ctx0, sql, saleId, 3_000)).rejects.toMatchObject({
        code: "E-RETURN-AMOUNT",
      });
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("(M-26) بيع 100 ← تسليم ← مرتجع 40 ← تصحيح إلى 70 ← مرتجع 31 يُرفض و30 يُقبل", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 100_000);
      await deliver(ctx0, sql, saleId);
      /* مرتجع سابق 40: صافي الإيراد بعد التصحيح = 70 − 40 = 30 — الحدّ
       * الذي تثبته ملاحظة M-26 (31 يُرفض و30 يُقبل). */
      expect((await attemptReturn(ctx0, sql, saleId, 40_000)).applied).toBe(true);
      await correctPrice(ctx0, sql, saleId, 70_000);
      expect((await attemptReturn(ctx0, sql, saleId, 31_000)).applied).toBe(false);
      expect((await attemptReturn(ctx0, sql, saleId, 30_000)).applied).toBe(true);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });
});

/* ── #40: تصحيح السعر لفوق على طلب غطته دفعة مقدمة ───────────────────── */

describe("#40 — تصحيح السعر بحساب أثر Q5 الفعلي (M-27)", () => {
  it("دفعة 10، تسليم 10، تصحيح 12 ← باقي 2 (كان 500: باني Q5 بلا سطر باقٍ)", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 10_000);
      await runPlan(sql, () => planPrepayment({ ...ctx(ctx0), saleId, amountFils: 10_000, box: "cash" }));
      await deliver(ctx0, sql, saleId);
      await correctPrice(ctx0, sql, saleId, 12_000);
      /* سطر sale_remainder جديد بتاريخ التسليم بمتبقي 2 — لا رد ولا سالب. */
      expect(await remainderTotal(sql, ctx0, saleId)).toBe(2_000);
      const refundLines = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.direction === "by_me",
      );
      expect(refundLines.every(l => l.outstanding === 0)).toBe(true);
      const figures = await computeManageFigures(sql, ctx0.projectId, AMMAN_TODAY, "month");
      const row = figures.salesList.find(s => s.id === saleId);
      expect(row!.status).toBe("delivered_unpaid");
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("دفعة 10، تسليم 8، تصحيح 12 ← باقي 2 ورد التسليم (2) يُلغى — لا رد ولا سطر يتيم", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 8_000);
      await runPlan(sql, () => planPrepayment({ ...ctx(ctx0), saleId, amountFils: 10_000, box: "cash" }));
      await deliver(ctx0, sql, saleId);
      /* التسليم فتح سطر رد 2 (الدفعة أكبر من السعر). */
      await correctPrice(ctx0, sql, saleId, 12_000);
      expect(await remainderTotal(sql, ctx0, saleId)).toBe(2_000);
      const refundLines = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.direction === "by_me",
      );
      /* رد التسليم انعكس بالكامل (متبقيه 0) ولم يُفتح رد جديد — لا يبقى
       * مستحق رد وباقٍ على الطلب نفسه معاً. */
      expect(refundLines).toHaveLength(1);
      expect(refundLines[0]!.outstanding).toBe(0);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("بيع 100 حُصّل 60 بعد التسليم، سعر 10 ثم 20: لا دين سالب — رد 50 ثم 40 (العكس صادق)", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 100_000);
      await deliver(ctx0, sql, saleId);
      /* تحصيل 60 على الباقي بعد التسليم. */
      const lines = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.direction === "to_me" && l.outstanding > 0,
      );
      expect(lines).toHaveLength(1);
      await runPlan(sql, () =>
        planCollect({ ...ctx(ctx0), amountFils: 60_000, box: "cash", balanceLineId: lines[0]!.id }),
      );
      /* تصحيح 100 ← 10: الباقي كان 40 ← الناتج 40 − 100 + 10 = −50 ←
       * زوج §5: الباقي صفر ورد 50 (الزبون دفع 60 لبيع بـ10). كان القديم
       * يترك الدين −40 (سالب). */
      await correctPrice(ctx0, sql, saleId, 10_000);
      expect(await remainderTotal(sql, ctx0, saleId)).toBe(0);
      let refundLines = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.direction === "by_me" && l.outstanding > 0,
      );
      expect(refundLines).toHaveLength(1);
      expect(refundLines[0]!.outstanding).toBe(50_000);
      /* تصحيح 10 ← 20: أثر Q5 الفعلي (10 + 50 = 60) يُعكس — الناتج
       * 0 − 60 + 20 = −40 ← رد 40 (لا دين سالب ولا رد مضاعف). */
      await correctPrice(ctx0, sql, saleId, 20_000);
      expect(await remainderTotal(sql, ctx0, saleId)).toBe(0);
      refundLines = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.direction === "by_me" && l.outstanding > 0,
      );
      expect(refundLines).toHaveLength(1);
      expect(refundLines[0]!.outstanding).toBe(40_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("دفعة 20 وسعر 100 ثم سعر 10: رد واحد 10 لا ردَّين (الدين الوهمي والرد المضاعف)", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 100_000);
      await runPlan(sql, () => planPrepayment({ ...ctx(ctx0), saleId, amountFils: 20_000, box: "cash" }));
      await deliver(ctx0, sql, saleId);
      await correctPrice(ctx0, sql, saleId, 10_000);
      expect(await remainderTotal(sql, ctx0, saleId)).toBe(0);
      const refundLines = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.direction === "by_me",
      );
      /* رد واحد فقط مفتوح بمبلغ 10 (الزبون دفع 20 والسعر صار 10) — القديم
       * كان يفتح ردَّي 10+10. */
      const open = refundLines.filter(l => l.outstanding > 0);
      expect(open).toHaveLength(1);
      expect(open[0]!.outstanding).toBe(10_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("رد دُفع للزبون ثم تصحيح يلغيه ← E-CORRECTION-BREAKS-BALANCES (لا 500 ولا سالب)", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 8_000);
      await runPlan(sql, () => planPrepayment({ ...ctx(ctx0), saleId, amountFils: 20_000, box: "cash" }));
      await deliver(ctx0, sql, saleId);
      /* رد التسليم 12 دُفع للزبون كاملاً. */
      const refundLine = (await linesWithOutstanding(sql, ctx0.projectId)).find(
        l => l.saleId === saleId && l.direction === "by_me" && l.outstanding > 0,
      )!;
      expect(refundLine.outstanding).toBe(12_000);
      await runPlan(sql, () =>
        planPay({ ...ctx(ctx0), amountFils: 12_000, box: "cash", balanceLineId: refundLine.id }),
      );
      /* تصحيح إلى 12 يلغي الرد المدفوع ← رفض موثق بالعملية المانعة. */
      await expect(correctPrice(ctx0, sql, saleId, 12_000)).rejects.toMatchObject({
        code: "E-CORRECTION-BREAKS-BALANCES",
      });
      /* لا شيء ثابت بعد الرفض: لا سطر باقٍ ولا رد مفتوح. */
      expect(await remainderTotal(sql, ctx0, saleId)).toBe(0);
      const open = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.outstanding > 0,
      );
      expect(open).toHaveLength(0);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });
});

/* ── #2: بعد التراجع وإعادة التسليم الطلب يظهر «مدفوعاً» ──────────────── */

describe("#2 — التراجع وإعادة التسليم والمتبقي المجموع", () => {
  it("تسليم ← تراجع ← تسليم = «بانتظار الدفع» بكامل المتبقي (لا «مكتمل» بسطر ميت)", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 100_000);
      await deliver(ctx0, sql, saleId);
      await runPlan(sql, () => planUndoDelivery({ ...ctx(ctx0), saleId }));
      await deliver(ctx0, sql, saleId);
      /* سطران sale_remainder للطلب (سطر لكل تسليم) — المجموع 100. */
      const lines = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.kind === "sale_remainder",
      );
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(await remainderTotal(sql, ctx0, saleId)).toBe(100_000);
      const figures = await computeManageFigures(sql, ctx0.projectId, AMMAN_TODAY, "month");
      const row = figures.salesList.find(s => s.id === saleId)!;
      expect(row.status).toBe("delivered_unpaid");
      expect(row.paid.paidFils).toBe(0);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });

  it("تحصيل 30 بعد التسليم ← تراجع ثانٍ ← الدفعة تعود مقدمة ولا مستحق سالب أو يتيم", async () => {
    const ctx0 = await newProject();
    await withSql(async sql => {
      const saleId = await sale(ctx0, sql, 100_000);
      await deliver(ctx0, sql, saleId);
      /* تحصيل 30 على الباقي. */
      const line = (await linesWithOutstanding(sql, ctx0.projectId)).find(
        l => l.saleId === saleId && l.direction === "to_me" && l.outstanding > 0,
      )!;
      await runPlan(sql, () =>
        planCollect({ ...ctx(ctx0), amountFils: 30_000, box: "cash", balanceLineId: line.id }),
      );
      /* تراجع ثانٍ: التحصيل يُعكس ويعود مقدمة (Q4) — لا يبقى سطر مفتوح. */
      await runPlan(sql, () => planUndoDelivery({ ...ctx(ctx0), saleId }));
      expect(await accountTotal(sql, ctx0.projectId, "PRE")).toBe(30_000);
      const open = (await linesWithOutstanding(sql, ctx0.projectId)).filter(
        l => l.saleId === saleId && l.outstanding !== 0,
      );
      expect(open).toHaveLength(0);
      const figures = await computeManageFigures(sql, ctx0.projectId, AMMAN_TODAY, "month");
      const row = figures.salesList.find(s => s.id === saleId)!;
      expect(row.status).toBe("scheduled");
      expect(row.prepaymentFils).toBe(30_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx0.projectId));
    });
  });
});
