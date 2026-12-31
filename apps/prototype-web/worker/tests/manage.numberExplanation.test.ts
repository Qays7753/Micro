/**
 * ش1 acceptance في الخادم (أمر المالك 31/12/2026 — سبب تغيّر الربح، DOC-074):
 * الحقل `profitExplanation` في استجابة وحدة القراءة الواحدة (computeManageFigures)
 * — جمل بمفاتيحها ومعاملاتها الجاهزة بنص الخادم (تنسيق قائمة الدخل)، أو null.
 *
 *  - عامل على مشروع حقيقي: ربح 50 صار 38، والمبيعات زادت 5، والمصاريف زادت
 *    17 منها «مواد وتغليف» 12 → «انخفض صافي الربح 12.000 د»، «السبب الأكبر:
 *    ارتفاع المصاريف 17.000 د، وأبرزها: مواد وتغليف»، «في المقابل، ارتفعت
 *    المبيعات 5.000 د»؛ وكل قيمة موجودة في الاستجابة كما كانت (لا معادلة
 *    ولا قيمة حقل موجود تغيّر).
 *  - null: لا مقارنة («منذ البداية»، مشروع بدأ بعد أول الفترة السابقة)،
 *    الفترة السابقة أو الحالية بلا مبيعات ولا مصاريف ولا مرتجعات، غياب
 *    غير مكتمل في إحدى الفترتين؛ ورصيد افتتاحي مجهول وحده لا يمنع الشرح.
 *  - أيام المقارنة: العدد الفعلي لأيام الفترة السابقة (27 من الشهر الماضي؛
 *    31 آذار ↔ كل شباط 28).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import type { OperationPlan } from "../../../../src/domain/manage/operations/support.js";
import { computeManageFigures } from "../application/manage/readModel.js";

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

async function newProject(today: string, unknownOpening = false): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `px-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today,
      boxes: [{ kind: "cash", opening: unknownOpening ? { unknown: true } : { openingFils: 200_000 } }],
    }),
  );
  return { projectId, owner };
}

async function applied(make: () => OperationPlan) {
  return resultOf(await withSql(sql => runPlan(sql, make)), "applied");
}

/** بيع مسلَّم ومحصَّل بالكامل بتاريخ فعلي صريح. */
async function deliveredSale(
  ctx: Ctx,
  input: { today: string; effectiveOn: string; priceFils: number },
): Promise<string> {
  const created = await applied(() =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: crypto.randomUUID(),
      today: input.today,
      lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: input.priceFils }],
      plannedDeliveryOn: input.effectiveOn,
      finalPriceFils: input.priceFils,
      customerName: "سامي",
    }),
  );
  const saleId = String((created.data as { saleId: string }).saleId);
  await applied(() =>
    planDeliver({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: crypto.randomUUID(),
      today: input.today,
      saleId,
      actualDeliveryOn: input.effectiveOn,
      collection: { amountFils: input.priceFils, box: "cash" },
    }),
  );
  return saleId;
}

async function expense(
  ctx: Ctx,
  input: { today: string; amountFils: number; category: string },
): Promise<void> {
  await applied(() =>
    planExpense({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: crypto.randomUUID(),
      today: input.today,
      amountFils: input.amountFils,
      category: input.category,
      payment: { type: "full" },
      source: "cash",
    }),
  );
}

describe("ش1 — profitExplanation في استجابة الخادم", () => {
  it("مشروع حقيقي: ربح 50 صار 38 — المبيعات زادت 5 والمصاريف زادت 17 منها «مواد وتغليف» 12 — بنص قائمة الدخل", async () => {
    const ctx = await newProject("2026-11-01");
    await withSql(async sql => {
      /* الماضية (أول 27 يوماً من تشرين الثاني): مبيعات 100 ومواد 50 → ربح 50. */
      await deliveredSale(ctx, { today: "2026-11-20", effectiveOn: "2026-11-20", priceFils: 100_000 });
      await expense(ctx, { today: "2026-11-21", amountFils: 50_000, category: "materials_packaging" });
      /* الحالية (كانون الأول): مبيعات 105، مواد 62 وغاز 5 → ربح 38. */
      await deliveredSale(ctx, { today: "2026-12-20", effectiveOn: "2026-12-20", priceFils: 105_000 });
      await expense(ctx, { today: "2026-12-21", amountFils: 62_000, category: "materials_packaging" });
      await expense(ctx, { today: "2026-12-22", amountFils: 5_000, category: "gas" });
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(f.profitExplanation).toEqual([
        { key: "px.profit_down", params: { amount: "12.000 د" } },
        {
          key: "px.cause_expenses_up_category",
          params: { amount: "17.000 د", category: "materials_packaging" },
        },
        { key: "px.despite_sales_up", params: { amount: "5.000 د" } },
      ]);
      expect(f.profitExplanationDays).toBe(27);
      /* لا تغيير في أي قيمة موجودة: قائمة الدخل والمقارنة كما كانت. */
      expect(f.sales).toMatchObject({ fils: 105_000, text: "105.000 د" });
      expect(f.expenses).toMatchObject({ fils: 67_000, text: "67.000 د" });
      expect(f.netProfit).toMatchObject({ fils: 38_000, text: "38.000 د" });
      expect(f.periodComparison).not.toBeNull();
      /* النسبة −24% ×100 = −2400. */
      expect(f.periodComparison!.netProfit).toEqual({
        currentFils: 38_000,
        previousFils: 50_000,
        changePercentCenti: -2_400,
      });
      expect(f.flags).toEqual({ newUser: false, incompletePeriod: false, unknownBalance: false });
    });
  });

  it("مرتجع في الفترة الحالية: يظهر كعامل «المرتجعات والخصومات» بنص الخادم", async () => {
    const ctx = await newProject("2026-11-01");
    await withSql(async sql => {
      await deliveredSale(ctx, { today: "2026-11-20", effectiveOn: "2026-11-20", priceFils: 100_000 });
      const sale = await deliveredSale(ctx, {
        today: "2026-12-20",
        effectiveOn: "2026-12-20",
        priceFils: 100_000,
      });
      await applied(() =>
        planReturn({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-21",
          saleId: sale,
          amountFils: 20_000,
          refund: { mode: "later" },
        }),
      );
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(f.profitExplanation).toEqual([
        { key: "px.profit_down", params: { amount: "20.000 د" } },
        { key: "px.cause_returns_up", params: { amount: "20.000 د" } },
      ]);
    });
  });

  it("«منذ البداية» بلا مقارنة: null؛ ومشروع بدأ بعد أول الفترة الماضية: null", async () => {
    const late = await newProject("2026-12-10");
    await withSql(async sql => {
      await deliveredSale(late, { today: "2026-12-20", effectiveOn: "2026-12-20", priceFils: 100_000 });
      const sinceStart = await computeManageFigures(sql, late.projectId, "2026-12-27", "since_start");
      expect(sinceStart.profitExplanation).toBeNull();
      expect(sinceStart.profitExplanationDays).toBeNull();
      const month = await computeManageFigures(sql, late.projectId, "2026-12-27", "month");
      expect(month.profitExplanation).toBeNull();
      expect(month.profitExplanationDays).toBeNull();
    });
    const early = await newProject("2026-11-01");
    await withSql(async sql => {
      await deliveredSale(early, { today: "2026-11-20", effectiveOn: "2026-11-20", priceFils: 100_000 });
      const sinceStart = await computeManageFigures(sql, early.projectId, "2026-12-27", "since_start");
      expect(sinceStart.profitExplanation).toBeNull();
    });
  });

  it("الفترة السابقة بلا مبيعات ولا مصاريف ولا مرتجعات: null؛ والفترة الحالية كذلك: null", async () => {
    const previousEmpty = await newProject("2026-11-01");
    await withSql(async sql => {
      await deliveredSale(previousEmpty, {
        today: "2026-12-20",
        effectiveOn: "2026-12-20",
        priceFils: 100_000,
      });
      const f = await computeManageFigures(sql, previousEmpty.projectId, "2026-12-27", "month");
      expect(f.periodComparison).not.toBeNull();
      expect(f.profitExplanation).toBeNull();
      expect(f.profitExplanationDays).toBeNull();
    });
    const currentEmpty = await newProject("2026-11-01");
    await withSql(async sql => {
      await deliveredSale(currentEmpty, {
        today: "2026-11-20",
        effectiveOn: "2026-11-20",
        priceFils: 100_000,
      });
      await expense(currentEmpty, { today: "2026-11-21", amountFils: 50_000, category: "gas" });
      const f = await computeManageFigures(sql, currentEmpty.projectId, "2026-12-27", "month");
      expect(f.periodComparison).not.toBeNull();
      expect(f.profitExplanation).toBeNull();
      expect(f.profitExplanationDays).toBeNull();
    });
  });

  it("غياب غير مكتمل في إحدى الفترتين: null؛ وغياب مكتمل لا يمنع", async () => {
    /* في الفترة الحالية. */
    const currentAbsence = await newProject("2026-11-01");
    await withSql(async sql => {
      await deliveredSale(currentAbsence, {
        today: "2026-11-20",
        effectiveOn: "2026-11-20",
        priceFils: 100_000,
      });
      await deliveredSale(currentAbsence, {
        today: "2026-12-20",
        effectiveOn: "2026-12-20",
        priceFils: 100_000,
      });
      await expense(currentAbsence, { today: "2026-12-21", amountFils: 20_000, category: "gas" });
      const before = await computeManageFigures(sql, currentAbsence.projectId, "2026-12-27", "month");
      expect(before.profitExplanation).not.toBeNull();
      await sql`
        INSERT INTO absence_event (id, project_id, started_on, ended_on, complete)
        VALUES (${crypto.randomUUID()}, ${currentAbsence.projectId}, '2026-12-10', '2026-12-12', FALSE)`;
      const after = await computeManageFigures(sql, currentAbsence.projectId, "2026-12-27", "month");
      expect(after.flags.incompletePeriod).toBe(true);
      expect(after.profitExplanation).toBeNull();
      expect(after.profitExplanationDays).toBeNull();
    });
    /* في الفترة السابقة وحدها. */
    const previousAbsence = await newProject("2026-11-01");
    await withSql(async sql => {
      await deliveredSale(previousAbsence, {
        today: "2026-11-20",
        effectiveOn: "2026-11-20",
        priceFils: 100_000,
      });
      await deliveredSale(previousAbsence, {
        today: "2026-12-20",
        effectiveOn: "2026-12-20",
        priceFils: 100_000,
      });
      await sql`
        INSERT INTO absence_event (id, project_id, started_on, ended_on, complete)
        VALUES (${crypto.randomUUID()}, ${previousAbsence.projectId}, '2026-11-10', '2026-11-12', FALSE)`;
      const f = await computeManageFigures(sql, previousAbsence.projectId, "2026-12-27", "month");
      /* الغياب خارج الفترة الحالية: علم الفترة الحالية سليم، والشرح ممنوع لأن إحدى الفترتين تتقاطع. */
      expect(f.flags.incompletePeriod).toBe(false);
      expect(f.profitExplanation).toBeNull();
    });
    /* غياب مكتمل في الفترة الحالية: لا يمنع. */
    const complete = await newProject("2026-11-01");
    await withSql(async sql => {
      await deliveredSale(complete, { today: "2026-11-20", effectiveOn: "2026-11-20", priceFils: 100_000 });
      await deliveredSale(complete, { today: "2026-12-20", effectiveOn: "2026-12-20", priceFils: 100_000 });
      await sql`
        INSERT INTO absence_event (id, project_id, started_on, ended_on, complete)
        VALUES (${crypto.randomUUID()}, ${complete.projectId}, '2026-12-10', '2026-12-12', TRUE)`;
      const f = await computeManageFigures(sql, complete.projectId, "2026-12-27", "month");
      expect(f.profitExplanation).not.toBeNull();
    });
  });

  it("رصيد افتتاحي مجهول وحده لا يمنع الشرح (لا يغيّر الربح)", async () => {
    /* الافتتاح المجهول لا يُقيّد قيد افتتاح، فأول قيد هو أول بيع — فيوم 1/11
     * يبقي المشروع قبل أول الفترة السابقة (شرط المقارنة القائم). */
    const ctx = await newProject("2026-11-01", true);
    await withSql(async sql => {
      await deliveredSale(ctx, { today: "2026-11-01", effectiveOn: "2026-11-01", priceFils: 100_000 });
      await expense(ctx, { today: "2026-11-02", amountFils: 50_000, category: "gas" });
      await deliveredSale(ctx, { today: "2026-12-20", effectiveOn: "2026-12-20", priceFils: 120_000 });
      await expense(ctx, { today: "2026-12-21", amountFils: 50_000, category: "gas" });
      const f = await computeManageFigures(sql, ctx.projectId, "2026-12-27", "month");
      expect(f.flags.unknownBalance).toBe(true);
      expect(f.profitExplanation).toEqual([
        { key: "px.profit_up", params: { amount: "20.000 د" } },
        { key: "px.cause_sales_up", params: { amount: "20.000 د" } },
      ]);
      expect(f.profitExplanationDays).toBe(27);
    });
  });

  it("أيام المقارنة: 31 آذار يقارن بكل شباط — 28 يوماً", async () => {
    const ctx = await newProject("2027-02-01");
    await withSql(async sql => {
      await deliveredSale(ctx, { today: "2027-02-20", effectiveOn: "2027-02-20", priceFils: 100_000 });
      await deliveredSale(ctx, { today: "2027-03-31", effectiveOn: "2027-03-31", priceFils: 130_000 });
      const f = await computeManageFigures(sql, ctx.projectId, "2027-03-31", "month");
      expect(f.profitExplanationDays).toBe(28);
    });
  });
});
