/**
 * M5.6 acceptance (Manage v2 phase 5 — UX P-41/P-42/P-43/P-45 + R-28):
 * the full activity log with display grouping, one operation's details and
 * previous versions, and one balance line with its movements.
 *
 * Coverage: R-28's three groups (same-day sale, new order with prepayment,
 * delivery-with-collection on a later day) with their amounts (final price),
 * the type filter matching any part of a compound, the search and period
 * filters, P-42's fields (box/personal money/name/category/note/linked
 * sale), the corrected chain (P-43), and P-45's line + movements.
 *
 * Tests-first: the first run fails on the not-yet-existing module.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { readActivityLog } from "../application/manage/activityLog.js";
import { readOperationDetails, readBalanceLineDetails } from "../application/manage/operationDetails.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planOwnerDeposit } from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planPriceCorrection } from "../../../../src/domain/manage/operations/priceCorrection.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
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

const AMMAN_TODAY = "2026-11-28";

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

async function newProject(boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 100_000 } }]) {
  const projectId = crypto.randomUUID();
  const owner = `m56-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: "2026-11-20", boxes }));
  return { projectId, owner };
}

async function saleCreate(
  sql: postgres.Sql,
  ctx: Ctx,
  input: {
    day: string;
    priceFils: number;
    planned: string;
    name?: string;
    deliver?: boolean;
    /** أمر «البحث داخل الصفحات» ش1: وصف البند (الافتراضي «بند» كما كان). */
    description?: string;
  },
): Promise<string> {
  const outcome = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `m56-${crypto.randomUUID()}`,
      today: input.day,
      lines: [
        { description: input.description ?? "بند", quantityMilli: 1000, unitPriceFils: input.priceFils },
      ],
      plannedDeliveryOn: input.planned,
      finalPriceFils: input.priceFils,
      customerName: input.name,
    }),
  );
  return String((resultOf(outcome, "applied").data as { saleId: string }).saleId);
}

/* ── 1. R-28 grouping ─────────────────────────────────────────────────── */

describe("M5.6 — the activity log (P-41 + R-28)", () => {
  it("a same-day sale (create + deliver + collect) is ONE op.sale row at the final price", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await saleCreate(sql, ctx, {
        day: AMMAN_TODAY,
        priceFils: 25_000,
        planned: AMMAN_TODAY,
        name: "سامي",
        deliver: true,
      });
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
        }),
      );
      await runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 25_000,
          box: "cash",
          counterpartyName: "سامي",
        }),
      );
      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY);
      const group = log.rows.find(row => row.compound);
      expect(group).toBeDefined();
      expect(group!).toMatchObject({
        compound: true,
        labelKey: "op.sale",
        amountText: "25.000 د",
        effectiveOn: AMMAN_TODAY,
        saleId,
      });
      expect(group?.compound ? group.members.map(m => m.kind) : []).toEqual(
        expect.arrayContaining(["OP-SALE-CREATE", "OP-DELIVER", "OP-COLLECT"]),
      );
      /* None of the members stands alone. */
      const singles = log.rows.filter(row => !row.compound && row.saleId === saleId);
      expect(singles).toHaveLength(0);
    });
  });

  it("a new order with a prepayment groups at op.sale; a later delivery+collection groups at op.deliver", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await saleCreate(sql, ctx, {
        day: "2026-11-25",
        priceFils: 80_000,
        planned: "2026-11-27",
        name: "محمد",
      });
      await runPlan(sql, () =>
        planPrepayment({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-25",
          saleId,
          amountFils: 20_000,
          box: "cash",
        }),
      );
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-27",
          saleId,
        }),
      );
      await runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-27",
          amountFils: 30_000,
          box: "cash",
          counterpartyName: "محمد",
        }),
      );
      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY);
      const compounds = log.rows.filter(row => row.compound);
      expect(compounds).toHaveLength(2);
      const orderGroup = compounds.find(c => c.compound && c.effectiveOn === "2026-11-25");
      expect(orderGroup).toBeDefined();
      expect(orderGroup).toMatchObject({ labelKey: "op.sale", amountText: "80.000 د" });
      const deliveryGroup = compounds.find(c => c.compound && c.effectiveOn === "2026-11-27");
      expect(deliveryGroup).toBeDefined();
      expect(deliveryGroup!).toMatchObject({ labelKey: "op.deliver", amountText: "80.000 د" });
      expect(deliveryGroup?.compound ? deliveryGroup.members.map(m => m.kind) : []).toEqual(
        expect.arrayContaining(["OP-DELIVER", "OP-COLLECT"]),
      );
    });
  });

  it("the type filter matches a compound if ANY of its parts matches; search and period filter too", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await saleCreate(sql, ctx, {
        day: "2026-11-26",
        priceFils: 30_000,
        planned: "2026-11-26",
        name: "أم خالد",
        deliver: true,
      });
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-26",
          saleId,
        }),
      );
      await runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-26",
          amountFils: 30_000,
          box: "cash",
          counterpartyName: "أم خالد",
        }),
      );
      /* المجمّع يطابق مجموعة أي جزء: op.sale (CREATE) وop.collect (COLLECT). */
      const asSale = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { type: "op.sale" });
      const asCollect = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { type: "op.collect" });
      expect(asSale.rows.some(r => r.compound && r.saleId === saleId)).toBe(true);
      expect(asCollect.rows.some(r => r.compound && r.saleId === saleId)).toBe(true);
      /* فلاتر لا تطابق أجزاءه: الودائع. */
      const asDeposit = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { type: "op.deposit" });
      expect(asDeposit.rows.some(r => r.compound && r.saleId === saleId)).toBe(false);
      /* البحث بالاسم. */
      const byName = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "أم خالد" });
      expect(byName.rows.length).toBeGreaterThan(0);
      const byNothing = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "لا أحد" });
      expect(byNothing.rows).toHaveLength(0);
      /* الفترة: الأسبوع يشمل 26/11 والشهر كذلك؛ السنة منذ البداية. */
      const week = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { period: "week" });
      expect(week.rows.some(r => r.compound && r.saleId === saleId)).toBe(true);
    });
  });

  it("an ungrouped operation stays a single row (expense with its category)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 10_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
          note: "غاز",
        }),
      );
      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY);
      const expense = log.rows.find(row => !row.compound && row.kind === "OP-EXPENSE");
      expect(expense).toMatchObject({ category: "gas", name: "غاز", amountText: "10.000 د" });
    });
  });
});

/* ── 2. P-42/P-43 — one operation + its versions ──────────────────────── */

describe("M5.6 — operation details and previous versions (P-42/P-43)", () => {
  it("an expense's details carry its fields; a corrected collect chains its previous version", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const expense = await runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-21",
          amountFils: 5_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
          note: "غاز البيت",
        }),
      );
      const details = await readOperationDetails(
        sql,
        ctx.projectId,
        String(resultOf(expense, "applied").operationId),
        AMMAN_TODAY,
      );
      expect(details).toMatchObject({
        kind: "OP-EXPENSE",
        effectiveOn: "2026-11-21",
        amountText: "5.000 د",
        boxKind: "cash",
        personalMoney: false,
        name: "غاز البيت",
        category: "gas",
        note: "غاز البيت",
        corrected: false,
        cancelled: false,
      });

      /* تصحيح السعر يسلّس النسخ: البديلة current والقديمة previous. */
      const saleId = await saleCreate(sql, ctx, {
        day: AMMAN_TODAY,
        priceFils: 25_000,
        planned: AMMAN_TODAY,
        name: "سامي",
      });
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
        }),
      );
      const first = await runPlan(sql, () =>
        planPriceCorrection({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
          newPriceFils: 22_000,
        }),
      );
      const second = await runPlan(sql, () =>
        planPriceCorrection({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
          newPriceFils: 20_000,
        }),
      );
      const current = await readOperationDetails(
        sql,
        ctx.projectId,
        String(resultOf(second, "applied").operationId),
        AMMAN_TODAY,
      );
      expect(current).toMatchObject({ kind: "OP-PRICE-CORRECTION", corrected: true, saleId });
      /* السلسلة: النسخة الأولى (المستبدلة) أقدم نسخة. */
      expect(current.previousVersions.map(v => v.operationId)).toContain(
        String(resultOf(first, "applied").operationId),
      );
      expect(current.previousVersions.every(v => v.cancelled)).toBe(true);
    });
  });

  it("a personal-money expense shows personalMoney and no box", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const expense = await runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 7_000,
          category: "other",
          payment: { type: "full" },
          source: "personal",
        }),
      );
      const details = await readOperationDetails(
        sql,
        ctx.projectId,
        String(resultOf(expense, "applied").operationId),
        AMMAN_TODAY,
      );
      /* «من مالي الشخصي» تمييز العرض — القيد نفسه يمر بصندوق النقد (Q10+Q8). */
      expect(details.personalMoney).toBe(true);
    });
  });
});

/* ── 3. P-45 — one balance line + its movements ───────────────────────── */

describe("M5.6 — balance line details (P-45)", () => {
  it("a prior receivable line carries its outstanding and its Q2 movement", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await runPlan(sql, () =>
        planOwnerDeposit({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 10_000,
          box: "cash",
          source: { type: "personal" },
        }),
      );
      /* خط من موديول القراءة: افتتاح المشروع نفسه ليس خطًا — ننشئ خطًا عبر
       * تحصيل مجهول الاسم؟ الأسهل: قراءة خط متبقٍ من طلب مسلَّم بلا تحصيل. */
      const saleId = await saleCreate(sql, ctx, {
        day: "2026-11-22",
        priceFils: 18_000,
        planned: "2026-11-22",
        name: "أم خالد",
      });
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-22",
          saleId,
        }),
      );
      const figuresModule = await import("../application/manage/readModel.js");
      const figures = await figuresModule.computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month");
      const remainder = figures.balanceLines.find(
        line => line.kind === "sale_remainder" && line.outstandingFils > 0,
      );
      expect(remainder).toBeDefined();
      const details = await readBalanceLineDetails(sql, ctx.projectId, remainder!.id, AMMAN_TODAY);
      expect(details.line).toMatchObject({
        direction: "to_me",
        kind: "sale_remainder",
        counterpartyName: "أم خالد",
        saleId,
      });
      expect(details.line.outstandingText).toBe("18.000 د");
      /* الحركات على الخط: التسليم (منشئ المتبقي) — الإنشاء بلا قيد على الخط. */
      const kinds = details.movements.map(m => m.kind);
      expect(kinds).toContain("OP-DELIVER");
    });
  });
});

/* ── #32/#14/#53 (المرحلة 2-ج) — الاسم الحالي، والاسم من السطر، وترتيب اليوم ── */

describe("#32/#14/#53 (المرحلة 2-ج) — سجل الحركات: الأسماء والترتيب", () => {
  it("#32: تغيير اسم زبون الطلب — السجل وتفاصيل الحركات المرتبطة تعرض الاسم الجديد", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await saleCreate(sql, ctx, {
        day: AMMAN_TODAY,
        priceFils: 25_000,
        planned: AMMAN_TODAY,
        name: "سامي",
      });
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
        }),
      );
      /* حركة غير مرتبطة بطلب — لا تتغير. */
      await runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 3_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
          supplierName: "محل الغاز",
        }),
      );
      /* تغيير اسم الزبون (R-17). */
      await sql`UPDATE sale SET customer_name = ${"أبو خالد"}
        WHERE project_id = ${ctx.projectId} AND id = ${saleId}`;
      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, {});
      /* الصف المجمّع (بيع اليوم) بالاسم الجديد. */
      const compound = log.rows.find(row => row.compound) as { name: string | null } | undefined;
      expect(compound?.name).toBe("أبو خالد");
      /* المصروف غير المرتبط باقٍ على اسمه. */
      const expenseRow = log.rows.find(row => !row.compound && row.kind === "OP-EXPENSE") as
        { name: string | null } | undefined;
      expect(expenseRow?.name).toBe("محل الغاز");
      /* تفاصيل حركة مرتبطة بالطلب (التسليم) تعرض الاسم الجديد. */
      const deliverOpId = String(
        (
          (await sql`SELECT id FROM operation WHERE project_id = ${ctx.projectId}
            AND kind = 'OP-DELIVER' AND status = 'active' LIMIT 1`) as Array<{ id: string }>
        )[0]!.id,
      );
      const details = await readOperationDetails(sql, ctx.projectId, deliverOpId, AMMAN_TODAY);
      expect(details.name).toBe("أبو خالد");
    });
  });

  it("#14: تحصيل وشطب بلا اسم من سطر معروف — الاسم من السطر في السجل والتفاصيل والبحث", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* مستحق سابق باسم «خالد العدس» ثم تحصيل جزئي وشطب الباقي على سطره
       * (بلا اسم في العملية — كما ترسله الأقفال). */
      const prior = resultOf(
        await runPlan(sql, () =>
          planAddPriorBalance({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `m56-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            direction: "to_me",
            counterpartyName: "خالد العدس",
            amountFils: 20_000,
            originOn: AMMAN_TODAY,
          }),
        ),
        "applied",
      );
      void prior;
      const lineId = String(
        (
          (await sql`SELECT id FROM balance_line WHERE project_id = ${ctx.projectId}
            AND kind = 'prior_receivable' LIMIT 1`) as Array<{ id: string }>
        )[0]!.id,
      );
      await runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 12_000,
          box: "cash",
          balanceLineId: lineId,
        }),
      );
      await runPlan(sql, () =>
        planWriteOff({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          balanceLineId: lineId,
          amountFils: 8_000,
        }),
      );
      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, {});
      const collectRow = log.rows.find(row => !row.compound && row.kind === "OP-COLLECT") as
        { operationId: string; name: string | null } | undefined;
      const writeOffRow = log.rows.find(row => !row.compound && row.kind === "OP-WRITE-OFF") as
        { name: string | null } | undefined;
      expect(collectRow?.name).toBe("خالد العدس");
      expect(writeOffRow?.name).toBe("خالد العدس");
      /* البحث بالاسم يجدهما. */
      const searched = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "خالد" });
      expect(searched.rows.some(row => !row.compound && row.kind === "OP-COLLECT")).toBe(true);
      expect(searched.rows.some(row => !row.compound && row.kind === "OP-WRITE-OFF")).toBe(true);
      /* التفاصيل كذلك. */
      const details = await readOperationDetails(sql, ctx.projectId, collectRow!.operationId, AMMAN_TODAY);
      expect(details.name).toBe("خالد العدس");
    });
  });

  it("#53: أربع عمليات في اليوم نفسه — الأحدث تسجيلاً أولاً والرصيد الافتتاحي آخرها، والمؤرخة قديماً تحت تاريخها", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* مصروفان والافتتاح (OP-SETUP) — كلها اليوم، بأوقات تسجيل متفاوتة. */
      const first = resultOf(
        await runPlan(sql, () =>
          planExpense({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `m56-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            amountFils: 1_000,
            category: "gas",
            payment: { type: "full" },
            source: "cash",
          }),
        ),
        "applied",
      );
      const second = resultOf(
        await runPlan(sql, () =>
          planExpense({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `m56-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            amountFils: 2_000,
            category: "gas",
            payment: { type: "full" },
            source: "cash",
          }),
        ),
        "applied",
      );
      /* عملية مسجلة اليوم بتاريخ الأسبوع الماضي. */
      const oldDated = resultOf(
        await runPlan(sql, () =>
          planExpense({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `m56-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            amountFils: 4_000,
            category: "gas",
            payment: { type: "full" },
            source: "cash",
            effectiveOn: "2026-11-25",
          }),
        ),
        "applied",
      );
      void oldDated;
      /* أوقات تسجيل صريحة: الافتتاح الأقدم ثم الأول فالثاني. */
      await sql`UPDATE operation SET created_at = ${"2026-11-28T08:00:00.000Z"}
        WHERE project_id = ${ctx.projectId} AND kind = 'OP-SETUP'`;
      await sql`UPDATE operation SET created_at = ${"2026-11-28T09:00:00.000Z"}
        WHERE project_id = ${ctx.projectId} AND id = ${first.operationId}`;
      await sql`UPDATE operation SET created_at = ${"2026-11-28T10:00:00.000Z"}
        WHERE project_id = ${ctx.projectId} AND id = ${second.operationId}`;
      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, {});
      const kinds = log.rows.map(row => (row.compound ? `group:${row.groupId}` : row.kind));
      /* الأحدث تسجيلاً أولاً، والرصيد الافتتاحي آخر اليوم — لا ترتيب
       * عشوائي بالمعرف. */
      expect(kinds.indexOf("OP-EXPENSE")).toBeGreaterThanOrEqual(0);
      const expensePositions = kinds
        .map((kind, index) => ({ kind, index }))
        .filter(entry => entry.kind === "OP-EXPENSE");
      expect(expensePositions.length).toBe(3);
      /* الثانية (10:00) قبل الأولى (09:00)، وكلاهما قبل الافتتاح (08:00)،
       * والمؤرخة 2026-11-20 تحت تاريخها (آخر القائمة كلها). */
      const secondPos = log.rows.findIndex(row => !row.compound && row.operationId === second.operationId);
      const firstPos = log.rows.findIndex(row => !row.compound && row.operationId === first.operationId);
      const setupPos = kinds.indexOf("OP-SETUP");
      const oldPos = log.rows.findIndex(
        row => !row.compound && row.effectiveOn === "2026-11-25" && row.kind === "OP-EXPENSE",
      );
      expect(secondPos).toBeLessThan(firstPos);
      /* المؤرخة 2026-11-25 تحت تاريخها: بعد عمليات اليوم وقبل الافتتاح
       * (2026-11-20). */
      expect(firstPos).toBeLessThan(oldPos);
      expect(oldPos).toBeLessThan(setupPos);
    });
  });
});

/* ── أمر «البحث داخل الصفحات» (30/12/2026 — DOC-071) ش1 ─────────────────── */

describe("أمر «البحث داخل الصفحات» ش1 — قاعدة المطابقة الواحدة وبحث «الحركات»", () => {
  /** مشروع بمخزون حركات متنوع: مصروف بملاحظة، وبيع اليوم نفسه باسم وبند
   *  وملاحظة على تحصيله، وطلب بانتظار التسليم باسم آخر. */
  async function searchFixture() {
    const ctx = await newProject();
    await withSql(async sql => {
      await runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-22",
          amountFils: 7_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
          note: "قربة غاز البيت",
        }),
      );
      const saleId = await saleCreate(sql, ctx, {
        day: "2026-11-24",
        priceFils: 40_000,
        planned: "2026-11-24",
        name: "أحمد فاطمة",
        description: "طاولة خشب",
      });
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-24",
          saleId,
        }),
      );
      await runPlan(sql, () =>
        planCollect({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `m56-${crypto.randomUUID()}`,
          today: "2026-11-24",
          amountFils: 40_000,
          box: "cash",
          counterpartyName: "أحمد فاطمة",
          note: "دفعة كاملة",
        }),
      );
      await saleCreate(sql, ctx, {
        day: "2026-11-25",
        priceFils: 15_000,
        planned: "2026-12-05",
        name: "سامي",
        description: "كرسي",
      });
    });
    return ctx;
  }

  function kindsOf(rows: Awaited<ReturnType<typeof readActivityLog>>["rows"]): string[] {
    return rows.map(row => (row.compound ? row.labelKey : row.kind));
  }

  it("«احمد» يجد «أحمد» و«فاطمه» يجد «فاطمة» — التطبيع للطرفين", async () => {
    const ctx = await searchFixture();
    await withSql(async sql => {
      const byAhmad = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "احمد" });
      expect(byAhmad.rows.length).toBeGreaterThan(0);
      expect(byAhmad.rows.every(row => row.name === "أحمد فاطمة")).toBe(true);
      const byFatima = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "فاطمه" });
      expect(byFatima.rows.length).toBeGreaterThan(0);
      expect(byFatima.rows.every(row => row.name === "أحمد فاطمة")).toBe(true);
    });
  });

  it("نص من كلمتين بترتيب معكوس يجد الصف؛ وكلمة لا توجد في الصف تستبعده", async () => {
    const ctx = await searchFixture();
    await withSql(async sql => {
      /* «فاطمة أحمد» بالترتيب المعكوس للاسم «أحمد فاطمة». */
      const reversed = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "فاطمه احمد" });
      expect(reversed.rows.length).toBeGreaterThan(0);
      expect(reversed.rows.every(row => row.name === "أحمد فاطمة")).toBe(true);
      /* الاسم + كلمة من بند الطلب: كل كلمة يجب أن توجد (في أي حقل). */
      const nameAndItem = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "احمد كرسي" });
      expect(nameAndItem.rows).toHaveLength(0);
      const nameAndItemOk = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "احمد طاوله" });
      expect(nameAndItemOk.rows.length).toBeGreaterThan(0);
      /* كلمة وحيدة لا توجد في أي صف: لا صفوف. */
      const none = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "محمد" });
      expect(none.rows).toHaveLength(0);
    });
  });

  it("نص فارغ أو مسافات يعيد كل الصفوف", async () => {
    const ctx = await searchFixture();
    await withSql(async sql => {
      const all = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY);
      const blank = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "   " });
      expect(kindsOf(blank.rows)).toEqual(kindsOf(all.rows));
      expect(all.rows.length).toBeGreaterThan(2);
    });
  });

  it("كلمة من الملاحظة تجد الحركة: ملاحظة المصروف، وملاحظة تحصيل داخل الصف المجمّع", async () => {
    const ctx = await searchFixture();
    await withSql(async sql => {
      /* ملاحظة مصروف مفرد. */
      const byExpenseNote = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "قربه" });
      expect(kindsOf(byExpenseNote.rows)).toEqual(["OP-EXPENSE"]);
      /* الصف المجمّع يطابق إن طابق أي جزء منه: ملاحظة التحصيل. */
      const byCollectNote = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "كامله" });
      expect(kindsOf(byCollectNote.rows)).toEqual(["op.sale"]);
      expect(byCollectNote.rows[0]?.compound).toBe(true);
    });
  });

  it("اسم بند الطلب ورقم الطلب يجدان الصف؛ «١٢» يجد طلباً رقمه يحوي 12 فقط", async () => {
    const ctx = await searchFixture();
    await withSql(async sql => {
      const byItem = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "خشب" });
      expect(kindsOf(byItem.rows)).toEqual(["op.sale"]);
      /* أرقام الطلب تبدأ من 1001 في مشروع جديد: الطلب الثاني 1002 (سامي)،
       * والطلب الثاني عشر 1012 — «١٢» يجد الأخير وحده (1001..1011 لا تحويه). */
      for (let index = 0; index < 9; index += 1) {
        await saleCreate(sql, ctx, { day: "2026-11-26", priceFils: 1_000, planned: "2026-11-26" });
      }
      const twelfth = await saleCreate(sql, ctx, {
        day: "2026-11-26",
        priceFils: 1_000,
        planned: "2026-11-26",
        name: "صاحب الرقم",
      });
      const twelfthNo = (
        await sql`SELECT order_no FROM sale WHERE id = ${twelfth} AND project_id = ${ctx.projectId}`
      )[0]!.order_no;
      expect(Number(twelfthNo)).toBe(1012);
      const byDigits = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "١٢" });
      expect(byDigits.rows).toHaveLength(1);
      expect(byDigits.rows[0]?.saleId).toBe(twelfth);
      expect(byDigits.rows[0]?.name).toBe("صاحب الرقم");
      /* الرقم بالأرقام اللاتينية كذلك. */
      const byLatinDigits = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "1012" });
      expect(byLatinDigits.rows.map(row => row.saleId)).toEqual([twelfth]);
      /* رقم الطلب الثاني ١٠٠٢ (طلب «سامي»). */
      const second = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "١٠٠٢" });
      expect(second.rows.every(row => row.name === "سامي")).toBe(true);
      expect(second.rows.length).toBe(1);
    });
  });

  it("الفلاتر والفترة مع البحث تعمل معاً كما اليوم", async () => {
    const ctx = await searchFixture();
    await withSql(async sql => {
      /* البحث + فلتر النوع: المجمّع يجتاز المجموعتين كما كان. */
      const sale = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, {
        search: "احمد",
        type: "op.sale",
      });
      expect(kindsOf(sale.rows)).toEqual(["op.sale"]);
      const collect = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, {
        search: "احمد",
        type: "op.collect",
      });
      expect(kindsOf(collect.rows)).toEqual(["op.sale"]);
      const deposit = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, {
        search: "احمد",
        type: "op.deposit",
      });
      expect(deposit.rows).toHaveLength(0);
      /* البحث + الفترة: الأسبوع من 22/11 يبدأ 22/11 (الأحد) فيدخل 24/11. */
      const week = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY, { search: "احمد", period: "week" });
      expect(week.rows.length).toBeGreaterThan(0);
      const notInPeriod = await readActivityLog(sql, ctx.projectId, "2026-12-20", {
        search: "احمد",
        period: "week",
      });
      expect(notInPeriod.rows).toHaveLength(0);
    });
  });
});
