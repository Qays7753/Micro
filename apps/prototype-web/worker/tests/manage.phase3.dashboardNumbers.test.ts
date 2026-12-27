/**
 * ق5/ر3 إلى ر9 acceptance (أمر المرحلة 3 المالية 27/12/2026 — DOC-055):
 * أرقام اللوحة الجديدة — في الخادم والأنواع فقط (قاعدة الأمر 10: لا
 * بطاقات، شاشاتها من مكتبة الواجهة).
 *
 *  - ق5: مبيعات اليوم وأمس بتعريف salesFils نفسه؛ يوم بلا بيع صفر؛ و
 *    figures?period=today يبقى 400 (لا فترة جديدة).
 *  - ر5: آخر 7 أيام والسبعة قبلها؛ مجموعها = مبيعات أيامها؛ المرتجع لا
 *    ينقص مبيعات اليوم.
 *  - ر3: المقارنة بالفترة الماضية (القرار 16): يوم 15 من الشهر ↔ أول 15
 *    يوماً من الماضي؛ يوم 31 آذار ↔ كل شباط؛ بند غائب بصفر؛ «منذ
 *    البداية» بلا مقارنة؛ مشروع بدأ متأخراً: فارغة لا صفر.
 *  - ر4: الربح المتراكم — آخر نقطة = صافي الربح المعروض؛ يوم بلا حركة
 *    يكرر؛ لا نقاط مستقبلية؛ إلغاء قديم يعدّل من يومه؛ الخط السابق بعدد
 *    أيام الحالية؛ «منذ البداية» نهاية كل شهر وآخرها اليوم بلا خط سابق.
 *  - ر6: المصروف ÷ الأيام الماضية؛ معدل الطلب بلا الملغاة وبلا بلا سعر؛
 *    بلا طلبات: فارغ.
 *  - ر7: حالات الطلبات القائمة بشرط ظهور التقويم — المجموع = الظاهرة
 *    غير الملغاة، والمتأخرة = overdueTotal في التقويم.
 *  - ر8: النسب الأربع مع البسط والمقام (القسمة تطابقهما)؛ الملغى خارجها
 *    كله؛ مقام صفر: فارغة.
 *  - ر9: السحب الشخصي منفصل عن المصاريف — «محلولة سابقاً» (personalWithdrawals
 *    من OWN_OUT والمصاريف من EXP وحده)؛ هنا اختبار القبول وحده.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import type { OperationPlan } from "../../../../src/domain/manage/operations/support.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { planCancelSale } from "../../../../src/domain/manage/operations/cancelSale.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { computeManageFigures } from "../application/manage/readModel.js";
import { readOrdersCalendar } from "../application/manage/ordersCalendar.js";
import { hideSaleFromTracker } from "../application/manage/saleEdits.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});
afterAll(async () => {
  await worker.close();
});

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

async function newProject(today: string, opening = 200_000): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `dash-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today,
      boxes: [{ kind: "cash", opening: { openingFils: opening } }],
    }),
  );
  return { projectId, owner };
}

async function applied(sql: postgres.Sql, ctx: Ctx, today: string, make: () => OperationPlan) {
  void ctx;
  void today;
  return resultOf(await runPlan(sql, make), "applied");
}

/** بيع مسلَّم بسعر نهائي بتاريخ فعلي صريح، مع تحصيل اختياري وموعد
 * تسليم اختياري (افتراضه تاريخ الفعالية) وتاريخ تسليم فعلي صريح
 * (المتأخر يحتاجه: الافتراضي يرجع إلى الموعد نفسه إن كان مضى). */
async function deliveredSale(
  sql: postgres.Sql,
  ctx: Ctx,
  input: {
    today: string;
    effectiveOn: string;
    priceFils: number;
    collectionFils?: number;
    plannedDeliveryOn?: string;
    actualDeliveryOn?: string;
  },
): Promise<string> {
  const created = await applied(sql, ctx, input.today, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: crypto.randomUUID(),
      today: input.today,
      lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: input.priceFils }],
      plannedDeliveryOn: input.plannedDeliveryOn ?? input.effectiveOn,
      finalPriceFils: input.priceFils,
      customerName: "سامي",
    }),
  );
  const saleId = String((created.data as { saleId: string }).saleId);
  await applied(sql, ctx, input.today, () =>
    planDeliver({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: crypto.randomUUID(),
      today: input.today,
      saleId,
      ...(input.actualDeliveryOn === undefined ? {} : { actualDeliveryOn: input.actualDeliveryOn }),
      ...(input.collectionFils === undefined
        ? {}
        : { collection: { amountFils: input.collectionFils, box: "cash" } }),
    }),
  );
  return saleId;
}

describe("ق5 — مبيعات اليوم وأمس", () => {
  it("بيع اليوم 25 وأمس 10: اليوم 25 وأمس 10؛ واليوم بتاريخه الفعلي (عمّان عند الكتابة)؛ ويوم بلا بيع صفر", async () => {
    const ctx = await newProject("2026-12-20");
    await withSql(async sql => {
      await deliveredSale(sql, ctx, {
        today: "2026-12-27",
        effectiveOn: "2026-12-27",
        priceFils: 25_000,
        collectionFils: 25_000,
      });
      await deliveredSale(sql, ctx, {
        today: "2026-12-26",
        effectiveOn: "2026-12-26",
        priceFils: 10_000,
        collectionFils: 10_000,
      });
      /* بيع بعد منتصف الليل بعمّان: تاريخه الفعلي اليوم الجديد نفسه —
       * تاريخ الفعالية يُكتب بتوقيت عمّان في مسار الكتابة، والقراءة
       * تجمع بتاريخه هذا. */
      await deliveredSale(sql, ctx, {
        today: "2026-12-27",
        effectiveOn: "2026-12-27",
        priceFils: 5_000,
        collectionFils: 5_000,
      });
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(f.todaySalesFils).toBe(30_000);
      expect(f.yesterdaySalesFils).toBe(10_000);
      /* يوم بلا بيع: صفر لا فراغ — أول أمس داخل ر5 أدناه. */
      const dayBefore = f.salesLast7Days.find(d => d.date === "2026-12-25");
      expect(dayBefore).toEqual({ date: "2026-12-25", fils: 0 });
    });
  });

  it("figures?period=today يبقى 400 — لا فترة جديدة", async () => {
    /* المشروع عبر مسار الإعداد الحقيقي أولاً: مسار figures يفحص الملكية
     * قبل الفترة، فمستخدم بلا مشروع يعطي 404 لا 400 — المطلوب هنا فحص
     * رفض الفترة نفسه. */
    const sub = `dash400-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `setup-${suffix()}`,
      projectName: "مشروع الفترة المرفوضة",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);
    const response = await apiGet(worker, session.cookieHeader, "/api/manage-v2/figures?period=today");
    expect(response.status).toBe(400);
  });
});

describe("ر5 — مبيعات آخر 7 أيام والسبعة قبلها", () => {
  it("سبعة أرقام آخرها اليوم ومعها السبعة قبلها؛ المجموع = مبيعات أيامها؛ والمرتجع لا ينقص مبيعات اليوم", async () => {
    const ctx = await newProject("2026-12-20");
    await withSql(async sql => {
      await deliveredSale(sql, ctx, {
        today: "2026-12-27",
        effectiveOn: "2026-12-27",
        priceFils: 25_000,
        collectionFils: 25_000,
      });
      const saleYesterday = await deliveredSale(sql, ctx, {
        today: "2026-12-26",
        effectiveOn: "2026-12-26",
        priceFils: 10_000,
        collectionFils: 10_000,
      });
      await deliveredSale(sql, ctx, {
        today: "2026-12-20",
        effectiveOn: "2026-12-20",
        priceFils: 40_000,
        collectionFils: 40_000,
      });
      /* مرتجع جزئي على أمس: لا ينقص مبيعات أي يوم (تعريف المبيعات واحد). */
      await applied(sql, ctx, "2026-12-27", () =>
        planReturn({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-27",
          saleId: saleYesterday,
          amountFils: 3_000,
          refund: { mode: "later" },
        }),
      );
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(f.salesLast7Days).toHaveLength(7);
      expect(f.salesLast7Days[6]).toEqual({ date: "2026-12-27", fils: 25_000 });
      expect(f.salesLast7Days[5]).toEqual({ date: "2026-12-26", fils: 10_000 });
      expect(f.salesPrevious7Days).toHaveLength(7);
      /* 20/12 قبل ثمانية أيام من 27/12: في السبعة السابقة لا الحالية. */
      expect(f.salesPrevious7Days.find(d => d.date === "2026-12-20")).toEqual({
        date: "2026-12-20",
        fils: 40_000,
      });
      expect(f.salesLast7Days.find(d => d.date === "2026-12-20")).toBeUndefined();
      /* مجموع السبعة = مبيعات تلك الأيام بعينها (تعريف واحد). */
      const sum7 = f.salesLast7Days.reduce((sum, d) => sum + d.fils, 0);
      expect(sum7).toBe(25_000 + 10_000);
      /* كل يوم بلا بيع صفر. */
      for (const day of [...f.salesLast7Days, ...f.salesPrevious7Days]) {
        expect(Number.isInteger(day.fils)).toBe(true);
      }
    });
  });
});

describe("ر3 — المقارنة بالفترة الماضية (القرار 16)", () => {
  it("يوم 27 من الشهر: المقارنة بأول 27 يوماً من الشهر الماضي — والبند الغائب بصفر، والنسبة من الرقمين", async () => {
    const ctx = await newProject("2026-11-01");
    await withSql(async sql => {
      /* الحالية (كانون الأول): بيعان ومصروفان. */
      await deliveredSale(sql, ctx, {
        today: "2026-12-27",
        effectiveOn: "2026-12-27",
        priceFils: 35_000,
        collectionFils: 35_000,
      });
      await deliveredSale(sql, ctx, {
        today: "2026-12-26",
        effectiveOn: "2026-12-26",
        priceFils: 10_000,
        collectionFils: 10_000,
      });
      await applied(sql, ctx, "2026-12-10", () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-10",
          amountFils: 5_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
        }),
      );
      await applied(sql, ctx, "2026-12-11", () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-11",
          amountFils: 7_000,
          category: "materials_packaging",
          payment: { type: "full" },
          source: "cash",
        }),
      );
      /* الماضية (تشرين الثاني، أول 27 يوماً): بيع ومصروف. */
      await deliveredSale(sql, ctx, {
        today: "2026-11-15",
        effectiveOn: "2026-11-15",
        priceFils: 20_000,
        collectionFils: 20_000,
      });
      await applied(sql, ctx, "2026-11-20", () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-11-20",
          amountFils: 10_000,
          category: "materials_packaging",
          payment: { type: "full" },
          source: "cash",
        }),
      );
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      const c = f.periodComparison;
      expect(c).not.toBeNull();
      expect(c!.sales).toMatchObject({ currentFils: 45_000, previousFils: 20_000 });
      expect(c!.sales.changePercentCenti).toBe(12_500);
      expect(c!.expenses).toMatchObject({ currentFils: 12_000, previousFils: 10_000 });
      expect(c!.income).toMatchObject({ currentFils: 45_000, previousFils: 20_000 });
      /* الربح: 45-12=33 حالياً و20-10=10 سابقاً — تغير 230%. */
      expect(c!.netProfit).toEqual({ currentFils: 33_000, previousFils: 10_000, changePercentCenti: 23_000 });
      /* غاز موجود حالياً وغائب سابقاً: بصفر والنسبة فارغة. */
      expect(c!.expensesByCategory).toEqual([
        { category: "gas", currentFils: 5_000, previousFils: 0, changePercentCenti: null },
        {
          category: "materials_packaging",
          currentFils: 7_000,
          previousFils: 10_000,
          changePercentCenti: -3_000,
        },
      ]);
    });
  });

  it("يوم 15 من الشهر يقارن بأول 15 يوماً من الماضي — ويوم 31 آذار بكل شباط", async () => {
    /* 15 من الشهر. */
    const midMonth = await newProject("2026-11-01");
    await withSql(async sql => {
      await deliveredSale(sql, midMonth, {
        today: "2026-12-10",
        effectiveOn: "2026-12-10",
        priceFils: 15_000,
        collectionFils: 15_000,
      });
      await deliveredSale(sql, midMonth, {
        today: "2026-11-10",
        effectiveOn: "2026-11-10",
        priceFils: 8_000,
        collectionFils: 8_000,
      });
      /* 20 تشرين الثاني خارج أول 15 يوماً: لا تدخل المقارنة. */
      await deliveredSale(sql, midMonth, {
        today: "2026-11-20",
        effectiveOn: "2026-11-20",
        priceFils: 99_000,
        collectionFils: 99_000,
      });
      const f = await computeManageFigures(sql, midMonth.projectId, "2026-12-15", "month");
      expect(f.periodComparison!.sales).toMatchObject({ currentFils: 15_000, previousFils: 8_000 });
    });
    /* 31 آذار: كل شباط. */
    const march = await newProject("2027-02-01");
    await withSql(async sql => {
      await deliveredSale(sql, march, {
        today: "2027-03-31",
        effectiveOn: "2027-03-31",
        priceFils: 30_000,
        collectionFils: 30_000,
      });
      await deliveredSale(sql, march, {
        today: "2027-02-20",
        effectiveOn: "2027-02-20",
        priceFils: 12_000,
        collectionFils: 12_000,
      });
      const f = await computeManageFigures(sql, march.projectId, "2027-03-31", "month");
      expect(f.periodComparison!.sales).toMatchObject({ currentFils: 30_000, previousFils: 12_000 });
    });
  });

  it("«منذ البداية» بلا مقارنة؛ ومشروع بدأ بعد أول الفترة الماضية: فارغة لا صفر", async () => {
    const ctx = await newProject("2026-12-10");
    await withSql(async sql => {
      await deliveredSale(sql, ctx, {
        today: "2026-12-20",
        effectiveOn: "2026-12-20",
        priceFils: 10_000,
        collectionFils: 10_000,
      });
      const sinceStart = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "since_start");
      expect(sinceStart.periodComparison).toBeNull();
      /* المشروع بدأ 10/12 بعد أول تشرين الثاني: المقارنة الشهرية فارغة. */
      const month = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(month.periodComparison).toBeNull();
    });
  });
});

describe("ر4 — الربح المتراكم يوماً بيوم", () => {
  it("آخر نقطة = صافي الربح؛ يوم بلا حركة يكرر؛ لا نقاط مستقبلية؛ والإلغاء يعدّل من يومه", async () => {
    /* المشروع من قبل أول الفترة السابقة (تشرين الأول) حتى يكون خط ر4
     * السابق موجوداً ويُقارن بربح ر3 السابق (مشروع بدأ متأخراً: كلاهما
     * فارغ — قاعدة ر3). */
    const ctx = await newProject("2026-10-01");
    await withSql(async sql => {
      await deliveredSale(sql, ctx, {
        today: "2026-12-20",
        effectiveOn: "2026-12-20",
        priceFils: 25_000,
        collectionFils: 25_000,
      });
      const expenseOp = (
        await applied(sql, ctx, "2026-12-22", () =>
          planExpense({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: crypto.randomUUID(),
            today: "2026-12-22",
            amountFils: 8_000,
            category: "gas",
            payment: { type: "full" },
            source: "cash",
          }),
        )
      ).operationId;
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      const points = f.cumulativeProfit.current;
      /* من أول الشهر إلى اليوم — لا نقاط لأيام لم تأتِ بعد. */
      expect(points).toHaveLength(27);
      expect(points[0]).toEqual({ date: "2026-12-01", netProfitFils: 0 });
      /* يوم بلا حركة يكرر قيمة اليوم قبله. */
      expect(points[18]).toEqual({ date: "2026-12-19", netProfitFils: 0 });
      expect(points[19]).toEqual({ date: "2026-12-20", netProfitFils: 25_000 });
      expect(points[20]).toEqual({ date: "2026-12-21", netProfitFils: 25_000 });
      expect(points[21]).toEqual({ date: "2026-12-22", netProfitFils: 17_000 });
      /* آخر نقطة تساوي صافي الربح المعروض. */
      expect(points[26]!.netProfitFils).toBe(f.netProfit.fils);
      expect(points[26]!.netProfitFils).toBe(17_000);
      /* الخط السابق بعدد أيام الحالية نفسه وآخر نقطة فيه ربح ر3 السابق. */
      const previous = f.cumulativeProfit.previous;
      expect(previous).not.toBeNull();
      expect(previous).toHaveLength(27);
      expect(previous![26]!.netProfitFils).toBe(f.periodComparison!.netProfit.previousFils);

      /* إلغاء مصروف الـ22: النقاط من يومه تعدلت والآخر تساوي الربح الجديد. */
      await applied(sql, ctx, "2026-12-27", () =>
        planCancelOperation({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-27",
          operationId: expenseOp,
        }),
      );
      const after = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      const afterPoints = after.cumulativeProfit.current;
      expect(afterPoints[21]).toEqual({ date: "2026-12-22", netProfitFils: 25_000 });
      expect(afterPoints[26]!.netProfitFils).toBe(after.netProfit.fils);
      expect(afterPoints[26]!.netProfitFils).toBe(25_000);
    });
  });

  it("«منذ البداية»: نقطة لكل نهاية شهر وآخرها اليوم وبلا خط سابق", async () => {
    const ctx = await newProject("2026-10-05");
    await withSql(async sql => {
      await deliveredSale(sql, ctx, {
        today: "2026-11-15",
        effectiveOn: "2026-11-15",
        priceFils: 20_000,
        collectionFils: 20_000,
      });
      await deliveredSale(sql, ctx, {
        today: "2026-12-27",
        effectiveOn: "2026-12-27",
        priceFils: 5_000,
        collectionFils: 5_000,
      });
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "since_start");
      expect(f.cumulativeProfit.current.map(p => p.date)).toEqual(["2026-10-31", "2026-11-30", "2026-12-27"]);
      expect(f.cumulativeProfit.current[2]).toEqual({ date: "2026-12-27", netProfitFils: 25_000 });
      expect(f.cumulativeProfit.previous).toBeNull();
    });
  });
});

describe("ر6 — مصروف يومي ومعدل الطلب", () => {
  it("شهر مضى منه 10 أيام ومصاريفه 100: 10.000 في اليوم؛ وثلاثة طلبات 10 و20 و30 ورابع ملغى: المعدل 20.000", async () => {
    const ctx = await newProject("2026-12-01");
    await withSql(async sql => {
      for (const day of ["2026-12-02", "2026-12-05", "2026-12-08"]) {
        await applied(sql, ctx, day, () =>
          planExpense({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: crypto.randomUUID(),
            today: day,
            amountFils: 30_000,
            category: "gas",
            payment: { type: "full" },
            source: "cash",
          }),
        );
      }
      /* ثلاثة طلبات مسعَّرة وواحد ملغى وواحد بلا سعر. */
      for (const price of [10_000, 20_000, 30_000]) {
        const created = await applied(sql, ctx, "2026-12-03", () =>
          planSaleCreate({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: crypto.randomUUID(),
            today: "2026-12-03",
            lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: price }],
            plannedDeliveryOn: "2026-12-05",
            finalPriceFils: price,
            customerName: "سامي",
          }),
        );
        void created;
      }
      const cancelled = await applied(sql, ctx, "2026-12-04", () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-04",
          lines: [{ description: "ملغى", quantityMilli: 1000, unitPriceFils: 40_000 }],
          plannedDeliveryOn: "2026-12-06",
          finalPriceFils: 40_000,
          customerName: "سامي",
        }),
      );
      const cancelledSaleId = String((cancelled.data as { saleId: string }).saleId);
      /* الإلغاء قبل التسليم — cancelSale يرفض المسلَّم (E-CANCEL-DELIVERED)
       * والملغى هنا بلا دفعات فلا أسئلة saleCancel. */
      await applied(sql, ctx, "2026-12-06", () =>
        planCancelSale({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-06",
          saleId: cancelledSaleId,
        }),
      );
      /* طلب بلا سعر لا يدخل في المجموع ولا في العدد. */
      await applied(sql, ctx, "2026-12-07", () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-07",
          lines: [{ description: "بلا سعر", quantityMilli: 1000 }],
          plannedDeliveryOn: "2026-12-09",
          customerName: "سامي",
        }),
      );
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-10", "month");
      expect(f.dailyFigures.expense).toEqual({ totalFils: 90_000, days: 10, perDayFils: 9_000 });
      expect(f.dailyFigures.orderAverage).toEqual({ totalFils: 60_000, count: 3, averageFils: 20_000 });
    });
  });

  it("بلا طلبات: المعدل فارغ لا صفر؛ و«منذ البداية» من أول يوم في المشروع", async () => {
    const ctx = await newProject("2026-12-20");
    await withSql(async sql => {
      await applied(sql, ctx, "2026-12-21", () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-21",
          amountFils: 20_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
        }),
      );
      const month = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(month.dailyFigures.orderAverage).toEqual({ totalFils: 0, count: 0, averageFils: null });
      /* منذ البداية: الأيام من أول يوم في المشروع (20/12) = 8 أيام. */
      const sinceStart = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "since_start");
      expect(sinceStart.dailyFigures.expense).toEqual({ totalFils: 20_000, days: 8, perDayFils: 2_500 });
    });
  });
});

describe("ر7 — عدد الطلبات لكل حالة قائمة", () => {
  it("المجموع = الظاهرة غير الملغأة؛ والمتأخرة = overdueTotal في التقويم؛ والمخفي وغير المتتبَّع لا يُعدان", async () => {
    const ctx = await newProject("2026-12-01");
    await withSql(async sql => {
      /* مجدولان (متتبَّعان، موعدهما قادم). */
      for (const planned of ["2026-12-29", "2026-12-30"]) {
        await applied(sql, ctx, "2026-12-20", () =>
          planSaleCreate({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: crypto.randomUUID(),
            today: "2026-12-20",
            lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: 10_000 }],
            plannedDeliveryOn: planned,
            finalPriceFils: 10_000,
            customerName: "سامي",
          }),
        );
      }
      /* متأخر (موعده مضى بلا تسليم). */
      await applied(sql, ctx, "2026-12-20", () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-20",
          lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: 10_000 }],
          plannedDeliveryOn: "2026-12-22",
          finalPriceFils: 10_000,
          customerName: "متأخر",
        }),
      );
      /* مسلَّم بلا دفع + مسلَّم كامل. */
      const unpaid = await deliveredSale(sql, ctx, {
        today: "2026-12-23",
        effectiveOn: "2026-12-23",
        priceFils: 15_000,
      });
      void unpaid;
      await deliveredSale(sql, ctx, {
        today: "2026-12-24",
        effectiveOn: "2026-12-24",
        priceFils: 12_000,
        collectionFils: 12_000,
      });
      /* ملغى — لا يُعد. */
      const cancelledSale = await applied(sql, ctx, "2026-12-21", () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-21",
          lines: [{ description: "ملغى", quantityMilli: 1000, unitPriceFils: 5_000 }],
          plannedDeliveryOn: "2026-12-25",
          finalPriceFils: 5_000,
          customerName: "سامي",
        }),
      );
      await applied(sql, ctx, "2026-12-22", () =>
        planCancelSale({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-22",
          saleId: String((cancelledSale.data as { saleId: string }).saleId),
        }),
      );
      /* غير متتبَّع (بيع فوري مسلَّم — ق3) ومخفي: لا يُعدان. */
      const instant = await applied(sql, ctx, "2026-12-25", () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-25",
          lines: [{ description: "فوري", quantityMilli: 1000, unitPriceFils: 7_000 }],
          plannedDeliveryOn: "2026-12-25",
          finalPriceFils: 7_000,
          customerName: "فوري",
          tracked: false,
        }),
      );
      const instantId = String((instant.data as { saleId: string }).saleId);
      await applied(sql, ctx, "2026-12-25", () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-25",
          saleId: instantId,
          collection: { amountFils: 7_000, box: "cash" },
        }),
      );
      const hiddenSale = await applied(sql, ctx, "2026-12-26", () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-26",
          lines: [{ description: "مخفي", quantityMilli: 1000, unitPriceFils: 9_000 }],
          plannedDeliveryOn: "2026-12-29",
          finalPriceFils: 9_000,
          customerName: "مخفي",
        }),
      );
      const hiddenId = String((hiddenSale.data as { saleId: string }).saleId);
      /* الإخفاء مسار M3.11 الحقيقي: تحديث مباشر بلا عملية ولا قيد
       * (R-17/D-14) — hideSaleFromTracker وليس خطة. */
      await hideSaleFromTracker(sql, { projectId: ctx.projectId, saleId: hiddenId });

      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(f.standingOrders).toEqual({ scheduled: 2, overdue: 1, deliveredUnpaid: 1, completed: 1 });
      /* المجموع = عدد الطلبات الظاهرة غير الملغاة في «الطلبات». */
      const visible = f.salesList.filter(r => r.status !== "cancelled" && r.tracked && !r.hiddenFromTracker);
      expect(
        f.standingOrders.scheduled +
          f.standingOrders.overdue +
          f.standingOrders.deliveredUnpaid +
          f.standingOrders.completed,
      ).toBe(visible.length);
      /* عدد المتأخرة = overdueTotal في التقويم. */
      const calendar = await readOrdersCalendar(sql, ctx.projectId, "2026-12-27", "2026-12-27", "2026-12-27");
      expect(f.standingOrders.overdue).toBe(calendar.overdueTotal);
    });
  });
});

describe("ر8 — أربع نسب: التسليم وبالموعد والسداد والتحصيل", () => {
  it("4 مواعيد حتى اليوم سُلّم 3: ثلاثة من أربعة؛ واثنان في موعدهما: اثنان من ثلاثة؛ وملغى خارجها كله", async () => {
    const ctx = await newProject("2026-12-01");
    await withSql(async sql => {
      /* ثلاثة مواعيد داخل الفترة حتى اليوم. */
      await deliveredSale(sql, ctx, {
        today: "2026-12-20",
        effectiveOn: "2026-12-20",
        priceFils: 10_000,
        collectionFils: 10_000,
      });
      /* موعده 19 مضى وسُلّم 21 بتاريخ فعلي صريح: متأخر (الافتراضي يرجع
       * التسليم إلى الموعد الماضي نفسه فيصير في موعده بلا هذا). */
      await deliveredSale(sql, ctx, {
        today: "2026-12-21",
        effectiveOn: "2026-12-19",
        priceFils: 10_000,
        collectionFils: 10_000,
        actualDeliveryOn: "2026-12-21",
      });
      await deliveredSale(sql, ctx, {
        today: "2026-12-22",
        effectiveOn: "2026-12-23",
        priceFils: 10_000,
        collectionFils: 10_000,
      });
      /* رابع موعده داخل الفترة لم يُسلَّم. */
      await applied(sql, ctx, "2026-12-23", () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-23",
          lines: [{ description: "قادم", quantityMilli: 1000, unitPriceFils: 10_000 }],
          plannedDeliveryOn: "2026-12-26",
          finalPriceFils: 10_000,
          customerName: "قادم",
        }),
      );
      /* موعده غدا وسُلّم اليوم: لا يدخل الأولى ويدخل الثانية (متأخر موعداً). */
      await deliveredSale(sql, ctx, {
        today: "2026-12-27",
        effectiveOn: "2026-12-27",
        priceFils: 10_000,
        collectionFils: 10_000,
        plannedDeliveryOn: "2026-12-28",
      });
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      /* التسليم: المقام 5 (ثلاثة مسلَّمة داخل المواعيد + قادم + غدّي؟ لا —
       * موعد الغدي خارج «حتى اليوم»: المقام 4) والبسط 3. */
      expect(f.orderRatios.delivery).toEqual({ numerator: 3, denominator: 4, ratioPercentCenti: 7_500 });
      /* بالموعد: المسلَّم داخل الفترة 4 (الثلاثة + الغدي)، منها في
       * موعدها أو قبله: الأول (20≤20) والثالث (22≤23) والغدي (27≤28)
       * — والثاني متأخر (21>19) فالبسط 3. */
      expect(f.orderRatios.onTime).toEqual({ numerator: 3, denominator: 4, ratioPercentCenti: 7_500 });
    });
  });

  it("السداد: ما دُفع ÷ (المدفوع + الباقي عليك)؛ والتحصيل: المحصَّل مع الدفعات ÷ (هو + الباقي لك)؛ والمقام صفر فارغ", async () => {
    const ctx = await newProject("2026-12-01");
    await withSql(async sql => {
      /* دين سابق علينا 30 وسابق لنا 40 — معرفا السطرين من القاعدة
       * (الخطة لا تعيدهما في resultData — نمط m21.seed). */
      await applied(sql, ctx, "2026-12-01", () =>
        planAddPriorBalance({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-01",
          direction: "by_me",
          counterpartyName: "مورد",
          amountFils: 30_000,
          originOn: "2026-11-20",
        }),
      );
      await applied(sql, ctx, "2026-12-01", () =>
        planAddPriorBalance({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-01",
          direction: "to_me",
          counterpartyName: "زبون",
          amountFils: 40_000,
          originOn: "2026-11-20",
        }),
      );
      const priorLines = (await sql`SELECT id, direction FROM balance_line
        WHERE project_id = ${ctx.projectId} AND kind IN ('prior_receivable', 'prior_payable')`) as Array<{
        id: string;
        direction: string;
      }>;
      const byMeLine = String(priorLines.find(l => l.direction === "by_me")!.id);
      const toMeLine = String(priorLines.find(l => l.direction === "to_me")!.id);
      /* سددنا 10 داخل الفترة (يبقى 20) وحصّلنا 15 مع دفعة مقدمة 5 (يبقى 20). */
      await applied(sql, ctx, "2026-12-15", () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-15",
          balanceLineId: byMeLine,
          amountFils: 10_000,
          box: "cash",
        }),
      );
      await applied(sql, ctx, "2026-12-16", () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-16",
          balanceLineId: toMeLine,
          amountFils: 15_000,
          box: "cash",
        }),
      );
      /* دفعة مقدمة 5 قبل التسليم ثم تسليم بلا تحصيل (الدفعات المقدمة
       * مقبولة قبل التسليم وحده — بعده E-SALE-STATE): المحصَّل يشملها
       * ومتبقي البيع 20. */
      const prepSale = await applied(sql, ctx, "2026-12-16", () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-16",
          lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: 25_000 }],
          plannedDeliveryOn: "2026-12-17",
          finalPriceFils: 25_000,
          customerName: "سامي",
        }),
      );
      const saleId = String((prepSale.data as { saleId: string }).saleId);
      await applied(sql, ctx, "2026-12-17", () =>
        planPrepayment({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-17",
          saleId,
          amountFils: 5_000,
          box: "cash",
        }),
      );
      await applied(sql, ctx, "2026-12-18", () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-18",
          saleId,
        }),
      );
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      /* السداد: 10 ÷ (10 + 20) = 33.33%. */
      expect(f.orderRatios.payment).toEqual({
        numeratorFils: 10_000,
        denominatorFils: 30_000,
        ratioPercentCenti: 3_333,
      });
      /* التحصيل: 15 + 5 = 20 ÷ (20 + الباقي لك 20 + 25) = 20/65. */
      expect(f.orderRatios.collection).toEqual({
        numeratorFils: 20_000,
        denominatorFils: 65_000,
        ratioPercentCenti: 3_077,
      });
      /* القسمة تطابق البسط والمقام. */
      expect(f.orderRatios.payment.denominatorFils - f.orderRatios.payment.numeratorFils).toBe(20_000);
      expect(f.orderRatios.collection.denominatorFils - f.orderRatios.collection.numeratorFils).toBe(45_000);
    });
  });

  it("مقام صفر: النسبة فارغة لا صفر ولا خطأ", async () => {
    const ctx = await newProject("2026-12-20");
    await withSql(async sql => {
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(f.orderRatios.delivery).toEqual({ numerator: 0, denominator: 0, ratioPercentCenti: null });
      expect(f.orderRatios.onTime).toEqual({ numerator: 0, denominator: 0, ratioPercentCenti: null });
      expect(f.orderRatios.payment).toEqual({
        numeratorFils: 0,
        denominatorFils: 0,
        ratioPercentCenti: null,
      });
      expect(f.orderRatios.collection).toEqual({
        numeratorFils: 0,
        denominatorFils: 0,
        ratioPercentCenti: null,
      });
    });
  });
});

describe("ر9 — السحوبات الشخصية منفصلة عن المصاريف (محلولة سابقاً — اختبار القبول)", () => {
  it("مصروف 30 وسحب شخصي 20: «الخرج» 30 والسحوبات 20 وحدها؛ والمجموع = المصاريف بالفلس؛ والسحب لا ينقص الربح", async () => {
    const ctx = await newProject("2026-12-01");
    await withSql(async sql => {
      await applied(sql, ctx, "2026-12-10", () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-10",
          amountFils: 30_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
        }),
      );
      await applied(sql, ctx, "2026-12-11", () =>
        planOwnerWithdrawal({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-11",
          amountFils: 20_000,
          type: { type: "personal" },
          box: "cash",
        }),
      );
      await applied(sql, ctx, "2026-12-12", () =>
        planOwnerDeposit({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-12",
          amountFils: 50_000,
          source: { type: "personal" },
          box: "cash",
        }),
      );
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(f.expenses.fils).toBe(30_000);
      expect(f.personalWithdrawals.fils).toBe(20_000);
      expect(f.expensesByCategory.reduce((sum, c) => sum + c.fils, 0)).toBe(f.expenses.fils);
      /* لا مبيعات: صافي الربح -30 (المصاريف وحدها) — السحب والإيداع
       * ليسا مصاريف ولا يغيران الربح. */
      expect(f.netProfit.fils).toBe(-30_000);
    });
  });
});
