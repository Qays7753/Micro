/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير الطلبات والمنتجات
 * وبعض حالة المشروع على المشروع الثابت (جدول قيوده في رأس
 * `ask.figures.seed.ts`) — كل رقم محسوب يدوياً في التعليق فوقه. «اليوم» 2027-01-15.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type postgres from "postgres";
import type { AskFigureAnswer, AskFigureRequest, AskReportName } from "../../../../src/domain/ask/index.js";
import { createPaymentSchedule } from "../application/manage/paymentSchedules.js";
import { saveProduct } from "../application/manage/products.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient } from "./manage.v2.helpers.ts";
import { answerAskRequests } from "../application/ask/figures/askFigures.js";
import {
  beginAskSeed,
  deliverAskSale,
  type AskApplied,
  type AskSeedContext,
} from "./ask.figures.seedContext.ts";
import { ASK_TODAY, seedAskProject, type AskSeed } from "./ask.figures.seed.js";

let worker: WorkerInstance;
let dbUrl = "";
const MONTH = { kind: "month", from: "2027-01-01", to: "2027-01-31" } as const;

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

const report = (name: AskReportName, extra: Record<string, unknown> = {}): AskFigureRequest => ({
  type: "report",
  report: name,
  ...extra,
});
async function reports(
  sql: postgres.Sql,
  projectId: string,
  requests: AskFigureRequest[],
): Promise<AskFigureAnswer[]> {
  return answerAskRequests(sql, projectId, ASK_TODAY, requests);
}
const amount = (a: AskFigureAnswer) => (a.value === null ? null : a.value.amount);
/** تطبيق مخطط بالطريقة نفسها في البذر. */
const appliedOf =
  (sql: postgres.Sql) =>
  async (make: () => unknown): Promise<AskApplied> =>
    resultOf(await runPlan(sql, () => make() as never), "applied");

let seed: AskSeed;
/** مشروع بلا مواعيد شهرية — لحالة النقص في تغطية المصاريف. */
let bare: string;
/** مشروع مسجَّل 6 أيام فقط (يبدأ 2027-01-10) بموعد شهري — أقل من 28 يوماً. */
let young: string;
/** مشروع بيع فيه كثير من المنتج بلا تكلفة — يغطي أقل من نصف المبيعات. */
let uncosted: string;

describe("أ3 — تقارير الطلبات والمنتجات والحالة", () => {
  beforeAll(async () => {
    await withSql(async sql => {
      seed = await seedAskProject(sql);
      bare = (await beginAskSeed(sql)).projectId;
      const y = await beginAskSeed(sql, { startOn: "2027-01-10" });
      await createPaymentSchedule(sql, {
        projectId: y.projectId,
        scheduleId: crypto.randomUUID(),
        name: "اشتراك",
        amountFils: 1_000,
        firstDueOn: "2027-01-01",
        repeat: "monthly",
        category: "subscriptions",
      });
      young = y.projectId;
      const u = await seedAskProject(sql);
      const applied = appliedOf(sql);
      for (let i = 0; i < 25; i += 1) {
        const created = await applied(() =>
          planSaleCreate({
            projectId: u.projectId,
            createdByAccountId: u.owner,
            requestId: crypto.randomUUID(),
            today: ASK_TODAY,
            lines: [
              { description: "كيك", productId: u.products.nocost, quantityMilli: 1000, unitPriceFils: 1_500 },
            ],
            plannedDeliveryOn: ASK_TODAY,
            finalPriceFils: 1_500,
            customerName: "عميل يوم",
          }),
        );
        await applied(() =>
          planDeliver({
            projectId: u.projectId,
            createdByAccountId: u.owner,
            requestId: crypto.randomUUID(),
            today: ASK_TODAY,
            saleId: String((created.data as { saleId: string }).saleId),
            collection: { amountFils: 1_500, box: "cash" },
          }),
        );
      }
      uncosted = u.projectId;
    });
  });

  it("break_even: المصاريف الثابتة ÷ هامش السعر", async () => {
    await withSql(async sql => {
      /* الثابتة: اشتراك 1.000 شهرياً (الرخصة مرة واحدة لا تدخل).
       * المسلَّم في آخر 90 يوماً: 5.000 + 3.500 + 6.000 + 2.500 + 3.000 + 2.000 +
       *   8.000 + 2.500 = 32.500؛ منها المكلفة كلها (بلا س4) = 29.500 وتكلفتها
       *   1.000 + 800 + 1.200 + 500 + 400 + 1.600 + 500 = 6.000.
       * الهامش = (29.500 − 6.000) ÷ 29.500 = 79.66% → 7.966 بالمئات.
       * المبيعات اللازمة = 1.000 ÷ 0.7966 = 1.255.33 → 1.255. مبيعات الشهر حتى
       *   اليوم الصافية 14.500. */
      const [a] = await reports(sql, seed.projectId, [report("break_even")]);
      expect(a.status).toBe("ok");
      expect(a.facts).toEqual({
        fixedCostsFils: 1_000,
        marginCenti: 7_966,
        salesNeededFils: 1_255,
        salesSoFarFils: 14_500,
      });
      expect(amount(a)).toBe(1_255);
      expect(a.period).toEqual(MONTH);
    });
  });

  it("break_even: لا مواعيد شهرية، أو أقل من 28 يوماً، أو المنتجات بلا تكلفة تغطي أكثر من نصف المبيعات — «غير معروف» بسببها", async () => {
    await withSql(async sql => {
      const [bareAnswer] = await reports(sql, bare, [report("break_even")]);
      expect(bareAnswer.status).toBe("unknown");
      expect(bareAnswer.facts).toEqual({
        fixedCostsFils: 0,
        marginCenti: null,
        salesNeededFils: null,
        salesSoFarFils: 0,
      });
      expect(bareAnswer.gaps).toContainEqual({ kind: "no_monthly_payments" });
      /* مشروع أول قيده 2027-01-10: 6 أيام مسجَّلة. */
      const [youngAnswer] = await reports(sql, young, [report("break_even")]);
      expect(youngAnswer.status).toBe("unknown");
      expect(youngAnswer.facts).toMatchObject({ fixedCostsFils: 1_000, salesNeededFils: null });
      expect(youngAnswer.gaps).toContainEqual({ kind: "too_few_days", days: 6 });
      /* 25 بيعاً بلا تكلفة (37.500) + س4 (3.000): المسعَّر 70.000 والمكلف
       * 29.500، و29.500 × 2 = 59.000 < 70.000؛ الطلبات بلا تكلفة 26. */
      const [u] = await reports(sql, uncosted, [report("break_even")]);
      expect(u.status).toBe("unknown");
      expect(u.gaps).toContainEqual({ kind: "products_without_cost", count: 26 });
      expect(u.facts).toMatchObject({ fixedCostsFils: 1_000, salesNeededFils: null });
    });
  });

  it("ads_and_sales: الإعلانات والمبيعات هذا الشهر وفي الأيام نفسها من السابق", async () => {
    await withSql(async sql => {
      const s = await seedAskProject(sql);
      const applied = appliedOf(sql);
      const ads = (today: string, amountFils: number) => () =>
        planExpense({
          projectId: s.projectId,
          createdByAccountId: s.owner,
          requestId: crypto.randomUUID(),
          today,
          amountFils,
          category: "ads",
          payment: { type: "full" },
          source: "cash",
        });
      await applied(ads("2026-12-05", 500));
      await applied(ads("2027-01-10", 300));
      /* إعلانات يناير 300؛ الفترة السابقة (1–15/12): إعلان 5/12 = 500.
       * مبيعات يناير حتى اليوم 15.500 (س4 3.000 + س9 2.000 + س5 8.000 + س6
       * 2.500)؛ 1–15/12: س1 5.000 + س8 3.500 = 8.500. */
      const [a] = await reports(sql, s.projectId, [report("ads_and_sales")]);
      expect(a.facts).toEqual({
        adsFils: 300,
        previousAdsFils: 500,
        salesFils: 15_500,
        previousSalesFils: 8_500,
      });
      expect(amount(a)).toBe(300);
      expect(a.itemsCount).toBe(2);
      expect(a.period).toEqual(MONTH);
      /* بلا إعلانات: صفر. */
      const [b] = await reports(sql, seed.projectId, [report("ads_and_sales")]);
      expect(b.facts).toEqual({
        adsFils: 0,
        previousAdsFils: 0,
        salesFils: 15_500,
        previousSalesFils: 8_500,
      });
    });
  });

  it("day_agenda: طلبات اليوم ودفعاته؛ ومن اليوم حتى آخر الشهر", async () => {
    await withSql(async sql => {
      const [today] = await reports(sql, seed.projectId, [report("day_agenda")]);
      expect(today.facts).toEqual({ ordersCount: 0, ordersFils: 0, paymentsCount: 0, paymentsFils: 0 });
      expect(today.period).toEqual({ kind: "day", from: "2027-01-15", to: "2027-01-15" });
      /* من اليوم: طلب س7 (20/1) 4.000؛ دفعات: مخبز 2.500 (20/1) + رخصة 15.000 (25/1). */
      const [rest] = await reports(sql, seed.projectId, [
        report("day_agenda", { period: { kind: "range", from: "2027-01-15", to: "2027-01-31" } }),
      ]);
      expect(rest.facts).toEqual({
        ordersCount: 1,
        ordersFils: 4_000,
        paymentsCount: 2,
        paymentsFils: 17_500,
      });
      expect(amount(rest)).toBe(4_000);
      expect(rest.itemsCount).toBe(3);
      expect(rest.rows.map(r => [r.on, r.value.amount])).toEqual([
        ["2027-01-20", 4_000],
        ["2027-01-20", 2_500],
        ["2027-01-25", 15_000],
      ]);
      expect(rest.rows[0]?.open).toEqual({ kind: "order", id: seed.saleIds.s7 });
    });
  });

  it("order_status: برقم الطلب أو بالاسم — السعر والمدفوع والمتبقي", async () => {
    await withSql(async sql => {
      /* أرقام الطلبات بالتسلسل من 1001: س5 = 1008 (8.000، دفع 5.000)، س7 = 1009
       * (4.000، مقدمة 1.000، غير مسلَّم). */
      const [s5, s7, byName] = await reports(sql, seed.projectId, [
        report("order_status", { params: { orderNumber: 1008 } }),
        report("order_status", { params: { orderNumber: 1009 } }),
        report("order_status", { params: { personName: "هلا" } }),
      ]);
      expect(s5.facts).toEqual({
        orderNumber: 1008,
        plannedOn: "2027-01-08",
        deliveredOn: "2027-01-08",
        priceFils: 8_000,
        paidFils: 5_000,
        leftFils: 3_000,
      });
      expect(amount(s5)).toBe(3_000);
      expect(s7.facts).toEqual({
        orderNumber: 1009,
        plannedOn: "2027-01-20",
        deliveredOn: null,
        priceFils: 4_000,
        paidFils: 1_000,
        leftFils: 3_000,
      });
      expect(byName.facts).toEqual(s7.facts);
      expect(s5.period).toBeNull();
    });
  });

  it("order_status: رقم مجهول «غير موجود»، وبلا رقم ولا اسم: طلب المدخل", async () => {
    await withSql(async sql => {
      const [none, missing] = await reports(sql, seed.projectId, [
        report("order_status", { params: { orderNumber: 9999 } }),
        report("order_status"),
      ]);
      expect(none.status).toBe("not_found");
      expect(none.facts).toEqual({
        orderNumber: null,
        plannedOn: null,
        deliveredOn: null,
        priceFils: null,
        paidFils: null,
        leftFils: null,
      });
      expect(amount(none)).toBeNull();
      expect(missing.status).toBe("needs_input");
      expect(missing.missing).toEqual(["orderNumber"]);
    });
  });

  it("popular_low_profit: ربح الوحدة أقل من 20% من سعره بين أكثر 5 مبيعاً؛ بلا تكلفة لا يدخل ويُذكر", async () => {
    await withSql(async sql => {
      /* يناير: فانيليا ربح 1.600/2.000 (80%)، شوكولاتة 2.000/2.500 (80%)؛
       * «بدون تكلفة» لا يدخل ويُذكر. */
      const [a] = await reports(sql, seed.projectId, [report("popular_low_profit")]);
      expect(a.facts).toEqual({ withoutCostCount: 1 });
      expect(amount(a)).toBe(0);
      expect(a.value?.unit).toBe("count");
      expect(a.rows).toEqual([]);
      /* منتج ربح وحدته 100 من سعر 1.000 (10%) بيع 3 وحدات اليوم (مشروع
       * مستقل حتى لا يدخل المنتج الجديد في بقية الاختبارات). */
      const own = await seedAskProject(sql);
      const cheap = crypto.randomUUID();
      await saveProduct(sql, {
        projectId: own.projectId,
        productId: cheap,
        name: "كيك رخيص",
        unitPriceFils: 1_000,
        components: [{ name: "دقيق", costFils: 900 }],
      });
      const c: AskSeedContext = {
        projectId: own.projectId,
        owner: own.owner,
        applied: appliedOf(sql),
        rid: () => crypto.randomUUID(),
        ctx: { projectId: own.projectId, createdByAccountId: own.owner },
        P: own.products,
      };
      await deliverAskSale(c, {
        day: ASK_TODAY,
        customer: "عميل",
        product: cheap,
        quantity: 3,
        price: 1_000,
        collection: { amountFils: 3_000, box: "cash" },
      });
      const [b] = await reports(sql, own.projectId, [report("popular_low_profit")]);
      expect(b.facts).toEqual({ withoutCostCount: 1 });
      expect(amount(b)).toBe(1);
      expect(b.rows.map(r => [r.key, r.label, r.value.amount])).toEqual([[cheap, "كيك رخيص", 100]]);
    });
  });

  it("unsold_products: فعّال أُضيف قبل أكثر من 30 يوماً ولم يُبع في آخر 30 يوماً", async () => {
    await withSql(async sql => {
      const s = await seedAskProject(sql);
      /* منتجات المشروع الثلاثة بيعت في آخر 30 يوماً. */
      const [a] = await reports(sql, s.projectId, [report("unsold_products")]);
      expect(a.facts).toEqual({ productsCount: 0 });
      expect(amount(a)).toBe(0);
      /* منتج جديد أُضيف (بتاريخ إنشائه) 2026-11-01 ولم يُبع. */
      const stale = crypto.randomUUID();
      await saveProduct(sql, {
        projectId: s.projectId,
        productId: stale,
        name: "كيك قديم",
        unitPriceFils: 1_000,
      });
      await sql`UPDATE product SET created_at = '2026-11-01 06:00:00+00' WHERE id = ${stale}`;
      const [b] = await reports(sql, s.projectId, [report("unsold_products")]);
      expect(b.facts).toEqual({ productsCount: 1 });
      expect(amount(b)).toBe(1);
      expect(b.rows.map(r => [r.key, r.label])).toEqual([[stale, "كيك قديم"]]);
      expect(b.period).toEqual({ kind: "range", from: "2026-12-17", to: ASK_TODAY });
    });
  });

  it("products_without_cost وcomponent_usage: الفعّالة بلا تكلفة، والفعّالة التي تستعمل مكوّناً", async () => {
    await withSql(async sql => {
      const [a, b, missing] = await reports(sql, seed.projectId, [
        report("products_without_cost"),
        report("component_usage", { params: { componentName: "دقيق" } }),
        report("component_usage"),
      ]);
      expect(a.facts).toEqual({ productsCount: 1 });
      expect(a.rows.map(r => [r.key, r.label])).toEqual([[seed.products.nocost, "كيك بدون تكلفة"]]);
      /* «دقيق» في شوكولاتة وفانيليا. */
      expect(b.facts).toEqual({ productsCount: 2 });
      expect(amount(b)).toBe(2);
      expect(b.rows.map(r => r.key).sort()).toEqual([seed.products.chocolate, seed.products.vanilla].sort());
      expect(missing.status).toBe("needs_input");
      expect(missing.missing).toEqual(["componentName"]);
    });
  });

  it("what_if_component: التكلفة الجديدة والربح بعدها — تجربة لا تُحفظ", async () => {
    await withSql(async sql => {
      /* شوكولاتة: 500 − 300 (دقيق) + 400 = 600؛ الربح 2.500 − 600 = 1.900.
       * «سكر» في شوكولاتة وحدها: 500 − 200 + 250 = 550 → 1.950.
       * فانيليا: 400 − 300 + 400 = 500 → 2.000 − 500 = 1.500. */
      const [choc, sugar, van, need, nocost] = await reports(sql, seed.projectId, [
        report("what_if_component", {
          params: { componentName: "دقيق", newPriceFils: 400, productId: seed.products.chocolate },
        }),
        report("what_if_component", { params: { componentName: "سكر", newPriceFils: 250 } }),
        report("what_if_component", {
          params: { componentName: "دقيق", newPriceFils: 400, productId: seed.products.vanilla },
        }),
        report("what_if_component", { params: { componentName: "دقيق", newPriceFils: 400 } }),
        report("what_if_component", {
          params: { componentName: "دقيق", newPriceFils: 400, productId: seed.products.nocost },
        }),
      ]);
      expect(choc.facts).toEqual({
        currentCostFils: 500,
        newCostFils: 600,
        priceFils: 2_500,
        currentProfitFils: 2_000,
        newProfitFils: 1_900,
      });
      expect(amount(choc)).toBe(1_900);
      expect(sugar.facts).toMatchObject({ newCostFils: 550, newProfitFils: 1_950 });
      expect(van.facts).toMatchObject({ newCostFils: 500, newProfitFils: 1_500 });
      /* «دقيق» في منتجين: يلزم المنتج. */
      expect(need.status).toBe("needs_input");
      expect(need.missing).toEqual(["productId"]);
      expect(nocost.status).toBe("unknown");
      expect(nocost.gaps).toContainEqual({ kind: "products_without_cost", count: 1 });
    });
  });

  it("what_if_price وsuggested_price: السعر الجديد − التكلفة، والتكلفة × (1 + النسبة) بتقريب أعلى 0.050", async () => {
    await withSql(async sql => {
      /* شوكولاتة (تكلفة 500): 2.000 − 500 = 1.500. بزيادة 30%: 500 × 1.3 = 650.
       * فانيليا (تكلفة 400) بزيادة 10%: 440 → أعلى 0.050 = 450. */
      const [price, priceNocost, priceMissing, sug, sugVan, sugNocost] = await reports(sql, seed.projectId, [
        report("what_if_price", { params: { productId: seed.products.chocolate, newPriceFils: 2_000 } }),
        report("what_if_price", { params: { productId: seed.products.nocost, newPriceFils: 2_000 } }),
        report("what_if_price", { params: { productId: seed.products.chocolate } }),
        report("suggested_price", { params: { productId: seed.products.chocolate, markupCenti: 3_000 } }),
        report("suggested_price", { params: { productId: seed.products.vanilla, markupCenti: 1_000 } }),
        report("suggested_price", { params: { productId: seed.products.nocost, markupCenti: 3_000 } }),
      ]);
      expect(price.facts).toEqual({
        currentPriceFils: 2_500,
        newPriceFils: 2_000,
        costFils: 500,
        currentProfitFils: 2_000,
        newProfitFils: 1_500,
      });
      expect(amount(price)).toBe(1_500);
      expect(priceNocost.status).toBe("unknown");
      expect(priceNocost.gaps).toContainEqual({ kind: "products_without_cost", count: 1 });
      expect(priceMissing.missing).toEqual(["newPriceFils"]);
      expect(sug.facts).toEqual({ costFils: 500, markupCenti: 3_000, priceFils: 650 });
      expect(amount(sug)).toBe(650);
      expect(sugVan.facts).toEqual({ costFils: 400, markupCenti: 1_000, priceFils: 450 });
      expect(sugNocost.status).toBe("unknown");
    });
  });

  it("bulk_sale: الكمية × (المعروض − التكلفة) ومقارنته بالسعر المعتاد", async () => {
    await withSql(async sql => {
      /* 3 × (2.000 − 500) = 4.500؛ بالسعر المعتاد 3 × (2.500 − 500) = 6.000. */
      const [a, b, c, d] = await reports(sql, seed.projectId, [
        report("bulk_sale", {
          params: { productId: seed.products.chocolate, quantityMilli: 3000, newPriceFils: 2_000 },
        }),
        report("bulk_sale", {
          params: { productId: seed.products.nocost, quantityMilli: 3000, newPriceFils: 1_000 },
        }),
        report("bulk_sale", {
          params: { productId: crypto.randomUUID(), quantityMilli: 3000, newPriceFils: 1_000 },
        }),
        report("bulk_sale", { params: { quantityMilli: 3000 } }),
      ]);
      expect(a.facts).toEqual({
        quantityMilli: 3000,
        offeredPriceFils: 2_000,
        usualPriceFils: 2_500,
        unitCostFils: 500,
        profitFils: 4_500,
        usualProfitFils: 6_000,
      });
      expect(amount(a)).toBe(4_500);
      expect(b.status).toBe("unknown");
      expect(c.status).toBe("not_found");
      expect(d.status).toBe("needs_input");
      expect(d.missing).toEqual(["productId", "newPriceFils"]);
    });
  });
});
