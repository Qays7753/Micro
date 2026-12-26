/**
 * #34 (المرحلة 2-ب — أمر المالك 26/12/2026): رصيد مجهول طلع سالب كان
 * يُسجَّل فرقاً (Q19) بدون أسئلة — القراءة (readReconcileDiff) كانت تُرجع
 * فرق الصندوق المجهول صفراً دائماً فتنهي الشاشة فوراً وينزل Q19 مباشرة،
 * خلافاً لـspec §7.3 وP-50 («أول مطابقة لرصيد غير معروف: إذا < 0 ← Q1
 * صفر والفرق السالب يروح لأسئلة «أقل» في P-52»).
 *
 * القبول الحرفي:
 *  - مجهول سالب ← أسئلة «أقل» (فرق التوجيه = الافتتاحي المحسوب سالباً،
 *    وكل إجابة تعيد حسابه من الدفتر) ← إنهاء: Q19 بالباقي والافتتاح 0.
 *  - مجهول موجب ← فرق التوجيه صفر ← إنهاء مباشر: Q1 بتاريخ إنشاء
 *    الصندوق بدون أسئلة ولا Q19.
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL (نمط
 * manage.v2.unknownOpening.test.ts) — العامل الحقيقي وPostgreSQL حقيقية،
 * والفلوس فلس صحيح، وكل مسار قبول ينتهي بـINV-1/INV-2.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  accountTotal,
  boxBalance,
  boxIdOf,
  fileSqlUrl,
  ledgerState,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planOwnerWithdrawal } from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planReconcile } from "../../../../src/domain/manage/operations/reconcile.js";
import { readReconcileDiff } from "../application/manage/reconcileDiff.js";
import { detectAbsence } from "../application/manage/absence.js";
import { computeManageFigures } from "../application/manage/readModel.js";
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

const AMMAN_TODAY = "2026-12-27";
/** #20: آخر عملية قبل اليوم بـ20 يوماً (نمط manage.v2.absence.test.ts). */
const LAST_OP_DAY = "2026-12-07";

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

async function newProject(boxes: Array<{ kind: "cash" | "account"; unknown?: boolean }>) {
  const projectId = crypto.randomUUID();
  const owner = `p2b-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: AMMAN_TODAY,
      boxes: boxes.map(b => ({
        kind: b.kind,
        opening: b.unknown === true ? { unknown: true } : { openingFils: 0 },
      })),
    }),
  );
  return { projectId, owner };
}

interface Ctx {
  projectId: string;
  owner: string;
}

/** بيع مباشر مسلَّم ومحصَّل نقداً (مسار §13). */
async function cashSale(sql: postgres.Sql, ctx: Ctx, priceFils: number): Promise<void> {
  const outcome = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `p2b-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: priceFils }],
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: priceFils,
      customerName: "سامي",
    }),
  );
  const saleId = String((resultOf(outcome, "applied").data as { saleId: string }).saleId);
  await runPlan(sql, () =>
    planDeliver({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `p2b-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      saleId,
      collection: { amountFils: priceFils, box: "cash" },
    }),
  );
}

async function cashExpense(sql: postgres.Sql, ctx: Ctx, amountFils: number): Promise<void> {
  await runPlan(sql, () =>
    planExpense({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `p2b-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      amountFils,
      category: "materials_packaging",
      payment: { type: "full" },
      source: "cash",
    }),
  );
}

/** إنهاء المطابقة (سياق أول مجهول — المجهول بلا رصيد بدء). */
async function finishUnknown(
  sql: postgres.Sql,
  ctx: Ctx,
  countedFils: number,
): Promise<ReturnType<typeof resultOf>> {
  return resultOf(
    await runPlan(sql, () =>
      planReconcile({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `p2b-${crypto.randomUUID()}`,
        today: AMMAN_TODAY,
        context: "first_unknown_opening",
        boxes: [{ box: "cash", countedFils, recordedAtStartFils: null }],
      }),
    ),
    "applied",
  );
}

/* ── 1. القبول: مجهول سالب ← أسئلة «أقل» ← إنهاء ─────────────────────── */

describe("#34 — مجهول سالب: بيع 500 ومصروف 60 والموجود 40", () => {
  it("قراءة الفرق ترجع −400 (لا صفراً) فتفتح أسئلة «أقل»، والإجابة تعيد الحساب، والإنهاء Q19 −100 بلا Q1", async () => {
    const ctx = await newProject([{ kind: "cash", unknown: true }]);
    await withSql(async sql => {
      await cashSale(sql, ctx, 500_000);
      await cashExpense(sql, ctx, 60_000);
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(440_000);
      const cashId = await boxIdOf(sql, ctx.projectId, "cash");

      /* «التالي» بالموجود 40: الافتتاحي المحسوب = 40 − 440 = −400 — كان
       * الجواب صفراً (فترسل الشاشة الإنهاء فوراً وQ19 بلا أسئلة). */
      const beforeAnswer = await readReconcileDiff(sql, ctx.projectId, AMMAN_TODAY, [
        { boxId: cashId, countedFils: 40_000 },
      ]);
      expect(beforeAnswer.boxes[0]).toMatchObject({
        kind: "cash",
        recordedFils: null,
        countedFils: 40_000,
        deltaFils: -400_000,
      });
      expect(beforeAnswer.allZero).toBe(false);

      /* إجابة سؤال «أقل»: سحب 300 — Σ صارت 140 فالافتتاحي المحسوب
       * −100 (إعادة الحساب بعد كل إجابة صحيحة). */
      await runPlan(sql, () =>
        planOwnerWithdrawal({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p2b-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 300_000,
          box: "cash",
          type: { type: "personal" },
        }),
      );
      const afterAnswer = await readReconcileDiff(sql, ctx.projectId, AMMAN_TODAY, [
        { boxId: cashId, countedFils: 40_000 },
      ]);
      expect(afterAnswer.boxes[0]!.deltaFils).toBe(-100_000);
      expect(afterAnswer.allZero).toBe(false);

      /* الإنهاء: Q19 −100 وحدها (الافتتاح 0 — لا Q1 لسالب، §3.8 يمنع
       * القيد الصفري) والنقد صار الموجود 40 فعلاً. */
      const result = await finishUnknown(sql, ctx, 40_000);
      expect(result.entryIds).toHaveLength(1);
      const entry = (await sql`SELECT entry_type FROM ledger_entry
                                 WHERE id = ${result.entryIds[0]}`) as Array<{ entry_type: string }>;
      expect(entry[0]!.entry_type).toBe("Q19");
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(40_000);
      expect(await accountTotal(sql, ctx.projectId, "UNEXP")).toBe(-100_000);

      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});

/* ── 2. القبول: مجهول موجب ← Q1 بتاريخ الإنشاء بدون أسئلة ───────────── */

describe("#34 — مجهول موجب: بيع 100 ومصروف 60 والموجود 200", () => {
  it("قراءة الفرق صفر (إنهاء مباشر) والإنهاء Q1 بتاريخ إنشاء الصندوق بلا Q19", async () => {
    const ctx = await newProject([{ kind: "cash", unknown: true }]);
    await withSql(async sql => {
      await cashSale(sql, ctx, 100_000);
      await cashExpense(sql, ctx, 60_000);
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(40_000);
      const cashId = await boxIdOf(sql, ctx.projectId, "cash");

      /* الموجود 200: الافتتاحي المحسوب = 200 − 40 = 160 ≥ 0 → فرق
       * التوجيه صفر ← إنهاء مباشر بلا أسئلة. */
      const steering = await readReconcileDiff(sql, ctx.projectId, AMMAN_TODAY, [
        { boxId: cashId, countedFils: 200_000 },
      ]);
      expect(steering.boxes[0]).toMatchObject({ recordedFils: null, deltaFils: 0 });
      expect(steering.allZero).toBe(true);

      /* الإنهاء: Q1 = 160 بتاريخ إنشاء الصندوق (لا أسئلة ولا Q19). */
      const result = await finishUnknown(sql, ctx, 200_000);
      expect(result.entryIds).toHaveLength(1);
      const entry = (await sql`SELECT e.entry_type, e.effective_on::text AS effective_on
                                 FROM ledger_entry e WHERE e.id = ${result.entryIds[0]}`) as Array<{
        entry_type: string;
        effective_on: string;
      }>;
      const box = (await sql`SELECT created_on::text AS created_on FROM box
                               WHERE project_id = ${ctx.projectId} AND kind = 'cash'`) as Array<{
        created_on: string;
      }>;
      expect(entry[0]).toMatchObject({ entry_type: "Q1", effective_on: box[0]!.created_on });
      expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(200_000);
      expect(await accountTotal(sql, ctx.projectId, "UNEXP")).toBe(0);

      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});

/* ── 3. #20: عودة + صندوق مجهول — المطابقة تنحفظ والبطاقة تختفي ─────── */

describe("#20 — عودة بعد انقطاع مع صندوق مجهول", () => {
  it("المطابقة بسياق return_after_absence تنحفظ مع المجهول (§7.3) والصندوق يصير معروفاً وحدث الانقطاع يُغلق", async () => {
    const projectId = crypto.randomUUID();
    const owner = `p2b-owner-${suffix()}`;
    await withSql(sql =>
      setupProject(sql, {
        projectId,
        owner,
        today: LAST_OP_DAY,
        boxes: [{ kind: "cash", opening: { unknown: true } }],
      }),
    );
    const ctx: Ctx = { projectId, owner };
    await withSql(async sql => {
      /* غياب 20 يوماً: آخر عملية قبل اليوم بـ20 يوماً ثم كشف الانقطاع. */
      await sql`UPDATE operation SET created_at = ${`${LAST_OP_DAY} 10:00:00+00`}::timestamptz
                 WHERE project_id = ${projectId}`;
      const detected = await detectAbsence(sql, { projectId, today: AMMAN_TODAY });
      expect(detected).toMatchObject({ startedOn: LAST_OP_DAY, endedOn: AMMAN_TODAY, complete: null });

      /* حركة قبل الكشف (Σ النقد = 60). */
      await cashSale(sql, ctx, 100_000);
      await cashExpense(sql, ctx, 40_000);
      expect(await boxBalance(sql, projectId, "cash")).toBe(60_000);

      /* الجذر: الإنهاء بسياق العودة مع مجهول كان يُرفض E-AMOUNT فلا
       * تنحفظ مطابقة العودة أبداً وتبقى البطاقة. */
      const result = resultOf(
        await runPlan(sql, () =>
          planReconcile({
            projectId,
            createdByAccountId: owner,
            requestId: `p2b-${crypto.randomUUID()}`,
            today: AMMAN_TODAY,
            context: "return_after_absence",
            boxes: [{ box: "cash", countedFils: 260_000, recordedAtStartFils: null }],
          }),
        ),
        "applied",
      );

      /* الموجود 260 = افتتاحي محسوب 200 + Σ 60 → Q1 وحدها (§7.3 داخل
       * العودة) والنقد صار الموجود. */
      expect(result.entryIds).toHaveLength(1);
      const entry = (await sql`SELECT entry_type FROM ledger_entry
                                 WHERE id = ${result.entryIds[0]}`) as Array<{ entry_type: string }>;
      expect(entry[0]!.entry_type).toBe("Q1");
      expect(await boxBalance(sql, projectId, "cash")).toBe(260_000);

      /* الصندوق صار معروفاً وحدث الانقطاع أُغلق (البطاقة تختفي —
       * complete صار قيمة لا NULL؛ والمجهول لا يطابق رصيد بدء فقيمته
       * false الصادقة §7.2-5). */
      const status = (await sql`SELECT opening_status FROM box
                                  WHERE project_id = ${projectId} AND kind = 'cash'`) as Array<{
        opening_status: string;
      }>;
      expect(status[0]!.opening_status).toBe("known");
      const events = (await sql`SELECT complete FROM absence_event
                                  WHERE project_id = ${projectId}`) as Array<{ complete: boolean | null }>;
      expect(events).toHaveLength(1);
      expect(events[0]!.complete).not.toBeNull();
      const figures = await computeManageFigures(sql, projectId, AMMAN_TODAY, "since_start");
      expect(figures.flags.unknownBalance).toBe(false);

      await assertLedgerCoreInvariants(await ledgerState(sql, projectId));
    });
  });
});
