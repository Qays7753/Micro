/**
 * نق1 (أمر المالك 28/12/2026 — manage-batch-a): وقت الطلب ومدته —
 * عمودان يقبلان NULL على sale: وقت التسليم المخطط بالدقائق من منتصف
 * الليل (0–1439) والمدة بالدقائق (> 0)، وقيد يمنع المدة بلا وقت
 * (ترحيل 0057). الإنشاء والتعديل يقبلانهما؛ null في التعديل يمسح وغياب
 * الحقل لا يغيّر شيئاً؛ التعديل بلا عملية ولا قيد مالي (مثل العنوان).
 * الطلبات والتقويم والتفاصيل ترجعهما؛ داخل اليوم: صاحب الوقت أولاً
 * تصاعدياً ثم بلا وقت. التصدير والاستيراد يشملانهما.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { updateSaleFields } from "../application/manage/saleEdits.js";
import { computeManageFigures } from "../application/manage/readModel.js";
import { readOrdersCalendar } from "../application/manage/ordersCalendar.js";
import { readSaleDetails } from "../application/manage/saleDetails.js";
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

async function newProject() {
  const projectId = crypto.randomUUID();
  const owner = `nq1-owner-${suffix()}`;
  const boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 50_000 } }];
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

async function createSale(
  ctx: { projectId: string; owner: string },
  requestId: string,
  fields: { plannedTimeMinutes?: unknown; plannedDurationMinutes?: unknown } = {},
): Promise<{ saleId: string }> {
  const result = resultOf(
    await withSql(sql =>
      runPlan(sql, () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId,
          today: AMMAN_TODAY,
          lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 5_000 }],
          plannedDeliveryOn: AMMAN_TODAY,
          customerName: "سامي",
          plannedTimeMinutes: fields.plannedTimeMinutes ?? null,
          plannedDurationMinutes: fields.plannedDurationMinutes ?? null,
        }),
      ),
    ),
    "applied",
  );
  return { saleId: String(result.data?.saleId) };
}

describe("نق1 (أمر المالك 28/12/2026 — manage-batch-a) — وقت الطلب ومدته", () => {
  it("طلب بلا وقت يُحفظ كما اليوم — والقراءات ترجع الوقت والمدة", async () => {
    const ctx = await newProject();
    const created = await createSale(ctx, `nq1-a`);
    const figures = await withSql(sql => computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month"));
    expect(figures.salesList[0]).toMatchObject({
      plannedTimeMinutes: null,
      plannedDurationMinutes: null,
    });
    /* التفاصيل. */
    const details = await withSql(sql => readSaleDetails(sql, ctx.projectId, created.saleId, AMMAN_TODAY));
    expect(details.sale.plannedTimeMinutes).toBeNull();
    expect(details.sale.plannedDurationMinutes).toBeNull();
    void figures;
  });

  it("ثلاثة طلبات في يوم واحد (14:00 و09:00 وبلا وقت) ترجع في التقويم: 09:00 ثم 14:00 ثم بلا وقت", async () => {
    const ctx = await newProject();
    await createSale(ctx, `nq1-b-1`, { plannedTimeMinutes: 14 * 60 });
    await createSale(ctx, `nq1-b-2`, { plannedTimeMinutes: 9 * 60 });
    await createSale(ctx, `nq1-b-3`);
    const calendar = await withSql(sql =>
      readOrdersCalendar(sql, ctx.projectId, AMMAN_TODAY, AMMAN_TODAY, AMMAN_TODAY),
    );
    const orders = calendar.days.find(d => d.date === AMMAN_TODAY)?.orders ?? [];
    expect(orders.map(o => o.time)).toEqual([9 * 60, 14 * 60, null]);
    expect(orders.map(o => o.status)).toHaveLength(3);
  });

  it("القيم 1440 و-1 ومدة 0 ومدة بلا وقت مرفوضة — والمدة مع الوقت مقبولة", async () => {
    const ctx = await newProject();
    await expect(
      withSql(async sql =>
        runPlan(sql, () =>
          planSaleCreate({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `nq1-bad-1`,
            today: AMMAN_TODAY,
            lines: [{ description: "x", quantityMilli: 1000, unitPriceFils: 1000 }],
            plannedDeliveryOn: AMMAN_TODAY,
            plannedTimeMinutes: 1440,
            plannedDurationMinutes: null,
          }),
        ),
      ),
    ).rejects.toThrow("E-AMOUNT");
    await expect(
      withSql(async sql =>
        runPlan(sql, () =>
          planSaleCreate({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `nq1-bad-2`,
            today: AMMAN_TODAY,
            lines: [{ description: "x", quantityMilli: 1000, unitPriceFils: 1000 }],
            plannedDeliveryOn: AMMAN_TODAY,
            plannedTimeMinutes: -1,
            plannedDurationMinutes: null,
          }),
        ),
      ),
    ).rejects.toThrow("E-AMOUNT");
    await expect(
      withSql(async sql =>
        runPlan(sql, () =>
          planSaleCreate({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `nq1-bad-3`,
            today: AMMAN_TODAY,
            lines: [{ description: "x", quantityMilli: 1000, unitPriceFils: 1000 }],
            plannedDeliveryOn: AMMAN_TODAY,
            plannedTimeMinutes: 600,
            plannedDurationMinutes: 0,
          }),
        ),
      ),
    ).rejects.toThrow("E-AMOUNT");
    await expect(
      withSql(async sql =>
        runPlan(sql, () =>
          planSaleCreate({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `nq1-bad-4`,
            today: AMMAN_TODAY,
            lines: [{ description: "x", quantityMilli: 1000, unitPriceFils: 1000 }],
            plannedDeliveryOn: AMMAN_TODAY,
            plannedTimeMinutes: null,
            plannedDurationMinutes: 30,
          }),
        ),
      ),
    ).rejects.toThrow("E-AMOUNT");
    /* القيمة السليمة: وقت مع مدة. */
    const ok = await createSale(ctx, `nq1-b-ok`, { plannedTimeMinutes: 600, plannedDurationMinutes: 30 });
    const details = await withSql(sql => readSaleDetails(sql, ctx.projectId, ok.saleId, AMMAN_TODAY));
    expect(details.sale.plannedTimeMinutes).toBe(600);
    expect(details.sale.plannedDurationMinutes).toBe(30);
  });

  it("التعديل: null يمسح (والوقت يمسح المدة معه) وغياب الحقل لا يغيّر — ولا رصيد ولا عملية", async () => {
    const ctx = await newProject();
    const created = await createSale(ctx, `nq1-c-1`, { plannedTimeMinutes: 600, plannedDurationMinutes: 30 });
    /* غياب الحقلين لا يغيّر شيئاً (تعديل العنوان وحده). */
    await withSql(sql =>
      updateSaleFields(sql, {
        projectId: ctx.projectId,
        saleId: created.saleId,
        title: "عنوان جديد",
      }),
    );
    let details = await withSql(sql => readSaleDetails(sql, ctx.projectId, created.saleId, AMMAN_TODAY));
    expect(details.sale.plannedTimeMinutes).toBe(600);
    expect(details.sale.plannedDurationMinutes).toBe(30);
    /* مسح الوقت يمسح المدة معه. */
    await withSql(sql =>
      updateSaleFields(sql, {
        projectId: ctx.projectId,
        saleId: created.saleId,
        plannedTimeMinutes: null,
      }),
    );
    details = await withSql(sql => readSaleDetails(sql, ctx.projectId, created.saleId, AMMAN_TODAY));
    expect(details.sale.plannedTimeMinutes).toBeNull();
    expect(details.sale.plannedDurationMinutes).toBeNull();
    /* مسح المدة وحده جائز. */
    await withSql(sql =>
      updateSaleFields(sql, {
        projectId: ctx.projectId,
        saleId: created.saleId,
        plannedTimeMinutes: 720,
        plannedDurationMinutes: null,
      }),
    );
    details = await withSql(sql => readSaleDetails(sql, ctx.projectId, created.saleId, AMMAN_TODAY));
    expect(details.sale.plannedTimeMinutes).toBe(720);
    expect(details.sale.plannedDurationMinutes).toBeNull();
    /* لا عملية ولا قيد مالي — الصناديق لم تتغير وبلا OP جديد. */
    const ops = await withSql(async sql => {
      const rows = (await sql`
        SELECT COUNT(*)::int AS n FROM operation
        WHERE project_id = ${ctx.projectId} AND sale_id = ${created.saleId}`) as Array<{ n: number }>;
      return rows[0]!.n;
    });
    expect(ops).toBe(1); /* عملية الإنشاء وحدها */
  });

  it("التصدير ثم الاستيراد يشمل الحقلين — والقيم تعبر كما هي", async () => {
    const ctx = await newProject();
    await createSale(ctx, `nq1-d-1`, { plannedTimeMinutes: 9 * 60, plannedDurationMinutes: 45 });
    await createSale(ctx, `nq1-d-2`);
    const exported = await withSql(sql => exportManageProject(sql, ctx.projectId));
    const e = exported.envelope;
    const targetOwner = `nq1-target-${suffix()}`;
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
    const figures = await withSql(sql => computeManageFigures(sql, imported.projectId, AMMAN_TODAY, "month"));
    const times = new Map(figures.salesList.map(s => [s.orderNo, s.plannedTimeMinutes]));
    const durations = new Map(figures.salesList.map(s => [s.orderNo, s.plannedDurationMinutes]));
    expect([...times.values()].sort()).toEqual([null, 9 * 60].sort());
    expect([...durations.values()].sort()).toEqual([null, 45].sort());
  });
});
