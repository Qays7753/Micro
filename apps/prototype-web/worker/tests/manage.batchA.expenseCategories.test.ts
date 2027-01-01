/**
 * نق11 (أمر المالك 28/12/2026 — manage-batch-a): نوعان جديدان للمصروف —
 * wages «رواتب وأجور» وsubscriptions «اشتراكات» في القيود الثلاثة (ترحيل
 * 0055) وكل قوائم الأنواع؛ لا نقل لمصروف قديم ولا تغيير أسماء.
 *
 * قبول الأمر لكل نوع: تسجيل، وتعديل، وإلغاء، وموعد دفع، وتصدير ثم استيراد.
 * المبلغ يظهر بنوعه في مصاريف الشهر (expensesByCategory) والمجموع لا يتغير.
 * النوع غير المعروف ما زال مرفوضاً.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { computeManageFigures } from "../application/manage/readModel.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { createPaymentSchedule } from "../application/manage/paymentSchedules.js";
import { exportManageProject } from "../application/manage/exportDelete.js";
import { importManageProject } from "../application/manage/importTransfer.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";
import type { CorrectInput } from "../../../../src/domain/manage/operations/correct.js";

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
  const owner = `batcha-owner-${suffix()}`;
  const boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 500_000 } }];
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

async function recordExpense(
  ctx: { projectId: string; owner: string },
  input: { amountFils: number; category: string; effectiveOn?: string },
): Promise<string> {
  const result = await withSql(sql =>
    runPlan(sql, () =>
      planExpense({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `batcha-${suffix()}`,
        today: AMMAN_TODAY,
        amountFils: input.amountFils,
        category: input.category,
        payment: { type: "full" },
        source: "cash",
        ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
      }),
    ),
  );
  expect(result.outcome).toBe("applied");
  return resultOf(result, "applied").operationId;
}

describe("نق11 (أمر المالك 28/12/2026 — manage-batch-a) — نوعا المصروف الجديدان", () => {
  for (const category of ["wages", "subscriptions"] as const) {
    it(`${category}: تسجيل وتعديل وإلغاء وموعد دفع — والمبلغ يظهر بنوعه والمجموع لا يتغير`, async () => {
      const ctx = await newProject();
      /* 1) التسجيل: مصروف 12.000 بالنوع الجديد يقبل ويرحيل EXP بفئته. */
      const originalId = await recordExpense(ctx, { amountFils: 12_000, category });
      await withSql(async sql => {
        const rows = await sql`
          SELECT p.category, p.delta_minor FROM ledger_posting p
          JOIN ledger_entry e ON e.id = p.entry_id
          WHERE p.project_id = ${ctx.projectId} AND p.account = 'EXP'`;
        expect(rows).toEqual([{ category, delta_minor: "12000" }]);
      });

      /* 2) الظهور: مصاريف الشهر تعرض النوع بنصه والمجموع كامل. */
      const figures = await withSql(sql => computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month"));
      const entry = figures.expensesByCategory.find(row => row.category === category);
      expect(entry?.text).toBe("12.000 د");
      expect(figures.expenses.fils).toBe(12_000);

      /* 3) التعديل: تصحيح المبلغ إلى 8.000 بنفس النوع الجديد — التصحيح
       *    بنوع النموذج نفسه (كمسار الشاشة). */
      const corrected = await withSql(sql =>
        runPlan(sql, () =>
          planCorrect({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `batcha-c-${suffix()}`,
            today: AMMAN_TODAY,
            operationId: originalId,
            inputs: { amountFils: 8_000, category, payment: { type: "full" }, source: "cash" },
          } as CorrectInput),
        ),
      );
      expect(corrected.outcome).toBe("applied");
      const figuresAfterCorrect = await withSql(sql =>
        computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month"),
      );
      expect(figuresAfterCorrect.expensesByCategory.find(row => row.category === category)?.fils).toBe(8_000);

      /* 4) الإلغاء: مصروف ثانٍ بالنوع الجديد يُلغى فيختفي مبلغه. */
      const secondId = await recordExpense(ctx, { amountFils: 5_000, category });
      const cancelled = await withSql(sql =>
        runPlan(sql, () =>
          planCancelOperation({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `batcha-x-${suffix()}`,
            today: AMMAN_TODAY,
            operationId: secondId,
          }),
        ),
      );
      expect(cancelled.outcome).toBe("applied");
      const figuresAfterCancel = await withSql(sql =>
        computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month"),
      );
      expect(figuresAfterCancel.expensesByCategory.find(row => row.category === category)?.fils).toBe(8_000);

      /* 5) موعد الدفع بالنوع الجديد (sale_delivery تبقى ممنوعة هنا
       *    بالقيد — لا نختبرها لأنها خارج الأنواع القابلة للإدخال). */
      const schedule = await withSql(sql =>
        createPaymentSchedule(sql, {
          projectId: ctx.projectId,
          scheduleId: crypto.randomUUID(),
          name: "موعد جديد",
          amountFils: 5_000,
          firstDueOn: "2027-01-01",
          repeat: "monthly",
          category,
        }),
      );
      expect(schedule.scheduleId).toBeTruthy();
      expect(schedule.category).toBe(category);
    });
  }

  it("النوع غير المعروف مرفوض في المصروف والموعد معاً", async () => {
    const ctx = await newProject();
    /* planExpense يرمي عند التخطيط نفسه (قبل أي كتابة) — غلاف غير متزامن
     * يجعل الرمي رفضًا قابلًا للتوكيد. */
    await expect(
      withSql(async sql =>
        runPlan(sql, () =>
          planExpense({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `batcha-bad-${suffix()}`,
            today: AMMAN_TODAY,
            amountFils: 1_000,
            category: "parties",
            payment: { type: "full" },
            source: "cash",
          }),
        ),
      ),
    ).rejects.toThrow("E-AMOUNT");
    /* النوع غير المعروف في الموعد مرفوض كذلك (المُحقق يرمي E-AMOUNT). */
    await expect(
      withSql(async sql =>
        createPaymentSchedule(sql, {
          projectId: ctx.projectId,
          scheduleId: crypto.randomUUID(),
          name: "موعد مجهول",
          amountFils: 1_000,
          firstDueOn: "2027-01-01",
          category: "parties",
        }),
      ),
    ).rejects.toThrow("E-AMOUNT");
  });

  it("التصدير ثم الاستيراد: النوعان الجديدان يعبران والمبلغ كما هو", async () => {
    const ctx = await newProject();
    await recordExpense(ctx, { amountFils: 20_000, category: "wages" });
    await recordExpense(ctx, { amountFils: 7_000, category: "subscriptions" });
    /* تصدير المشروع الحقيقي ثم استيراده في حساب مالك جديد. */
    const exported = await withSql(sql => exportManageProject(sql, ctx.projectId));
    const targetOwner = `batcha-target-${suffix()}`;
    const e = exported.envelope;
    /* شكل المسار (M2.12): العائلات تحت data — نفس بناء رد التصدير. */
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
    expect(imported.projectId).toBeTruthy();
    const figures = await withSql(sql => computeManageFigures(sql, imported.projectId, AMMAN_TODAY, "month"));
    expect(figures.expensesByCategory.find(row => row.category === "wages")?.fils).toBe(20_000);
    expect(figures.expensesByCategory.find(row => row.category === "subscriptions")?.fils).toBe(7_000);
    expect(figures.expenses.fils).toBe(27_000);
  });
});
