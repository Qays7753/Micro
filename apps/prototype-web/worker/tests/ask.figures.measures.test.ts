/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): دالة الأرقام الواحدة
 * `answerAskRequests` — كل مقياس على مشروع الاختبار الثابت (ask.figures.seed.ts)
 * بأرقام محسوبة يدوياً من جدول القيود في رأس البذر، ولكل مقياس له شاشة مساواة
 * مع computeManageFigures بالفلس، ومجموع operations يساوي الرقم في كل مقياس
 * مالي. «اليوم» 2027-01-15.
 *
 * حساب الشهر (1–15/1) بالفلس من الجدول:
 *  sales = س4 3.000 + س9 2.000 + س5 8.000 + س6 2.500 = 15.500
 *  returns = مرتجع س9 500 + شطب س3 500 = 1.000 (تعريف الشاشة: المرتجع والشطب
 *           معاً في «المرتجعات والخصومات») · net_sales = 15.500 − 1.000 = 14.500
 *  discounts = 0 (تصحيح س8 في كانون الأول)
 *  expenses = رواتب 1.200 + كهرباء 2.000 + تغليف 1.500 = 4.700 → net_profit = 9.800
 *  cash_in = إيداع 3.000 + س4 3.000 + س9 2.000 + س5 5.000 + دفعة مقدمة 1.000
 *            + تحصيل س3 1.000 + تحصيل س8 3.500 + س6 2.500 = 21.000
 *  cash_out = رواتب 500 + كهرباء 2.000 + سداد 1.500 + سحب 2.000 = 6.000
 *  collected = عمليات OP-COLLECT (س4، س9، س5، س3، س8، س6) + الدفعة المقدمة
 *              = 3.000+2.000+5.000+1.000+3.500+2.500+1.000 = 18.000
 *  debts_paid = 1.500 · prepayments_received = 1.000 · withdrawals = 2.000
 *  owner_deposits = 3.000 (إيداع 1/1؛ أدوات 22/12 في كانون الأول)
 *  paid_personally = 0 · written_off = 500 (شطب 10/1) · unexplained = 0
 *  customer_payments = رنا 2.000+5.000+1.000 = 8.000، سارة 3.500+2.500 = 6.000،
 *                     ليان 3.000، هلا 1.000 → 18.000 (لا ردّ نقدي)
 *  supplier_payments = كهرباء 2.000 + عامل 500 (المدفوع فقط) + مخبز 1.500 = 4.000
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { answerAskRequests } from "../application/ask/figures/askFigures.js";
import {
  computeManageFigures,
  computeManageFiguresInRange,
  type ManageFiguresResponse,
} from "../application/manage/readModel.js";
import { listProducts } from "../application/manage/products.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { rangeOf } from "../../../../src/domain/manage/figures/index.js";
import type { AskFigureAnswer, AskMeasure, AskMeasureRequest } from "../../../../src/domain/ask/index.js";
import { ASK_TODAY, seedAskProject, type AskSeed } from "./ask.figures.seed.js";

let worker: WorkerInstance;
let dbUrl = "";
const JAN = { kind: "range", from: "2027-01-01", to: "2027-01-15" } as const;
const DEC = { kind: "range", from: "2026-12-01", to: "2026-12-31" } as const;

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

/** النداء يقبل من 1 إلى 6 طلبات (العقد) — أكثر من ذلك يُقسَّم على نداءات. */
async function ask(
  sql: postgres.Sql,
  projectId: string,
  requests: Array<Partial<AskMeasureRequest> & { measure: AskMeasure }>,
): Promise<AskFigureAnswer[]> {
  const answers: AskFigureAnswer[] = [];
  for (let i = 0; i < requests.length; i += 6) {
    answers.push(
      ...(await answerAskRequests(
        sql,
        projectId,
        ASK_TODAY,
        requests.slice(i, i + 6).map(r => ({ type: "measure" as const, ...r })),
      )),
    );
  }
  return answers;
}

const amount = (a: AskFigureAnswer) => (a.value === null ? null : a.value.amount);
const opsSum = (a: AskFigureAnswer) => a.operations.reduce((s, o) => s + o.signedFils, 0);

/** مشروع بدأ قبل 6 أيام (10/1) بلا أي عملية بعد الافتتاح. */
async function seedFresh(sql: postgres.Sql): Promise<string> {
  const projectId = crypto.randomUUID();
  await setupProject(sql, {
    projectId,
    owner: `ask-fresh-${projectId.slice(0, 8)}`,
    today: "2027-01-10",
    boxes: [
      { kind: "cash", opening: { openingFils: 10_000 } },
      { kind: "account", opening: { openingFils: 0 } },
    ],
  });
  return projectId;
}

let seed: AskSeed;
let figuresJan: ManageFiguresResponse;
/** معرّفات المنتجات للبذر الرئيسي (P.chocolate…). */
const P = { chocolate: "", vanilla: "", nocost: "" } as Record<"chocolate" | "vanilla" | "nocost", string>;

describe("أ2 — مشروع ثابت: المقاييس المالية هذا الشهر بأرقام محسوبة يدوياً", () => {
  beforeAll(async () => {
    await withSql(async sql => {
      seed = await seedAskProject(sql);
      Object.assign(P, seed.products);
      figuresJan = await computeManageFiguresInRange(
        sql,
        seed.projectId,
        ASK_TODAY,
        rangeOf(JAN.from, JAN.to)!,
      );
    });
  });

  it("18 مقياساً مالياً: القيمة محسوبة يدوياً، ومجموع العمليات يساويها بالإشارة", async () => {
    await withSql(async sql => {
      const measures: AskMeasure[] = [
        "sales",
        "net_sales",
        "returns",
        "discounts",
        "expenses",
        "net_profit",
        "cash_in",
        "cash_out",
        "collected",
        "debts_paid",
        "customer_payments",
        "supplier_payments",
        "prepayments_received",
        "personal_withdrawals",
        "owner_deposits",
        "paid_personally",
        "written_off",
        "unexplained_difference",
      ];
      const expected: Record<string, number> = {
        sales: 15_500,
        net_sales: 14_500,
        returns: 1_000,
        discounts: 0,
        expenses: 4_700,
        net_profit: 9_800,
        cash_in: 21_000,
        cash_out: 6_000,
        collected: 18_000,
        debts_paid: 1_500,
        customer_payments: 18_000,
        supplier_payments: 4_000,
        prepayments_received: 1_000,
        personal_withdrawals: 2_000,
        owner_deposits: 3_000,
        paid_personally: 0,
        written_off: 500,
        unexplained_difference: 0,
      };
      const answers = await ask(
        sql,
        seed.projectId,
        measures.map(measure => ({ measure, period: JAN })),
      );
      for (const [index, measure] of measures.entries()) {
        const a = answers[index]!;
        expect(a.status, measure).toBe("ok");
        expect(amount(a), measure).toBe(expected[measure]);
        expect(opsSum(a), `${measure}: مجموع العمليات`).toBe(expected[measure]);
        expect(a.period, measure).toEqual(JAN);
        expect(a.value?.unit, measure).toBe("fils");
      }
      /* صافي الربح: البيع موجب والمصروف سالب في السرد. */
      const profit = answers[5]!;
      /* تنازلياً: البيع موجب والمرتجع والشطب والمصاريف سالبة. */
      expect(profit.operations.map(o => o.signedFils).sort((x, y) => y - x)).toEqual([
        8_000, 3_000, 2_500, 2_000, -500, -500, -1_200, -1_500, -2_000,
      ]);
      expect(profit.operations.find(o => o.kind === "OP-WRITE-OFF")?.signedFils).toBe(-500);
      expect(profit.operations.find(o => o.signedFils === -1_200)?.kind).toBe("OP-EXPENSE");
      expect(
        profit.operations.every(
          o => o.operationId.length > 0 && o.effectiveOn >= JAN.from && o.effectiveOn <= JAN.to,
        ),
      ).toBe(true);
      expect(profit.operationsTotal).toBe(9);
      /* المقبوض والمدفوع بلا التحويل (4.000 بين الصندوقين 4/1) وبلا دمج. */
      const cashIn = answers[6]!;
      expect(cashIn.operations.some(o => o.kind === "OP-TRANSFER")).toBe(false);
      expect(cashIn.operations.map(o => o.signedFils).sort((x, y) => y - x)).toEqual([
        5_000, 3_500, 3_000, 3_000, 2_500, 2_000, 1_000, 1_000,
      ]);
      expect(answers[7]!.operations.map(o => o.signedFils).sort((x, y) => y - x)).toEqual([
        2_000, 2_000, 1_500, 500,
      ]);
    });
  });

  it("كانون الأول: الأرقام اليدوية، والإلغاء (بنزين 10.000) والتصحيح (إيجار) لا يدخلان", async () => {
    await withSql(async sql => {
      const measures: AskMeasure[] = [
        "sales",
        "net_sales",
        "returns",
        "discounts",
        "expenses",
        "net_profit",
        "cash_in",
        "cash_out",
        "collected",
        "customer_payments",
        "owner_deposits",
        "paid_personally",
      ];
      const expected: Record<string, number> = {
        sales: 17_000,
        net_sales: 17_000,
        returns: 0,
        discounts: 500,
        expenses: 5_800,
        net_profit: 11_200,
        cash_in: 11_000,
        cash_out: 5_000,
        collected: 11_000,
        customer_payments: 11_000,
        owner_deposits: 800,
        paid_personally: 800,
      };
      const answers = await ask(
        sql,
        seed.projectId,
        measures.map(measure => ({ measure, period: DEC })),
      );
      for (const [index, measure] of measures.entries()) {
        const a = answers[index]!;
        expect(amount(a), measure).toBe(expected[measure]);
        expect(opsSum(a), `${measure}: مجموع العمليات`).toBe(expected[measure]);
      }
      /* «أدوات 800 من المال الخاص» لا تدخل المقبوض ولا المدفوع: تدخل الصندوق
       * وتخرج منه في العملية نفسها (Q8 ثم Q10) فصافيها صفر، وتبقى في
       * owner_deposits وpaid_personally. المقبوض 5.000 + 6.000 = 11.000،
       * والمدفوع 2.000 + 3.000 = 5.000.
       * الخصم = تصحيح س8 من 4.000 إلى 3.500؛ الإيجار 2.000 بعد التصحيح لا 2.500. */
      expect(answers[3]!.itemsCount).toBe(1);
      const gas = await ask(sql, seed.projectId, [
        { measure: "expenses", period: DEC, filter: { category: "gas" } },
      ]);
      expect(amount(gas[0]!)).toBe(3_000);
      const rent = await ask(sql, seed.projectId, [
        { measure: "expenses", period: DEC, filter: { category: "rent" } },
      ]);
      expect(amount(rent[0]!)).toBe(2_000);
    });
  });

  it("لكل مقياس له شاشة: يساوي computeManageFigures بالفلس", async () => {
    await withSql(async sql => {
      const f = figuresJan;
      const answers = await ask(sql, seed.projectId, [
        { measure: "sales", period: JAN },
        { measure: "net_sales", period: JAN },
        { measure: "returns", period: JAN },
        { measure: "expenses", period: JAN },
        { measure: "net_profit", period: JAN },
        { measure: "personal_withdrawals", period: JAN },
        { measure: "owner_deposits", period: JAN },
        { measure: "unexplained_difference", period: JAN },
        { measure: "collected", period: JAN },
        { measure: "debts_paid", period: JAN },
        { measure: "average_order_value", period: JAN },
        { measure: "on_time_delivery", period: JAN },
        { measure: "units_sold", period: JAN },
        { measure: "product_sales", period: JAN, groupBy: "product" },
        { measure: "product_profit", period: JAN, groupBy: "product" },
        { measure: "balance" },
        { measure: "receivables" },
        { measure: "payables" },
        { measure: "refunds_due" },
        { measure: "open_prepayments" },
        { measure: "net_worth" },
      ]);
      const v = (i: number) => amount(answers[i]!);
      expect(v(0)).toBe(f.sales.fils);
      expect(v(1)).toBe(f.netSales.fils);
      expect(v(2)).toBe(f.returnsAndDiscounts.fils);
      expect(v(3)).toBe(f.expenses.fils);
      expect(v(4)).toBe(f.netProfit.fils);
      expect(v(5)).toBe(f.personalWithdrawals.fils);
      expect(v(6)).toBe(f.ownerDeposits.fils);
      expect(v(7)).toBe(f.unexplained.fils);
      expect(v(8)).toBe(f.orderRatios.collection.numeratorFils);
      expect(v(9)).toBe(f.orderRatios.payment.numeratorFils);
      expect(v(10)).toBe(f.dailyFigures.orderAverage.averageFils);
      expect(v(11)).toBe(f.orderRatios.onTime.ratioPercentCenti);
      /* وضع اليوم من الشاشة نفسها (القراءة بلا فترة = شهر اليوم). */
      const position = await computeManageFigures(sql, seed.projectId, ASK_TODAY, "month");
      expect(v(15)).toBe(position.totalBalance.fils);
      expect(v(16)).toBe(position.receivables.fils);
      expect(v(17)).toBe(position.payables.fils);
      /* الردود لزبون: سطر customer_refund في «لمين عليك». */
      expect(v(18)).toBe(position.whatYouOweBreakdown.find(b => b.kind === "customer_refund")?.fils);
      expect(v(19)).toBe(position.payablesPrepayments.fils);
      expect(v(20)).toBe(position.netWorth.fils);
      /* أعلى مبيعاً/ربحاً: حصة المنتج نفسها. */
      for (const row of position.topSellers) {
        const got = answers[13]!.rows.find(r => r.key === row.productId);
        expect(got?.value.amount, row.name).toBe(row.valueFils);
      }
      for (const row of position.topProfit) {
        const got = answers[14]!.rows.find(r => r.key === row.productId);
        expect(got?.value.amount, row.name).toBe(row.profitFils);
      }
    });
  });
});

describe("أ2 — وضع اليوم والمواعيد والطلبات والمنتجات", () => {
  it("وضع اليوم بالأرقام اليدوية: الرصيد 161.000 (كاش 107.500، حساب 53.500)، المستحقات 7.000، ما عليك 6.200، الردود 500، المقدمة 1.000، صافي القيمة 161.800", async () => {
    await withSql(async sql => {
      const [balance, byBox, receivables, payables, refunds, prepay, worth] = await ask(sql, seed.projectId, [
        { measure: "balance" },
        { measure: "balance", groupBy: "box" },
        { measure: "receivables" },
        { measure: "payables", groupBy: "person" },
        { measure: "refunds_due" },
        { measure: "open_prepayments", groupBy: "order" },
        { measure: "net_worth" },
      ]);
      /* كاس: 100.000 + كانون الأول صفر + كانون الثاني 7.500 = 107.500؛ حساب: 40.000 + 6.000 + 4.000 + 3.500 = 53.500. */
      expect(amount(balance)).toBe(161_000);
      expect(balance?.period).toBeNull();
      expect(balance?.operations).toEqual([]);
      expect(byBox?.rows.map(r => [r.box, r.value.amount]).sort()).toEqual([
        ["account", 53_500],
        ["cash", 107_500],
      ]);
      /* خالد 3.000 + س3 1.000 (2.500 − 500 − 1.000) + س5 3.000 = 7.000. */
      expect(amount(receivables)).toBe(7_000);
      expect(receivables?.itemsCount).toBe(3);
      /* ف30 (مرجع الرحلات 2/1/2027): ملاحظة «منتجات بلا تكلفة» لا تظهر مع سؤال الديون؛
         تكلفة المنتجات لا تدخل في المستحقات، وتدخل في صافي القيمة (أسفل). */
      expect(receivables?.gaps.map(g => g.kind)).not.toContain("products_without_cost");
      expect(payables?.gaps.map(g => g.kind)).not.toContain("products_without_cost");
      /* مخبز 2.500 (4.000 − 1.500) + عامل 700 + بكداش 1.500 + ردّ 500 + مقدمة 1.000 = 6.200. */
      expect(amount(payables)).toBe(6_200);
      expect(payables?.rows.find(r => r.key === "prepayments")?.value.amount).toBe(1_000);
      expect(amount(refunds)).toBe(500);
      expect(amount(prepay)).toBe(1_000);
      expect(prepay?.rows[0]?.open?.kind).toBe("order");
      expect(amount(worth)).toBe(161_800);
      expect(worth?.gaps.map(g => g.kind)).toEqual(["products_without_cost"]);
    });
  });

  it("المواعيد: الثابتة 1.000، المستحق 1–15/1 = 1.000 وفي الشهر 18.500، المتأخرة 1.000", async () => {
    await withSql(async sql => {
      const [fixed, dueMid, dueMonth, overdue, bySchedule] = await ask(sql, seed.projectId, [
        { measure: "fixed_monthly_payments" },
        { measure: "due_payments", period: JAN },
        { measure: "due_payments", period: { kind: "month", from: "2027-01-01", to: "2027-01-31" } },
        { measure: "overdue_payments" },
        { measure: "fixed_monthly_payments", groupBy: "schedule" },
      ]);
      expect(amount(fixed)).toBe(1_000);
      /* 1–15: اشتراك 10/1 فقط؛ الشهر: + مخبز 20/1 2.500 + رخصة 25/1 15.000 = 18.500. */
      expect(amount(dueMid)).toBe(1_000);
      expect(amount(dueMonth)).toBe(18_500);
      expect(dueMonth?.itemsCount).toBe(3);
      expect(amount(overdue)).toBe(1_000);
      expect(bySchedule?.rows[0]?.label).toBe("اشتراك إنترنت");
      expect(bySchedule?.rows[0]?.open?.kind).toBe("schedule");
    });
  });

  it("الطلبات: 4 مسلَّمة (15.500)، معدل 3.900، التسليم في الموعد 100%، 1 مفتوح، 2 بانتظار الدفع، 1 ملغى في كانون الأول", async () => {
    await withSql(async sql => {
      const [count, value, avg, onTime, open, unpaid, cancelledDec, late, low, cancelledJan] = await ask(
        sql,
        seed.projectId,
        [
          { measure: "orders_count", period: JAN, filter: { orderStatus: "delivered" } },
          { measure: "orders_value", period: JAN, filter: { orderStatus: "delivered" } },
          { measure: "average_order_value", period: JAN },
          { measure: "on_time_delivery", period: JAN },
          { measure: "orders_count", filter: { orderStatus: "open" } },
          { measure: "orders_count", filter: { orderStatus: "unpaid" } },
          { measure: "orders_count", period: DEC, filter: { orderStatus: "cancelled" } },
          { measure: "orders_value", filter: { orderStatus: "late" } },
          { measure: "orders_count", filter: { orderStatus: "low_margin" }, groupBy: "order" },
          { measure: "orders_count", period: JAN, filter: { orderStatus: "cancelled" } },
        ],
      );
      expect(count?.value).toEqual({ unit: "count", amount: 4 });
      /* قيمة الطلبات = أسعارها النهائية: 3.000 + 2.000 + 8.000 + 2.500. */
      expect(amount(value)).toBe(15_500);
      /* المسجلة في الشهر: س4 3.000 + س7 4.000 + س9 2.000 + س5 8.000 + س6 2.500 = 19.500 ÷ 5 = 3.900. */
      expect(amount(avg)).toBe(3_900);
      expect(onTime?.value).toEqual({ unit: "centi", amount: 10_000 });
      expect(open?.value?.amount).toBe(1);
      expect(unpaid?.value?.amount).toBe(2);
      expect(cancelledDec?.value?.amount).toBe(1);
      expect(amount(late)).toBe(0);
      expect(low?.value?.amount).toBe(0);
      expect(cancelledJan?.value?.amount).toBe(0);
    });
  });

  it("المنتجات: كمية وقيمة وربح الشهر، وسعر وتكلفة وربح الوحدة ومكوناته، والمجهول التكلفة معلن", async () => {
    await withSql(async sql => {
      const [units, p2units, sales, profit, price, cost, unitProfit, components, noCost, noProduct] =
        await ask(sql, seed.projectId, [
          { measure: "units_sold", period: JAN, groupBy: "product" },
          { measure: "units_sold", period: JAN, filter: { productId: P.vanilla } },
          { measure: "product_sales", period: JAN, groupBy: "product" },
          { measure: "product_profit", period: JAN, groupBy: "product" },
          { measure: "unit_price", filter: { productId: P.chocolate } },
          { measure: "unit_cost", filter: { productId: P.chocolate } },
          { measure: "unit_profit", filter: { productId: P.chocolate } },
          { measure: "component_costs", filter: { productId: P.chocolate } },
          { measure: "unit_cost", filter: { productId: P.nocost } },
          { measure: "unit_price", filter: { productId: "00000000-0000-4000-8000-00000000dead" } },
        ]);
      /* س4 2×بدون تكلفة، س9 1×فانيليا + س5 4× = 5، س6 1×شوكولاتة. */
      expect(Object.fromEntries(units?.rows.map(r => [r.key, r.value.amount]) ?? [])).toEqual({
        [P.chocolate]: 1000,
        [P.nocost]: 2000,
        [P.vanilla]: 5000,
      });
      expect(units?.rows[0]?.value.unit).toBe("milli");
      expect(Object.fromEntries(units?.rows.map(r => [r.label, r.value.amount]) ?? [])).toEqual({
        "كيك بدون تكلفة": 2000,
        "كيك شوكولاتة": 1000,
        "كيك فانيليا": 5000,
      });
      expect(p2units?.value).toEqual({ unit: "milli", amount: 5000 });
      /* فانيليا: س9 حصته 1.500 (صافي 2.000 − مرتجع 500) + س5 8.000 = 9.500. */
      expect(Object.fromEntries(sales?.rows.map(r => [r.key, r.value.amount]) ?? [])).toEqual({
        [P.chocolate]: 2500,
        [P.nocost]: 3000,
        [P.vanilla]: 9500,
      });
      /* الربح: شوكولاتة 2.500 − 500 = 2.000؛ فانيليا 9.500 − 5×400 = 7.500؛ بدون تكلفة لا يدخل. */
      expect(Object.fromEntries(profit?.rows.map(r => [r.key, r.value.amount]) ?? [])).toEqual({
        [P.chocolate]: 2000,
        [P.vanilla]: 7500,
      });
      expect(profit?.gaps).toContainEqual({ kind: "products_without_cost", count: 1 });
      expect(amount(price)).toBe(2_500);
      expect(amount(cost)).toBe(500);
      expect(amount(unitProfit)).toBe(2_000);
      expect(components?.rows.map(r => [r.label, r.value.amount])).toEqual([
        ["دقيق", 300],
        ["سكر", 200],
      ]);
      expect(noCost?.status).toBe("unknown");
      expect(noCost?.value).toBeNull();
      expect(noCost?.gaps).toContainEqual({ kind: "products_without_cost", count: 1 });
      expect(noProduct?.status).toBe("not_found");
      /* قائمة المنتجات (الشاشة): السعر والتكلفة نفسهما. */
      const listed = await listProducts(sql, seed.projectId);
      for (const p of listed.active) {
        const [c, u] = await ask(sql, seed.projectId, [
          { measure: "unit_cost", filter: { productId: p.productId } },
          { measure: "unit_price", filter: { productId: p.productId } },
        ]);
        expect(c.status === "unknown" ? null : amount(c)).toBe(p.unitCostFils);
        expect(amount(u)).toBe(p.unitPriceFils);
      }
    });
  });
});

describe("أ2 — التصفية والتقسيم والمقارنة والمتوسط", () => {
  it("التصفية: الصندوق، ونوع المصروف، والاسم، والمتأخر فقط، والمنتج", async () => {
    await withSql(async sql => {
      const [cash, account, other, gas, rana, ranaOverdue, allOverdue, p2] = await ask(sql, seed.projectId, [
        { measure: "cash_in", period: JAN, filter: { box: "cash" } },
        { measure: "cash_in", period: JAN, filter: { box: "account" } },
        { measure: "expenses", period: JAN, filter: { category: "other" } },
        { measure: "expenses", period: JAN, filter: { category: "gas" } },
        { measure: "receivables", filter: { personName: "رنا" } },
        { measure: "receivables", filter: { personName: "رنا", overdueOnly: true } },
        { measure: "receivables", filter: { overdueOnly: true }, groupBy: "person" },
        { measure: "units_sold", period: JAN, filter: { productId: P.vanilla } },
      ]);
      /* 21.000 − تحصيل س8 3.500 في الحساب = 17.500. */
      expect(amount(cash)).toBe(17_500);
      expect(amount(account)).toBe(3_500);
      expect(amount(other)).toBe(2_000);
      expect(amount(gas)).toBe(0);
      expect(gas?.status).toBe("ok");
      expect(amount(rana)).toBe(4_000);
      /* س3 (28/12) قبل 14 يوماً من 15/1؛ س5 (8/1) لا. */
      expect(amount(ranaOverdue)).toBe(1_000);
      /* خالد (20/10) 3.000 + س3 1.000. */
      expect(allOverdue?.rows.map(r => [r.label, r.value.amount]).sort()).toEqual([
        ["خالد", 3000],
        ["رنا", 1000],
      ]);
      expect(p2?.value).toEqual({ unit: "milli", amount: 5000 });
    });
  });

  it("التقسيم: بالنوع، والشخص، والصندوق، واليوم، والعملية، والمنتج؛ والحد الافتراضي 5", async () => {
    await withSql(async sql => {
      const [byCategory, byPerson, byBox, byDay, byOp, byProduct, limited] = await ask(sql, seed.projectId, [
        { measure: "expenses", period: JAN, groupBy: "category" },
        { measure: "customer_payments", period: JAN, groupBy: "person" },
        { measure: "cash_in", period: JAN, groupBy: "box" },
        { measure: "sales", period: JAN, groupBy: "day" },
        { measure: "expenses", period: JAN, groupBy: "operation", sort: "largest", limit: 2 },
        { measure: "sales", period: JAN, groupBy: "product" },
        { measure: "sales", period: { kind: "range", from: "2026-11-01", to: "2027-01-15" }, groupBy: "day" },
      ]);
      expect(byCategory?.rows.map(r => [r.key, r.value.amount])).toEqual([
        ["other", 2000],
        ["materials_packaging", 1500],
        ["wages", 1200],
      ]);
      expect(byCategory?.rowsTotal).toBe(3);
      expect(byPerson?.rows.map(r => [r.label, r.value.amount])).toEqual([
        ["رنا", 8000],
        ["سارة", 6000],
        ["ليان", 3000],
        ["هلا", 1000],
      ]);
      expect(byBox?.rows.map(r => [r.key, r.value.amount]).sort()).toEqual([
        ["account", 3500],
        ["cash", 17500],
      ]);
      expect(byDay?.rows.map(r => [r.key, r.value.amount])).toEqual([
        ["2027-01-03", 3000],
        ["2027-01-06", 2000],
        ["2027-01-08", 8000],
        ["2027-01-15", 2500],
      ]);
      expect(byOp?.rows.map(r => r.value.amount)).toEqual([2000, 1500]);
      expect(byOp?.rowsTotal).toBe(3);
      expect(byProduct?.rows.map(r => [r.key, r.value.amount])).toEqual([
        [P.vanilla, 9500],
        [P.nocost, 3000],
        [P.chocolate, 2500],
      ]);
      /* 8 أيام بيع منذ البداية: أكبر 5 فقط. */
      expect(limited?.rows.length).toBe(5);
      expect(limited?.rowsTotal).toBe(8);
    });
  });

  it("المقارنة بالسابقة (15 يوماً قبلها) وبالسنة الماضية، والمتوسط اليومي", async () => {
    await withSql(async sql => {
      const [sales, lastYear, expenses, expensesPrev] = await ask(sql, seed.projectId, [
        { measure: "sales", period: JAN, compare: "previous" },
        { measure: "sales", period: JAN, compare: "same_last_year" },
        { measure: "expenses", period: JAN, average: "day" },
        { measure: "expenses", period: JAN, compare: "previous" },
      ]);
      /* السابقة = 17–31/12: س2 6.000 + س3 2.500 = 8.500؛ التغير 7.000 ÷ 8.500 = 82.3529% → 8235. */
      expect(sales?.compare?.period).toEqual({ kind: "range", from: "2026-12-17", to: "2026-12-31" });
      expect(sales?.compare?.value).toEqual({ unit: "fils", amount: 8_500 });
      expect(sales?.compare?.changeCenti).toBe(8235);
      /* قبل بداية المشروع: لا مقارنة أصلاً (قاعدة الشاشة) — لا صفر موهم. */
      expect(lastYear?.compare).toBeNull();
      /* 4.700 ÷ 15 = 313.33 → 313. */
      expect(amount(expenses)).toBe(313);
      /* السابقة 17–31/12: إيجار (1/12) خارجها؛ بنزين 10/12 خارجها؛ أدوات 22/12 800. */
      expect(expensesPrev?.compare?.value?.amount).toBe(800);
      /* (4.700 − 800) ÷ 800 = 487.5% = 48750. */
      expect(expensesPrev?.compare?.changeCenti).toBe(48_750);
    });
  });

  it("مراجعة: «هذا الشهر» يُقارن كما تقارنه الشاشة، ولكل صف سابقه، والمتوسط على أيام فترته", async () => {
    await withSql(async sql => {
      const month = { kind: "month", from: "2027-01-01", to: "2027-01-31" } as const;
      const [sales, byCategory, perDay, perDayVsDec] = await ask(sql, seed.projectId, [
        { measure: "sales", period: month, compare: "previous" },
        { measure: "expenses", period: month, groupBy: "category", compare: "previous", limit: 12 },
        { measure: "expenses", period: month, average: "day", compare: "previous" },
        { measure: "expenses", period: month, average: "day", compare: DEC },
      ]);
      const screen = await computeManageFigures(sql, seed.projectId, ASK_TODAY, "month");
      expect(sales?.compare?.period).toEqual({ kind: "range", from: "2026-12-01", to: "2026-12-15" });
      expect(sales?.compare?.value.amount).toBe(screen.periodComparison?.sales.previousFils);
      expect(sales?.compare?.changeCenti).toBe(screen.periodComparison?.sales.changePercentCenti);
      /* 1–15/12: إيجار 2.000 وبنزين 3.000؛ فالأنواع الثلاثة هذا الشهر كان سابقها صفراً. */
      expect(byCategory?.compare?.value.amount).toBe(5_000);
      expect(byCategory?.rows.every(r => r.previous?.amount === 0)).toBe(true);
      expect(perDay?.compare?.value.amount).toBe(333);
      /* كانون الأول كله 5.800 ÷ 31 يوماً = 187 (لا ÷ 15). */
      expect(perDayVsDec?.compare?.value.amount).toBe(187);
      /* (313 − 187) ÷ 187 = 67.38%. */
      expect(perDayVsDec?.compare?.changeCenti).toBe(6738);
      const [dec] = await ask(sql, seed.projectId, [
        { measure: "customer_payments", period: month, groupBy: "person", compare: DEC },
      ]);
      /* كانون الأول: رنا 5.000 (س1)، سارة 6.000 (س2)، ليان وهلا لا شيء. */
      expect(Object.fromEntries(dec!.rows.map(r => [r.label, r.previous?.amount]))).toEqual({
        رنا: 5_000,
        سارة: 6_000,
        ليان: 0,
        هلا: 0,
      });
    });
  });

  it("مراجعة: اسم زبون مع منتج أو معدل يعيد رقمه لا صفراً ولا مجموعاً", async () => {
    await withSql(async sql => {
      const [units, value, average] = await ask(sql, seed.projectId, [
        { measure: "units_sold", period: JAN, filter: { personName: "رنا", productId: P.vanilla } },
        { measure: "product_sales", period: JAN, filter: { personName: "رنا" } },
        { measure: "average_order_value", period: JAN, filter: { personName: "رنا" } },
      ]);
      /* رنا: س9 1×فانيليا (صافي 1.500) + س5 4×فانيليا (8.000). */
      expect(units?.value).toEqual({ unit: "milli", amount: 5_000 });
      expect(amount(value)).toBe(9_500);
      /* (2.000 + 8.000) ÷ 2 = 5.000. */
      expect(amount(average)).toBe(5_000);
    });
  });

  it("مراجعة: الافتتاح لا يدخل المقبوض، و«أكثر يوم» يعدّ الأيام المسجلة وحدها", async () => {
    await withSql(async sql => {
      const [opening, weekday] = await ask(sql, seed.projectId, [
        { measure: "cash_in", period: { kind: "since_start", from: null, to: ASK_TODAY } },
        {
          measure: "sales",
          period: { kind: "range", from: "2026-10-18", to: "2027-01-15" },
          groupBy: "weekday",
          average: "day",
          limit: 7,
        },
      ]);
      /* 11.000 (كانون الأول) + 21.000 (كانون الثاني)، بلا 140.000 الافتتاح. */
      expect(amount(opening)).toBe(32_000);
      expect(opening?.operations.some(o => o.kind === "OP-SETUP")).toBe(false);
      expect(weekday?.status).toBe("ok");
      const fresh = await seedFresh(sql);
      const [few] = await ask(sql, fresh, [
        {
          measure: "sales",
          period: { kind: "range", from: "2026-10-18", to: "2027-01-15" },
          groupBy: "weekday",
          average: "day",
          limit: 7,
        },
      ]);
      expect(few?.status).toBe("unknown");
      expect(few?.gaps).toContainEqual({ kind: "too_few_days", days: 6 });
    });
  });

  it("التسمية: «احمد» و«أحمد» اسم واحد ويُعرض آخر شكل مكتوب، و«رنا العبادي» اسم آخر لا يُدمج", async () => {
    await withSql(async sql => {
      const { projectId, owner } = seed;
      for (const [customer, price] of [
        ["احمد", 2_500],
        ["أحمد", 1_500],
        ["رنا العبادي", 1_000],
      ] as const) {
        /* بالترتيب: «احمد» أولاً ثم «أحمد» — فآخر شكل مكتوب هو «أحمد». */
        const created = resultOf(
          await runPlan(sql, () =>
            planSaleCreate({
              projectId,
              createdByAccountId: owner,
              requestId: crypto.randomUUID(),
              today: "2027-01-14",
              lines: [
                { description: "كيك", productId: P.chocolate, quantityMilli: 1000, unitPriceFils: price },
              ],
              plannedDeliveryOn: "2027-01-14",
              finalPriceFils: price,
              customerName: customer,
            }),
          ),
          "applied",
        );
        await runPlan(sql, () =>
          planDeliver({
            projectId,
            createdByAccountId: owner,
            requestId: crypto.randomUUID(),
            today: "2027-01-14",
            saleId: String((created.data as { saleId: string }).saleId),
          }),
        );
      }
      const [byPerson] = await ask(sql, projectId, [{ measure: "receivables", groupBy: "person" }]);
      const rows = Object.fromEntries(byPerson!.rows.map(r => [r.label, r.value.amount]));
      /* 2.500 + 1.500 = 4.000 تحت آخر شكل مكتوب «أحمد»؛ ورنا العبادي وحده. */
      expect(rows["أحمد"]).toBe(4_000);
      expect(rows["احمد"]).toBeUndefined();
      expect(rows["رنا العبادي"]).toBe(1_000);
      expect(rows["رنا"]).toBe(4_000);
    });
  });

  it("صندوق مجهول الافتتاح: الرصيد وصافي القيمة «غير معروف» بلا رقم، والمبيعات تُحسب؛ والانقطاع يُذكر", async () => {
    await withSql(async sql => {
      const { projectId } = await seedAskProject(sql, {
        boxes: [
          { kind: "cash", opening: { unknown: true } },
          { kind: "account", opening: { openingFils: 40_000 } },
        ],
      });
      const [balance, sales, worth] = await ask(sql, projectId, [
        { measure: "balance" },
        { measure: "sales", period: JAN },
        { measure: "net_worth" },
      ]);
      expect(balance?.status).toBe("unknown");
      expect(balance?.value).toBeNull();
      expect(balance?.gaps).toContainEqual({ kind: "opening_balance_unknown" });
      expect(sales?.status).toBe("ok");
      expect(amount(sales)).toBe(15_500);
      expect(worth?.value).toBeNull();
      await sql`INSERT INTO absence_event (id, project_id, started_on, ended_on, complete)
                VALUES (${crypto.randomUUID()}, ${projectId}, '2027-01-05', '2027-01-07', false)`;
      const [expenses] = await ask(sql, projectId, [{ measure: "expenses", period: JAN }]);
      expect(expenses?.gaps).toContainEqual({ kind: "absence", from: "2027-01-05", to: "2027-01-07" });
      const [dec] = await ask(sql, projectId, [{ measure: "expenses", period: DEC }]);
      expect(dec?.gaps.some(g => g.kind === "absence")).toBe(false);
    });
  });
});

describe("أ2 — طلب لا معنى له: bad_request واضح لا رقم خاطئ", () => {
  it("التقسيم والتصفية والمقارنة والحد والمواعيد غير الصالحة", async () => {
    await withSql(async sql => {
      const cases: Array<[Partial<AskMeasureRequest> & { measure: AskMeasure }, string]> = [
        [{ measure: "sales", period: JAN, groupBy: "category" }, "group_by_not_for_measure"],
        [{ measure: "sales", period: JAN, groupBy: "schedule" }, "group_by_not_for_measure"],
        [{ measure: "balance", period: JAN }, "position_has_no_period"],
        [{ measure: "receivables", compare: "previous" }, "compare_needs_period"],
        [{ measure: "sales", period: JAN, limit: 3 }, "limit_needs_grouping"],
        [{ measure: "net_profit", period: JAN, groupBy: "product" }, "group_by_not_for_measure"],
        [{ measure: "average_order_value", period: JAN, groupBy: "month" }, "group_by_not_for_measure"],
        [{ measure: "sales", period: JAN, filter: { box: "safe" as never } }, "unknown_box"],
        [{ measure: "sales", period: JAN, filter: { box: "cash" } }, "box_not_for_measure"],
        [
          { measure: "sales", period: { kind: "range", from: "2027-02-29", to: "2027-02-29" } },
          "invalid_period",
        ],
        [
          { measure: "sales", period: { kind: "range", from: "2027-01-10", to: "2027-01-01" } },
          "invalid_period",
        ],
        [{ measure: "on_time_delivery", period: JAN, average: "day" }, "average_not_for_measure"],
        [{ measure: "sales", period: JAN, filter: { overdueOnly: true } }, "overdue_only_for_receivables"],
        [{ measure: "net_worth", filter: { personName: "رنا" } }, "person_not_for_measure"],
      ];
      for (const [request, reason] of cases) {
        const error = await ask(sql, seed.projectId, [request]).then(
          () => null,
          (e: unknown) => e as { status?: number; code?: string; details?: { reason?: string } },
        );
        expect(
          { measure: request.measure, status: error?.status, code: error?.code, got: error?.details?.reason },
          reason,
        ).toEqual({
          measure: request.measure,
          status: 400,
          code: "bad_request",
          got: reason,
        });
      }
      /* طلب سليم واحد وطلب فاسد بعده: الجوابان بترتيبهما، والفاسد يرمي. */
      const answers = await ask(sql, seed.projectId, [
        { measure: "sales", period: JAN },
        { measure: "expenses", period: JAN },
      ]);
      /* (بعد اختبار الأسماء أُضيفت ثلاثة ديون 5.000 إلى المبيعات — المصاريف وحدها ثابتة). */
      expect(answers.map(a => a.status)).toEqual(["ok", "ok"]);
      expect(answers[1]?.value?.amount).toBe(4_700);
    });
  });
});
