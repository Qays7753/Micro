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
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
import { detectAbsence } from "../application/manage/absence.js";
import { createPaymentSchedule, setBalanceLineDueOn } from "../application/manage/paymentSchedules.js";
import { readReviewMoney } from "../application/manage/reviewMoneyRead.js";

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
