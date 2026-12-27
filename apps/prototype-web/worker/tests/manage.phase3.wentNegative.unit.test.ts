/**
 * ر2 acceptance (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): العلامة على
 * الحركة التي أنزلت الصندوق تحت الصفر — الدالة النقية
 * src/domain/manage/figures/wentNegative.ts وتطبيقها في السجل وآخر
 * الحركات وتفاصيل العملية.
 *
 * التغطية (قبول البند حرفياً):
 *  1. صندوق فيه 50، ثم مصروف 80، ثم 10: العلامة على 80 وحده.
 *  2. إلغاء مصروف الـ80: تختفي العلامة. وتصحيحه إلى 55: تبقى عليه (على
 *     النسخة الجديدة). وإلى 45: تنتقل إلى الـ10.
 *  3. تحصيل يرجّع الصندوق فوق الصفر ثم مصروف ينزله: علامة ثانية على
 *     المصروف الجديد.
 *  4. صندوقان: كل واحد يُحسب وحده، والنقل بينهما يعلَّم إن أنزل المصدر
 *     تحت الصفر.
 *  5. رصيد افتتاحي غير معروف: لا علامة.
 *  6. العلامة نفسها في السجل وآخر الحركات وتفاصيل العملية.
 *
 * القسم الأول نقية صرفة على الدالة وحدها (بلا قاعدة)، والثاني عبر
 * العمليات الحقيقية والقراءات الثلاث (readActivityLog و
 * readRecentActivity وreadOperationDetails).
 */
import { describe, expect, it } from "vitest";
import { wentNegativeOperationIds } from "../../../../src/domain/manage/figures/wentNegative.js";

describe("ر2 — الدالة النقية: العلامة على من أنزل الصندوق تحت الصفر", () => {
  const BOXES = [{ id: "b1", openingStatus: "known" }];

  it("50 ثم مصروف 80 ثم 10: العلامة على 80 وحده", () => {
    const marked = wentNegativeOperationIds(BOXES, [
      {
        boxId: "b1",
        operationId: "op-opening",
        deltaFils: 50_000,
        effectiveOn: "2026-12-01",
        createdAt: 1,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-80",
        deltaFils: -80_000,
        effectiveOn: "2026-12-20",
        createdAt: 2,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-10",
        deltaFils: -10_000,
        effectiveOn: "2026-12-21",
        createdAt: 3,
        active: true,
      },
    ]);
    expect(marked.has("op-80")).toBe(true);
    expect(marked.has("op-10")).toBe(false);
    expect(marked.has("op-opening")).toBe(false);
  });

  it("إلغاء الـ80 (زوج العكس يلغي أثره): تختفي العلامة — والقيد المعكوس لا يُعلَّم", () => {
    const marked = wentNegativeOperationIds(BOXES, [
      {
        boxId: "b1",
        operationId: "op-opening",
        deltaFils: 50_000,
        effectiveOn: "2026-12-01",
        createdAt: 1,
        active: true,
      },
      /* الأصل — معكوس فلا يُعلَّم، ويُمشى فيلغي زوجه. */
      {
        boxId: "b1",
        operationId: "op-80",
        deltaFils: -80_000,
        effectiveOn: "2026-12-20",
        createdAt: 2,
        active: false,
      },
      /* قيد العكس (الإلغاء) — +80. */
      {
        boxId: "b1",
        operationId: "op-cancel",
        deltaFils: 80_000,
        effectiveOn: "2026-12-22",
        createdAt: 3,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-10",
        deltaFils: -10_000,
        effectiveOn: "2026-12-23",
        createdAt: 4,
        active: true,
      },
    ]);
    expect(marked.has("op-80")).toBe(false);
    expect(marked.has("op-10")).toBe(false);
    expect(marked.size).toBe(0);
  });

  it("تصحيح الـ80 إلى 55 (أصل معكوس + عكس + نسخة جديدة −55): العلامة على النسخة الجديدة", () => {
    const marked = wentNegativeOperationIds(BOXES, [
      {
        boxId: "b1",
        operationId: "op-opening",
        deltaFils: 50_000,
        effectiveOn: "2026-12-01",
        createdAt: 1,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-80",
        deltaFils: -80_000,
        effectiveOn: "2026-12-20",
        createdAt: 2,
        active: false,
      },
      {
        boxId: "b1",
        operationId: "op-correct",
        deltaFils: 80_000,
        effectiveOn: "2026-12-22",
        createdAt: 3,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-55",
        deltaFils: -55_000,
        effectiveOn: "2026-12-22",
        createdAt: 4,
        active: true,
      },
    ]);
    expect(marked.has("op-55")).toBe(true);
    expect(marked.size).toBe(1);
  });

  it("تصحيح الـ80 إلى 45: تنتقل العلامة إلى الـ10 اللاحقة", () => {
    const marked = wentNegativeOperationIds(BOXES, [
      {
        boxId: "b1",
        operationId: "op-opening",
        deltaFils: 50_000,
        effectiveOn: "2026-12-01",
        createdAt: 1,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-80",
        deltaFils: -80_000,
        effectiveOn: "2026-12-20",
        createdAt: 2,
        active: false,
      },
      {
        boxId: "b1",
        operationId: "op-correct",
        deltaFils: 80_000,
        effectiveOn: "2026-12-22",
        createdAt: 3,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-45",
        deltaFils: -45_000,
        effectiveOn: "2026-12-22",
        createdAt: 4,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-10",
        deltaFils: -10_000,
        effectiveOn: "2026-12-23",
        createdAt: 5,
        active: true,
      },
    ]);
    expect(marked.has("op-45")).toBe(false);
    expect(marked.has("op-10")).toBe(true);
  });

  it("تحصيل يرجّع فوق الصفر ثم مصروف ينزل: علامة ثانية على المصروف الجديد", () => {
    const marked = wentNegativeOperationIds(BOXES, [
      {
        boxId: "b1",
        operationId: "op-opening",
        deltaFils: 50_000,
        effectiveOn: "2026-12-01",
        createdAt: 1,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-80",
        deltaFils: -80_000,
        effectiveOn: "2026-12-20",
        createdAt: 2,
        active: true,
      },
      /* التحصيل 40 يرجّع الصندوق فوق الصفر: -30 → 10. */
      {
        boxId: "b1",
        operationId: "op-collect",
        deltaFils: 40_000,
        effectiveOn: "2026-12-21",
        createdAt: 3,
        active: true,
      },
      /* المصروف 30 ينزله تحت الصفر: 10 → -20 — علامة ثانية. */
      {
        boxId: "b1",
        operationId: "op-expense",
        deltaFils: -30_000,
        effectiveOn: "2026-12-22",
        createdAt: 4,
        active: true,
      },
    ]);
    expect(marked.has("op-80")).toBe(true);
    expect(marked.has("op-expense")).toBe(true);
  });

  it("صندوقان: كل واحد وحده، والنقل يعلَّم إن أنزل المصدر تحت الصفر", () => {
    const marked = wentNegativeOperationIds(
      [
        { id: "cash", openingStatus: "known" },
        { id: "account", openingStatus: "known" },
      ],
      [
        {
          boxId: "cash",
          operationId: "op-open-cash",
          deltaFils: 50_000,
          effectiveOn: "2026-12-01",
          createdAt: 1,
          active: true,
        },
        {
          boxId: "account",
          operationId: "op-open-account",
          deltaFils: 20_000,
          effectiveOn: "2026-12-01",
          createdAt: 1,
          active: true,
        },
        /* نقل 60 من النقد إلى الحساب: النقد 50 → -10 (يعلَّم)، الحساب 20 → 80. */
        {
          boxId: "cash",
          operationId: "op-transfer",
          deltaFils: -60_000,
          effectiveOn: "2026-12-10",
          createdAt: 2,
          active: true,
        },
        {
          boxId: "account",
          operationId: "op-transfer",
          deltaFils: 60_000,
          effectiveOn: "2026-12-10",
          createdAt: 2,
          active: true,
        },
        /* مصروف 30 من الحساب: 80 → 50 — لا علامة. */
        {
          boxId: "account",
          operationId: "op-expense",
          deltaFils: -30_000,
          effectiveOn: "2026-12-11",
          createdAt: 3,
          active: true,
        },
      ],
    );
    expect(marked.has("op-transfer")).toBe(true);
    expect(marked.has("op-expense")).toBe(false);
  });

  it("رصيد افتتاحي غير معروف: لا علامة إطلاقاً", () => {
    const marked = wentNegativeOperationIds(
      [{ id: "b1", openingStatus: "unknown" }],
      [
        {
          boxId: "b1",
          operationId: "op-a",
          deltaFils: -80_000,
          effectiveOn: "2026-12-20",
          createdAt: 1,
          active: true,
        },
        {
          boxId: "b1",
          operationId: "op-b",
          deltaFils: -10_000,
          effectiveOn: "2026-12-21",
          createdAt: 2,
          active: true,
        },
      ],
    );
    expect(marked.size).toBe(0);
  });

  it("الترتيب بeffective_on ثم created_at — التاريخ الأقدم أولاً ولو سُجّل لاحقاً", () => {
    const marked = wentNegativeOperationIds(BOXES, [
      {
        boxId: "b1",
        operationId: "op-opening",
        deltaFils: 50_000,
        effectiveOn: "2026-12-01",
        createdAt: 1,
        active: true,
      },
      /* سُجّل بعد الـ80 لكن بتاريخ أقدم — يُمشى قبله فلا علامة على الـ80. */
      {
        boxId: "b1",
        operationId: "op-early-collect",
        deltaFils: 40_000,
        effectiveOn: "2026-12-19",
        createdAt: 9,
        active: true,
      },
      {
        boxId: "b1",
        operationId: "op-80",
        deltaFils: -80_000,
        effectiveOn: "2026-12-20",
        createdAt: 2,
        active: true,
      },
    ]);
    expect(marked.has("op-80")).toBe(false);
  });
});

/* ═══ القسم الثاني: عبر العمليات الحقيقية والقراءات الثلاث ═══
 * (readActivityLog + readRecentActivity + readOperationDetails) — العلامة
 * نفسها في الثلاثة، وإلغاء/تصحيح الـ80 يعيدان حسابها. */
import type postgres from "postgres";
import { afterAll, beforeAll } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { readActivityLog } from "../application/manage/activityLog.js";
import { readRecentActivity } from "../application/manage/activityRows.js";
import { readOperationDetails } from "../application/manage/operationDetails.js";

type LogRow = Awaited<ReturnType<typeof readActivityLog>>["rows"][number];
type SimpleRow = Extract<LogRow, { compound: false }>;

/** الصف المفرد لعملية معينة — يرمي إن غاب فلا اختبار كاذب بصمت. */
function simpleOf(rows: LogRow[], operationId: string): SimpleRow {
  const row = rows.find((r): r is SimpleRow => r.compound === false && r.operationId === operationId);
  if (row === undefined) throw new Error(`simple row of ${operationId} not found`);
  return row;
}

describe("ر2 — عبر العمليات الحقيقية: العلامة نفسها في القراءات الثلاث", () => {
  let worker: WorkerInstance;
  let dbUrl = "";

  beforeAll(async () => {
    worker = await startWorker();
    dbUrl = await fileSqlUrl(worker);
  });
  afterAll(async () => {
    await worker.close();
  });

  const SETUP_DAY = "2026-12-19";
  const READ_DAY = "2026-12-27";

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

  /** مشروع بصندوق نقدي معروف الافتتاح (أو مجهوله بopening.unknown). */
  async function newProject(opening: { openingFils: number } | { unknown: true }): Promise<Ctx> {
    const projectId = crypto.randomUUID();
    const owner = `r2-owner-${suffix()}`;
    await withSql(sql =>
      setupProject(sql, {
        projectId,
        owner,
        today: SETUP_DAY,
        boxes: [{ kind: "cash", opening }],
      }),
    );
    return { projectId, owner };
  }

  /** مصروف نقدي بتاريخ فعلي صريح — يعيد معرف العملية. */
  async function addExpense(
    sql: postgres.Sql,
    ctx: Ctx,
    amountFils: number,
    effectiveOn: string,
  ): Promise<string> {
    return resultOf(
      await runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `r2-${crypto.randomUUID()}`,
          today: READ_DAY,
          amountFils,
          category: "gas",
          effectiveOn,
          payment: { type: "full" },
          source: "cash",
        }),
      ),
      "applied",
    ).operationId;
  }

  it("50 ثم مصروف 80 ثم 10: العلامة على 80 وحده — والعلامة نفسها في السجل وآخر الحركات وتفاصيل العملية", async () => {
    const ctx = await newProject({ openingFils: 50_000 });
    await withSql(async sql => {
      const op80 = await addExpense(sql, ctx, 80_000, "2026-12-20");
      const op10 = await addExpense(sql, ctx, 10_000, "2026-12-21");

      /* السجل الكامل. */
      const log = await readActivityLog(sql, ctx.projectId, READ_DAY);
      expect(simpleOf(log.rows, op80).wentNegative).toBe(true);
      expect(simpleOf(log.rows, op10).wentNegative).toBe(false);

      /* آخر الحركات — العلامة نفسها. */
      const recent = await readRecentActivity(sql, ctx.projectId, READ_DAY);
      expect(simpleOf(recent, op80).wentNegative).toBe(true);
      expect(simpleOf(recent, op10).wentNegative).toBe(false);

      /* تفاصيل العملية — العلامة نفسها. */
      expect((await readOperationDetails(sql, ctx.projectId, op80, READ_DAY)).wentNegative).toBe(true);
      expect((await readOperationDetails(sql, ctx.projectId, op10, READ_DAY)).wentNegative).toBe(false);
    });
  });

  it("إلغاء مصروف الـ80: تختفي العلامة من القراءات الثلاث", async () => {
    const ctx = await newProject({ openingFils: 50_000 });
    await withSql(async sql => {
      const op80 = await addExpense(sql, ctx, 80_000, "2026-12-20");
      await addExpense(sql, ctx, 10_000, "2026-12-21");
      await runPlan(sql, () =>
        planCancelOperation({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `r2-${crypto.randomUUID()}`,
          today: READ_DAY,
          operationId: op80,
        }),
      );

      const log = await readActivityLog(sql, ctx.projectId, READ_DAY);
      /* الملغاة تبقى صفًا (بعلامة «ملغاة») بلا علامة السالب. */
      const cancelled80 = simpleOf(log.rows, op80);
      expect(cancelled80.cancelled).toBe(true);
      expect(cancelled80.wentNegative).toBe(false);
      const recent = await readRecentActivity(sql, ctx.projectId, READ_DAY);
      expect(simpleOf(recent, op80).wentNegative).toBe(false);
      expect((await readOperationDetails(sql, ctx.projectId, op80, READ_DAY)).wentNegative).toBe(false);
    });
  });

  it("تصحيح الـ80 إلى 55: العلامة على النسخة الجديدة وحدها", async () => {
    const ctx = await newProject({ openingFils: 50_000 });
    await withSql(async sql => {
      const op80 = await addExpense(sql, ctx, 80_000, "2026-12-20");
      await addExpense(sql, ctx, 10_000, "2026-12-21");
      const corrected = resultOf(
        await runPlan(sql, () =>
          planCorrect({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `r2-${crypto.randomUUID()}`,
            today: READ_DAY,
            operationId: op80,
            inputs: { amountFils: 55_000, category: "gas", payment: { type: "full" }, source: "cash" },
          }),
        ),
        "applied",
      );

      /* النسخة الجديدة معلَّمة، والأصل المعكوس لا. */
      expect(
        (await readOperationDetails(sql, ctx.projectId, corrected.operationId, READ_DAY)).wentNegative,
      ).toBe(true);
      expect((await readOperationDetails(sql, ctx.projectId, op80, READ_DAY)).wentNegative).toBe(false);
      const log = await readActivityLog(sql, ctx.projectId, READ_DAY);
      expect(simpleOf(log.rows, corrected.operationId).wentNegative).toBe(true);
      expect(simpleOf(log.rows, op80).wentNegative).toBe(false);
    });
  });

  it("تصحيح الـ80 إلى 45: تنتقل العلامة إلى الـ10 اللاحقة", async () => {
    const ctx = await newProject({ openingFils: 50_000 });
    await withSql(async sql => {
      const op80 = await addExpense(sql, ctx, 80_000, "2026-12-20");
      const op10 = await addExpense(sql, ctx, 10_000, "2026-12-21");
      const corrected = resultOf(
        await runPlan(sql, () =>
          planCorrect({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `r2-${crypto.randomUUID()}`,
            today: READ_DAY,
            operationId: op80,
            inputs: { amountFils: 45_000, category: "gas", payment: { type: "full" }, source: "cash" },
          }),
        ),
        "applied",
      );

      const log = await readActivityLog(sql, ctx.projectId, READ_DAY);
      expect(simpleOf(log.rows, corrected.operationId).wentNegative).toBe(false);
      expect(simpleOf(log.rows, op10).wentNegative).toBe(true);
      expect((await readOperationDetails(sql, ctx.projectId, op10, READ_DAY)).wentNegative).toBe(true);
    });
  });

  it("رصيد افتتاحي غير معروف: لا علامة في أي قراءة", async () => {
    const ctx = await newProject({ unknown: true });
    await withSql(async sql => {
      const op80 = await addExpense(sql, ctx, 80_000, "2026-12-20");
      const op10 = await addExpense(sql, ctx, 10_000, "2026-12-21");

      const log = await readActivityLog(sql, ctx.projectId, READ_DAY);
      expect(simpleOf(log.rows, op80).wentNegative).toBe(false);
      expect(simpleOf(log.rows, op10).wentNegative).toBe(false);
      const recent = await readRecentActivity(sql, ctx.projectId, READ_DAY);
      expect(simpleOf(recent, op80).wentNegative).toBe(false);
      expect((await readOperationDetails(sql, ctx.projectId, op80, READ_DAY)).wentNegative).toBe(false);
    });
  });
});
