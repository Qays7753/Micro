/**
 * أ1 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): أي فترة بتاريخين.
 *
 * القبول: نتائج computeManageFigures للفترات الأربع كما كانت بالفلس،
 * و«الشهر الماضي» و«من 1 إلى 10» و29 شباط وآخر يوم في الشهر بأرقام
 * محسوبة يدوياً (كل حساب مكتوب في تعليق فوق رقمه — لا يُنسخ من ناتج الكود).
 *
 * مشروع الاختبار (كل المبيعات مسلَّمة ومحصَّلة كاملة نقداً يوم تسليمها):
 *  بيع  2026-11-28  10.000  (سارة)      مصروف 2026-12-10  بنزين    3.000
 *  	بيع  2026-12-05  20.000  (رنا)
 *  	بيع  2026-12-28  15.000  (رنا)       مصروف 2027-01-05  أخرى     2.000
 *  	بيع  2026-12-31   6.000  (سارة)
 *  	بيع  2027-01-03  12.000  (رنا)       مصروف 2027-01-15  رواتب    1.000
 *  	بيع  2027-01-08   8.000  (سارة)
 *  	بيع  2027-01-15   5.000  (رنا)  ← اليوم
 * «اليوم» في الاختبار 2027-01-15 (عمّان) إلا حيث يُذكر غيره.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { computeManageFigures, computeManageFiguresInRange } from "../application/manage/readModel.js";
import { readActivityLog } from "../application/manage/activityLog.js";
import {
  periodRangeOf,
  rangeOf,
  previousRangeOf,
  daysInclusive,
} from "../../../../src/domain/manage/figures/index.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

const TODAY = "2027-01-15";
/** يوم يصحّ فيه 29 شباط (2028 كبيسة) — لاختبار اليوم الكبيس وحده. */
const LEAP_TODAY = "2028-03-05";

const SALES: ReadonlyArray<{ day: string; fils: number; customer: string }> = [
  { day: "2026-11-28", fils: 10_000, customer: "سارة" },
  { day: "2026-12-05", fils: 20_000, customer: "رنا" },
  { day: "2026-12-28", fils: 15_000, customer: "رنا" },
  { day: "2026-12-31", fils: 6_000, customer: "سارة" },
  { day: "2027-01-03", fils: 12_000, customer: "رنا" },
  { day: "2027-01-08", fils: 8_000, customer: "سارة" },
  { day: "2027-01-15", fils: 5_000, customer: "رنا" },
];
const EXPENSES: ReadonlyArray<{ day: string; fils: number; category: string }> = [
  { day: "2026-12-10", fils: 3_000, category: "gas" },
  { day: "2027-01-05", fils: 2_000, category: "other" },
  { day: "2027-01-15", fils: 1_000, category: "wages" },
];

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

/** بذر المشروع الثابت: صندوقان (كاش 100.000، حساب 50.000) ثم المبيعات
 * والمصاريف أعلاه — كل عملية بالتخطيط الحقيقي (planX + runPlan). */
async function seedProject(
  sql: postgres.Sql,
  extra: {
    sales?: ReadonlyArray<{ day: string; fils: number; customer: string }>;
    expenses?: ReadonlyArray<{ day: string; fils: number; category: string }>;
  } = {},
): Promise<string> {
  const projectId = crypto.randomUUID();
  const owner = `ask-a1-${crypto.randomUUID().slice(0, 8)}`;
  const boxes: SetupBoxSlot[] = [
    { kind: "cash", opening: { openingFils: 100_000 } },
    { kind: "account", opening: { openingFils: 50_000 } },
  ];
  /* أول يوم في المشروع 1/10/2026: قبل أول نافذة سابقة في الاختبار (31/10)
   * فلا تكون المقارنة فارغة («مشروع بدأ بعد أول الفترة الماضية»). */
  await setupProject(sql, { projectId, owner, today: "2026-10-01", boxes });
  const applied = async (make: Parameters<typeof runPlan>[1]) =>
    resultOf(await runPlan(sql, make), "applied");
  for (const sale of [...SALES, ...(extra.sales ?? [])]) {
    const created = await applied(() =>
      planSaleCreate({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: sale.day,
        lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: sale.fils }],
        plannedDeliveryOn: sale.day,
        finalPriceFils: sale.fils,
        customerName: sale.customer,
      }),
    );
    const saleId = String((created.data as { saleId: string }).saleId);
    await applied(() =>
      planDeliver({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: sale.day,
        saleId,
        collection: { amountFils: sale.fils, box: "cash" },
      }),
    );
  }
  for (const expense of [...EXPENSES, ...(extra.expenses ?? [])]) {
    await applied(() =>
      planExpense({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: expense.day,
        amountFils: expense.fils,
        category: expense.category,
        payment: { type: "full" },
        source: "cash",
      }),
    );
  }
  return projectId;
}

describe("أ1 — الفترات الأربع كما كانت (استدعاءات للحساب الأساسي بلا تغيير)", () => {
  it("لكل نوع: الحساب بحدود النوع يساوي computeManageFigures بالفلس (toEqual كامل)", async () => {
    await withSql(async sql => {
      const projectId = await seedProject(sql);
      for (const kind of ["week", "month", "year", "since_start"] as const) {
        const byKind = await computeManageFigures(sql, projectId, TODAY, kind);
        const byRange = await computeManageFiguresInRange(sql, projectId, TODAY, periodRangeOf(kind, TODAY));
        expect(byRange).toEqual(byKind);
        expect(byRange.period.kind).toBe(kind);
      }
      /* شهر كانون الثاني (1–15) — بأرقام محسوبة يدوياً:
       * مبيعات 12.000 + 8.000 + 5.000 = 25.000؛ مصاريف 2.000 + 1.000 = 3.000؛
       * الربح 25.000 − 3.000 = 22.000. السابقة (أول 15 يوماً من كانون الأول):
       * مبيعات 20.000 (5/12)، مصاريف 3.000 (بنزين 10/12 داخلها) ← ربح 17.000.
       * التغير (22.000 − 17.000) ÷ 17.000 = 29.4118% → 2941 بالمئة×100. */
      const month = await computeManageFigures(sql, projectId, TODAY, "month");
      expect(month.sales.fils).toBe(25_000);
      expect(month.expenses.fils).toBe(3_000);
      expect(month.netProfit.fils).toBe(22_000);
      expect(month.periodComparison?.netProfit).toEqual({
        currentFils: 22_000,
        previousFils: 17_000,
        changePercentCenti: 2941,
      });
      /* أسبوع (الأحد 10/1 – السبت 16/1): مبيعات 15/1 فقط = 5.000؛ ربح 4.000. */
      expect(periodRangeOf("week", TODAY)).toEqual({ kind: "week", from: "2027-01-10", to: "2027-01-16" });
      const week = await computeManageFigures(sql, projectId, TODAY, "week");
      expect(week.sales.fils).toBe(5_000);
      expect(week.netProfit.fils).toBe(4_000);
    });
  });
});

describe("أ1 — فترة بتاريخين بأرقام محسوبة يدوياً", () => {
  it("«الشهر الماضي» (1–31/12/2026): مبيعات 41.000، مصاريف 3.000، ربح 38.000، والسابقة تشرين الثاني كاملاً (1–30/11) ربح 10.000", async () => {
    await withSql(async sql => {
      const projectId = await seedProject(sql);
      const range = rangeOf("2026-12-01", "2026-12-31");
      expect(range).toEqual({ kind: "range", from: "2026-12-01", to: "2026-12-31" });
      if (range === null) throw new Error("rangeOf failed");
      /* مبيعات 20.000 (5/12) + 15.000 (28/12) + 6.000 (31/12) = 41.000؛
       * مصاريف 3.000 (10/12)؛ صافي الربح 41.000 − 3.000 = 38.000. */
      const figures = await computeManageFiguresInRange(sql, projectId, TODAY, range);
      expect(figures.sales.fils).toBe(41_000);
      expect(figures.returnsAndDiscounts.fils).toBe(0);
      expect(figures.netSales.fils).toBe(41_000);
      expect(figures.expenses.fils).toBe(3_000);
      expect(figures.netProfit.fils).toBe(38_000);
      expect(figures.period).toEqual({
        kind: "range",
        from: "2026-12-01",
        to: "2026-12-31",
        label: "01/12/2026 – 31/12/2026",
        labelText: "01/12/2026 – 31/12/2026",
      });
      /* السابقة لشهر كامل منتهٍ: الشهر الذي قبله كاملاً، من 1/11 إلى 30/11
       * (لا 31 يوماً من 31/10). فيها بيع 28/11 فقط = 10.000 وبلا
       * مصاريف ← ربح 10.000. التغير (38.000 − 10.000) ÷ 10.000 = 280% = 28000. */
      expect(previousRangeOf(range, TODAY)).toEqual({ kind: "range", from: "2026-11-01", to: "2026-11-30" });
      /* الشهر والأسبوع والسنة بتاريخين وهي لم تنتهِ: سابقة الشاشة نفسها بالضبط. */
      for (const kind of ["week", "month", "year"] as const) {
        const unit = periodRangeOf(kind, TODAY);
        const screen = previousRangeOf(unit, TODAY);
        expect(previousRangeOf({ ...unit, kind: "range" }, TODAY), kind).toEqual({
          ...screen,
          kind: "range",
        });
      }
      expect(previousRangeOf({ kind: "range", from: "2027-01-01", to: "2027-01-31" }, TODAY)).toEqual({
        kind: "range",
        from: "2026-12-01",
        to: "2026-12-15",
      });
      /* أسبوع منتهٍ (3–9/1) ← الأسبوع قبله؛ وسنة منتهية ← السنة قبلها كاملة. */
      expect(previousRangeOf({ kind: "range", from: "2027-01-03", to: "2027-01-09" }, TODAY)).toEqual({
        kind: "range",
        from: "2026-12-27",
        to: "2027-01-02",
      });
      expect(previousRangeOf({ kind: "range", from: "2028-01-01", to: "2028-12-31" }, "2029-03-01")).toEqual({
        kind: "range",
        from: "2027-01-01",
        to: "2027-12-31",
      });
      expect(figures.periodComparison?.netProfit).toEqual({
        currentFils: 38_000,
        previousFils: 10_000,
        changePercentCenti: 28_000,
      });
      /* أيام الفترة المنتهية كلها (31): 3.000 ÷ 31 = 96.774 → 97 (نصف أعلى).
       * طلبات كانون الأول 3 (5، 28، 31) مجموعها 41.000 ← 13.666,667 → 13.667. */
      expect(figures.dailyFigures).toEqual({
        expense: { totalFils: 3_000, days: 31, perDayFils: 97 },
        orderAverage: { totalFils: 41_000, count: 3, averageFils: 13_667 },
      });
      /* تراكمي الربح: أول نقطة 1/12 = 0 وآخرها 31/12 = 38.000 (لا نقاط بعدها). */
      expect(figures.cumulativeProfit.current[0]).toEqual({ date: "2026-12-01", netProfitFils: 0 });
      expect(figures.cumulativeProfit.current.at(-1)).toEqual({ date: "2026-12-31", netProfitFils: 38_000 });
      expect(figures.cumulativeProfit.previous?.at(-1)).toEqual({
        date: "2026-11-30",
        netProfitFils: 10_000,
      });
      /* أعمدة الشهر الذي تنتهي فيه الفترة (كانون الأول): آخر عمود ربحه 38.000. */
      expect(figures.bars.at(-1)).toEqual({
        label: "12/2026",
        from: "2026-12-01",
        to: "2026-12-31",
        netProfitFils: 38_000,
        incomplete: false,
      });
      /* نسب الطلبات (الموعَد داخل الفترة): 3 مواعيد في كانون الأول، سلُّمت كلها
       * في موعدها ← التسليم 3/3 والموعد 3/3 = 100% = 10.000. */
      expect(figures.orderRatios.delivery).toEqual({
        numerator: 3,
        denominator: 3,
        ratioPercentCenti: 10_000,
      });
      expect(figures.orderRatios.onTime).toEqual({ numerator: 3, denominator: 3, ratioPercentCenti: 10_000 });
      expect(figures.standingOrders).toEqual({ scheduled: 0, overdue: 0, deliveredUnpaid: 0, completed: 7 });
    });
  });

  it("«من 1 إلى 10» (كانون الثاني): مبيعات 20.000، مصاريف 2.000، ربح 18.000، والسابقة 22–31/12 ربح 21.000", async () => {
    await withSql(async sql => {
      const projectId = await seedProject(sql);
      const range = rangeOf("2027-01-01", "2027-01-10");
      if (range === null) throw new Error("rangeOf failed");
      /* مبيعات 12.000 (3/1) + 8.000 (8/1) = 20.000؛ مصاريف 2.000 (5/1)؛
       * صافي الربح 20.000 − 2.000 = 18.000. */
      const figures = await computeManageFiguresInRange(sql, projectId, TODAY, range);
      expect(figures.sales.fils).toBe(20_000);
      expect(figures.netSales.fils).toBe(20_000);
      expect(figures.expenses.fils).toBe(2_000);
      expect(figures.netProfit.fils).toBe(18_000);
      /* فترة منتهية (10/1 < اليوم 15/1): السابقة 10 أيام تنتهي قبل 1/1 —
       * 22–31/12: مبيعات 15.000 (28/12) + 6.000 (31/12) = 21.000، مصاريف 0
       * (10/12 خارجها) ← ربح 21.000. التغير (18.000 − 21.000) ÷ 21.000 =
       * −14.2857% → −1429 (نصف أعلى: −1428.57 → −1429). */
      expect(previousRangeOf(range, TODAY)).toEqual({ kind: "range", from: "2026-12-22", to: "2026-12-31" });
      expect(figures.periodComparison?.netProfit).toEqual({
        currentFils: 18_000,
        previousFils: 21_000,
        changePercentCenti: -1429,
      });
      /* مبيعات: (20.000 − 21.000) ÷ 21.000 = −4.7619% → −476 (نصف أعلى: −476.19). */
      expect(figures.periodComparison?.sales).toEqual({
        currentFils: 20_000,
        previousFils: 21_000,
        changePercentCenti: -476,
      });
      /* 10 أيام: 2.000 ÷ 10 = 200. طلبان (3، 8) مجموع 20.000 ← 10.000. */
      expect(figures.dailyFigures).toEqual({
        expense: { totalFils: 2_000, days: 10, perDayFils: 200 },
        orderAverage: { totalFils: 20_000, count: 2, averageFils: 10_000 },
      });
      /* التراكمي من 1/1 إلى 10/1 (لا يقرأ 15/1): آخر نقطة 10/1 = 18.000. */
      expect(figures.cumulativeProfit.current.at(-1)).toEqual({ date: "2027-01-10", netProfitFils: 18_000 });
      expect(figures.period.label).toBe("01/01/2027 – 10/01/2027");
    });
  });

  it("29 شباط 2028 يوم كبيس صالح وحده؛ 29 شباط 2027 و30 شباط غير صالحين = null", async () => {
    await withSql(async sql => {
      /* مبيعات 28/2 30.000، 29/2 40.000، 1/3 50.000؛ مصروف 29/2 7.000.
       * فترة 29/2 وحدها (منتهية، اليوم 5/3): مبيعات 40.000 − 7.000 = 33.000.
       * السابقة: يوم واحد قبلها = 28/2: 30.000 − 0 = 30.000. */
      const projectId = await seedProject(sql, {
        sales: [
          { day: "2028-02-28", fils: 30_000, customer: "ليان" },
          { day: "2028-02-29", fils: 40_000, customer: "ليان" },
          { day: "2028-03-01", fils: 50_000, customer: "ليان" },
        ],
        expenses: [{ day: "2028-02-29", fils: 7_000, category: "gas" }],
      });
      expect(rangeOf("2028-02-29", "2028-02-29")).toEqual({
        kind: "range",
        from: "2028-02-29",
        to: "2028-02-29",
      });
      expect(rangeOf("2027-02-29", "2027-02-29")).toBeNull();
      expect(rangeOf("2028-02-30", "2028-02-30")).toBeNull();
      expect(rangeOf("2028-02-02", "2028-02-01")).toBeNull();
      const range = rangeOf("2028-02-29", "2028-02-29");
      if (range === null) throw new Error("rangeOf failed");
      const figures = await computeManageFiguresInRange(sql, projectId, LEAP_TODAY, range);
      expect(figures.sales.fils).toBe(40_000);
      expect(figures.expenses.fils).toBe(7_000);
      expect(figures.netProfit.fils).toBe(33_000);
      expect(figures.dailyFigures.expense).toEqual({ totalFils: 7_000, days: 1, perDayFils: 7_000 });
      expect(previousRangeOf(range, LEAP_TODAY)).toEqual({
        kind: "range",
        from: "2028-02-28",
        to: "2028-02-28",
      });
      expect(figures.periodComparison?.netProfit).toEqual({
        currentFils: 33_000,
        previousFils: 30_000,
        changePercentCenti: 1000,
      });
      expect(daysInclusive("2028-02-28", "2028-03-01")).toBe(3);
    });
  });

  it("آخر يوم في الشهر (31/12 وحده): مبيعات 6.000 والسابقة 30/12 صفر؛ وبأيام الشهر كلها (اليوم 31/1) السابقة كل كانون الأول", async () => {
    await withSql(async sql => {
      const projectId = await seedProject(sql);
      /* 31/12: بيع 6.000 وبلا مصاريف ← ربح 6.000. السابقة 30/12: صفر —
       * السابق صفر فنسبة التغير null (لا قسمة على صفر). */
      const lastDay = rangeOf("2026-12-31", "2026-12-31");
      if (lastDay === null) throw new Error("rangeOf failed");
      const figures = await computeManageFiguresInRange(sql, projectId, TODAY, lastDay);
      expect(figures.sales.fils).toBe(6_000);
      expect(figures.netProfit.fils).toBe(6_000);
      expect(figures.periodComparison?.netProfit).toEqual({
        currentFils: 6_000,
        previousFils: 0,
        changePercentCenti: null,
      });
      expect(figures.dailyFigures.expense.days).toBe(1);
      /* فترة 1–31/1 لم تنتهِ بعد (اليوم 31/1: to == today): السابقة بالأيام
       * نفسها التي مضت (31) = 1–31/12 كاملة: مبيعات 41.000 − 3.000 = 38.000.
       * الحالي: 12.000 + 8.000 + 5.000 = 25.000 − 3.000 = 22.000.
       * وهي هنا فترة «الشهر» بنوعها — النتيجتان متطابقتان. */
      const thisMonthRange = rangeOf("2027-01-01", "2027-01-31");
      if (thisMonthRange === null) throw new Error("rangeOf failed");
      expect(previousRangeOf(thisMonthRange, "2027-01-31")).toEqual({
        kind: "range",
        from: "2026-12-01",
        to: "2026-12-31",
      });
      const byRange = await computeManageFiguresInRange(sql, projectId, "2027-01-31", thisMonthRange);
      expect(byRange.sales.fils).toBe(25_000);
      expect(byRange.netProfit.fils).toBe(22_000);
      expect(byRange.periodComparison?.netProfit).toEqual({
        currentFils: 22_000,
        previousFils: 38_000,
        changePercentCenti: -4211,
      });
      const byKind = await computeManageFigures(sql, projectId, "2027-01-31", "month");
      /* كل شيء متطابق إلا وصف الفترة (النوع والعنوان). */
      expect({ ...byRange, period: null }).toEqual({ ...byKind, period: null });
      expect(byRange.period.kind).toBe("range");
      expect(byKind.period.kind).toBe("month");
      /* فترة لم تبدأ بعد: لا سابقة (null) — لا شيء يُقارن. */
      expect(previousRangeOf({ kind: "range", from: "2027-02-01", to: "2027-02-10" }, TODAY)).toBeNull();
    });
  });

  it("سجل الحركات يقبل التاريخين: صفحات 28–31/12 فقط، وغير الصالح يغلق السجل", async () => {
    await withSql(async sql => {
      const projectId = await seedProject(sql);
      const log = await readActivityLog(sql, projectId, TODAY, { from: "2026-12-28", to: "2026-12-31" });
      /* بيع 28/12 وبيع 31/12 — كل منهما مجموعة «بيع اليوم نفسه» (طلب +
       * تسليم بتحصيل) في اليوم نفسه. */
      expect(log.rows.length).toBe(2);
      expect(
        log.rows.every(
          row => row.compound && row.effectiveOn >= "2026-12-28" && row.effectiveOn <= "2026-12-31",
        ),
      ).toBe(true);
      expect(log.rows.map(row => row.amountFils).sort((x, y) => Number(x) - Number(y))).toEqual([
        6_000, 15_000,
      ]);
      /* مصروف 10/12 وحده في 10–11/12. */
      const two = await readActivityLog(sql, projectId, TODAY, { from: "2026-12-10", to: "2026-12-11" });
      expect(two.rows.map(row => ("kind" in row ? row.kind : null))).toEqual(["OP-EXPENSE"]);
      /* تاريخان بلا ترتيب: السجل مغلق لا كامل. */
      const invalid = await readActivityLog(sql, projectId, TODAY, { from: "2026-12-31", to: "2026-12-01" });
      expect(invalid.rows).toEqual([]);
      const leap = await readActivityLog(sql, projectId, TODAY, { from: "2027-02-29", to: "2027-02-29" });
      expect(leap.rows).toEqual([]);
    });
  });
});
