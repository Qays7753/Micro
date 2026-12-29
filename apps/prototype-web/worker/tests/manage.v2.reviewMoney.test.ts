/**
 * أمر «راجع فلوسك» 29/12/2026 — ر1 (القراءة الواحدة): قراءة واحدة تجمع ما
 * هو مفتوح — الطلبات الفائتة (شرط ReturnOrdersPage نفسه)، والدفعات الفائتة
 * من readPaymentDates نفسها (بطاقة لكل موعد: مفردة أو مجموعة عند فوات
 * دفعتين)، والديون المفتوحة بالجهتين بعد انقطاع فقط، بلا تكرار دين ظهر
 * في الدفعات. القبول (من الأمر والمرجع §4):
 *  - L12: غياب يومين ولا شيء مفتوح ← العدّ وحده.
 *  - L13: غياب 10 أيام وطلب ودفعة فات موعدهما ← الخطوات 1 و2 و4 بلا ديون
 *    (لا بطاقة عودة تحت عتبة 14 يوماً).
 *  - L14: غياب 35 يوماً وإيجار شهري فاتت منه دفعتان ← سؤال واحد مجمّع.
 *  - دين مؤرَّخ فات موعده يظهر مرة واحدة (في الدفعات لا في الديون).
 *  - حساب آخر لا يرى شيئاً (R-24 عبر المسار).
 *
 * Posture: قراءة صرفة لا تكتب شيئاً — الأرقام كلها من وحدات القراءة
 * القائمة (readSaleRows وreadPaymentDates وcomputeManageFigures)؛ والمسار
 * GET خلف projectRead كما في payment-dates.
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
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planReconcile } from "../../../../src/domain/manage/operations/reconcile.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
import { detectAbsence } from "../application/manage/absence.js";
import { createPaymentSchedule, setBalanceLineDueOn } from "../application/manage/paymentSchedules.js";
import { readReviewMoney } from "../application/manage/reviewMoneyRead.js";
import { payScheduleOccurrences } from "../application/manage/payScheduleOccurrences.js";
import { reviewAnswerUndo } from "../application/manage/reviewAnswerUndo.js";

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

async function newProject(openingFils = 100_000): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `mrv-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: TODAY,
      boxes: [{ kind: "cash", opening: { openingFils } }],
    }),
  );
  return { projectId, owner };
}

/** طلب بتاريخ تخطيط ماضٍ (متأخر) أو قادم — بشرط ReturnOrdersPage نفسه. */
async function addSale(ctx: Ctx, plannedDeliveryOn: string, priceFils = 36_000): Promise<string> {
  return withSql(async sql => {
    const outcome = await runPlan(sql, () =>
      planSaleCreate({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `mrv-sale-${crypto.randomUUID()}`,
        today: TODAY,
        lines: [{ description: "مقلوبة", quantityMilli: 1000, unitPriceFils: priceFils }],
        plannedDeliveryOn,
        finalPriceFils: priceFils,
        customerName: "أبو أحمد",
      }),
    );
    return String((resultOf(outcome, "applied").data as { saleId: string }).saleId);
  });
}

/** موعد شهري — دفعاته تُشتق من readPaymentDates نفسها. */
async function addSchedule(
  ctx: Ctx,
  input: { name: string; amountFils: number; firstDueOn: string; category?: string },
): Promise<string> {
  return withSql(async sql => {
    const schedule = await createPaymentSchedule(sql, {
      projectId: ctx.projectId,
      scheduleId: crypto.randomUUID(),
      name: input.name,
      amountFils: input.amountFils,
      firstDueOn: input.firstDueOn,
      repeat: "monthly",
      ...(input.category === undefined ? {} : { category: input.category }),
    });
    return schedule.scheduleId;
  });
}

/** حدث انقطاع مفتوح: آخر عملية تعود backdated ثم detectAbsence بقاعدة اليوم نفسها. */
async function openAbsence(ctx: Ctx, lastDay: string): Promise<void> {
  await withSql(async sql => {
    await sql`UPDATE operation SET created_at = ${`${lastDay}T10:00:00.000Z`}
              WHERE project_id = ${ctx.projectId}`;
    await detectAbsence(sql, { projectId: ctx.projectId, today: TODAY });
  });
}

/** التزام سابق مفتوح باتجاهه — خط بلا تاريخ إلا إن أُرِّخ. */
async function addPriorLine(
  ctx: Ctx,
  input: { direction: "to_me" | "by_me"; counterpartyName: string; amountFils: number; originOn: string },
): Promise<string> {
  return withSql(async sql => {
    await runPlan(sql, () =>
      planAddPriorBalance({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `mrv-prior-${crypto.randomUUID()}`,
        today: TODAY,
        direction: input.direction,
        counterpartyName: input.counterpartyName,
        amountFils: input.amountFils,
        originOn: input.originOn,
      }),
    );
    const rows = (await sql`SELECT id FROM balance_line
              WHERE project_id = ${ctx.projectId} AND counterparty_name = ${input.counterpartyName}`) as Array<{
      id: string;
    }>;
    return String(rows[0]!.id);
  });
}

/** آخر مراجعة محفوظة (OP-RECONCILE بقاعدة اليوم نفسها). */
async function recordReconciliation(ctx: Ctx): Promise<void> {
  await withSql(async sql => {
    await runPlan(sql, () =>
      planReconcile({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `mrv-recon-${crypto.randomUUID()}`,
        today: TODAY,
        context: "routine",
        boxes: [{ box: "cash", countedFils: 100_000, recordedAtStartFils: 100_000 }],
      }),
    );
  });
}

describe("ر1 — القراءة الواحدة «راجع فلوسك»", () => {
  it("L12: غياب يومين ولا شيء مفتوح ← العدّ وحده (لا خطوات مكشوفة)", async () => {
    const ctx = await newProject();
    await addSale(ctx, "2026-12-28"); // طلب قادم: ليس متأخراً
    await addSchedule(ctx, { name: "إنترنت", amountFils: 20_000, firstDueOn: "2026-12-29" }); // دفعة قادمة
    const review = await withSql(sql => readReviewMoney(sql, ctx.projectId, TODAY));
    expect(review.overdueOrders.shown).toBe(false);
    expect(review.overdueOrders.count).toBe(0);
    expect(review.overduePayments.shown).toBe(false);
    expect(review.overduePayments.count).toBe(0);
    expect(review.openDebts.shown).toBe(false);
    expect(review.openDebts.count).toBe(0);
    expect(review.countCash.shown).toBe(true);
    expect(review.openAbsence).toBeNull();
    expect(review.lastReviewOn).toBeNull();
  });

  it("L13: غياب 10 أيام وطلب ودفعة فات موعدهما ← الخطوات 1 و2 و4 بلا ديون", async () => {
    const ctx = await newProject();
    await addSale(ctx, "2026-12-18"); // متأخر
    await addSchedule(ctx, { name: "كهرباء", amountFils: 45_000, firstDueOn: "2026-12-20" }); // فات موعدها
    const review = await withSql(sql => readReviewMoney(sql, ctx.projectId, TODAY));
    expect(review.overdueOrders.shown).toBe(true);
    expect(review.overdueOrders.count).toBe(1);
    expect(review.overdueOrders.orders[0]!.plannedDeliveryOn).toBe("2026-12-18");
    expect(review.overdueOrders.orders[0]!.customerName).toBe("أبو أحمد");
    expect(review.overduePayments.shown).toBe(true);
    expect(review.overduePayments.count).toBe(1);
    /* عتبة الـ14 لم تُتجاوز فلا absence_event مفتوح: الديون لا تظهر. */
    expect(review.openAbsence).toBeNull();
    expect(review.openDebts.shown).toBe(false);
    expect(review.countCash.shown).toBe(true);
  });

  it("L14: غياب 35 يوماً وإيجار شهري فاتت منه دفعتان ← سؤال واحد مجمّع", async () => {
    const ctx = await newProject();
    await addSchedule(ctx, {
      name: "إيجار المحل",
      amountFils: 250_000,
      firstDueOn: "2026-10-31",
      category: "rent",
    });
    await openAbsence(ctx, "2026-11-19");
    const review = await withSql(sql => readReviewMoney(sql, ctx.projectId, TODAY));
    expect(review.openAbsence).not.toBeNull();
    expect(review.openAbsence!.daysSinceLastRecord).toBe(35);
    expect(review.overduePayments.shown).toBe(true);
    /* 31/10 و30/11 فاتا و31/12 قادمة: بطاقة مجموعة واحدة بدفعاتها ومجموعها. */
    expect(review.overduePayments.count).toBe(1);
    const card = review.overduePayments.cards[0]!;
    expect(card.kind).toBe("group");
    expect(card.kind === "group" && card.missedCount).toBe(2);
    expect(card.kind === "group" && card.missed[0]!.dueOn).toBe("2026-10-31");
    expect(card.kind === "group" && card.missed[1]!.dueOn).toBe("2026-11-30");
    /* المجموع من وحدة القراءة لا من الواجهة: 250 + 250 = 500.000 د. */
    expect(card.kind === "group" && card.totalFils).toBe(500_000);
    expect(card.kind === "group" && card.totalText).toBe("500.000 د");
    /* لا طلبات متأخرة ولا ديون مفتوحة: خطواتهما مخفية. */
    expect(review.overdueOrders.shown).toBe(false);
    expect(review.openDebts.shown).toBe(false);
    expect(review.countCash.shown).toBe(true);
  });

  it("دين مؤرَّخ فات موعده يظهر مرة واحدة: بطاقة «دين له تاريخ فات» في الدفعات ولا يتكرر في الديون", async () => {
    const ctx = await newProject();
    await openAbsence(ctx, "2026-11-19");
    const lineId = await addPriorLine(ctx, {
      direction: "by_me",
      counterpartyName: "مطبعة النور",
      amountFils: 205_000,
      originOn: "2026-11-01",
    });
    await withSql(sql => setBalanceLineDueOn(sql, { projectId: ctx.projectId, lineId, dueOn: "2026-12-20" }));
    const review = await withSql(sql => readReviewMoney(sql, ctx.projectId, TODAY));
    /* مرة واحدة: في الدفعات (دين له تاريخ فات). */
    expect(review.overduePayments.count).toBe(1);
    const card = review.overduePayments.cards[0]!;
    expect(card.kind).toBe("dated_debt");
    expect(card.kind === "dated_debt" && card.lineId).toBe(lineId);
    expect(card.kind === "dated_debt" && card.amountFils).toBe(205_000);
    /* ولا يتكرر في الديون: الخطوة الثالثة فارغة رغم أن الخط مفتوح والانقطاع مفتوح. */
    expect(review.openDebts.shown).toBe(false);
    expect(review.openDebts.count).toBe(0);
    const invariants = await withSql(sql => ledgerState(sql, ctx.projectId));
    assertLedgerCoreInvariants(invariants);
  });

  it("الديون المفتوحة بالجهتين تظهر بعد انقطاع فقط، وآخر مراجعة من سجل المطابقة", async () => {
    const ctx = await newProject();
    await openAbsence(ctx, "2026-11-19");
    /* دين لك بلا تاريخ ودين عليك بلا تاريخ: يظهران في الخطوة الثالثة. */
    await addPriorLine(ctx, {
      direction: "to_me",
      counterpartyName: "أم خالد",
      amountFils: 18_000,
      originOn: "2026-11-13",
    });
    await addPriorLine(ctx, {
      direction: "by_me",
      counterpartyName: "مورد",
      amountFils: 30_000,
      originOn: "2026-11-02",
    });
    const before = await withSql(sql => readReviewMoney(sql, ctx.projectId, TODAY));
    expect(before.openDebts.shown).toBe(true);
    expect(before.openDebts.count).toBe(2);
    expect(before.lastReviewOn).toBeNull();
    await recordReconciliation(ctx);
    const after = await withSql(sql => readReviewMoney(sql, ctx.projectId, TODAY));
    expect(after.lastReviewOn).toBe(TODAY);
    /* القراءة لا تكتب شيئاً: نفس الحساب مرتين يعطي الخطوات نفسها. */
    expect(after.openDebts.count).toBe(2);
    expect(after.overdueOrders.count).toBe(0);
  });

  it("المسار: حساب آخر لا يرى شيئاً (R-24) والقراءة لا تكتب شيئاً", async () => {
    const sub = `mrv-route-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `mrv-setup-${suffix()}`,
      projectName: "مشروع مراجعة",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);
    const response = await apiGet(worker, session.cookieHeader, "/api/manage-v2/review-money");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      overdueOrders: { shown: boolean; count: number };
      overduePayments: { shown: boolean; count: number };
      openDebts: { shown: boolean; count: number };
      countCash: { shown: boolean };
    };
    expect(body.overdueOrders.shown).toBe(false);
    expect(body.overduePayments.shown).toBe(false);
    expect(body.openDebts.shown).toBe(false);
    expect(body.countCash.shown).toBe(true);
    /* القراءة لا تكتب: لا عمليات جديدة من الطلب الواحد (الإعداد فقط). */
    const projectId = String(((await setup.json()) as { projectId: string }).projectId);
    const operations = await withSql(
      sql =>
        sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${projectId} AND kind <> 'OP-SETUP'`,
    );
    expect(Number((operations[0] as { n: number }).n)).toBe(0);
    const anonymous = await apiGet(worker, null, "/api/manage-v2/review-money");
    expect(anonymous.status).toBe(401);
  });
});

/* ── ر2: «دفعتها كلها» — معاملة واحدة وrequest_id واحد وعملية لكل دفعة ── */

/** عدد عمليات المشروع. */
async function operationCount(ctx: Ctx): Promise<number> {
  return withSql(async sql => {
    const rows =
      (await sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${ctx.projectId}`) as Array<{
        n: number;
      }>;
    return Number(rows[0]!.n);
  });
}

/** حالة دفعة (scheduleId, dueOn). */
async function occurrenceOf(ctx: Ctx, scheduleId: string, dueOn: string) {
  return withSql(async sql => {
    const rows = (await sql`
      SELECT status, amount_minor, operation_id
      FROM payment_occurrence
      WHERE project_id = ${ctx.projectId} AND schedule_id = ${scheduleId} AND due_on = ${dueOn}`) as Array<{
      status: string;
      amount_minor: string | number;
      operation_id: string | null;
    }>;
    const row = rows[0];
    return row === undefined
      ? null
      : {
          status: String(row.status),
          amountFils: Number(row.amount_minor),
          operationId: row.operation_id === null ? null : String(row.operation_id),
        };
  });
}

/** صندوق المشروع من نوعه (BOX[k]). */
async function cashBalance(ctx: Ctx): Promise<number> {
  return withSql(async sql => {
    const { boxBalance } = await import("./manage.v2.helpers.ts");
    return boxBalance(sql, ctx.projectId, "cash");
  });
}

describe("ر2 — «دفعتها كلها» (§2.6)", () => {
  it("3 دفعات فائتة تعطي 3 عمليات مصروف، والصندوق ينقص مجموعها، والدفعات paid", async () => {
    const ctx = await newProject(1_000_000);
    /* شهري من 30/9: فائتة 30/9 و31/10 و30/11 (و31/12 قادمة). */
    const scheduleId = await addSchedule(ctx, {
      name: "إيجار المحل",
      amountFils: 250_000,
      firstDueOn: "2026-09-30",
      category: "rent",
    });
    const dueOns = ["2026-09-30", "2026-10-31", "2026-11-30"];
    const result = await withSql(sql =>
      payScheduleOccurrences(sql, {
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `mrv-all-${crypto.randomUUID()}`,
        today: TODAY,
        scheduleId,
        dueOns,
        box: "cash",
      }),
    );
    expect(result.outcome).toBe("applied");
    expect(result.outcome === "applied" && result.result.operations.length).toBe(3);
    for (const op of result.outcome === "applied" ? result.result.operations : []) {
      expect(op.kind).toBe("OP-EXPENSE");
    }
    /* الصندوق ينقص مجموعها: 1,000,000 − 750,000 = 250,000. */
    expect(await cashBalance(ctx)).toBe(250_000);
    for (const dueOn of dueOns) {
      const occurrence = await occurrenceOf(ctx, scheduleId, dueOn);
      expect(occurrence?.status).toBe("paid");
      expect(occurrence?.amountFils).toBe(250_000);
      expect(occurrence?.operationId).not.toBeNull();
    }
    /* تاريخ اليوم على العملية وتاريخ الاستحقاق يبقى على الدفعة. */
    const rows = await withSql(async sql => {
      const ops = (await sql`
        SELECT effective_on::text AS effective_on, category, amount_minor
        FROM operation WHERE project_id = ${ctx.projectId} AND kind = 'OP-EXPENSE'
        ORDER BY created_at`) as Array<{
        effective_on: string;
        category: string;
        amount_minor: string | number;
      }>;
      return ops;
    });
    expect(rows.length).toBe(3);
    for (const row of rows) {
      expect(row.effective_on).toBe(TODAY);
      expect(row.category).toBe("rent");
      expect(Number(row.amount_minor)).toBe(250_000);
    }
    const invariants = await withSql(sql => ledgerState(sql, ctx.projectId));
    assertLedgerCoreInvariants(invariants);
  });

  it("دفعة أُغلقت من جهاز آخر: لا يُحفظ أي شيء ورسالة واضحة (E-OCCURRENCE-STATE)", async () => {
    const ctx = await newProject(1_000_000);
    const scheduleId = await addSchedule(ctx, {
      name: "كهرباء",
      amountFils: 45_000,
      firstDueOn: "2026-10-31",
      category: "utilities",
    });
    /* الدفعة الأولى دُفعت من جهاز آخر (مسار المصروف القائم). */
    await withSql(sql =>
      runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-other-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 45_000,
          category: "utilities",
          payment: { type: "full" },
          source: "cash",
          paymentOccurrence: { scheduleId, dueOn: "2026-10-31" },
        }),
      ),
    );
    const before = await operationCount(ctx);
    const beforeBox = await cashBalance(ctx);
    await expect(
      withSql(sql =>
        payScheduleOccurrences(sql, {
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-closed-${crypto.randomUUID()}`,
          today: TODAY,
          scheduleId,
          dueOns: ["2026-10-31", "2026-11-30"],
          box: "cash",
        }),
      ),
    ).rejects.toThrowError("E-OCCURRENCE-STATE");
    /* لا يُحفظ أي شيء: عدد العمليات والصندوق كما كانا، والثانية بقيت مفتوحة
     * (غير مجسَّدة = مفتوحة بالاشتقاق، أو صفها مفتوح إن جُسِّدت). */
    expect(await operationCount(ctx)).toBe(before);
    expect(await cashBalance(ctx)).toBe(beforeBox);
    const second = await occurrenceOf(ctx, scheduleId, "2026-11-30");
    expect(second === null || second.status === "open").toBe(true);
  });

  it("ضغطتان لا تدفعان مرتين: الإرسال نفسه بالمفتاح نفسه يعيد الرد المخزون", async () => {
    const ctx = await newProject(1_000_000);
    const scheduleId = await addSchedule(ctx, {
      name: "غاز",
      amountFils: 20_000,
      firstDueOn: "2026-11-30",
      category: "gas",
    });
    const requestId = `mrv-twice-${crypto.randomUUID()}`;
    const input = {
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId,
      today: TODAY,
      scheduleId,
      dueOns: ["2026-11-30"],
      box: "cash" as const,
    };
    const first = await withSql(sql => payScheduleOccurrences(sql, input));
    const second = await withSql(sql => payScheduleOccurrences(sql, input));
    expect(first.outcome).toBe("applied");
    expect(second.outcome).toBe("replay");
    expect(first.outcome === "applied" && first.result.operations.length).toBe(1);
    expect(second.outcome === "replay" && second.result.operations.length).toBe(1);
    /* صندوق واحد ودفعة واحدة مدفوعة: المفتاح نفسه لا يدفع مرتين. */
    expect(await cashBalance(ctx)).toBe(980_000);
    expect((await occurrenceOf(ctx, scheduleId, "2026-11-30"))?.status).toBe("paid");
  });
});

/* ── ر3: «تراجع» عن جواب — معاملة واحدة تعكس عمليات طلب واحد ────────── */

/** لقطة الحالة الكاملة: الصناديق والديون والدفعات المقدمة وحالة الطلب
 *  وحالة الدفعة — للمقارنة الحرفية قبل الجواب وبعد التراجع. */
async function snapshotOf(
  ctx: Ctx,
  extras: { saleIds?: string[]; scheduleId?: string } = {},
): Promise<{
  boxCash: number;
  boxAccount: number;
  lines: Array<{ id: string; outstanding: number }>;
  sales: Array<{ id: string; status: string }>;
  prepayments: Array<{ saleId: string; fils: number }>;
  occurrences: Array<{ dueOn: string; status: string | null }>;
}> {
  return withSql(async sql => {
    const { boxBalance, linesWithOutstanding } = await import("./manage.v2.helpers.ts");
    const boxCash = await boxBalance(sql, ctx.projectId, "cash");
    const boxAccount = await boxBalance(sql, ctx.projectId, "account");
    const lines = (await linesWithOutstanding(sql, ctx.projectId))
      .filter(line => line.outstanding !== 0)
      .map(line => ({ id: line.id, outstanding: line.outstanding }));
    const sales = (await sql`SELECT id FROM sale WHERE project_id = ${ctx.projectId}`).map(() => ({
      id: "",
      status: "",
    }));
    void sales;
    const saleRows = await readSaleRowsOf(sql, ctx);
    const preRows = (await sql`
      SELECT p.ref_id AS sale_id, COALESCE(SUM(p.delta_minor), 0)::bigint AS fils
      FROM ledger_posting p
      WHERE p.project_id = ${ctx.projectId} AND p.account = 'PRE' AND p.ref_id IS NOT NULL
      GROUP BY p.ref_id`) as Array<{ sale_id: string; fils: string | number }>;
    const occurrenceRows =
      extras.scheduleId === undefined
        ? []
        : ((await sql`
            SELECT due_on::text AS due_on, status
            FROM payment_occurrence
            WHERE project_id = ${ctx.projectId} AND schedule_id = ${extras.scheduleId}`) as Array<{
            due_on: string;
            status: string;
          }>);
    return {
      boxCash,
      boxAccount,
      lines,
      sales: saleRows
        .filter(row => extras.saleIds === undefined || extras.saleIds.includes(row.id))
        .map(row => ({ id: row.id, status: row.status })),
      prepayments: preRows.map(row => ({ saleId: String(row.sale_id), fils: Number(row.fils) })),
      occurrences: occurrenceRows.map(row => ({ dueOn: String(row.due_on), status: String(row.status) })),
    };
  });
}

async function readSaleRowsOf(sql: postgres.Sql, ctx: Ctx) {
  const { readSaleRows } = await import("../application/manage/saleRows.js");
  return readSaleRows(sql, ctx.projectId, TODAY);
}

/** «تراجع» (ر3) بمدخلاته — nowMs يُمرر (ساعة السيرفر). */
async function undoAnswer(ctx: Ctx, input: { requestId: string; operationIds: string[]; nowMs?: number }) {
  return withSql(sql =>
    reviewAnswerUndo(sql, {
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: input.requestId,
      today: TODAY,
      operationIds: input.operationIds,
      ...(input.nowMs === undefined ? {} : { nowMs: input.nowMs }),
    }),
  );
}

describe("ر3 — «تراجع» عن جواب واحد", () => {
  it("تسليم مع قبض كامل: الصناديق والديون والدفعات المقدمة وحالة الطلب تعود كما كانت بالضبط", async () => {
    const ctx = await newProject(500_000);
    const saleId = await addSale(ctx, "2026-12-10", 360_000);
    const before = await snapshotOf(ctx, { saleIds: [saleId] });
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-d1-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          collection: { amountFils: 360_000, box: "cash" },
        }),
      ),
    );
    const data = resultOf(answer, "applied").data as {
      companion?: { operationId: string };
    };
    const deliverId = resultOf(answer, "applied").operationId;
    const collectId = data.companion?.operationId;
    expect(collectId).toBeDefined();
    /* الجواب سُجِّل: الحالة تغيرت عن اللقطة. */
    const after = await snapshotOf(ctx, { saleIds: [saleId] });
    expect(after).not.toEqual(before);
    const undo = await undoAnswer(ctx, {
      requestId: `mrv-u1-${crypto.randomUUID()}`,
      operationIds: [deliverId, collectId!],
    });
    expect(undo.outcome).toBe("applied");
    expect(await snapshotOf(ctx, { saleIds: [saleId] })).toEqual(before);
    const invariants = await withSql(sql => ledgerState(sql, ctx.projectId));
    assertLedgerCoreInvariants(invariants);
  });

  it("تسليم مع قبض جزئي: يعود كل شيء كما كان (الباقي ديناً مفتوحاً قبل الجواب كان صفراً)", async () => {
    const ctx = await newProject(500_000);
    const saleId = await addSale(ctx, "2026-12-10", 360_000);
    const before = await snapshotOf(ctx, { saleIds: [saleId] });
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-d2-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          collection: { amountFils: 100_000, box: "cash" },
        }),
      ),
    );
    const data = resultOf(answer, "applied").data as {
      companion?: { operationId: string };
    };
    const undo = await undoAnswer(ctx, {
      requestId: `mrv-u2-${crypto.randomUUID()}`,
      operationIds: [resultOf(answer, "applied").operationId, data.companion!.operationId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await snapshotOf(ctx, { saleIds: [saleId] })).toEqual(before);
  });

  it("تسليم على طلب عليه عربون سابق: العربون يبقى دفعة مقدمة بعد التراجع", async () => {
    const ctx = await newProject(500_000);
    const saleId = await addSale(ctx, "2026-12-10", 360_000);
    /* عربون 60 قبل الجواب (دفعة مقدمة قائمة). */
    await withSql(sql =>
      runPlan(sql, () =>
        planPrepayment({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-pre-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          amountFils: 60_000,
          box: "cash",
        }),
      ),
    );
    const before = await snapshotOf(ctx, { saleIds: [saleId] });
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-d3-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
          /* الباقي كله (360 − 60 عربون). */
          collection: { amountFils: 300_000, box: "cash" },
        }),
      ),
    );
    const data = resultOf(answer, "applied").data as {
      companion?: { operationId: string };
    };
    const undo = await undoAnswer(ctx, {
      requestId: `mrv-u3-${crypto.randomUUID()}`,
      operationIds: [resultOf(answer, "applied").operationId, data.companion!.operationId],
    });
    expect(undo.outcome).toBe("applied");
    /* العربون يبقى: PRE = 60 كما قبل الجواب، والصندوق يعود لما قبل الجواب. */
    expect(await snapshotOf(ctx, { saleIds: [saleId] })).toEqual(before);
  });

  it("تحصيل دين قديم بلا اسم (إعفاء س5 نفسه): التراجع يعيد الدين والصندوق كما كانا", async () => {
    const ctx = await newProject(500_000);
    const seeded = await withSql(async sql => {
      const saleId = crypto.randomUUID();
      const lineId = crypto.randomUUID();
      const operationId = crypto.randomUUID();
      const entryId = crypto.randomUUID();
      const createdAt = "2026-12-20T12:00:00.000Z";
      await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                                  final_price_minor, tracked, hidden_from_tracker, created_at, updated_at)
                VALUES (${saleId}, ${ctx.projectId}, ${null}, ${TODAY},
                        ${"2026-12-10"}, ${200_000}, ${false}, ${false}, ${createdAt}, ${createdAt})`;
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, balance_line_id,
                                     amount_minor, payload, created_by_account_id, created_at)
                VALUES (${operationId}, ${ctx.projectId}, ${"OP-DELIVER"}, ${TODAY}, ${"active"},
                        ${saleId}, ${lineId}, ${200_000}, ${"{}"}, ${"seed"}, ${createdAt})`;
      await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on,
                                        sale_id, origin_operation_id)
                VALUES (${lineId}, ${ctx.projectId}, ${"to_me"}, ${"sale_remainder"}, ${null},
                        ${TODAY}, ${saleId}, ${operationId})`;
      await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
                VALUES (${entryId}, ${ctx.projectId}, ${operationId}, ${"Q5"}, ${TODAY}, ${createdAt})`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, rev_kind, delta_minor)
                VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"REV"}, ${saleId}, ${"delivery"}, ${200_000}),
                       (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"AR"}, ${lineId}, ${null}, ${200_000})`;
      return { saleId, lineId };
    });
    const before = await snapshotOf(ctx, { saleIds: [seeded.saleId] });
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-c1-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 200_000,
          box: "cash",
          balanceLineId: seeded.lineId,
        }),
      ),
    );
    const undo = await undoAnswer(ctx, {
      requestId: `mrv-u4-${crypto.randomUUID()}`,
      operationIds: [resultOf(answer, "applied").operationId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await snapshotOf(ctx, { saleIds: [seeded.saleId] })).toEqual(before);
  });

  it("سداد (OP-PAY) ودفعات الموعد (ر2): التراجع يعيد الدين والدفعات والصندوق", async () => {
    const ctx = await newProject(1_000_000);
    /* السداد على التزام قديم. */
    const lineId = await addPriorLine(ctx, {
      direction: "by_me",
      counterpartyName: "مورد",
      amountFils: 120_000,
      originOn: "2026-11-01",
    });
    const before = await snapshotOf(ctx);
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-p1-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 120_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      ),
    );
    const undo = await undoAnswer(ctx, {
      requestId: `mrv-u5-${crypto.randomUUID()}`,
      operationIds: [resultOf(answer, "applied").operationId],
    });
    expect(undo.outcome).toBe("applied");
    expect(await snapshotOf(ctx)).toEqual(before);

    /* دفعات الموعد: ر2 ثم التراجع — الدفعتان تعودان مفتوحتين والصندوق يعود.
     * (حالة الدفعة تُقارن بقراءة المواعيد الحقيقية: الدفعات المفتوحة مشتقة
     * أو مجسَّدة صفوفاً مفتوحة — نفس الحالة الفعالة بعد إعادة الفتح PS-7.) */
    const scheduleId = await addSchedule(ctx, {
      name: "إيجار",
      amountFils: 250_000,
      firstDueOn: "2026-10-31",
      category: "rent",
    });
    const readGroupsOf = () =>
      withSql(async sql => {
        const { readPaymentDates } = await import("../application/manage/paymentDatesRead.js");
        const dates = await readPaymentDates(sql, ctx.projectId, TODAY);
        return dates.overdueScheduleGroups;
      });
    const beforeGroups = await readGroupsOf();
    const beforeBox = await cashBalance(ctx);
    const paid = await withSql(sql =>
      payScheduleOccurrences(sql, {
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `mrv-pp-${crypto.randomUUID()}`,
        today: TODAY,
        scheduleId,
        dueOns: ["2026-10-31", "2026-11-30"],
        box: "cash",
      }),
    );
    expect(paid.outcome).toBe("applied");
    const paidOps =
      paid.outcome === "applied" || paid.outcome === "replay"
        ? paid.result.operations.map(op => op.operationId)
        : [];
    const undoPay = await undoAnswer(ctx, {
      requestId: `mrv-u6-${crypto.randomUUID()}`,
      operationIds: paidOps,
    });
    expect(undoPay.outcome).toBe("applied");
    expect(await readGroupsOf()).toEqual(beforeGroups);
    expect(await cashBalance(ctx)).toBe(beforeBox);
    const invariants = await withSql(sql => ledgerState(sql, ctx.projectId));
    assertLedgerCoreInvariants(invariants);
  });

  it("بعد 60 ثانية: رفض واضح ولا يتغير شيء", async () => {
    const ctx = await newProject(1_000_000);
    const lineId = await addPriorLine(ctx, {
      direction: "by_me",
      counterpartyName: "مورد",
      amountFils: 90_000,
      originOn: "2026-11-01",
    });
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-p2-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 90_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      ),
    );
    const before = await snapshotOf(ctx);
    await expect(
      undoAnswer(ctx, {
        requestId: `mrv-u7-${crypto.randomUUID()}`,
        operationIds: [resultOf(answer, "applied").operationId],
        nowMs: Date.now() + 61_000,
      }),
    ).rejects.toThrowError("E-UNDO-ANSWER-EXPIRED");
    expect(await snapshotOf(ctx)).toEqual(before);
  });

  it("حركة أحدث لمست الدين بعدها: رفض واضح ولا يتغير شيء", async () => {
    const ctx = await newProject(1_000_000);
    /* دين قديم 200: جمعتان متتاليتان (كل واحدة طلب مستقل). */
    const seeded = await withSql(async sql => {
      const lineId = crypto.randomUUID();
      const operationId = crypto.randomUUID();
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, balance_line_id,
                                     amount_minor, payload, created_by_account_id, created_at)
                VALUES (${operationId}, ${ctx.projectId}, ${"OP-ADD-PRIOR-BALANCE"}, ${"2026-11-01"},
                        ${"active"}, ${lineId}, ${200_000}, ${"{}"}, ${"seed"}, ${"2026-11-01T09:00:00.000Z"})`;
      await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on,
                                        sale_id, origin_operation_id)
                VALUES (${lineId}, ${ctx.projectId}, ${"to_me"}, ${"prior_receivable"}, ${"زبون قديم"},
                        ${"2026-11-01"}, ${null}, ${operationId})`;
      const entryId = crypto.randomUUID();
      await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
                VALUES (${entryId}, ${ctx.projectId}, ${operationId}, ${"Q2"}, ${"2026-11-01"},
                        ${"2026-11-01T09:00:00.000Z"})`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, delta_minor)
                VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${entryId}, ${"AR"}, ${lineId}, ${200_000})`;
      return lineId;
    });
    const first = await withSql(sql =>
      runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-c2a-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 50_000,
          box: "cash",
          balanceLineId: seeded,
        }),
      ),
    );
    /* حركة أحدث على الدين نفسه بعد الجواب. */
    await withSql(sql =>
      runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-c2b-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 30_000,
          box: "cash",
          balanceLineId: seeded,
        }),
      ),
    );
    const before = await snapshotOf(ctx);
    await expect(
      undoAnswer(ctx, {
        requestId: `mrv-u8-${crypto.randomUUID()}`,
        operationIds: [resultOf(first, "applied").operationId],
      }),
    ).rejects.toThrowError("E-UNDO-ANSWER-BLOCKED");
    expect(await snapshotOf(ctx)).toEqual(before);
  });

  it("ضغطتان لا تعكسان مرتين: الإرسال نفسه بالمفتاح نفسه يعيد الرد المخزون", async () => {
    const ctx = await newProject(1_000_000);
    const lineId = await addPriorLine(ctx, {
      direction: "by_me",
      counterpartyName: "مورد",
      amountFils: 70_000,
      originOn: "2026-11-01",
    });
    const answer = await withSql(sql =>
      runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-p3-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 70_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      ),
    );
    const requestId = `mrv-u9-${crypto.randomUUID()}`;
    const input = {
      requestId,
      operationIds: [resultOf(answer, "applied").operationId],
    };
    const first = await undoAnswer(ctx, input);
    const second = await undoAnswer(ctx, input);
    expect(first.outcome).toBe("applied");
    expect(second.outcome).toBe("replay");
    /* الدين لم يُعكس مرتين (المتبقي يعود مرة واحدة لا صفراً إلى سالب). */
    const lines = await withSql(sql => ledgerState(sql, ctx.projectId));
    assertLedgerCoreInvariants(lines);
  });

  it("حركات من جوابين مختلفين: لا تراجع واحداً عنها معاً (طلب واحد حصراً)", async () => {
    const ctx = await newProject(1_000_000);
    const lineA = await addPriorLine(ctx, {
      direction: "by_me",
      counterpartyName: "مورد أ",
      amountFils: 50_000,
      originOn: "2026-11-01",
    });
    const lineB = await addPriorLine(ctx, {
      direction: "by_me",
      counterpartyName: "مورد ب",
      amountFils: 60_000,
      originOn: "2026-11-02",
    });
    const answerA = await withSql(sql =>
      runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-pa-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 50_000,
          box: "cash",
          balanceLineId: lineA,
        }),
      ),
    );
    const answerB = await withSql(sql =>
      runPlan(sql, () =>
        planPay({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-pb-${crypto.randomUUID()}`,
          today: TODAY,
          amountFils: 60_000,
          box: "cash",
          balanceLineId: lineB,
        }),
      ),
    );
    const before = await snapshotOf(ctx);
    await expect(
      undoAnswer(ctx, {
        requestId: `mrv-u10-${crypto.randomUUID()}`,
        operationIds: [resultOf(answerA, "applied").operationId, resultOf(answerB, "applied").operationId],
      }),
    ).rejects.toThrowError("E-UNDO-ANSWER-INVALID");
    expect(await snapshotOf(ctx)).toEqual(before);
  });
});

/* ── ر5: إنهاء العدّ بعد انقطاع يغلق absence_event بقاعدة اليوم نفسها ── */

describe("ر5 — العدّ والمداخل", () => {
  it("إنهاء العدّ بعد انقطاع (سياق return_after_absence) يغلق الحدث ويحدّث آخر مراجعة", async () => {
    const ctx = await newProject(500_000);
    await addSchedule(ctx, {
      name: "إيجار المحل",
      amountFils: 250_000,
      firstDueOn: "2026-10-31",
      category: "rent",
    });
    await openAbsence(ctx, "2026-11-19");
    const during = await withSql(sql => readReviewMoney(sql, ctx.projectId, TODAY));
    expect(during.openAbsence).not.toBeNull();
    expect(during.lastReviewOn).toBeNull();
    /* إنهاء العدّ بقاعدة اليوم نفسها (OP-RECONCILE بسياق العودة). */
    await withSql(async sql => {
      await runPlan(sql, () =>
        planReconcile({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `mrv-r5-${crypto.randomUUID()}`,
          today: TODAY,
          context: "return_after_absence",
          boxes: [{ box: "cash", countedFils: 500_000, recordedAtStartFils: 500_000 }],
        }),
      );
    });
    const after = await withSql(sql => readReviewMoney(sql, ctx.projectId, TODAY));
    expect(after.openAbsence).toBeNull();
    expect(after.lastReviewOn).toBe(TODAY);
    /* وخطوة الديون اختفت (لا انقطاع مفتوح) والدفعات الفائتة باقية كما هي. */
    expect(after.openDebts.shown).toBe(false);
    expect(after.overduePayments.count).toBe(1);
    const invariants = await withSql(sql => ledgerState(sql, ctx.projectId));
    assertLedgerCoreInvariants(invariants);
  });
});
