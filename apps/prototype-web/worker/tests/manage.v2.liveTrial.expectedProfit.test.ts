/**
 * ت3 (أمر المالك 28/12/2026 — live-trial-round1): «ربح متوقع» في صفحة الطلب
 * لا يحسب المرتجع والشطب — طلب رُجع كله كان يعرض «ربح متوقع 5.000» بجانب
 * «المدفوع 0.000 من 0.000» (تقرير التجربة الحية، المشكلة 3).
 *
 * القاعدة الملتزمة (نص الأمر): الطلب المسلَّم يُحسب ربحه من صافي إيراد الطلب
 * الفعّال (REV بعد المرتجع والشطب) بدل finalPrice الخام، والتكلفة تبقى كاملة؛
 * إن كان الصافي صفراً أو أقل فالقيمة null فيختفي السطر من الشاشة (نفس قاعدة
 * «الأعلى ربحاً» في topProductEntries — مع3). الطلب غير المسلَّم يبقى كما هو.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { computeManageFigures } from "../application/manage/readModel.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

const AMMAN_TODAY = "2026-12-29";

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

/** بذر طلب مسلَّم بلا دفعة مقدمة ولا تحصيل: سطر واحد بكمية ١ وسعر وتكلفة،
 * والباقي سطر دين مفتوح — نمط seedSale في manage.v2.figures.test.ts نفسه. */
async function seedDeliveredDebtSale(
  sql: postgres.Sql,
  projectId: string,
  owner: string,
  input: { finalPriceFils: number; unitPriceFils: number; unitCostFils: number; customerName: string | null },
): Promise<string> {
  const saleId = crypto.randomUUID();
  const createdAt = `${AMMAN_TODAY}T10:00:00.000Z`;
  await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                              final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
            VALUES (${saleId}, ${projectId}, ${input.customerName}, ${AMMAN_TODAY}, ${AMMAN_TODAY},
                    ${input.finalPriceFils}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
  const firstOp = crypto.randomUUID();
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, amount_minor, payload,
                                   created_by_account_id, created_at)
            VALUES (${firstOp}, ${projectId}, ${"OP-SALE-CREATE"}, ${AMMAN_TODAY}, ${"active"}, ${saleId},
                    ${input.finalPriceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  await sql`INSERT INTO sale_line (id, project_id, sale_id, position, product_id, description,
                                   quantity_milli, unit_price_minor, unit_cost_minor)
            VALUES (${crypto.randomUUID()}, ${projectId}, ${saleId}, 1, NULL, ${"طلب ت3"},
                    1000, ${input.unitPriceFils}, ${input.unitCostFils})`;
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
            VALUES (${crypto.randomUUID()}, ${projectId}, ${deliverEntry}, ${"REV"}, ${saleId}, ${"delivery"},
                    ${input.finalPriceFils})`;
  await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, delta_minor)
            VALUES (${crypto.randomUUID()}, ${projectId}, ${deliverEntry}, ${"AR"}, ${remainderLineId},
                    ${input.finalPriceFils})`;
  void owner;
  return saleId;
}

/** بذر طلب غير مسلَّم: السطر والسعر بلا تسليم — يبقى ربحه من finalPrice كما اليوم. */
async function seedPlannedSale(
  sql: postgres.Sql,
  projectId: string,
  input: { finalPriceFils: number; unitPriceFils: number; unitCostFils: number },
): Promise<string> {
  const saleId = crypto.randomUUID();
  const createdAt = `${AMMAN_TODAY}T10:00:00.000Z`;
  await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                              final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
            VALUES (${saleId}, ${projectId}, NULL, ${AMMAN_TODAY}, ${AMMAN_TODAY},
                    ${input.finalPriceFils}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
  const firstOp = crypto.randomUUID();
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, amount_minor, payload,
                                   created_by_account_id, created_at)
            VALUES (${firstOp}, ${projectId}, ${"OP-SALE-CREATE"}, ${AMMAN_TODAY}, ${"active"}, ${saleId},
                    ${input.finalPriceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  await sql`INSERT INTO sale_line (id, project_id, sale_id, position, product_id, description,
                                   quantity_milli, unit_price_minor, unit_cost_minor)
            VALUES (${crypto.randomUUID()}, ${projectId}, ${saleId}, 1, NULL, ${"طلب ت3 مخطط"},
                    1000, ${input.unitPriceFils}, ${input.unitCostFils})`;
  return saleId;
}

async function expectedOf(sql: postgres.Sql, projectId: string, saleId: string): Promise<number | null> {
  const f = await computeManageFigures(sql, projectId, AMMAN_TODAY, "since_start");
  const row = f.salesList.find(s => s.id === saleId);
  if (row === undefined) throw new Error(`الطلب ${saleId} غير موجود في salesList`);
  return row.expectedProfitFils;
}

describe("ت3 (أمر live-trial-round1 28/12/2026) — الربح المتوقع يحسب المرتجع والشطب", () => {
  it("بيع 8.000 بتكلفة 3.000: قبل المرتجع 5.000، وبعد مرتجع 2.667 يصير 2.333، وبعد مرتجع الباقي يختفي السطر (null)", async () => {
    const projectId = crypto.randomUUID();
    const owner = `t3-owner-${suffix()}`;
    const boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 50_000 } }];
    await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
    const saleId = await withSql(sql =>
      seedDeliveredDebtSale(sql, projectId, owner, {
        finalPriceFils: 8_000,
        unitPriceFils: 8_000,
        unitCostFils: 3_000,
        customerName: "أبو فهد",
      }),
    );
    /* قبل أي مرتجع: صافي الإيراد = السعر (8.000) فالربح 5.000 كما اليوم. */
    await withSql(async sql => {
      expect(await expectedOf(sql, projectId, saleId)).toBe(5_000);
    });
    /* مرتجع جزئي 2.667 ردّه الآن نقداً: الصافي 5.333 فالربح 2.333 (كان يظل 5.000). */
    await withSql(sql =>
      runPlan(sql, () =>
        planReturn({
          projectId,
          createdByAccountId: owner,
          requestId: `req-${suffix()}`,
          today: AMMAN_TODAY,
          saleId,
          amountFils: 2_667,
          refund: { mode: "now", box: "cash" },
        }),
      ),
    );
    await withSql(async sql => {
      expect(await expectedOf(sql, projectId, saleId)).toBe(2_333);
    });
    /* مرتجع الباقي كله 5.333: الصافي صفر فالسطر يختفي (null). */
    await withSql(sql =>
      runPlan(sql, () =>
        planReturn({
          projectId,
          createdByAccountId: owner,
          requestId: `req-${suffix()}`,
          today: AMMAN_TODAY,
          saleId,
          amountFils: 5_333,
          refund: { mode: "now", box: "cash" },
        }),
      ),
    );
    await withSql(async sql => {
      expect(await expectedOf(sql, projectId, saleId)).toBeNull();
    });
  });

  it("شطب 1.000 من دين الطلب ينقص الرقم 1.000", async () => {
    const projectId = crypto.randomUUID();
    const owner = `t3-owner-${suffix()}`;
    const boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 50_000 } }];
    await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
    const saleId = await withSql(sql =>
      seedDeliveredDebtSale(sql, projectId, owner, {
        finalPriceFils: 8_000,
        unitPriceFils: 8_000,
        unitCostFils: 3_000,
        customerName: "أبو سعيد",
      }),
    );
    /* تحصيل 7.000 والباقي 1.000 «لن يُحصَّل»: الصافي 7.000 فالربح 4.000 (نقص 1.000). */
    await withSql(sql =>
      runPlan(sql, () =>
        planCollect({
          projectId,
          createdByAccountId: owner,
          requestId: `req-${suffix()}`,
          today: AMMAN_TODAY,
          amountFils: 7_000,
          box: "cash",
          counterpartyName: "أبو سعيد",
          shortfall: "write_off",
        }),
      ),
    );
    await withSql(async sql => {
      expect(await expectedOf(sql, projectId, saleId)).toBe(4_000);
    });
  });

  it("الطلب غير المسلَّم لا يتغير رقمه (يبقى من finalPrice كما اليوم)", async () => {
    const projectId = crypto.randomUUID();
    const owner = `t3-owner-${suffix()}`;
    const boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 50_000 } }];
    await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
    const saleId = await withSql(sql =>
      seedPlannedSale(sql, projectId, { finalPriceFils: 8_000, unitPriceFils: 8_000, unitCostFils: 3_000 }),
    );
    await withSql(async sql => {
      expect(await expectedOf(sql, projectId, saleId)).toBe(5_000);
    });
  });
});
