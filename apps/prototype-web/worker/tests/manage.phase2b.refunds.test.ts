/**
 * #16 (المرحلة 2-ب — أمر المالك 26/12/2026): أكثر من مبلغ رد للزبون —
 * بطاقة S-REFUND-DUE في تفاصيل الطلب كانت تجمع أول سطر customer_refund
 * فقط (LIMIT 1) فسطران مفتوحان 3 و4 كانت تعرض 3 لا 7.
 *
 * القبول الحرفي: سطرا رد مفتوحان 3 و4 ← الصفحة تعرض 7. أولهما مسدَّد ←
 * تعرض 4، وزر السداد يفتح السطر المفتوح (خطوط موديول القراءة تجعل
 * قفل ?refund= يصل للسطر المفتوح وحده).
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL (نمط
 * manage.v2.saleDetails.test.ts) — العامل الحقيقي وPostgreSQL حقيقية،
 * والفلوس فلس صحيح، وINV-1/INV-2 في نهاية كل مسار.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  boxBalance,
  fileSqlUrl,
  ledgerState,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { readSaleDetails } from "../application/manage/saleDetails.js";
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
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    }),
  );
  return { projectId, owner };
}

/** بيع مباشر مسلَّم محصَّل كاملاً نقداً — لا متبقي، فكل مرتجع رده لاحق. */
async function deliveredCollectedSale(sql: postgres.Sql, ctx: Ctx, priceFils: number): Promise<string> {
  const outcome = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `p2b-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: priceFils }],
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: priceFils,
      customerName: "سامي",
    }),
  );
  const saleId = String((resultOf(outcome, "applied").data as { saleId: string }).saleId);
  await runPlan(sql, () =>
    planDeliver({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `p2b-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      saleId,
      collection: { amountFils: priceFils, box: "cash" },
    }),
  );
  return saleId;
}

/** مرتجع برد لاحق — ينشئ سطر customer_refund بالمبلغ كاملاً. */
async function returnLater(sql: postgres.Sql, ctx: Ctx, saleId: string, amountFils: number): Promise<void> {
  await runPlan(sql, () =>
    planReturn({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `p2b-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      saleId,
      amountFils,
      refund: { mode: "later" },
    }),
  );
}

describe("#16 — سطرا رد مفتوحان للطلب نفسه", () => {
  it("الصفحة تعرض 7 (لا 3)؛ وسداد الأول ← تعرض 4 وزر السداد يصل للسطر المفتوح وحده", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await deliveredCollectedSale(sql, ctx, 20_000);
      /* سطرا رد مفتوحان: 3 و4 (رد لاحق لا متبقي على الطلب يخصم منه). */
      await returnLater(sql, ctx, saleId, 3_000);
      await returnLater(sql, ctx, saleId, 4_000);

      /* قبل السداد: البطاقة مجموع السطرين = 7 (كانت أول سطر فقط = 3). */
      const before = await readSaleDetails(sql, ctx.projectId, saleId, AMMAN_TODAY);
      expect(before.sale.customerRefundDueFils).toBe(7_000);
      expect(before.sale.customerRefundDueText).toBe("7.000 د");

      /* سداد أول سطرَي الرد (سطر الـ3) كاملاً من النقد — تحديده بمتبقيه
       * لا بترتيب UUID (السطران بتاريخ origin_on واحد). */
      const lines = (await sql`
        SELECT l.id,
               COALESCE((SELECT SUM(p.delta_minor) FROM ledger_posting p
                         JOIN ledger_entry e ON e.id = p.entry_id
                         WHERE p.account = 'AP' AND p.ref_id = l.id), 0) AS outstanding
        FROM balance_line l
        WHERE l.project_id = ${ctx.projectId} AND sale_id = ${saleId} AND kind = 'customer_refund'
        ORDER BY l.origin_on, l.id`) as Array<{ id: string; outstanding: string | number }>;
      expect(lines).toHaveLength(2);
      const threeRow = lines.find(row => Number(row.outstanding) === 3_000)!;
      await runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p2b-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 3_000,
          box: "cash",
          balanceLineId: threeRow.id,
        }),
      );

      /* بعد السداد: البطاقة 4 (مجموع المتبقي — لا يزال أول سطر مقفلاً
       * على 0 فيُتجاوز). */
      const after = await readSaleDetails(sql, ctx.projectId, saleId, AMMAN_TODAY);
      expect(after.sale.customerRefundDueFils).toBe(4_000);
      expect(after.sale.customerRefundDueText).toBe("4.000 د");

      /* زر السداد يصل للسطر المفتوح: قفل ?refund= (OpCollectPage
       * lockedBySale) يجد أول سطر by_me للطلب بمتبقي > 0 — السطر
       * المسدَّد (0) يُتجاوز والمفتوح هو الذي يُفتح. */
      const figures = await computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month");
      const openRefundLines = figures.balanceLines.filter(
        line => line.saleId === saleId && line.direction === "by_me" && line.outstandingFils > 0,
      );
      expect(openRefundLines).toHaveLength(1);
      expect(openRefundLines[0]!.outstandingFils).toBe(4_000);
      const everyOpen = figures.balanceLines.filter(
        line => line.saleId === saleId && line.direction === "by_me",
      );
      expect(everyOpen.every(line => line.outstandingFils === 4_000 || line.outstandingFils === 0)).toBe(
        true,
      );

      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});
