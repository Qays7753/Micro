/**
 * نق12 (أمر المالك 28/12/2026 — manage-batch-a): رقم قصير للطلب —
 * sale.order_no بعدّاد project.next_order_no من 1001، يُأخذ بأمر
 * UPDATE ... RETURNING واحد داخل معاملة الإنشاء نفسها (لا MAX)، ولا
 * يُعدَّل ولا يُعاد استعماله، والاستيراد يحفظ الأرقام ويضبط العدّاد.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { computeManageFigures } from "../application/manage/readModel.js";
import { exportManageProject } from "../application/manage/exportDelete.js";
import { importManageProject } from "../application/manage/importTransfer.js";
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

interface Ctx {
  projectId: string;
  owner: string;
}

async function newProject(): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `nq12-owner-${suffix()}`;
  const boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 50_000 } }];
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

function saleCreateInput(ctx: Ctx, requestId: string, customerName = "سامي") {
  return {
    projectId: ctx.projectId,
    createdByAccountId: ctx.owner,
    requestId,
    today: AMMAN_TODAY,
    lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 5_000 }],
    plannedDeliveryOn: AMMAN_TODAY,
    customerName,
  };
}

async function orderNumbersOf(ctx: Ctx): Promise<Array<number | null>> {
  const figures = await withSql(sql => computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month"));
  return figures.salesList.map(s => s.orderNo);
}

describe("نق12 (أمر المالك 28/12/2026 — manage-batch-a) — رقم قصير للطلب", () => {
  it("الطلب الأول 1001 والثاني 1002 — والطلبات المتزامنة تأخذ رقمين مختلفين، وإعادة الإرسال نفسه لا تأخذ رقماً ثانياً", async () => {
    const ctx = await newProject();
    /* إعادة الإرسال بالمفتاح نفسه (requestId واحد) = إعادة تشغيل لا رقم ثانٍ. */
    const first = await withSql(sql =>
      runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-same-key`))),
    );
    expect(resultOf(first, "applied").data?.orderNo).toBe(1001);
    const replay = await withSql(sql =>
      runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-same-key`))),
    );
    expect(replay.outcome).toBe("replay");
    expect(resultOf(replay, "replay").data?.orderNo).toBe(1001);

    /* متزامنان فعلاً: معاملتان متوازيتان على المشروع نفسه. */
    const [a, b] = await Promise.all([
      withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-par-a`)))),
      withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-par-b`)))),
    ]);
    const numbers = new Set(
      [resultOf(a, "applied").data?.orderNo, resultOf(b, "applied").data?.orderNo].filter(
        (n): n is number => n !== null && n !== undefined,
      ),
    );
    expect(numbers.size).toBe(2);
    await expect(orderNumbersOf(ctx)).resolves.toEqual([1001, 1002, 1003]);

    /* عدّاد المشروع وُضع بعد آخر رقم (لا MAX في أي مكان). */
    const counter = await withSql(async sql => {
      const rows = (await sql`SELECT next_order_no FROM project WHERE id = ${ctx.projectId}`) as Array<{
        next_order_no: number | string;
      }>;
      return Number(rows[0]!.next_order_no);
    });
    expect(counter).toBe(1004);
  });

  it("إلغاء 1002 ثم طلب جديد يعطي 1003 — الرقم لا يُعاد استعماله", async () => {
    const ctx = await newProject();
    const first = resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-c-1`)))),
      "applied",
    );
    const second = resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-c-2`)))),
      "applied",
    );
    expect([first.data?.orderNo, second.data?.orderNo]).toEqual([1001, 1002]);
    /* إلغاء الطلب (OP-SALE-CREATE قابل للإلغاء) لا يحرر رقمه. */
    const cancelled = await withSql(sql =>
      runPlan(sql, () =>
        planCancelOperation({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `nq12-c-x-${suffix()}`,
          today: AMMAN_TODAY,
          operationId: second.operationId,
        }),
      ),
    );
    expect(cancelled.outcome).toBe("applied");
    const third = resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-c-3`)))),
      "applied",
    );
    expect(third.data?.orderNo).toBe(1003);
    /* الملغى ما زال برقمه — الرقم لا يُعدَّل بالإلغاء. */
    await expect(orderNumbersOf(ctx)).resolves.toEqual([1001, 1002, 1003]);
  });

  it("مشروعان مختلفان يبدأ كل منهما من 1001", async () => {
    const ctxA = await newProject();
    const ctxB = await newProject();
    const a = resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctxA, `nq12-p-a`)))),
      "applied",
    );
    const b = resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctxB, `nq12-p-b`)))),
      "applied",
    );
    expect(a.data?.orderNo).toBe(1001);
    expect(b.data?.orderNo).toBe(1001);
  });

  it("التصدير ثم الاستيراد يحفظ الأرقام ويكمل من بعدها — وملف قديم بلا أرقام يُرقّم ولا يُرفض", async () => {
    const ctx = await newProject();
    resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-e-1`)))),
      "applied",
    );
    resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-e-2`)))),
      "applied",
    );
    /* التصدير ثم الاستيراد: الأرقام محفوظة. */
    const exported = await withSql(sql => exportManageProject(sql, ctx.projectId));
    const e = exported.envelope;
    const targetOwner = `nq12-target-${suffix()}`;
    const imported = await withSql(sql =>
      importManageProject(
        sql,
        {
          format: e.format,
          version: e.version,
          digest: e.digest,
          data: {
            project: e.project,
            boxes: e.boxes,
            products: e.products,
            productComponents: e.productComponents,
            sales: e.sales,
            saleLines: e.saleLines,
            balanceLines: e.balanceLines,
            operations: e.operations,
            entries: e.entries,
            postings: e.postings,
            absences: e.absences,
            reconciliations: e.reconciliations,
            reconciliationBoxes: e.reconciliationBoxes,
            idempotency: e.idempotency,
            paymentSchedules: e.paymentSchedules,
            paymentOccurrences: e.paymentOccurrences,
            /* أمر «المكونات المحفوظة» 31/12/2026: العائلة الرابعة عشرة في مظروف النسخة 4. */
            savedComponents: e.savedComponents,
            /* أمر «اسأل مايكرو: خادم المساعد الذكي» 31/12/2026 (DOC-078): العائلة
             * الخامسة عشرة في مظروف النسخة 5 — ذاكرة المساعد. */
            askMemory: e.askMemory,
          },
        },
        { ownerAccountId: targetOwner },
      ),
    );
    const importedCtx: Ctx = { projectId: imported.projectId, owner: targetOwner };
    /* ترتيب القائمة ليس ترتيب الرقم (لا ORDER BY في لقطة الطلبات) —
     * المهم: المجموعة نفسها {1001, 1002}. */
    const importedNumbers = (await orderNumbersOf(importedCtx)).slice().sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(importedNumbers).toEqual([1001, 1002]);
    /* طلب جديد في المستورد يكمل بعد أعلاها: 1003. */
    const next = resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(importedCtx, `nq12-e-next`)))),
      "applied",
    );
    expect(next.data?.orderNo).toBe(1003);

    /* ملف قديم بلا أرقام: تُرقّم طلبتاه بالقاعدة نفسها ولا يُرفض. */
    const oldEnvelope = {
      format: e.format,
      version: e.version,
      data: {
        ...e,
        sales: e.sales.map((row: Record<string, unknown>) => {
          const { order_no: _dropped, ...rest } = row;
          return rest;
        }),
      },
    } as unknown as Parameters<typeof importManageProject>[1];
    /* الهضم لا يطابق بعد حذف الحقل — يُعاد حسابه ببنّاع التصدير نفسه:
     * نبني المظروف من دالة الهضم الصادقة (digestOfEnvelopeData). */
    const { digestOfEnvelopeData } = await import("../application/manage/exportDelete.js");
    oldEnvelope.digest = await digestOfEnvelopeData(
      oldEnvelope.data as Parameters<typeof digestOfEnvelopeData>[0],
    );
    const oldTarget = `nq12-old-${suffix()}`;
    const oldImported = await withSql(sql =>
      importManageProject(sql, oldEnvelope, { ownerAccountId: oldTarget }),
    );
    const oldCtx: Ctx = { projectId: oldImported.projectId, owner: oldTarget };
    const oldNumbers = (await orderNumbersOf(oldCtx)).slice().sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(oldNumbers).toEqual([1001, 1002]);
  });

  it("القراءات ترجع الرقم: التفاصيل والتقويم وقوائم الطلبات", async () => {
    const ctx = await newProject();
    const created = resultOf(
      await withSql(sql => runPlan(sql, () => planSaleCreate(saleCreateInput(ctx, `nq12-r-1`)))),
      "applied",
    );
    /* التفاصيل. */
    const { readSaleDetails } = await import("../application/manage/saleDetails.js");
    const details = await withSql(sql =>
      readSaleDetails(sql, ctx.projectId, String(created.data?.saleId), AMMAN_TODAY),
    );
    expect(details.sale.orderNo).toBe(1001);
    /* التقويم (الطلب مجدول اليوم — متتبَّع افتراضياً). */
    const { readOrdersCalendar } = await import("../application/manage/ordersCalendar.js");
    const calendar = await withSql(sql =>
      readOrdersCalendar(sql, ctx.projectId, AMMAN_TODAY, AMMAN_TODAY, AMMAN_TODAY),
    );
    const order = calendar.days.find(d => d.date === AMMAN_TODAY)?.orders[0];
    expect(order?.orderNo).toBe(1001);
  });
});
