/**
 * أمر 1/1/2027 (الوكيل 3، البند 6): «الرقم نفسه في كل مكان» — كل رقم من «اسأل مايكرو»
 * يساوي رقم صفحته بالفلس، على مشروع بسنة من تاريخ مختلط (بيع نقداً وبالدين،
 * مرتجعات، مصاريف من الصندوقين وبالدين ومن المال الشخصي، تحصيل وسداد، إيداع
 * وسحب وتحويل، دفعة مقدمة)، وفي أربع فترات: اليوم، وهذا الشهر، والشهر الماضي،
 * ومدى حرّ. الصفحة = `computeManageFiguresInRange` (المصدر نفسه لـ/api/manage-v2/figures)،
 * و«اسأل» = `answerAskRequests` (المصدر نفسه لـ/api/ask/figures).
 * إن اختلف رقم: الاختبار يفشل ويسمّي المقياس والفترة؛ فيُصلَح «اسأل» إن كان الخطأ فيه،
 * ويُبلَّغ عن الصفحة إن كان الخطأ فيها (دون لمسها). «اليوم» 2027-01-15.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, linesWithOutstanding, scopedClient } from "./manage.v2.helpers.ts";
import { answerAskRequests } from "../application/ask/figures/askFigures.js";
import { computeManageFiguresInRange, type ManageFiguresResponse } from "../application/manage/readModel.js";
import { rangeOf } from "../../../../src/domain/manage/figures/index.js";
import type { AskFigureAnswer, AskMeasure, AskMeasureRequest } from "../../../../src/domain/ask/index.js";
import { ASK_TODAY, beginAskSeed, deliverAskSale, lineOf } from "./ask.figures.seedContext.ts";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** الأشهور من 2/2026 إلى 12/2026 (كاملة) وكانون الثاني حتى اليوم. */
const MONTHS = [
  ["2026-02", 28],
  ["2026-03", 31],
  ["2026-04", 30],
  ["2026-05", 31],
  ["2026-06", 30],
  ["2026-07", 31],
  ["2026-08", 31],
  ["2026-09", 30],
  ["2026-10", 31],
  ["2026-11", 30],
  ["2026-12", 31],
  ["2027-01", 14],
] as const;

const CATEGORIES = ["rent", "utilities", "transport", "wages", "materials_packaging"] as const;

/** سنة مختلطة: كل شهر بيعان (نقداً وبالدين يُحصَّل لاحقاً)، ومصروفان (كاش وحساب)،
 *  وكل ربع سنة إيداع وسحب وتحويل، ومرتجعات، ومصروف بالدين يُسدَّد بعده، ودفعة مقدمة. */
async function seedYear(sql: postgres.Sql): Promise<string> {
  const c = await beginAskSeed(sql, { startOn: "2026-01-20" });
  const { applied, ctx, rid, P } = c;
  let creditLine: string | null = null;
  for (const [index, [month]] of MONTHS.entries()) {
    const day = (d: number) => `${month}-${String(d).padStart(2, "0")}`;
    // بيع نقداً (الكاش في الشهور الفردية، والحساب في الزوجية).
    const cashSale = await deliverAskSale(c, {
      day: day(3),
      customer: "رنا",
      product: P.chocolate,
      quantity: 1 + (index % 3),
      price: 2_500,
      collection: { amountFils: (1 + (index % 3)) * 2_500, box: index % 2 === 0 ? "cash" : "account" },
    });
    // مصروف من الكاش.
    await applied(() =>
      planExpense({
        ...ctx,
        requestId: rid(),
        today: day(8),
        amountFils: 1_000 + index * 100,
        category: CATEGORIES[index % CATEGORIES.length]!,
        payment: { type: "full" },
        source: "cash",
      }),
    );
    // بيع بالدين، يُحصَّل نصفه في الشهر التالي.
    const debtSale = await deliverAskSale(c, {
      day: day(12),
      customer: "سارة",
      product: P.vanilla,
      quantity: 2,
      price: 2_000,
    });
    if (index > 0 && creditLine !== null) {
      await applied(() =>
        planCollect({
          ...ctx,
          requestId: rid(),
          today: day(5),
          balanceLineId: creditLine,
          amountFils: 2_000,
          box: "cash",
        }),
      );
    }
    creditLine = await lineOf(sql, c.projectId, debtSale, "sale_remainder");
    // مصروف من الحساب.
    await applied(() =>
      planExpense({
        ...ctx,
        requestId: rid(),
        today: day(15),
        amountFils: 700 + index * 50,
        category: CATEGORIES[(index + 2) % CATEGORIES.length]!,
        payment: { type: "full" },
        source: "account",
      }),
    );
    if (index % 3 === 0) {
      await applied(() =>
        planOwnerDeposit({
          ...ctx,
          requestId: rid(),
          today: day(17),
          amountFils: 5_000,
          source: { type: "personal" },
          box: "cash",
        }),
      );
      await applied(() =>
        planOwnerWithdrawal({
          ...ctx,
          requestId: rid(),
          today: day(18),
          amountFils: 2_000,
          type: { type: "personal" },
          box: "cash",
        }),
      );
      await applied(() =>
        planTransfer({
          ...ctx,
          requestId: rid(),
          today: day(20),
          fromBox: "cash",
          toBox: "account",
          amountFils: 1_500,
        }),
      );
    }
    if (index % 4 === 1) {
      await applied(() =>
        planReturn({
          ...ctx,
          requestId: rid(),
          today: day(24),
          saleId: cashSale,
          amountFils: 300,
          refund: { mode: "later" },
        }),
      );
    }
    if (index % 5 === 0) {
      await applied(() =>
        planExpense({
          ...ctx,
          requestId: rid(),
          today: day(25),
          amountFils: 800,
          category: "materials_packaging",
          payment: { type: "credit" },
          supplierName: "بكداش",
        }),
      );
      const open = (await linesWithOutstanding(sql, c.projectId)).find(
        line => line.counterpartyName === "بكداش" && line.outstanding > 0,
      );
      if (open) {
        await applied(() =>
          planPay({
            ...ctx,
            requestId: rid(),
            today: day(27),
            balanceLineId: open.id,
            amountFils: Math.min(500, open.outstanding),
            box: "cash",
          }),
        );
      }
    }
  }
  // دفعة مقدمة لطلب غير مسلَّم (كانون الثاني).
  const order = await applied(() =>
    planSaleCreate({
      ...ctx,
      requestId: rid(),
      today: "2027-01-10",
      lines: [{ description: "كيك", productId: P.chocolate, quantityMilli: 1000, unitPriceFils: 2_500 }],
      plannedDeliveryOn: "2027-01-20",
      finalPriceFils: 2_500,
      customerName: "هلا",
    }),
  );
  await applied(() =>
    planPrepayment({
      ...ctx,
      requestId: rid(),
      today: "2027-01-11",
      saleId: String((order.data as { saleId: string }).saleId),
      amountFils: 1_000,
      box: "cash",
    }),
  );
  // عملية اليوم نفسه: بيع نقداً بالكاش.
  await deliverAskSale(c, {
    day: ASK_TODAY,
    customer: "ليان",
    product: P.vanilla,
    quantity: 1,
    price: 2_000,
    collection: { amountFils: 2_000, box: "cash" },
  });
  return c.projectId;
}

/** الفترات الأربع كما يرسلها «اسأل»، وكما تطلبها الصفحة. */
const PERIODS = [
  { name: "اليوم", ask: { kind: "day", from: ASK_TODAY, to: ASK_TODAY } },
  { name: "هذا الشهر", ask: { kind: "month", from: "2027-01-01", to: "2027-01-31" } },
  { name: "الشهر الماضي", ask: { kind: "month", from: "2026-12-01", to: "2026-12-31" } },
  { name: "مدى حرّ (10/3–20/9/2026)", ask: { kind: "range", from: "2026-03-10", to: "2026-09-20" } },
] as const;

/** مقاييس الفترة وما يقابلها في صفحة الأرقام. */
const PERIOD_MEASURES: ReadonlyArray<[AskMeasure, (page: ManageFiguresResponse) => number | null]> = [
  ["sales", page => page.sales.fils],
  ["net_sales", page => page.netSales.fils],
  ["returns", page => page.returnsAndDiscounts.fils],
  ["expenses", page => page.expenses.fils],
  ["net_profit", page => page.netProfit.fils],
  ["personal_withdrawals", page => page.personalWithdrawals.fils],
  ["owner_deposits", page => page.ownerDeposits.fils],
];

/** مقاييس الوضع (بلا فترة) وما يقابلها في الصفحة. */
const POSITION_MEASURES: ReadonlyArray<
  [AskMeasure, Partial<AskMeasureRequest["filter"]>, (page: ManageFiguresResponse) => number | null]
> = [
  ["balance", {}, page => page.totalBalance.fils],
  [
    "balance",
    { box: "cash" },
    page => page.boxes.filter(box => box.kind === "cash").reduce((s, box) => s + (box.balanceFils ?? 0), 0),
  ],
  [
    "balance",
    { box: "account" },
    page =>
      page.boxes.filter(box => box.kind === "account").reduce((s, box) => s + (box.balanceFils ?? 0), 0),
  ],
  ["receivables", {}, page => page.receivables.fils],
  ["payables", {}, page => page.payables.fils],
  ["net_worth", {}, page => page.netWorth.fils],
];

const amount = (answer: AskFigureAnswer) => (answer.value === null ? null : answer.value.amount);

describe("البند 6 — الرقم نفسه في كل مكان: «اسأل» = الصفحة بالفلس على سنة مختلطة", () => {
  let projectId = "";
  let pageToday: ManageFiguresResponse;

  beforeAll(async () => {
    await withSql(async sql => {
      projectId = await seedYear(sql);
      pageToday = await computeManageFiguresInRange(
        sql,
        projectId,
        ASK_TODAY,
        rangeOf(ASK_TODAY, ASK_TODAY)!,
      );
    });
  });

  it("المشروع فيه سنة من التاريخ المختلط (لا يقل عن 80 عملية)", async () => {
    const count = await withSql(async sql => {
      const rows =
        (await sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${projectId} AND status = 'active'`) as Array<{
          n: number;
        }>;
      return rows[0]?.n ?? 0;
    });
    expect(count).toBeGreaterThanOrEqual(80);
  });

  it.each(PERIODS)("الفترة: $name — مقاييس المال تساوي الصفحة", async period => {
    const requests: AskMeasureRequest[] = PERIOD_MEASURES.map(([measure, select]) => ({
      type: "measure",
      measure,
      period: period.ask,
      ...(select === undefined ? {} : {}),
    }));
    const [answers, page] = await withSql(async sql => [
      await answerAskRequests(sql, projectId, ASK_TODAY, requests.slice(0, 6)),
      await computeManageFiguresInRange(sql, projectId, ASK_TODAY, rangeOf(period.ask.from, period.ask.to)!),
    ]);
    const overflow = PERIOD_MEASURES.length > 6 ? PERIOD_MEASURES.length - 6 : 0;
    const rest =
      overflow > 0
        ? await withSql(sql => answerAskRequests(sql, projectId, ASK_TODAY, requests.slice(6)))
        : [];
    const all = [...answers, ...rest];
    PERIOD_MEASURES.forEach(([measure, select], index) => {
      const ask = amount(all[index]!);
      const shown = select(page);
      expect({ measure, period: period.name, ask, page: shown }).toEqual({
        measure,
        period: period.name,
        ask: shown,
        page: shown,
      });
    });
  });

  it("الأرقام المقطوعة ليست صفراً: البيع والمصروف والربح هذا الشهر والشهر الماضي أرقام حقيقية", async () => {
    const [jan, dec] = await withSql(async sql => [
      await computeManageFiguresInRange(sql, projectId, ASK_TODAY, rangeOf("2027-01-01", "2027-01-31")!),
      await computeManageFiguresInRange(sql, projectId, ASK_TODAY, rangeOf("2026-12-01", "2026-12-31")!),
    ]);
    expect(jan.sales.fils).toBeGreaterThan(0);
    expect(dec.sales.fils).toBeGreaterThan(0);
    expect(jan.expenses.fils).toBeGreaterThan(0);
    expect(dec.netProfit.fils).not.toBe(0);
    expect(pageToday.receivables.fils).toBeGreaterThan(0);
    expect(pageToday.payables.fils).toBeGreaterThan(0);
  });

  it("مقاييس الوضع اليوم (الرصيد والمستحق عليّ وعليّ وصافي الثروة) تساوي الصفحة", async () => {
    const requests: AskMeasureRequest[] = POSITION_MEASURES.map(([measure, filter]) => ({
      type: "measure",
      measure,
      ...(Object.keys(filter).length === 0 ? {} : { filter }),
    }));
    const answers: AskFigureAnswer[] = [];
    for (let index = 0; index < requests.length; index += 6) {
      answers.push(
        ...(await withSql(sql =>
          answerAskRequests(sql, projectId, ASK_TODAY, requests.slice(index, index + 6)),
        )),
      );
    }
    POSITION_MEASURES.forEach(([measure, filter, select], index) => {
      const ask = amount(answers[index]!);
      const shown = select(pageToday);
      expect({ measure, filter, ask, page: shown }).toEqual({ measure, filter, ask: shown, page: shown });
    });
  });
});
