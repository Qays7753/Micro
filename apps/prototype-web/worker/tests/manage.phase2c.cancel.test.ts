/**
 * #11 و#23 (المرحلة 2-ج — أمر المالك 26/12/2026): إلغاء المرتجع وتكلفة
 * التوصيل (spec سطر 480) — عكس خالص ترجع الأرقام تماماً، وINV-2 يمنع
 * الردَّ الذي اندفع؛ وتكلفة التوصيل الملغاة لم تعد محسوبة في الربح
 * المتوقع (saleDeliveryCostFils: القيود الفعّالة فقط). وإلغاء
 * OP-SALE-CREATE عليه دفعة مقدمة بلا أسئلة saleCancel ← رفض E-AMOUNT.
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL. Money is
 * integer fils. Every acceptance path ends with assertLedgerCoreInvariants.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  fileSqlUrl,
  ledgerState,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { accountTotal, boxBalance, linesWithOutstanding } from "./manage.v2.helpers.ts";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planSaleDeliveryCost } from "../../../../src/domain/manage/operations/saleDeliveryCost.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { computeManageFigures } from "../application/manage/readModel.ts";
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

async function newProject(openingFils = 100_000) {
  const projectId = crypto.randomUUID();
  const owner = `p11-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: AMMAN_TODAY,
      boxes: [{ kind: "cash", opening: { openingFils } }],
    }),
  );
  return { projectId, owner };
}

/** بذر طلب مسلَّم 25 بسطر متبقٍ — مع صف OP-SALE-CREATE للطلب (لمسار
 * الإلغاء بالتفويض) — كما تبنيه العمليات الحقيقية. */
async function seedDeliveredSale(sql: postgres.Sql, projectId: string, priceFils = 25_000) {
  const saleId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  const createOp = crypto.randomUUID();
  const deliverOp = crypto.randomUUID();
  const createdAt = "2026-11-20T12:00:00.000Z";
  await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                              final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
            VALUES (${saleId}, ${projectId}, ${"ليلى"}, ${"2026-11-20"}, ${"2026-11-20"},
                    ${priceFils}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, amount_minor,
                                   payload, created_by_account_id, created_at)
            VALUES (${createOp}, ${projectId}, ${"OP-SALE-CREATE"}, ${"2026-11-20"}, ${"active"}, ${saleId},
                    ${priceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, balance_line_id,
                                   amount_minor, payload, created_by_account_id, created_at)
            VALUES (${deliverOp}, ${projectId}, ${"OP-DELIVER"}, ${"2026-11-20"}, ${"active"}, ${saleId},
                    ${lineId}, ${priceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on, sale_id,
                                      origin_operation_id)
            VALUES (${lineId}, ${projectId}, ${"to_me"}, ${"sale_remainder"}, ${"ليلى"},
                    ${"2026-11-20"}, ${saleId}, ${deliverOp})`;
  const deliverEntry = crypto.randomUUID();
  await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
            VALUES (${deliverEntry}, ${projectId}, ${deliverOp}, ${"Q5"}, ${"2026-11-20"}, ${createdAt})`;
  await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, rev_kind, delta_minor)
            VALUES (${crypto.randomUUID()}, ${projectId}, ${deliverEntry}, ${"REV"}, ${saleId}, ${"delivery"}, ${priceFils}),
                   (${crypto.randomUUID()}, ${projectId}, ${deliverEntry}, ${"AR"}, ${lineId}, ${null}, ${priceFils})`;
  return { saleId, lineId, createOp };
}

describe("#11 (المرحلة 2-ج) — إلغاء المرتجع", () => {
  it("رد الآن: الإلغاء يعيد الإيراد والمتبقي والصندوق تماماً", async () => {
    const ctx = await newProject(100_000);
    const seeded = await withSql(sql => seedDeliveredSale(sql, ctx.projectId));
    /* مرتجع 5 برد فوري: الإيراد 20 والمتبقي 20 والصندوق 95. */
    const ret = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planReturn({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `req-${suffix()}`,
            today: AMMAN_TODAY,
            saleId: seeded.saleId,
            amountFils: 5_000,
            refund: { mode: "now", box: "cash" },
          }),
        ),
      ),
      "applied",
    );
    /* إلغاء المرتجع — كان يُرفض (ليس من CANCELLABLE_KINDS). */
    const cancelled = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planCancelOperation({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cancel-${suffix()}`,
            today: AMMAN_TODAY,
            operationId: ret.operationId,
          }),
        ),
      ),
      "applied",
    );
    expect(cancelled.kind).toBe("OP-CANCEL-OPERATION");
    await withSql(async sql => {
      expect(await accountTotal(sql, ctx.projectId, "REV")).toBe(25_000);
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(100_000);
      expect(
        (await linesWithOutstanding(sql, ctx.projectId)).find(l => l.id === seeded.lineId)?.outstanding,
      ).toBe(25_000);
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("من المتبقي (بلا رد): الإلغاء يعيد المتبقي كاملاً", async () => {
    const ctx = await newProject(100_000);
    const seeded = await withSql(sql => seedDeliveredSale(sql, ctx.projectId));
    /* مرتجع 5 من المتبقي (الباقي صفر — لا رد). */
    const ret = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planReturn({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `req-${suffix()}`,
            today: AMMAN_TODAY,
            saleId: seeded.saleId,
            amountFils: 25_000,
            refund: { mode: "now", box: "cash" },
          }),
        ),
      ),
      "applied",
    );
    await withSql(sql =>
      runPlan(sql, () =>
        planCancelOperation({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `cancel-${suffix()}`,
          today: AMMAN_TODAY,
          operationId: ret.operationId,
        }),
      ),
    );
    await withSql(async sql => {
      expect(await accountTotal(sql, ctx.projectId, "REV")).toBe(25_000);
      expect(
        (await linesWithOutstanding(sql, ctx.projectId)).find(l => l.id === seeded.lineId)?.outstanding,
      ).toBe(25_000);
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("رد لاحقاً اندفع: الإلغاء يُرفض E-CORRECTION-BREAKS-BALANCES بقائمته ولا يتغير شيء", async () => {
    const ctx = await newProject(100_000);
    const seeded = await withSql(sql => seedDeliveredSale(sql, ctx.projectId));
    /* تحصيل 15 أولاً (المتبقي 10) ثم مرتجع 20: 10 من المتبقي و10 ردٌّ
     * لاحقاً (سطر رد جديد). */
    resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planCollect({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `req-${suffix()}`,
            today: AMMAN_TODAY,
            amountFils: 15_000,
            box: "cash",
            balanceLineId: seeded.lineId,
          }),
        ),
      ),
      "applied",
    );
    const ret = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planReturn({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `req-${suffix()}`,
            today: AMMAN_TODAY,
            saleId: seeded.saleId,
            amountFils: 20_000,
            refund: { mode: "later" },
          }),
        ),
      ),
      "applied",
    );
    /* سطر الرد (10) دُفع — إلغاء المرتجع يجعله سالباً فيُرفض. */
    const refundLine = (
      await withSql(
        sql => sql`
        SELECT l.id FROM balance_line l
        WHERE l.project_id = ${ctx.projectId} AND l.kind = 'customer_refund'`,
      )
    )[0];
    resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planPay({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `pay-${suffix()}`,
            today: AMMAN_TODAY,
            amountFils: 10_000,
            box: "cash",
            balanceLineId: refundLine.id,
          }),
        ),
      ),
      "applied",
    );
    let caught: unknown;
    try {
      await withSql(sql =>
        runPlan(sql, () =>
          planCancelOperation({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cancel-${suffix()}`,
            today: AMMAN_TODAY,
            operationId: ret.operationId,
          }),
        ),
      );
    } catch (error) {
      caught = error;
    }
    expect(String(caught)).toMatch(/E-CORRECTION-BREAKS-BALANCES/);
    const details = (caught as { details?: { operations?: unknown[] } }).details;
    expect(Array.isArray(details?.operations)).toBe(true);
    expect(details!.operations!.length).toBeGreaterThan(0);
    await withSql(async sql => {
      const q20 = (await sql`SELECT count(*)::int AS n FROM ledger_entry
        WHERE project_id = ${ctx.projectId} AND entry_type = 'Q20'`) as Array<{ n: number }>;
      expect(Number(q20[0]!.n)).toBe(0);
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});

describe("#11 (المرحلة 2-ج) — إلغاء تكلفة التوصيل والربح المتوقع", () => {
  it("تكلفة توصيل ← إلغاء ← الربح المتوقع يعود (القيود الفعّالة فقط)", async () => {
    const ctx = await newProject(100_000);
    const seeded = await withSql(sql => seedDeliveredSale(sql, ctx.projectId));
    const cost = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planSaleDeliveryCost({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `req-${suffix()}`,
            today: AMMAN_TODAY,
            saleId: seeded.saleId,
            amountFils: 2_000,
            source: "cash",
          }),
        ),
      ),
      "applied",
    );
    /* قبل الإلغاء: الربح المتوقع 25−2=23. */
    const before = await withSql(sql => computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month"));
    expect(before.salesList.find(sale => sale.id === seeded.saleId)?.expectedProfitFils).toBe(23_000);
    await withSql(sql =>
      runPlan(sql, () =>
        planCancelOperation({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `cancel-${suffix()}`,
          today: AMMAN_TODAY,
          operationId: cost.operationId,
        }),
      ),
    );
    /* بعد الإلغاء: التكلفة الملغاة لم تعد محسوبة — الربح المتوقع 25. */
    const after = await withSql(sql => computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month"));
    expect(after.salesList.find(sale => sale.id === seeded.saleId)?.expectedProfitFils).toBe(25_000);
    await withSql(async sql => {
      expect(await accountTotal(sql, ctx.projectId, "EXP")).toBe(0);
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(100_000);
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});

describe("#23 (المرحلة 2-ج) — إلغاء OP-SALE-CREATE عليه دفعات", () => {
  it("عليه دفعة مقدمة بلا saleCancel ← رفض E-AMOUNT ولا يتغير شيء", async () => {
    const ctx = await newProject(100_000);
    const seeded = await withSql(sql => seedDeliveredSale(sql, ctx.projectId));
    /* دفعة مقدمة 5 (بذر T35 نفسه — على طلب غير مسلَّم: نزرع طلباً جديداً). */
    const saleId = crypto.randomUUID();
    const createOp = crypto.randomUUID();
    const prepayOp = crypto.randomUUID();
    const prepayEntry = crypto.randomUUID();
    const createdAt = "2026-11-21T12:00:00.000Z";
    const cashBox = String(
      (
        await withSql(
          sql => sql`SELECT id FROM box WHERE project_id = ${ctx.projectId} AND kind = 'cash' LIMIT 1`,
        )
      )[0]!.id,
    );
    await withSql(async sql => {
      await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                                  final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
                VALUES (${saleId}, ${ctx.projectId}, ${"سامي"}, ${"2026-11-21"}, ${"2026-11-25"},
                        ${25_000}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, amount_minor,
                                       payload, created_by_account_id, created_at)
                VALUES (${createOp}, ${ctx.projectId}, ${"OP-SALE-CREATE"}, ${"2026-11-21"}, ${"active"}, ${saleId},
                        ${25_000}, ${"{}"}, ${"seed"}, ${createdAt})`;
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, amount_minor,
                                       payload, created_by_account_id, created_at)
                VALUES (${prepayOp}, ${ctx.projectId}, ${"OP-PREPAYMENT"}, ${"2026-11-21"}, ${"active"}, ${saleId},
                        ${5_000}, ${"{}"}, ${"seed"}, ${createdAt})`;
      await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
                VALUES (${prepayEntry}, ${ctx.projectId}, ${prepayOp}, ${"Q4"}, ${"2026-11-21"}, ${createdAt})`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, delta_minor)
                VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${prepayEntry}, ${"BOX"}, ${cashBox}, ${5_000}),
                       (${crypto.randomUUID()}, ${ctx.projectId}, ${prepayEntry}, ${"PRE"}, ${saleId}, ${5_000})`;
    });
    let caught: unknown;
    try {
      await withSql(sql =>
        runPlan(sql, () =>
          planCancelOperation({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cancel-${suffix()}`,
            today: AMMAN_TODAY,
            operationId: createOp,
          }),
        ),
      );
    } catch (error) {
      caught = error;
    }
    expect(String(caught)).toMatch(/E-AMOUNT/);
    await withSql(async sql => {
      /* لا يتغير شيء: الطلب لم يُلغَ. */
      const sale = (await sql`SELECT cancelled_on::text AS cancelled_on FROM sale
        WHERE project_id = ${ctx.projectId} AND id = ${saleId}`) as Array<{ cancelled_on: string | null }>;
      expect(sale[0]!.cancelled_on).toBeNull();
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("طلب بلا دفعات ← يُلغى كما اليوم (بالتفويض إلى OP-CANCEL-SALE)", async () => {
    const ctx = await newProject(100_000);
    const saleId = crypto.randomUUID();
    const createOp = crypto.randomUUID();
    const createdAt = "2026-11-21T12:00:00.000Z";
    await withSql(async sql => {
      await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                                  final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
                VALUES (${saleId}, ${ctx.projectId}, ${"سامي"}, ${"2026-11-21"}, ${"2026-11-25"},
                        ${25_000}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, amount_minor,
                                       payload, created_by_account_id, created_at)
                VALUES (${createOp}, ${ctx.projectId}, ${"OP-SALE-CREATE"}, ${"2026-11-21"}, ${"active"}, ${saleId},
                        ${25_000}, ${"{}"}, ${"seed"}, ${createdAt})`;
    });
    const cancelled = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planCancelOperation({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `cancel-${suffix()}`,
            today: AMMAN_TODAY,
            operationId: createOp,
          }),
        ),
      ),
      "applied",
    );
    expect(cancelled.kind).toBe("OP-CANCEL-SALE");
    await withSql(async sql => {
      const sale = (await sql`SELECT cancelled_on::text AS cancelled_on FROM sale
        WHERE project_id = ${ctx.projectId} AND id = ${saleId}`) as Array<{ cancelled_on: string | null }>;
      expect(sale[0]!.cancelled_on).toBe(AMMAN_TODAY);
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});
