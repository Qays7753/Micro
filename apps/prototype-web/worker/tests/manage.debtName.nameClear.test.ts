/**
 * س2 (أمر المالك 29/12/2026 — customer-debt-name): مسح الاسم في
 * updateSaleFields — مرفوض بـ E-NAME-REQUIRED-FOR-DEBT (مع
 * field: customerName) إن كان على البيع دين مفتوح؛ تغييره، ومسحه بعد
 * سداد الدين، مسموحان؛ وحفظ أي حقل آخر على بيع قديم عليه دين بلا اسم
 * يعمل كما اليوم حتى لو أرسلت الشاشة الاسم فارغاً (لا شيء يُمسح أصلاً).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  fileSqlUrl,
  ledgerState,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { updateSaleFields } from "../application/manage/saleEdits.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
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

async function newProject(boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 0 } }]) {
  const projectId = crypto.randomUUID();
  const owner = `cdn2-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

/** بيع مسلَّم عليه دين مفتوح (زرع مباشر كبيانات قائمة — القاعدة تسري
 * على العمليات الجديدة لا على الموجود). */
async function seedDebtSale(
  sql: postgres.Sql,
  ctx: { projectId: string; owner: string },
  seed: { priceFils: number; customerName: string | null },
): Promise<{ saleId: string; lineId: string }> {
  const saleId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const entryId = crypto.randomUUID();
  const createdAt = `${AMMAN_TODAY}T12:00:00.000Z`;
  await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                              final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
            VALUES (${saleId}, ${ctx.projectId}, ${seed.customerName}, ${AMMAN_TODAY},
                    ${AMMAN_TODAY}, ${seed.priceFils}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
  await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, balance_line_id,
                                   amount_minor, payload, created_by_account_id, created_at)
            VALUES (${operationId}, ${ctx.projectId}, ${"OP-DELIVER"}, ${AMMAN_TODAY}, ${"active"},
                    ${saleId}, ${lineId}, ${seed.priceFils}, ${"{}"}, ${"seed"}, ${createdAt})`;
  await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on,
                                      sale_id, origin_operation_id)
            VALUES (${lineId}, ${ctx.projectId}, ${"to_me"}, ${"sale_remainder"}, ${null},
                    ${AMMAN_TODAY}, ${saleId}, ${operationId})`;
  await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
            VALUES (${entryId}, ${ctx.projectId}, ${operationId}, ${"Q5"}, ${AMMAN_TODAY}, ${createdAt})`;
  await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, rev_kind, delta_minor)
            VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"REV"}, ${saleId}, ${"delivery"}, ${seed.priceFils}),
                   (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"AR"}, ${lineId}, ${null}, ${seed.priceFils})`;
  return { saleId, lineId };
}

async function collectAll(sql: postgres.Sql, ctx: { projectId: string; owner: string }, lineId: string) {
  return runPlan(sql, () =>
    planCollect({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `cdn2-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      amountFils: 30_000,
      box: "cash",
      balanceLineId: lineId,
    }),
  );
}

describe("س2 — مسح الاسم على بيع عليه دين مفتوح", () => {
  it("مسح الاسم مع دين مفتوح: مرفوض بالرمز نفسه؛ تغييره مسموح؛ ومسحه بعد السداد مسموح", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedDebtSale(sql, ctx, { priceFils: 30_000, customerName: "سامي" });
      // مسح مع دين مفتوح → مرفوض.
      await expect(
        updateSaleFields(sql, { projectId: ctx.projectId, saleId: seeded.saleId, customerName: null }),
      ).rejects.toMatchObject({
        code: "E-NAME-REQUIRED-FOR-DEBT",
        details: { field: "customerName" },
      });
      // تغيير الاسم مع دين مفتوح → مسموح.
      await updateSaleFields(sql, { projectId: ctx.projectId, saleId: seeded.saleId, customerName: "محمد" });
      let sale = await sql`SELECT customer_name FROM sale WHERE id = ${seeded.saleId}`;
      expect(sale[0].customer_name).toBe("محمد");
      // سداد الدين ثم المسح → مسموح.
      const collected = await collectAll(sql, ctx, seeded.lineId);
      expect(resultOf(collected, "applied").kind).toBe("OP-COLLECT");
      await updateSaleFields(sql, { projectId: ctx.projectId, saleId: seeded.saleId, customerName: "" });
      sale = await sql`SELECT customer_name FROM sale WHERE id = ${seeded.saleId}`;
      expect(sale[0].customer_name).toBeNull();
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("حفظ حقل آخر على بيع قديم عليه دين بلا اسم يعمل كما اليوم حتى لو أُرسل الاسم فارغاً", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const seeded = await seedDebtSale(sql, ctx, { priceFils: 30_000, customerName: null });
      const result = await updateSaleFields(sql, {
        projectId: ctx.projectId,
        saleId: seeded.saleId,
        customerName: "",
        note: "ملاحظة",
      });
      expect(result.note).toBe("ملاحظة");
      const sale = await sql`SELECT customer_name, note FROM sale WHERE id = ${seeded.saleId}`;
      expect(sale[0].customer_name).toBeNull();
      expect(sale[0].note).toBe("ملاحظة");
    });
  });
});
