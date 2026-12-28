/**
 * مع3 (أمر المالك 27/12/2026 — «الأعلى مبيعاً» و«الأعلى ربحاً» يحسبان الخصم
 * والمرتجع): قبول topProductEntries بعد التغيير — قيمة المنتج حصته من صافي
 * إيراد الطلب الفعّال (REV بعد التصحيح والمرتجع) موزعة على كل السطور بنسبة
 * سعر السطر × الكمية (ومنها السطور بلا منتج)، وفرق التقريب على آخر سطر،
 * والطلب ذو المرتجع الجزئي يدخل بصافيه، والمرتجع الكامل لا يظهر، وبلا خصم
 * ولا مرتجع تبقى الأرقام كما كانت، ومجموع الحصص يساوي صافي إيراد الطلب،
 * والتكلفة تبقى كاملة، ولا يتغير أي رصيد ولا صافي الربح.
 *
 * البذر: نمط manage.v2.figures (سطور الطلب والتسليم Q5 بSQL مباشرة — تحكم
 * كامل بالأسعار والتكاليف النهائية)، والمرتجع عبر العملية الحقيقية planReturn
 * (Q16 REV سالب بنصها).
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL. Money is
 * integer fils. كل مسار ينتهي بـ assertLedgerCoreInvariants.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  accountTotal,
  fileSqlUrl,
  ledgerState,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { computeManageFigures } from "../application/manage/readModel.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";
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

const AMMAN_TODAY = "2026-11-27";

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
  const owner = `mo3-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

/** بذر طلب بسطوره وتسليمه (Q5 REV بالسعر النهائي وبقية تحصيل AR) — نمط
 * seedSale في manage.v2.figures: تحكم كامل بسعر السطر وتكلفته ومنتج سطره. */
async function seedDeliveredSale(
  sql: postgres.Sql,
  projectId: string,
  input: {
    customerName: string;
    finalPriceFils: number;
    lines: Array<{
      description: string;
      productId?: string;
      quantityMilli: number;
      unitPriceFils: number | null;
      unitCostFils: number | null;
    }>;
  },
): Promise<string> {
  const saleId = crypto.randomUUID();
  const createdAt = `${AMMAN_TODAY}T10:00:00.000Z`;
  const firstOp = crypto.randomUUID();
  await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                              final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
            VALUES (${saleId}, ${projectId}, ${input.customerName}, ${AMMAN_TODAY}, ${AMMAN_TODAY},
                    ${input.finalPriceFils}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, amount_minor, payload,
                                   created_by_account_id, created_at)
            VALUES (${firstOp}, ${projectId}, ${"OP-SALE-CREATE"}, ${AMMAN_TODAY}, ${"active"}, ${saleId},
                    ${input.finalPriceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  for (const [index, line] of input.lines.entries()) {
    await sql`INSERT INTO sale_line (id, project_id, sale_id, position, product_id, description,
                                     quantity_milli, unit_price_minor, unit_cost_minor)
              VALUES (${crypto.randomUUID()}, ${projectId}, ${saleId}, ${index + 1},
                      ${line.productId ?? null}, ${line.description}, ${line.quantityMilli},
                      ${line.unitPriceFils}, ${line.unitCostFils})`;
  }
  const deliverOp = crypto.randomUUID();
  const deliverEntry = crypto.randomUUID();
  const remainderLineId = crypto.randomUUID();
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, balance_line_id,
                                   amount_minor, payload, created_by_account_id, created_at)
            VALUES (${deliverOp}, ${projectId}, ${"OP-DELIVER"}, ${AMMAN_TODAY}, ${"active"}, ${saleId},
                    ${remainderLineId}, ${input.finalPriceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on, sale_id,
                                      origin_operation_id)
            VALUES (${remainderLineId}, ${projectId}, ${"to_me"}, ${"sale_remainder"}, ${input.customerName},
                    ${AMMAN_TODAY}, ${saleId}, ${deliverOp})`;
  await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
            VALUES (${deliverEntry}, ${projectId}, ${deliverOp}, ${"Q5"}, ${AMMAN_TODAY}, ${createdAt})`;
  await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, rev_kind, delta_minor)
            VALUES (${crypto.randomUUID()}, ${projectId}, ${deliverEntry}, ${"REV"}, ${saleId},
                    ${"delivery"}, ${input.finalPriceFils})`;
  await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, delta_minor)
            VALUES (${crypto.randomUUID()}, ${projectId}, ${deliverEntry}, ${"AR"}, ${remainderLineId},
                    ${input.finalPriceFils})`;
  return saleId;
}

async function returnGoods(
  sql: postgres.Sql,
  ctx: { projectId: string; owner: string },
  input: { saleId: string; amountFils: number; refund: "now" | "later" },
) {
  return runPlan(sql, () =>
    planReturn({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `mo3-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      saleId: input.saleId,
      amountFils: input.amountFils,
      refund: input.refund === "now" ? { mode: "now", box: "cash" } : { mode: "later" },
    }),
  );
}

async function figuresOf(projectId: string) {
  return withSql(sql => computeManageFigures(sql, projectId, AMMAN_TODAY, "since_start"));
}

describe("مع3 — «الأعلى مبيعاً» و«الأعلى ربحاً» يحسبان الخصم والمرتجع", () => {
  it("بيع 100 بسعر نهائي 80: يظهر 80 — حصة المنتج من صافي الإيراد لا سعر سطره", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await seedDeliveredSale(sql, ctx.projectId, {
        customerName: "سامي",
        finalPriceFils: 80_000,
        lines: [
          {
            description: "منسف",
            productId: crypto.randomUUID(),
            quantityMilli: 1_000,
            unitPriceFils: 100_000,
            unitCostFils: 40_000,
          },
        ],
      });
      const f = await figuresOf(ctx.projectId);
      /* الحصة الوحيدة = كل صافي الإيراد 80 (لا 100 سعر السطر). */
      expect(f.topSellers).toEqual([
        {
          productId: expect.any(String),
          name: "منسف",
          valueFils: 80_000,
          quantityText: "1",
          unitLabel: null,
        },
      ]);
      /* الربح = 80 − 40 (التكلفة كاملة لا تُنسب بالخصم). */
      expect(f.topProfit).toEqual([
        { productId: expect.any(String), name: "منسف", profitFils: 40_000, perUnitText: "40" },
      ]);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("مرتجع 10 من 100: يظهر 90 — الطلب ذو المرتجع الجزئي يدخل بصافي إيراده", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await seedDeliveredSale(sql, ctx.projectId, {
        customerName: "سامي",
        finalPriceFils: 100_000,
        lines: [
          {
            description: "منسف",
            productId: crypto.randomUUID(),
            quantityMilli: 1_000,
            unitPriceFils: 100_000,
            unitCostFils: 40_000,
          },
        ],
      });
      await returnGoods(sql, ctx, { saleId, amountFils: 10_000, refund: "later" });
      expect(await accountTotal(sql, ctx.projectId, "REV")).toBe(90_000);
      const f = await figuresOf(ctx.projectId);
      expect(f.topSellers).toEqual([
        {
          productId: expect.any(String),
          name: "منسف",
          valueFils: 90_000,
          quantityText: "1",
          unitLabel: null,
        },
      ]);
      expect(f.topProfit).toEqual([
        { productId: expect.any(String), name: "منسف", profitFils: 50_000, perUnitText: "50" },
      ]);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("مرتجع كامل: لا يظهر — صافي الإيراد صفر فالطلب لا يدخل", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await seedDeliveredSale(sql, ctx.projectId, {
        customerName: "سامي",
        finalPriceFils: 100_000,
        lines: [
          {
            description: "منسف",
            productId: crypto.randomUUID(),
            quantityMilli: 1_000,
            unitPriceFils: 100_000,
            unitCostFils: 40_000,
          },
        ],
      });
      await returnGoods(sql, ctx, { saleId, amountFils: 100_000, refund: "later" });
      expect(await accountTotal(sql, ctx.projectId, "REV")).toBe(0);
      const f = await figuresOf(ctx.projectId);
      expect(f.topSellers).toEqual([]);
      expect(f.topProfit).toEqual([]);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("بلا خصم ولا مرتجع: الأرقام كما كانت — الحصص مطابقة لأسعار السطور، ومجموعها صافي الإيراد", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await seedDeliveredSale(sql, ctx.projectId, {
        customerName: "سامي",
        finalPriceFils: 310_000,
        lines: [
          {
            description: "منسف",
            productId: crypto.randomUUID(),
            quantityMilli: 10_000,
            unitPriceFils: 25_000,
            unitCostFils: 18_000,
          },
          {
            description: "كنافة",
            productId: crypto.randomUUID(),
            quantityMilli: 5_000,
            unitPriceFils: 12_000,
            unitCostFils: 6_000,
          },
        ],
      });
      const f = await figuresOf(ctx.projectId);
      /* أوزان 250+60 = صافي الإيراد 310 ⇒ حصص مطابقة للأوزان حرفياً. */
      expect(f.topSellers).toEqual([
        {
          productId: expect.any(String),
          name: "منسف",
          valueFils: 250_000,
          quantityText: "10",
          unitLabel: null,
        },
        {
          productId: expect.any(String),
          name: "كنافة",
          valueFils: 60_000,
          quantityText: "5",
          unitLabel: null,
        },
      ]);
      expect(f.topProfit).toEqual([
        { productId: expect.any(String), name: "منسف", profitFils: 70_000, perUnitText: "7" },
        { productId: expect.any(String), name: "كنافة", profitFils: 30_000, perUnitText: "6" },
      ]);
      /* مجموع حصص السطور يساوي صافي إيراد الطلب. */
      expect(f.topSellers.reduce((sum, e) => sum + e.valueFils, 0)).toBe(310_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("خصم مع سطر نص حر بلا منتج: السطر الحر يأخذ حصته والمنتج لا يُلفق عليه", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await seedDeliveredSale(sql, ctx.projectId, {
        customerName: "سامي",
        finalPriceFils: 300_000,
        lines: [
          {
            description: "منسف",
            productId: crypto.randomUUID(),
            quantityMilli: 10_000,
            unitPriceFils: 25_000,
            unitCostFils: 18_000,
          },
          {
            /* سطر نص حر بلا منتج — يدخل التوزيع ويأخذ حصته من الإيراد. */
            description: "توصيل",
            quantityMilli: 5_000,
            unitPriceFils: 12_000,
            unitCostFils: null,
          },
        ],
      });
      const f = await figuresOf(ctx.projectId);
      /* الأوزان 250 و60 من أصل 310: منسف floor(300×250/310) = 241.935،
       * وسطر التوصيل (الأخير) يأخذ الباقي 58.065 — ولا يظهر لأنه بلا منتج. */
      expect(f.topSellers).toEqual([
        {
          productId: expect.any(String),
          name: "منسف",
          valueFils: 241_935,
          quantityText: "10",
          unitLabel: null,
        },
      ]);
      expect(f.topProfit).toEqual([
        { productId: expect.any(String), name: "منسف", profitFils: 61_935, perUnitText: "6.194" },
      ]);
      /* مجموع ما ظهر + حصة السطر الخفي = صافي إيراد الطلب. */
      expect(f.topSellers.reduce((sum, e) => sum + e.valueFils, 0)).toBe(241_935);
      expect(241_935 + 58_065).toBe(300_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("سطر بلا سعر وحده يأخذ كل الإيراد؛ ومع غيره يبقى صفراً ولا يدخل «الأعلى ربحاً»", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* وحده: بلا سعر — يأخذ كل صافي الإيراد (40). */
      await seedDeliveredSale(sql, ctx.projectId, {
        customerName: "سامي",
        finalPriceFils: 40_000,
        lines: [
          {
            description: "كيكة",
            productId: crypto.randomUUID(),
            quantityMilli: 1_000,
            unitPriceFils: null,
            unitCostFils: 10_000,
          },
        ],
      });
      /* ومع غيره: سعره معدوم فحصته صفر ولا يدخل «الأعلى ربحاً». */
      await seedDeliveredSale(sql, ctx.projectId, {
        customerName: "ليلى",
        finalPriceFils: 90_000,
        lines: [
          {
            description: "كنافة",
            productId: crypto.randomUUID(),
            quantityMilli: 5_000,
            unitPriceFils: 12_000,
            unitCostFils: 6_000,
          },
          {
            description: "إكرامية",
            productId: crypto.randomUUID(),
            quantityMilli: 1_000,
            unitPriceFils: null,
            unitCostFils: 5_000,
          },
        ],
      });
      const f = await figuresOf(ctx.projectId);
      /* «الأعلى مبيعاً» بالقيمة تنازلياً: كنافة 90، كيكة 40 (وحدها أخذت كل
       * الإيراد رغم غياب سعرها)، والإكرامية صفر (حصتها صفر). */
      expect(f.topSellers).toEqual([
        {
          productId: expect.any(String),
          name: "كنافة",
          valueFils: 90_000,
          quantityText: "5",
          unitLabel: null,
        },
        {
          productId: expect.any(String),
          name: "كيكة",
          valueFils: 40_000,
          quantityText: "1",
          unitLabel: null,
        },
        { productId: expect.any(String), name: "إكرامية", valueFils: 0, quantityText: "1", unitLabel: null },
      ]);
      /* «الأعلى ربحاً»: كيكة 40−10=30 وكنافة 90−30=60 — و«الإكرامية» (سطر
       * بلا سعر مع غيره) لا تدخل القائمة أصلاً فلا تجر خسارة وهمية. */
      expect(f.topProfit).toEqual([
        { productId: expect.any(String), name: "كنافة", profitFils: 60_000, perUnitText: "12" },
        { productId: expect.any(String), name: "كيكة", profitFils: 30_000, perUnitText: "30" },
      ]);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("لا يتغير أي رصيد ولا صافي الربح — التغيير تجميع قراءة وحده", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await seedDeliveredSale(sql, ctx.projectId, {
        customerName: "سامي",
        finalPriceFils: 100_000,
        lines: [
          {
            description: "منسف",
            productId: crypto.randomUUID(),
            quantityMilli: 1_000,
            unitPriceFils: 100_000,
            unitCostFils: 40_000,
          },
        ],
      });
      await returnGoods(sql, ctx, { saleId, amountFils: 10_000, refund: "later" });
      const f = await figuresOf(ctx.projectId);
      /* الرصيد وصافي الربح كما كانا: REV 90 والربح الصافي 90 (لا خصم تكلفة). */
      expect(await accountTotal(sql, ctx.projectId, "REV")).toBe(90_000);
      expect(f.netProfit.fils).toBe(90_000);
      expect(f.salesList.find(s => s.id === saleId)?.netSaleRevenueFils).toBe(90_000);
      /* ت3 (أمر المالك 28/12/2026 — live-trial-round1): الربح المتوقع
       * للمسلَّم صار من صافي الإيراد (90) لا finalPrice الخام (100) — عدّل
       * التوكيد من 60 لأنه كان يثبّت السلوك الخاطئ الذي جاء ت3 لإصلاحه. */
      expect(f.salesList.find(s => s.id === saleId)?.expectedProfitFils).toBe(50_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});
