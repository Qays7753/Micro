/**
 * س3 (أمر المالك 29/12/2026 — customer-debt-name): لا حفظ جزئي — الفعل
 * الواحد «حفظ وتم التسليم» (sale-deliver): إنشاء البيع والتسليم والقبض
 * الفوري وتكلفة التوصيل في معاملة واحدة بمفتاح تكرار واحد.
 *
 * القبول (نص الأمر): بيع جديد بقي منه مبلغ بلا اسم → لا بيع ولا رقم
 * طلب مستهلك ولا حركة؛ الإرسال نفسه بالاسم يحفظه مرة واحدة؛ فشل تكلفة
 * التوصيل لا يترك بيعاً؛ ضغطتان تعطيان بيعاً واحداً؛ والأرقام النهائية
 * مطابقة لما يعطيه المسار القديم للمدخلات نفسها.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  accountTotal,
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
import { planSaleDeliveryCost } from "../../../../src/domain/manage/operations/saleDeliveryCost.js";
import {
  saveDeliveredSale,
  type SaveDeliveredSaleOutcome,
  type SaveDeliveredSaleResult,
} from "../application/manage/saveDeliveredSale.js";
import { computeManageFigures } from "../application/manage/readModel.js";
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
  const owner = `cdn3-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

interface CompositeInput {
  customerName?: string;
  collectFils?: number;
  deliveryCost?: { amountFils: number; source: "cash" | "account" | "personal" };
  requestId?: string;
}

async function composite(
  sql: postgres.Sql,
  ctx: { projectId: string; owner: string },
  input: CompositeInput,
) {
  return saveDeliveredSale(sql, {
    projectId: ctx.projectId,
    createdByAccountId: ctx.owner,
    requestId: input.requestId ?? `cdn3-${crypto.randomUUID()}`,
    today: AMMAN_TODAY,
    lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 30_000 }],
    plannedDeliveryOn: AMMAN_TODAY,
    finalPriceFils: 30_000,
    ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    deliver: {
      ...(input.collectFils === undefined
        ? {}
        : { collection: { amountFils: input.collectFils, box: "cash" as const } }),
    },
    ...(input.deliveryCost === undefined ? {} : { deliveryCost: input.deliveryCost }),
  });
}

/** كل ما يمكن أن يُكتب لعملية «حفظ وتم التسليم». */
async function stateCounts(sql: postgres.Sql, ctx: { projectId: string }) {
  const rows = await sql`
    SELECT
      (SELECT COUNT(*)::int FROM sale WHERE project_id = ${ctx.projectId}) AS sales,
      (SELECT COUNT(*)::int FROM operation WHERE project_id = ${ctx.projectId}) AS operations,
      (SELECT COUNT(*)::int FROM ledger_entry WHERE project_id = ${ctx.projectId}) AS entries,
      (SELECT COUNT(*)::int FROM ledger_posting WHERE project_id = ${ctx.projectId}) AS postings,
      (SELECT COUNT(*)::int FROM balance_line WHERE project_id = ${ctx.projectId}) AS lines,
      (SELECT next_order_no FROM project WHERE id = ${ctx.projectId}) AS next_order_no`;
  return {
    sales: rows[0].sales,
    operations: rows[0].operations,
    entries: rows[0].entries,
    postings: rows[0].postings,
    lines: rows[0].lines,
    nextOrderNo: Number(rows[0].next_order_no),
  };
}

/** نتيجة الفعل بعد تثبيت الحالة المتوقعة — نمط resultOf نفسه (تضييق
 * الاتحاد لطباعة الأنواع في برنامج فحص التطبيق). */
function compositeResult(
  outcome: SaveDeliveredSaleOutcome,
  expected: "applied" | "replay",
): SaveDeliveredSaleResult {
  if (outcome.outcome !== expected) throw new Error(`expected ${expected}, got ${outcome.outcome}`);
  return outcome.result;
}

describe("س3 — الفعل الواحد «حفظ وتم التسليم» (sale-deliver)", () => {
  it("بيع جديد بقي منه مبلغ بلا اسم: لا بيع ولا رقم طلب مستهلك ولا حركة — والإرسال نفسه بالاسم يحفظه مرة واحدة", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const before = await stateCounts(sql, ctx);
      const requestId = `cdn3-${crypto.randomUUID()}`;
      // بلا اسم → رفض تام: لا صف واحد زائد ولا رقم طلب مستهلك.
      await expect(composite(sql, ctx, { requestId })).rejects.toMatchObject({
        code: "E-NAME-REQUIRED-FOR-DEBT",
        details: { field: "customerName" },
      });
      expect(await stateCounts(sql, ctx)).toEqual(before);
      const reserved = await sql`
        SELECT COUNT(*)::int AS n FROM manage_v2_idempotency
        WHERE project_id = ${ctx.projectId} AND request_id = ${requestId}`;
      expect(reserved[0].n).toBe(0);
      // الإرسال نفسه بالمفتاح نفسه مع الاسم → بيع واحد محفوظ مرة واحدة.
      const applied = compositeResult(
        await composite(sql, ctx, { requestId, customerName: "سامي" }),
        "applied",
      );
      expect(applied.saleId.length).toBeGreaterThan(0);
      expect(applied.orderNo).toBe(1001);
      expect(applied.deliver.status).toBe("delivered_unpaid");
      const sale = await sql`SELECT customer_name FROM sale WHERE id = ${applied.saleId}`;
      expect(sale[0].customer_name).toBe("سامي");
      expect(await accountTotal(sql, ctx.projectId, "AR")).toBe(30_000);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("فشل تكلفة التوصيل لا يترك بيعاً — كل شيء يُرجَع", async () => {
    const ctx = await newProject(); // صندوق نقدي فقط
    await withSql(async sql => {
      const before = await stateCounts(sql, ctx);
      await expect(
        composite(sql, ctx, {
          customerName: "سامي",
          deliveryCost: { amountFils: 3_000, source: "account" }, // لا صندوق حساب → E-BOX-STATE
        }),
      ).rejects.toMatchObject({ code: "E-BOX-STATE" });
      expect(await stateCounts(sql, ctx)).toEqual(before);
    });
  });

  it("ضغطتان بالمفتاح نفسه تعطيان بيعاً واحداً (الرد يعاد حرفياً)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const requestId = `cdn3-${crypto.randomUUID()}`;
      const first = compositeResult(
        await composite(sql, ctx, { requestId, customerName: "سامي", collectFils: 10_000 }),
        "applied",
      );
      const second = compositeResult(
        await composite(sql, ctx, { requestId, customerName: "سامي", collectFils: 10_000 }),
        "replay",
      );
      expect(second).toEqual(first);
      const rows = await sql`SELECT COUNT(*)::int AS n FROM sale WHERE project_id = ${ctx.projectId}`;
      expect(rows[0].n).toBe(1);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("الأرقام النهائية مطابقة لما يعطيه المسار القديم للمدخلات نفسها", async () => {
    const ctxComposite = await newProject([{ kind: "cash", opening: { openingFils: 0 } }]);
    const ctxOld = await newProject([{ kind: "cash", opening: { openingFils: 0 } }]);
    await withSql(async sql => {
      const requestId = `cdn3-${crypto.randomUUID()}`;
      const viaComposite = await composite(sql, ctxComposite, {
        requestId,
        customerName: "سامي",
        collectFils: 10_000,
        deliveryCost: { amountFils: 3_000, source: "cash" },
      });
      expect(viaComposite.outcome).toBe("applied");

      /* المسار القديم: إنشاء ثم تسليم بتحصيله ثم تكلفة توصيل. */
      const created = resultOf(
        await runPlan(sql, () =>
          planSaleCreate({
            projectId: ctxOld.projectId,
            createdByAccountId: ctxOld.owner,
            requestId: `cdn3-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 30_000 }],
            plannedDeliveryOn: AMMAN_TODAY,
            finalPriceFils: 30_000,
            customerName: "سامي",
          }),
        ),
        "applied",
      );
      const oldSaleId = String((created.data as { saleId: string }).saleId);
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctxOld.projectId,
          createdByAccountId: ctxOld.owner,
          requestId: `cdn3-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId: oldSaleId,
          collection: { amountFils: 10_000, box: "cash" },
        }),
      );
      await runPlan(sql, () =>
        planSaleDeliveryCost({
          projectId: ctxOld.projectId,
          createdByAccountId: ctxOld.owner,
          requestId: `cdn3-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId: oldSaleId,
          amountFils: 3_000,
          source: "cash",
        }),
      );

      /* الأرقام النهائية متطابقة: الصناديق والحسابات وحالة الطلب
       * والمتبقي وعدد العمليات. */
      expect(await boxBalance(sql, ctxComposite.projectId, "cash")).toBe(
        await boxBalance(sql, ctxOld.projectId, "cash"),
      );
      for (const account of ["REV", "AR", "BOX", "EXP"]) {
        expect(await accountTotal(sql, ctxComposite.projectId, account)).toBe(
          await accountTotal(sql, ctxOld.projectId, account),
        );
      }
      const fc = await computeManageFigures(sql, ctxComposite.projectId, AMMAN_TODAY, "since_start");
      const fo = await computeManageFigures(sql, ctxOld.projectId, AMMAN_TODAY, "since_start");
      expect(fc.salesList).toHaveLength(1);
      expect(fo.salesList).toHaveLength(1);
      expect({ ...fc.salesList[0], id: "", saleId: "" }).toEqual({ ...fo.salesList[0], id: "", saleId: "" });
      expect(fc.receivables.fils).toBe(fo.receivables.fils);
      expect(fc.expenses.fils).toBe(fo.expenses.fils);
      expect(fc.bars).toEqual(fo.bars);
      /* أنواع العمليات نفسها (الترتيب الزمني واحد بتواريخ متطابقة والترتيب
       * داخل اللحظة عشوائي بالمعرّف — فتُقارن المجموعة مرتبة). */
      const opsC =
        await sql`SELECT kind FROM operation WHERE project_id = ${ctxComposite.projectId} ORDER BY kind`;
      const opsO = await sql`SELECT kind FROM operation WHERE project_id = ${ctxOld.projectId} ORDER BY kind`;
      expect(opsC).toEqual(opsO);
      await assertLedgerCoreInvariants(await ledgerState(sql, ctxComposite.projectId));
      await assertLedgerCoreInvariants(await ledgerState(sql, ctxOld.projectId));
    });
  });
});
