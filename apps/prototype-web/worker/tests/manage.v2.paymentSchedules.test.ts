/**
 * أمر منطق «الطلبات» و«مواعيد الدفع» و«راجع فلوسك» 22/12/2026 — الجزء 3
 * (مواصفة MICRO-PAYMENTS-REVIEW-LOGIC-1.1 §2 وقبولات L1–L11 وL14 وL16):
 * مواعيد الدفع — الجدولان والقواعد PS-1…PS-11 و«يبقى بعدها» والإغلاق
 * داخل معاملة العملية وإعادة الفتح عند العكس والتصحيح.
 *
 * التغطية (الأرقام حرفية من جدول القبول):
 *  - L1: إضافة موعد لا تمس الرصيد ولا الربح ولا الدفتر (PS-2).
 *  - L2: «دفعت» قراءة تعبئة فقط — لا عملية قبل الحفظ.
 *  - L3: «دفعت» 250 من النقد: مصروف إيجار 250 والنقد −250 والدفعة paid.
 *  - L4: إرسال الحفظ مرتين بالمعرّف نفسه: عملية واحدة (R-25).
 *  - L5: إلغاء عملية الدفع: الدفعة ترجع مفتوحة (PS-7).
 *  - L6: شهري من 31/1/2027: 28/2 ثم 31/3 ثم 30/4 (PS-1).
 *  - L7: دين مورّد 205 بتاريخ 24/12 دُفع منه 100: يبقى 105 بالتاريخ نفسه
 *    في «المواعيد» و«لمين عليك» معاً (PS-6).
 *  - L8: دين بلا تاريخ لا يظهر في «مواعيد الدفع» (§2.2).
 *  - L9: مثال 2.5: 595.500 − (45 + 205 + 250) = 95.500.
 *  - L10: صندوق غير معروف: لا «يبقى بعدها» و«عليك حتى» باقٍ.
 *  - L11: دفعة بعد 4 أيام بالتصنيف نفسه: الاقتراح ظاهر، ودون تحديده تبقى
 *    الدفعة مفتوحة (PS-11 — لا إغلاق تلقائي).
 *  - L14: شهري فاتت منه دفعتان: سؤال واحد مجمّع (§2.6) — «دفعتها كلها»
 *    عملية لكل دفعة بتاريخ اليوم وتاريخ الاستحقاق يبقى.
 *  - L16: لا سؤال عن مبيعات أو مصاريف تقديرية (بنية الجواب).
 *  - PS-5: دفع جزئي يغلق الدفعة بالمبلغ المدفوع والباقي دين.
 *  - PS-8: التخطي بلا أثر مالي والشهر التالي يبقى.
 *  - PS-9: التعديل يسري على المفتوحة القادمة وحدها.
 *  - PS-10: الإيقاف لا يحذف ما دُفع ولا يشتق الجديد.
 *  - PS-7 (تصحيح): الدفعة تتبع الإصدار الحالي بمعرّفه ومبلغه المصحَّح.
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL. اختبارات
 * الوحدة بيوم ثابت (24/12/2026)؛ والمسار بتواريخ نسبية من ساعة عمّان
 * الحقيقية. المسارات التي تبني حالة تنتهي بـINV-1 + INV-2.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import {
  fileSqlUrl,
  ledgerState,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { monthlyDueOn } from "../../../../src/domain/manage/payments.js";
import { computeManageFigures } from "../application/manage/readModel.js";
import {
  createPaymentSchedule,
  setBalanceLineDueOn,
  skipPaymentOccurrence,
  stopPaymentSchedule,
  updatePaymentSchedule,
} from "../application/manage/paymentSchedules.js";
import { readExpenseOccurrenceSuggestion, readPaymentDates } from "../application/manage/paymentDatesRead.js";
import { readBalanceLineDetails } from "../application/manage/operationDetails.js";
import { localDatePlusDays } from "../../../../src/domain/shared/numeric.js";
import { ammanDateString } from "../clock.ts";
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

const TODAY = "2026-12-24";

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

async function newProject(openingFils = 595_500): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `mps-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: TODAY,
      boxes: [{ kind: "cash", opening: { openingFils: openingFils } }],
    }),
  );
  return { projectId, owner };
}

async function addSchedule(
  sql: postgres.Sql,
  ctx: Ctx,
  input: {
    name: string;
    amountFils: number;
    firstDueOn: string;
    repeat?: "none" | "monthly";
    category?: string;
  },
): Promise<string> {
  const schedule = await createPaymentSchedule(sql, {
    projectId: ctx.projectId,
    scheduleId: crypto.randomUUID(),
    name: input.name,
    amountFils: input.amountFils,
    firstDueOn: input.firstDueOn,
    ...(input.repeat === undefined ? {} : { repeat: input.repeat }),
    ...(input.category === undefined ? {} : { category: input.category }),
  });
  return schedule.scheduleId;
}

async function counts(sql: postgres.Sql, ctx: Ctx): Promise<{ operations: number; entries: number }> {
  const operations = await sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${ctx.projectId}`;
  const entries = await sql`SELECT count(*)::int AS n FROM ledger_entry WHERE project_id = ${ctx.projectId}`;
  return { operations: operations[0]!.n, entries: entries[0]!.n };
}

async function occurrenceOf(sql: postgres.Sql, ctx: Ctx, scheduleId: string, dueOn: string) {
  const rows = (await sql`
    SELECT status, amount_minor, operation_id, due_on::text AS due_on
    FROM payment_occurrence
    WHERE project_id = ${ctx.projectId} AND schedule_id = ${scheduleId} AND due_on = ${dueOn}`) as Array<{
    status: string;
    amount_minor: number;
    operation_id: string | null;
    due_on: string;
  }>;
  const row = rows[0];
  return row === undefined
    ? null
    : {
        status: String(row.status),
        amount_minor: Number(row.amount_minor),
        operation_id: row.operation_id === null ? null : String(row.operation_id),
        due_on: String(row.due_on),
      };
}

async function payExpense(
  sql: postgres.Sql,
  ctx: Ctx,
  input: {
    amountFils: number;
    category: string;
    payment: Record<string, unknown>;
    occurrence?: { scheduleId: string; dueOn: string };
    effectiveOn?: string;
    supplierName?: string;
  },
): Promise<string> {
  const outcome = await runPlan(sql, () =>
    planExpense({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `mps-${crypto.randomUUID()}`,
      today: TODAY,
      amountFils: input.amountFils,
      category: input.category,
      payment: input.payment,
      source: input.payment.type === "credit" ? undefined : "cash",
      ...(input.supplierName === undefined ? {} : { supplierName: input.supplierName }),
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
      ...(input.occurrence === undefined
        ? {}
        : { paymentOccurrence: { scheduleId: input.occurrence.scheduleId, dueOn: input.occurrence.dueOn } }),
    }),
  );
  return resultOf(outcome, "applied").operationId;
}

/* ── PS-1/L6 والقواعد النقية ──────────────────────────────────────────── */

describe("الجزء 3 — مواعيد الدفع (§2)", () => {
  it("L6/PS-1: شهري من 31/1/2027 ← 28/2 ثم 31/3 ثم 30/4 (يعود إلى الأصل)", () => {
    expect(monthlyDueOn("2027-01-31", 1)).toBe("2027-02-28");
    expect(monthlyDueOn("2027-01-31", 2)).toBe("2027-03-31");
    expect(monthlyDueOn("2027-01-31", 3)).toBe("2027-04-30");
    expect(monthlyDueOn("2026-11-30", 3)).toBe("2027-02-28");
    expect(monthlyDueOn("2026-12-15", 1)).toBe("2027-01-15");
  });

  it("L1/PS-2: إضافة موعد وتعديله وإيقافه لا يمس الرصيد ولا الربح ولا الدفتر", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const before = await computeManageFigures(sql, ctx.projectId, TODAY, "month");
      const beforeCounts = await counts(sql, ctx);
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار المحل",
        amountFils: 250_000,
        firstDueOn: "2026-12-28",
        repeat: "monthly",
        category: "rent",
      });
      await updatePaymentSchedule(sql, {
        projectId: ctx.projectId,
        scheduleId,
        today: TODAY,
        amountFils: 260_000,
      });
      await stopPaymentSchedule(sql, { projectId: ctx.projectId, scheduleId, stoppedOn: TODAY });
      const after = await computeManageFigures(sql, ctx.projectId, TODAY, "month");
      const afterCounts = await counts(sql, ctx);
      expect(after.totalBalance.fils).toBe(before.totalBalance.fils);
      expect(after.netProfit.fils).toBe(before.netProfit.fils);
      expect(afterCounts).toEqual(beforeCounts);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("L2: «دفعت» تعبئة قراءة فقط — لا عملية قبل الحفظ، والدفعة مفتوحة", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "كهرباء",
        amountFils: 45_000,
        firstDueOn: "2026-12-26",
        category: "utilities",
      });
      const before = await counts(sql, ctx);
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      const suggestion = await readExpenseOccurrenceSuggestion(sql, ctx.projectId, TODAY, "utilities");
      expect(await counts(sql, ctx)).toEqual(before);
      const row = dates.rows.find(r => r.scheduleId === scheduleId);
      expect(row?.amountFils).toBe(45_000);
      expect(suggestion.occurrence?.scheduleId).toBe(scheduleId);
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-26")).toMatchObject({ status: "open" });
    });
  });

  it("L3/PS-4: «دفعت» 250 من النقد ← مصروف إيجار 250 والنقد −250 والدفعة paid", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-12-28",
        category: "rent",
      });
      const operationId = await payExpense(sql, ctx, {
        amountFils: 250_000,
        category: "rent",
        payment: { type: "full" },
        occurrence: { scheduleId, dueOn: "2026-12-28" },
      });
      const figures = await computeManageFigures(sql, ctx.projectId, TODAY, "month");
      expect(figures.expenses.fils).toBe(250_000);
      expect(figures.totalBalance.fils).toBe(595_500 - 250_000);
      const occurrence = await occurrenceOf(sql, ctx, scheduleId, "2026-12-28");
      expect(occurrence).toMatchObject({ status: "paid", amount_minor: 250_000 });
      expect(occurrence?.operation_id).toBe(operationId);
      /* والصف يخرج من القائمة. */
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.rows.find(r => r.scheduleId === scheduleId)).toBeUndefined();
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("L4: إرسال الحفظ مرتين بالمعرّف نفسه ← عملية واحدة (replay)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-12-28",
        category: "rent",
      });
      const requestId = `mps-${crypto.randomUUID()}`;
      const make = () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId,
          today: TODAY,
          amountFils: 250_000,
          category: "rent",
          payment: { type: "full" },
          source: "cash",
          paymentOccurrence: { scheduleId, dueOn: "2026-12-28" },
        });
      const first = resultOf(await runPlan(sql, make), "applied");
      const second = resultOf(await runPlan(sql, make), "replay");
      expect(second.operationId).toBe(first.operationId);
      const operations =
        await sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${ctx.projectId} AND kind = 'OP-EXPENSE'`;
      expect(operations[0]!.n).toBe(1);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("L5/PS-7: إلغاء عملية الدفع ← الدفعة ترجع مفتوحة", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-12-28",
        category: "rent",
      });
      const operationId = await payExpense(sql, ctx, {
        amountFils: 250_000,
        category: "rent",
        payment: { type: "full" },
        occurrence: { scheduleId, dueOn: "2026-12-28" },
      });
      expect((await occurrenceOf(sql, ctx, scheduleId, "2026-12-28"))?.status).toBe("paid");
      await runPlan(sql, () =>
        planCancelOperation({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mps-${crypto.randomUUID()}`,
          today: TODAY,
          operationId,
        }),
      );
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-28")).toMatchObject({
        status: "open",
        operation_id: null,
      });
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.rows.find(r => r.scheduleId === scheduleId)?.amountFils).toBe(250_000);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("PS-7 (تصحيح): الدفعة تتبع الإصدار الحالي بمعرّفه والمبلغ المصحَّح", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-12-28",
        category: "rent",
      });
      const operationId = await payExpense(sql, ctx, {
        amountFils: 250_000,
        category: "rent",
        payment: { type: "full" },
        occurrence: { scheduleId, dueOn: "2026-12-28" },
      });
      const correction = await runPlan(sql, () =>
        planCorrect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mps-${crypto.randomUUID()}`,
          today: TODAY,
          operationId,
          inputs: {
            amountFils: 255_000,
            category: "rent",
            payment: { type: "full" },
            source: "cash",
          },
        }),
      );
      const correctionId = resultOf(correction, "applied").operationId;
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-28")).toMatchObject({
        status: "paid",
        amount_minor: 255_000,
        operation_id: correctionId,
      });
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("PS-5: دفع جزئي يغلق الدفعة بالمبلغ المدفوع والباقي دين عليه", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "كهرباء",
        amountFils: 60_000,
        firstDueOn: "2026-12-26",
        category: "utilities",
      });
      await payExpense(sql, ctx, {
        amountFils: 60_000,
        category: "utilities",
        payment: { type: "partial", paidFils: 40_000 },
        supplierName: "شركة الكهرباء",
        occurrence: { scheduleId, dueOn: "2026-12-26" },
      });
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-26")).toMatchObject({
        status: "paid",
        amount_minor: 40_000,
      });
      /* الباقي دين: خط مورّد مفتوح بـ20.000. */
      const figures = await computeManageFigures(sql, ctx.projectId, TODAY, "month");
      const supplier = figures.balanceLines.find(l => l.kind === "supplier");
      expect(supplier?.outstandingFils).toBe(20_000);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("PS-8: «لن أدفعه هذه المرة» بلا أثر مالي، والشهر التالي يبقى", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-11-28",
        repeat: "monthly",
        category: "rent",
      });
      const before = await counts(sql, ctx);
      const skipped = await skipPaymentOccurrence(sql, {
        projectId: ctx.projectId,
        scheduleId,
        dueOn: "2026-11-28",
      });
      expect(skipped.status).toBe("skipped");
      expect(await counts(sql, ctx)).toEqual(before);
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      const scheduleRows = dates.rows.filter(r => r.scheduleId === scheduleId);
      /* المتخطاة لا تظهر؛ والشهر التالي (28/12) باقٍ. */
      expect(scheduleRows.map(r => r.dueOn)).toEqual(["2026-12-28", "2027-01-28"]);
      expect(scheduleRows[0]!.bucket).toBe("this_week");
      expect(scheduleRows[1]!.bucket).toBe("next_month");
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("PS-9: تعديل الموعد يسري على الدفعات المفتوحة القادمة وحدها", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-12-28",
        repeat: "monthly",
        category: "rent",
      });
      await payExpense(sql, ctx, {
        amountFils: 250_000,
        category: "rent",
        payment: { type: "full" },
        occurrence: { scheduleId, dueOn: "2026-12-28" },
      });
      await updatePaymentSchedule(sql, {
        projectId: ctx.projectId,
        scheduleId,
        today: TODAY,
        amountFils: 300_000,
      });
      /* المدفوع لا يتغير. */
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-28")).toMatchObject({
        status: "paid",
        amount_minor: 250_000,
      });
      /* والمشتقّة القادمة (28/1) بالمبلغ الجديد. */
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      const january = dates.rows.find(r => r.scheduleId === scheduleId && r.dueOn === "2027-01-28");
      expect(january?.amountFils).toBe(300_000);
      expect(january?.bucket).toBe("next_month");
    });
  });

  it("PS-10: «أوقف الموعد» لا يحذف ما دُفع ولا يشتق الجديد", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-11-28",
        repeat: "monthly",
        category: "rent",
      });
      await payExpense(sql, ctx, {
        amountFils: 250_000,
        category: "rent",
        payment: { type: "full" },
        occurrence: { scheduleId, dueOn: "2026-11-28" },
      });
      await stopPaymentSchedule(sql, { projectId: ctx.projectId, scheduleId, stoppedOn: TODAY });
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.rows.find(r => r.scheduleId === scheduleId)).toBeUndefined();
      /* المدفوع باقٍ كما هو. */
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-11-28")).toMatchObject({
        status: "paid",
        amount_minor: 250_000,
      });
    });
  });

  it("L11/PS-11: دفعة بعد 4 أيام بالتصنيف نفسه — الاقتراح ظاهر ودون تحديده تبقى مفتوحة", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-12-28",
        category: "rent",
      });
      const suggestion = await readExpenseOccurrenceSuggestion(sql, ctx.projectId, TODAY, "rent");
      expect(suggestion.occurrence).toMatchObject({ scheduleId, dueOn: "2026-12-28", amountFils: 250_000 });
      /* تصنيف آخر: لا اقتراح. */
      const other = await readExpenseOccurrenceSuggestion(sql, ctx.projectId, TODAY, "gas");
      expect(other.occurrence).toBeNull();
      /* حفظ مصروف إيجار من الأزرار السريعة دون تحديد الدفعة: تبقى مفتوحة. */
      await payExpense(sql, ctx, { amountFils: 250_000, category: "rent", payment: { type: "full" } });
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-28")).toMatchObject({ status: "open" });
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("L7/PS-6: دين مورّد 205 بتاريخ 24/12 دُفع منه 100 ← يبقى 105 بالتاريخ نفسه في المواعيد ولمين عليك", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await payExpense(sql, ctx, {
        amountFils: 205_000,
        category: "materials_packaging",
        payment: { type: "credit" },
        supplierName: "مورد الخامات",
        effectiveOn: "2026-12-20",
      });
      const lines = (await sql`
        SELECT id FROM balance_line WHERE project_id = ${ctx.projectId} AND direction = 'by_me' AND kind = 'supplier'`) as Array<{
        id: string;
      }>;
      const lineId = String(lines[0]!.id);
      await setBalanceLineDueOn(sql, { projectId: ctx.projectId, lineId, dueOn: "2026-12-24" });
      await runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mps-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 100_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      );
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      const debtRow = dates.rows.find(r => r.source === "debt");
      expect(debtRow).toMatchObject({ lineId, dueOn: "2026-12-24", amountFils: 105_000 });
      expect(debtRow?.bucket).toBe("this_week");
      /* وفي «لمين عليك» (موديول القراءة) بالمتبقي نفسه والتاريخ نفسه. */
      const figures = await computeManageFigures(sql, ctx.projectId, TODAY, "month");
      const line = figures.balanceLines.find(l => l.id === lineId);
      expect(line?.outstandingFils).toBe(105_000);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("L8: دين بلا تاريخ لا يظهر في «مواعيد الدفع»", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await payExpense(sql, ctx, {
        amountFils: 90_000,
        category: "tools",
        payment: { type: "credit" },
        supplierName: "مورد الأدوات",
        effectiveOn: "2026-12-20",
      });
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.rows.filter(r => r.source === "debt")).toEqual([]);
      /* ورد المستحق للزبون لا يدخل (لا خطوط by_me غير المورّد هنا أصلاً). */
      expect(dates.overdueScheduleGroups).toEqual([]);
    });
  });

  it("L9: مثال 2.5 — 595.500 − (45.000 + 205.000 + 250.000) = 95.500", async () => {
    const ctx = await newProject(595_500);
    await withSql(async sql => {
      await addSchedule(sql, ctx, {
        name: "كهرباء",
        amountFils: 45_000,
        firstDueOn: "2026-12-26",
        category: "utilities",
      });
      await addSchedule(sql, ctx, {
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2026-12-28",
        category: "rent",
      });
      await payExpense(sql, ctx, {
        amountFils: 205_000,
        category: "materials_packaging",
        payment: { type: "credit" },
        supplierName: "مورد الخامات",
        effectiveOn: "2026-12-20",
      });
      const lines = (await sql`
        SELECT id FROM balance_line WHERE project_id = ${ctx.projectId} AND kind = 'supplier'`) as Array<{
        id: string;
      }>;
      await setBalanceLineDueOn(sql, {
        projectId: ctx.projectId,
        lineId: String(lines[0]!.id),
        dueOn: "2026-12-24",
      });
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.header.balanceFils).toBe(595_500);
      expect(dates.header.dueUntilMonthEndFils).toBe(45_000 + 205_000 + 250_000);
      expect(dates.header.remainsAfterFils).toBe(95_500);
      expect(dates.header.negative).toBe(false);
      expect(dates.header.remainsAfterText).toBe("95.500 د");
      expect(dates.header.monthEndText).toBe("31/12/2026");
    });
  });

  it("L10: صندوق غير معروف ← لا «يبقى بعدها» و«عليك حتى» باقٍ", async () => {
    const ctx = await newProject(0);
    await withSql(async sql => {
      /* افتح صندوقاً مجهول الرصيد بعد الإنشاء (متاح في الإعداد). */
      await sql`UPDATE box SET opening_status = 'unknown' WHERE project_id = ${ctx.projectId}`;
      await addSchedule(sql, ctx, { name: "إيجار", amountFils: 250_000, firstDueOn: "2026-12-28" });
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.header.unknownBalance).toBe(true);
      expect(dates.header.balanceFils).toBeNull();
      expect(dates.header.remainsAfterFils).toBeNull();
      expect(dates.header.remainsAfterText).toBeNull();
      expect(dates.header.dueUntilMonthEndFils).toBe(250_000);
      expect(dates.header.dueUntilMonthEndText).toBe("250.000 د");
    });
  });

  it("L14/§2.6: شهري فاتت منه دفعتان ← سؤال واحد مجمّع؛ «دفعتها كلها» عملية لكل دفعة بتاريخ اليوم والتاريخ الأصلي يبقى", async () => {
    const ctx = await newProject(1_000_000);
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار المحل",
        amountFils: 250_000,
        firstDueOn: "2026-10-25",
        repeat: "monthly",
        category: "rent",
      });
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.overdueScheduleGroups).toHaveLength(1);
      const group = dates.overdueScheduleGroups[0]!;
      expect(group).toMatchObject({ scheduleId, name: "إيجار المحل", missedCount: 2 });
      expect(group.missed.map(m => m.dueOn)).toEqual(["2026-10-25", "2026-11-25"]);
      /* «دفعتها كلها»: عملية لكل دفعة بتاريخ اليوم (R-26) — والاستحقاق يبقى. */
      for (const missed of group.missed) {
        await payExpense(sql, ctx, {
          amountFils: missed.amountFils,
          category: "rent",
          payment: { type: "full" },
          occurrence: { scheduleId, dueOn: missed.dueOn },
          effectiveOn: TODAY,
        });
      }
      for (const dueOn of ["2026-10-25", "2026-11-25"]) {
        expect(await occurrenceOf(sql, ctx, scheduleId, dueOn)).toMatchObject({
          status: "paid",
          due_on: dueOn,
        });
      }
      const operations = (await sql`
        SELECT effective_on::text AS effective_on FROM operation
        WHERE project_id = ${ctx.projectId} AND kind = 'OP-EXPENSE'`) as Array<{ effective_on: string }>;
      expect(operations.every(o => o.effective_on === TODAY)).toBe(true);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("L16: لا سؤال عن مبيعات أو مصاريف تقديرية — بنية الجواب المواعيد وحدها", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await addSchedule(sql, ctx, { name: "إيجار", amountFils: 250_000, firstDueOn: "2026-12-28" });
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      /* لا حقول تقديرية إطلاقاً: الرأس والصفوف والمجموعات المجمّعة
       * و«يحتاجك» (§2.7 — دفعات الموعد لا تقديرات) فقط. عُدِّل هذا
       * الاختبار بأمر «مواعيد الدفع» 30/12/2026 (د2): أذِن الأمر صراحة
       * بحقل واحد إضافي (hasSchedules) للتمييز بين حالتي §3.4 — وبدونه
       * لا تُعرف «دفعت كل مواعيد هذا الشهر» من «لا مواعيد». */
      expect(Object.keys(dates).sort()).toEqual([
        "hasSchedules",
        "header",
        "needsYou",
        "overdueScheduleGroups",
        "rows",
      ]);
      expect(dates.overdueScheduleGroups.every(g => typeof g.scheduleId === "string")).toBe(true);
    });
  });

  it("§2.7 «يحتاجك»: قبل الموعد بـ4 أيام لا يظهر؛ بـ3 أيام وفي يومه يظهر؛ وبعده بيوم وهي مفتوحة يبقى ظاهراً؛ وبعد الدفع أو التخطي يختفي", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* أربعة مواعيد حول نافذة الثلاثة أيام (اليوم 24/12): بعد 4 أيام خارجها،
       * وبعد 3 أيام داخلها، وفي يوم الموعد، وفات موعده بالأمس وما زال مفتوحاً. */
      const far = await addSchedule(sql, ctx, { name: "بعيد", amountFils: 10_000, firstDueOn: "2026-12-28" });
      const near = await addSchedule(sql, ctx, {
        name: "قريب",
        amountFils: 20_000,
        firstDueOn: "2026-12-27",
      });
      const dueToday = await addSchedule(sql, ctx, { name: "اليوم", amountFils: 30_000, firstDueOn: TODAY });
      const pastDue = await addSchedule(sql, ctx, {
        name: "فات موعده",
        amountFils: 40_000,
        firstDueOn: "2026-12-23",
      });

      let dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      /* الحالة الأولى: قبل الموعد بأربعة أيام لا يظهر. والحالتان الثانية:
       * قبل الموعد بثلاثة أيام وفي يومه يظهران — والفات موعده مفتوحاً يبقى. */
      expect(dates.needsYou.map(r => r.name)).toEqual(["فات موعده", "اليوم", "قريب"]);
      expect(dates.needsYou.every(r => r.source === "schedule")).toBe(true);
      expect(dates.needsYou.some(r => r.scheduleId === far)).toBe(false);

      /* الحالة الرابعة: الدفع يخرج صاحبته، والتخطي يخرج صاحبته. */
      await payExpense(sql, ctx, {
        amountFils: 30_000,
        category: "rent",
        payment: { type: "full" },
        occurrence: { scheduleId: dueToday, dueOn: TODAY },
      });
      await skipPaymentOccurrence(sql, { projectId: ctx.projectId, scheduleId: near, dueOn: "2026-12-27" });

      /* الحالة الثالثة: التي فات موعدها بيوم وبقيت مفتوحة تبقى ظاهرة وحدها. */
      dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.needsYou.map(r => r.scheduleId)).toEqual([pastDue]);
      /* وهي في الصفوف أيضاً بمجموعة «فات موعدها» — البقاء في «يحتاجك» غير
       * إخفائها من القائمة. */
      expect(dates.rows.find(r => r.scheduleId === pastDue)?.bucket).toBe("overdue");
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("§2.2: رد مستحق لزبون (customer_refund) بتاريخ استحقاق لا يدخل «مواعيد الدفع»", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* بيع مُسلّم محصّل كاملاً ثم إرجاع كامل برد لاحق: يولّد خط
       * customer_refund (by_me) — ثم نؤرّخه فيبقى خارج القائمة (§2.2). */
      const saleOutcome = await runPlan(sql, () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mps-${crypto.randomUUID()}`,
          today: TODAY,
          lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 100_000 }],
          plannedDeliveryOn: TODAY,
          finalPriceFils: 100_000,
          customerName: "سامي",
        }),
      );
      const saleId = String((resultOf(saleOutcome, "applied").data as { saleId: string }).saleId);
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mps-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          collection: { amountFils: 100_000, box: "cash" },
        }),
      );
      await runPlan(sql, () =>
        planReturn({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mps-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          amountFils: 50_000,
          refund: { mode: "later" },
        }),
      );
      const refundLines = (await sql`
        SELECT id FROM balance_line
        WHERE project_id = ${ctx.projectId} AND kind = 'customer_refund'`) as Array<{ id: string }>;
      expect(refundLines.length).toBe(1);
      await setBalanceLineDueOn(sql, {
        projectId: ctx.projectId,
        lineId: String(refundLines[0]!.id),
        dueOn: "2026-12-26",
      });
      /* دين مورد مؤرّخ في المقابل يدخل وحده — الاستثناء نوعي لا اتجاهي. */
      await payExpense(sql, ctx, {
        amountFils: 90_000,
        category: "tools",
        payment: { type: "credit" },
        supplierName: "مورد الأدوات",
        effectiveOn: "2026-12-20",
      });
      const supplierLines = (await sql`
        SELECT id FROM balance_line
        WHERE project_id = ${ctx.projectId} AND kind = 'supplier'`) as Array<{ id: string }>;
      await setBalanceLineDueOn(sql, {
        projectId: ctx.projectId,
        lineId: String(supplierLines[0]!.id),
        dueOn: "2026-12-26",
      });

      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.rows.filter(r => r.source === "debt").map(r => r.kind)).toEqual(["supplier"]);
      expect(dates.rows.some(r => r.lineId === String(refundLines[0]!.id))).toBe(false);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });
});

/* ── المسار: المصادقة والجواب عبر HTTP (تواريخ نسبية من ساعة عمّان) ──── */

describe("الجزء 3 — مسارات مواعيد الدفع", () => {
  it("الإنشاء والقراءة والتخطي عبر المسار، ومجهول الهوية مرفوض", async () => {
    const sub = `mps-route-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `mps-setup-${suffix()}`,
      projectName: "مشروع المواعيد",
      boxes: [{ kind: "cash", opening: { openingFils: 500_000 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;

    const routeToday = ammanDateString(Date.now());
    const dueOn = localDatePlusDays(routeToday, 4)!;
    const created = await apiPost(worker, session.cookieHeader, "/api/manage-v2/payment-schedule-create", {
      projectId,
      scheduleId: crypto.randomUUID(),
      name: "إيجار",
      amountFils: 250_000,
      firstDueOn: dueOn,
      repeat: "monthly",
      category: "rent",
    });
    expect(created.status).toBe(200);
    const schedule = ((await created.json()) as { schedule: { scheduleId: string } }).schedule;

    const datesResponse = await apiGet(worker, session.cookieHeader, "/api/manage-v2/payment-dates");
    expect(datesResponse.status).toBe(200);
    const dates = (await datesResponse.json()) as {
      header: { today: string };
      rows: Array<{ scheduleId?: string; bucket: string }>;
    };
    expect(dates.header.today).toBe(routeToday);
    expect(dates.rows.some(r => r.scheduleId === schedule.scheduleId && r.bucket === "this_week")).toBe(true);

    const suggestion = await apiPost(
      worker,
      session.cookieHeader,
      "/api/manage-v2/expense-occurrence-suggestion",
      {
        category: "rent",
      },
    );
    expect(suggestion.status).toBe(200);
    expect(((await suggestion.json()) as { occurrence: { dueOn: string } | null }).occurrence?.dueOn).toBe(
      dueOn,
    );

    const skipped = await apiPost(worker, session.cookieHeader, "/api/manage-v2/payment-occurrence-skip", {
      scheduleId: schedule.scheduleId,
      dueOn,
    });
    expect(skipped.status).toBe(200);
    expect(((await skipped.json()) as { occurrence: { status: string } }).occurrence.status).toBe("skipped");

    /* إعادة التخطي: الدفعة لم تعد مفتوحة — 400 برمز E-OCCURRENCE-STATE. */
    const reskip = await apiPost(worker, session.cookieHeader, "/api/manage-v2/payment-occurrence-skip", {
      scheduleId: schedule.scheduleId,
      dueOn,
    });
    expect(reskip.status).toBe(400);
    expect(((await reskip.json()) as { error: { details: { code: string } } }).error.details.code).toBe(
      "E-OCCURRENCE-STATE",
    );

    const anonymous = await apiGet(worker, null, "/api/manage-v2/payment-dates");
    expect(anonymous.status).toBe(401);
  });

  it("تاريخ استحقاق خط «عليك» عبر المسار — والخط الأجنبي 400", async () => {
    const sub = `mps-due-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `mps-setup-${suffix()}`,
      projectName: "مشروع الديون",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;

    const expense = await apiPost(worker, session.cookieHeader, "/api/manage-v2/expense", {
      requestId: `mps-${crypto.randomUUID()}`,
      projectId,
      amountFils: 90_000,
      category: "tools",
      payment: { type: "credit" },
      supplierName: "مورد الأدوات",
    });
    expect(expense.status).toBe(200);

    /* الخط: يُقرأ من figures ثم يُؤرَّخ. */
    const figuresResponse = await apiGet(worker, session.cookieHeader, "/api/manage-v2/figures?period=month");
    const figures = (await figuresResponse.json()) as { balanceLines: Array<{ id: string; kind: string }> };
    const line = figures.balanceLines.find(l => l.kind === "supplier");
    expect(line).toBeDefined();

    const due = await apiPost(worker, session.cookieHeader, "/api/manage-v2/balance-line-due", {
      lineId: line!.id,
      dueOn: localDatePlusDays(ammanDateString(Date.now()), 2),
    });
    expect(due.status).toBe(200);
    expect(((await due.json()) as { line: { dueOn: string | null } }).line.dueOn).not.toBeNull();

    const foreign = await apiPost(worker, session.cookieHeader, "/api/manage-v2/balance-line-due", {
      lineId: crypto.randomUUID(),
      dueOn: "2026-12-30",
    });
    expect(foreign.status).toBe(400);
  });
});

describe("أمر «مواعيد الدفع» 30/12/2026 — د1: التعديل يترك الدفعة القديمة", () => {
  it("موعد لمرة واحدة 45 نُقل من 5 إلى 12 من الشهر: صف واحد، و«عليك حتى» فيه 45 لا 90", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "كهرباء",
        amountFils: 45_000,
        firstDueOn: "2026-12-05",
        category: "utilities",
      });
      /* قبل التعديل: صف واحد فات موعده. */
      let dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.rows.filter(r => r.scheduleId === scheduleId)).toHaveLength(1);
      expect(dates.header.dueUntilMonthEndFils).toBe(45_000);

      await updatePaymentSchedule(sql, {
        projectId: ctx.projectId,
        scheduleId,
        today: TODAY,
        firstDueOn: "2026-12-12",
      });

      /* القبول: دفعة واحدة مفتوحة لا اثنتان — الصف انتقل إلى 12 ولا صف
       * بالتاريخ القديم، و«عليك حتى» بالمبلغ مرة واحدة. */
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-05")).toBeNull();
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-12")).toMatchObject({
        status: "open",
        amount_minor: 45_000,
      });
      dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      const rows = dates.rows.filter(r => r.scheduleId === scheduleId);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.dueOn).toBe("2026-12-12");
      expect(rows[0]!.bucket).toBe("overdue");
      expect(dates.header.dueUntilMonthEndFils).toBe(45_000);
      expect(dates.header.remainsAfterFils).toBe(595_500 - 45_000);
    });
  });

  it("شهري فاتت منه دفعتان ونُقل يومه القادم من 1 إلى 5: الفائتتان باقيتان، والقادمة يوم 5 وحده، والمدفوع سابقاً كما هو", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار المحل",
        amountFils: 250_000,
        firstDueOn: "2026-11-01",
        repeat: "monthly",
        category: "rent",
      });
      /* دفعُ نوفمبر (المجسَّدة الأولى) — المدفوع لا يتغير بعدها أبداً. */
      await payExpense(sql, ctx, {
        amountFils: 250_000,
        category: "rent",
        payment: { type: "full" },
        occurrence: { scheduleId, dueOn: "2026-11-01" },
      });
      const paidBefore = await occurrenceOf(sql, ctx, scheduleId, "2026-11-01");

      /* نقل «القادمة» من 1 إلى 5 — أقرب دفعة لم يفت موعدها (2027-01-01 → 05). */
      await updatePaymentSchedule(sql, {
        projectId: ctx.projectId,
        scheduleId,
        today: TODAY,
        firstDueOn: "2027-01-05",
      });

      /* المدفوع سابقاً كما هو بالضبط. */
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-11-01")).toEqual(paidBefore);
      /* الفائتة المفتوحة (2026-12-01 كانت مشتقّة) ثبتت صفاً مفتوحاً بمبلغها. */
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-01")).toMatchObject({
        status: "open",
        amount_minor: 250_000,
      });

      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      const rows = dates.rows.filter(r => r.scheduleId === scheduleId);
      /* الفائتتان + القادمة يوم 5 وحدها: لا صف باليوم القديم. */
      expect(rows.map(r => r.dueOn).sort()).toEqual(["2026-12-01", "2027-01-05"]);
      expect(rows.find(r => r.dueOn === "2027-01-01")).toBeUndefined();
      /* «عليك حتى {آخر الشهر الحالي}»: الفائتة المفتوحة وحدها — القادمة
       * (2027-01-05) خارج كانون الأول فلا تدخل، ولا تعدّ مرتين أبداً. */
      expect(dates.header.dueUntilMonthEndFils).toBe(250_000);
    });
  });
});

/* ── أمر التصحيحات 30/12/2026 (ص1/ص2) — ثغرتا الخطوتين (٣) و(٢) في التعديل ── */

describe("أمر تصحيحات «مواعيد الدفع» 30/12/2026 — ص1: دفعة اليوم لا تُحسب مرتين", () => {
  it("موعد شهري 45 أُنشئ بتاريخ اليوم ثم نُقل إلى بعد 5 أيام في الشهر نفسه: صف واحد في الشهر، و«عليك حتى» فيه 45 لا 90", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* دفعة اليوم مُجسَّدة منذ الإنشاء (الصف الأول) — والخطوة (٣) كانت تأخذ
       * المفتوح بعد اليوم فقط فتبقى صف اليوم القديم مع القادمة الجديدة. */
      const scheduleId = await addSchedule(sql, ctx, {
        name: "اشتراك الإنترنت",
        amountFils: 45_000,
        firstDueOn: TODAY,
        repeat: "monthly",
        category: "subscriptions",
      });
      /* الأفق حتى آخر الشهر القادم: صف اليوم وما يتبعه مشتقّاً (24/1). */
      const MONTH_END = "2026-12-31";
      const inMonth = (rows: typeof dates.rows) => rows.filter(r => r.dueOn <= MONTH_END);
      let dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.rows.filter(r => r.scheduleId === scheduleId).map(r => r.dueOn)).toEqual([
        TODAY,
        "2027-01-24",
      ]);
      expect(dates.header.dueUntilMonthEndFils).toBe(45_000);

      /* نقل دفعة اليوم إلى بعد 5 أيام في الشهر نفسه (24 → 29/12). */
      const movedTo = localDatePlusDays(TODAY, 5) ?? "";
      expect(movedTo).toBe("2026-12-29");
      await updatePaymentSchedule(sql, {
        projectId: ctx.projectId,
        scheduleId,
        today: TODAY,
        firstDueOn: movedTo,
      });

      /* القبول: صف واحد في الشهر — صف اليوم القديم لم يبقَ مفتوحاً مع
       * الجديد، و«عليك حتى» بالمبلغ مرة واحدة (45 لا 90). */
      dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      const rows = dates.rows.filter(r => r.scheduleId === scheduleId);
      expect(inMonth(rows).map(r => r.dueOn)).toEqual([movedTo]);
      expect(await occurrenceOf(sql, ctx, scheduleId, TODAY)).toBeNull();
      expect(dates.header.dueUntilMonthEndFils).toBe(45_000);
    });
  });
});

describe("أمر تصحيحات «مواعيد الدفع» 30/12/2026 — ص2: التحويل إلى مرة واحدة لا يُخفي فائتة", () => {
  it("شهري فاتت منه دفعتان وحُوّل إلى مرة واحدة بتاريخ قادم: الفائتتان باقيتان بتاريخهما ومبلغهما، والقادمة واحدة", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* 1/11 مُجسَّدة (الدفعة الأولى) و1/12 مشتقّة — كلتاهما فائتة مفتوحة —
       * والقادمة 1/1 مشتقّة داخل الأفق. */
      const scheduleId = await addSchedule(sql, ctx, {
        name: "إيجار المحل",
        amountFils: 250_000,
        firstDueOn: "2026-11-01",
        repeat: "monthly",
        category: "rent",
      });
      const missed = ["2026-11-01", "2026-12-01"];
      let dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.rows.filter(r => r.scheduleId === scheduleId).map(r => r.dueOn)).toEqual([
        ...missed,
        "2027-01-01",
      ]);
      expect(dates.header.dueUntilMonthEndFils).toBe(500_000);

      /* التحويل إلى مرة واحدة بتاريخ قادم — الخطوة (٢) كانت تنقل أقدم دفعة
       * مفتوحة (الفائتة 1/11) إلى التاريخ الجديد فتختفي من «فات موعدها». */
      await updatePaymentSchedule(sql, {
        projectId: ctx.projectId,
        scheduleId,
        today: TODAY,
        repeat: "none",
        firstDueOn: "2027-01-10",
      });

      dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      const rows = dates.rows.filter(r => r.scheduleId === scheduleId);
      expect(rows.map(r => r.dueOn)).toEqual([...missed, "2027-01-10"]);
      /* الفائتتان بتاريخهما ومبلغهما كما كانتا. */
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-11-01")).toMatchObject({
        status: "open",
        amount_minor: 250_000,
      });
      expect(await occurrenceOf(sql, ctx, scheduleId, "2026-12-01")).toMatchObject({
        status: "open",
        amount_minor: 250_000,
      });
      /* والقادمة واحدة (لا «كل شهر»). */
      expect(rows.filter(r => r.dueOn >= TODAY)).toHaveLength(1);
      expect(rows.find(r => r.dueOn === "2027-01-10")).toMatchObject({ repeat: "none" });
      expect(dates.header.dueUntilMonthEndFils).toBe(500_000);
    });
  });
});

describe("أمر «مواعيد الدفع» 30/12/2026 — د2: الحقل الواحد للحالتين", () => {
  it("hasSchedules يميّز «دفعت كل مواعيد هذا الشهر» عن «لا مواعيد دفع»", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* لا مواعيد أصلاً: الحقل false — الشاشة تقول «لا مواعيد دفع». */
      expect((await readPaymentDates(sql, ctx.projectId, TODAY)).hasSchedules).toBe(false);

      /* موعد واحد ودفعته: الحقل true ولا شيء يستحق حتى آخر الشهر — الشاشة
       * تقول «دفعت كل مواعيد هذا الشهر» لا «لا مواعيد». */
      const scheduleId = await addSchedule(sql, ctx, {
        name: "كهرباء",
        amountFils: 45_000,
        firstDueOn: "2026-12-05",
        category: "utilities",
      });
      await payExpense(sql, ctx, {
        amountFils: 45_000,
        category: "utilities",
        payment: { type: "full" },
        occurrence: { scheduleId, dueOn: "2026-12-05" },
      });
      const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
      expect(dates.hasSchedules).toBe(true);
      expect(dates.header.dueUntilMonthEndFils).toBe(0);
      expect(dates.rows.filter(r => r.scheduleId === scheduleId)).toHaveLength(0);

      /* موقوف قبل اليوم ليس موعداً قائماً — الحقل يعود false. */
      await stopPaymentSchedule(sql, { projectId: ctx.projectId, scheduleId, stoppedOn: TODAY });
      expect((await readPaymentDates(sql, ctx.projectId, TODAY)).hasSchedules).toBe(false);
    });
  });

  describe("د5: تاريخ الدين من تفاصيله يدخل المواعيد بلا كتابة ثانية", () => {
    it("دين مورّد أُعطي تاريخاً يظهر في «مواعيد الدفع»، وإزالته تخفيه", async () => {
      const ctx = await newProject();
      await withSql(async sql => {
        await payExpense(sql, ctx, {
          amountFils: 90_000,
          category: "tools",
          payment: { type: "credit" },
          supplierName: "مورد الأدوات",
          effectiveOn: "2026-12-20",
        });
        const lines = (await sql`
          SELECT id FROM balance_line
          WHERE project_id = ${ctx.projectId} AND direction = 'by_me' AND kind = 'supplier'`) as Array<{
          id: string;
        }>;
        const lineId = String(lines[0]!.id);
        /* بلا تاريخ: ليس في المواعيد (L8). */
        expect((await readPaymentDates(sql, ctx.projectId, TODAY)).rows.some(r => r.lineId === lineId)).toBe(
          false,
        );
        /* التعيين (من تفاصيل الخط — setBalanceLineDueOn): يظهر بلا كتابة ثانية. */
        await setBalanceLineDueOn(sql, { projectId: ctx.projectId, lineId, dueOn: "2026-12-28" });
        const withDue = await readPaymentDates(sql, ctx.projectId, TODAY);
        expect(withDue.rows.find(r => r.lineId === lineId)).toMatchObject({
          lineId,
          dueOn: "2026-12-28",
          amountFils: 90_000,
          /* اليوم 24/12 والأسبوع حتى 31/12 — الدفعة داخل الأسبوع. */
          bucket: "this_week",
        });
        /* الإزالة تخفيه — الدين يبقى في «لمين عليك» وحده. */
        await setBalanceLineDueOn(sql, { projectId: ctx.projectId, lineId, dueOn: null });
        expect((await readPaymentDates(sql, ctx.projectId, TODAY)).rows.some(r => r.lineId === lineId)).toBe(
          false,
        );
        const figures = await computeManageFigures(sql, ctx.projectId, TODAY, "month");
        expect(figures.balanceLines.find(l => l.id === lineId)?.outstandingFils).toBe(90_000);
        const invariant = await ledgerState(sql, ctx.projectId);
        assertLedgerCoreInvariants(invariant);
      });
    });

    it("جواب تفاصيل الخط يحمل التاريخ المعيَّن ودلالته الرسمية", async () => {
      const ctx = await newProject();
      await withSql(async sql => {
        await payExpense(sql, ctx, {
          amountFils: 90_000,
          category: "tools",
          payment: { type: "credit" },
          supplierName: "مورد الأدوات",
          effectiveOn: "2026-12-20",
        });
        const lines = (await sql`
          SELECT id FROM balance_line
          WHERE project_id = ${ctx.projectId} AND direction = 'by_me' AND kind = 'supplier'`) as Array<{
          id: string;
        }>;
        const lineId = String(lines[0]!.id);
        await setBalanceLineDueOn(sql, { projectId: ctx.projectId, lineId, dueOn: "2026-12-28" });
        const before = await readBalanceLineDetails(sql, ctx.projectId, lineId, TODAY);
        expect(before.line.dueOn).toBe("2026-12-28");
        await setBalanceLineDueOn(sql, { projectId: ctx.projectId, lineId, dueOn: null });
        const after = await readBalanceLineDetails(sql, ctx.projectId, lineId, TODAY);
        expect(after.line.dueOn).toBeNull();
      });
    });
  });
});
