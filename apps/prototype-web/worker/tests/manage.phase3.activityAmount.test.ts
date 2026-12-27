/**
 * ق4/ر1 acceptance (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): مبلغ
 * الحركة رقماً بالفلس مع اتجاهه، والبيع الواحد صف واحد في السجل وآخر
 * الحركات معاً.
 *
 * التغطية (قبول البند حرفياً):
 *  1. بيع 25 مسلَّم ومحصَّل منه 5 في اليوم نفسه: صف واحد بمبلغ 25 في
 *     السجل (activity) وفي آخر الحركات (recent-activity) — التجميع بدالة
 *     R-28 المشتركة.
 *  2. كل صف وكل جزء فيه amountFils عدد صحيح يساوي amountText (بالفلس)،
 *     وdirection واحد من: داخل، خارج، تحويل، خسارة، أو فارغ.
 *  3. بيع بلا تحصيل: الاتجاه فارغ (لم يدخل الصندوق شيء).
 *  4. مصروف وسحب: خارج. تحصيل وإيداع: داخل. نقل بين الصندوقين: تحويل.
 *     شطب: خسارة.
 *  5. حركة ملغاة تبقى بمبلغها وعلامة «ملغاة».
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { readActivityLog } from "../application/manage/activityLog.js";
import { readRecentActivity } from "../application/manage/activityRows.js";
import type { ActivityCompoundRow, ActivityDirection } from "../application/manage/activityGrouping.js";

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

const DIRECTIONS: readonly ActivityDirection[] = ["داخل", "خارج", "تحويل", "خسارة", null];

interface Ctx {
  projectId: string;
  owner: string;
}

async function newProject(boxes: Array<{ kind: "cash" | "account"; opening: number }>): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `p4a-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: AMMAN_TODAY,
      boxes: boxes.map(box => ({ kind: box.kind, opening: { openingFils: box.opening } })),
    }),
  );
  return { projectId, owner };
}

/** «amountFils يساوي amountText» — التحقق الحرفي: النص ٣ منازل لنفس الفلس. */
function filsOfText(text: string): number {
  const value = Number(text.replace(" د", "").replace(/,/g, ""));
  return Math.round(value * 1000);
}

describe("ق4/ر1 — المبلغ رقماً واتجاهه، والبيع الواحد صف واحد", () => {
  it("بيع 25 محصَّل منه 5 في اليوم نفسه: صف واحد بمبلغ 25 في السجل وفي آخر الحركات، واتجاهه داخل", async () => {
    const ctx = await newProject([{ kind: "cash", opening: 50_000 }]);
    await withSql(async sql => {
      const created = await runPlan(sql, () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: 25_000 }],
          plannedDeliveryOn: AMMAN_TODAY,
          finalPriceFils: 25_000,
          customerName: "سامي",
        }),
      );
      const saleId = String((resultOf(created, "applied").data as { saleId: string }).saleId);
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
          collection: { amountFils: 5_000, box: "cash" },
        }),
      );

      /* السجل الكامل: صف واحد مجمّع بمبلغ البيع 25 لا مبلغين. */
      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY);
      const saleRows = log.rows.filter((r): r is ActivityCompoundRow => r.compound && r.saleId === saleId);
      expect(saleRows).toHaveLength(1);
      const compound = saleRows[0]!;
      expect(compound.amountText).toBe("25.000 د");
      expect(compound.amountFils).toBe(25_000);
      /* التحصيل 5 دخل الصندوق والباقي دين — صافي الأثر داخل. */
      expect(compound.direction).toBe("داخل");

      /* آخر الحركات: نفس الدالة — صف واحد بالمبلغ نفسه. */
      const recent = await readRecentActivity(sql, ctx.projectId, AMMAN_TODAY);
      const recentSale = recent.filter((r): r is ActivityCompoundRow => r.compound && r.saleId === saleId);
      expect(recentSale).toHaveLength(1);
      expect(recentSale[0]!.amountText).toBe("25.000 د");
      expect(recentSale[0]!.amountFils).toBe(25_000);

      /* كل جزء في المجموعة: amountFils صحيح يساوي نصه وdirection من
       * المجموعة المغلقة. */
      for (const member of compound.members) {
        expect(DIRECTIONS).toContain(member.direction);
        if (member.amountText !== null) {
          expect(member.amountFils).toBe(filsOfText(member.amountText));
        } else {
          expect(member.amountFils).toBeNull();
        }
      }
      /* التحصيل داخل؛ الإنشاء والتسليم بلا أثر صندوق وحدهما. */
      const collect = compound.members.find(m => m.kind === "OP-COLLECT")!;
      expect(collect.direction).toBe("داخل");
      expect(collect.amountFils).toBe(5_000);
      const create = compound.members.find(m => m.kind === "OP-SALE-CREATE")!;
      expect(create.direction).toBeNull();
    });
  });

  it("بيع بلا تحصيل: الاتجاه فارغ؛ ومصروف وسحب خارج وتحصيل وإيداع داخل ونقل تحويل وشطب خسارة", async () => {
    const ctx = await newProject([
      { kind: "cash", opening: 200_000 },
      { kind: "account", opening: 100_000 },
    ]);
    await withSql(async sql => {
      /* بيع بلا تحصيل (تسليم والباقي دين). */
      const created = await runPlan(sql, () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          lines: [{ description: "كيك", quantityMilli: 1000 }],
          plannedDeliveryOn: AMMAN_TODAY,
          finalPriceFils: 25_000,
          customerName: "سامي",
        }),
      );
      const saleId = String((resultOf(created, "applied").data as { saleId: string }).saleId);
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
        }),
      );
      /* مصروف. */
      await runPlan(sql, () =>
        planExpense({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 10_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
        }),
      );
      /* سحب شخصي. */
      await runPlan(sql, () =>
        planOwnerWithdrawal({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 20_000,
          type: { type: "personal" },
          box: "cash",
        }),
      );
      /* إيداع. */
      await runPlan(sql, () =>
        planOwnerDeposit({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          amountFils: 30_000,
          source: { type: "personal" },
          box: "cash",
        }),
      );
      /* نقل بين الصندوقين. */
      await runPlan(sql, () =>
        planTransfer({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          fromBox: "cash",
          toBox: "account",
          amountFils: 5_000,
        }),
      );

      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY);
      const singles = log.rows.filter(r => !r.compound);
      /* بيع بلا تحصيل: المجموعة اتجاهها فارغ (لم يدخل الصندوق شيء). */
      const saleRow = log.rows.find((r): r is ActivityCompoundRow => r.compound && r.saleId === saleId)!;
      expect(saleRow.compound).toBe(true);
      expect(saleRow.direction).toBeNull();
      expect(saleRow.amountFils).toBe(25_000);
      /* مصروف وسحب: خارج. */
      expect(singles.find(r => r.kind === "OP-EXPENSE")!.direction).toBe("خارج");
      expect(singles.find(r => r.kind === "OP-OWNER-WITHDRAWAL")!.direction).toBe("خارج");
      /* إيداع: داخل. */
      expect(singles.find(r => r.kind === "OP-OWNER-DEPOSIT")!.direction).toBe("داخل");
      /* نقل: تحويل. */
      expect(singles.find(r => r.kind === "OP-TRANSFER")!.direction).toBe("تحويل");
      /* كل صف مفرد: amountFils يساوي نصه وdirection من المجموعة المغلقة. */
      for (const row of singles) {
        expect(DIRECTIONS).toContain(row.direction);
        if (row.amountText !== null) {
          expect(row.amountFils).toBe(filsOfText(row.amountText));
        } else {
          expect(row.amountFils).toBeNull();
        }
      }
    });
  });

  it("شطب: خسارة؛ والحركة الملغاة تبقى بمبلغها وعلامة «ملغاة»", async () => {
    const ctx = await newProject([{ kind: "cash", opening: 50_000 }]);
    await withSql(async sql => {
      /* طلب مسلَّم بلا دفع ثم شطب باقيه (writeOff على سطر البقية). */
      const created = await runPlan(sql, () =>
        planSaleCreate({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          lines: [{ description: "كيك", quantityMilli: 1000 }],
          plannedDeliveryOn: AMMAN_TODAY,
          finalPriceFils: 25_000,
          customerName: "سامي",
        }),
      );
      const saleId = String((resultOf(created, "applied").data as { saleId: string }).saleId);
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
        }),
      );
      const lineRow = (await sql`
        SELECT l.id FROM balance_line l
        WHERE l.project_id = ${ctx.projectId} AND l.sale_id = ${saleId} AND l.kind = 'sale_remainder'
        LIMIT 1`) as Array<{ id: string }>;
      const writeOff = await runPlan(sql, () =>
        planWriteOff({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          balanceLineId: lineRow[0]!.id,
        }),
      );
      const log = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY);
      /* الشطب داخل أجزاء المجموعة — خسارة. */
      const saleRow = log.rows.find((r): r is ActivityCompoundRow => r.compound && r.saleId === saleId)!;
      const writeOffMember = saleRow.members.find(
        m => m.operationId === resultOf(writeOff, "applied").operationId,
      )!;
      expect(writeOffMember.direction).toBe("خسارة");
      expect(writeOffMember.amountFils).toBe(25_000);

      /* إلغاء الشطب: يبقى بمبلغه وعلامة «ملغاة» واتجاهه. */
      await runPlan(sql, () =>
        planCancelOperation({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p4a-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          operationId: resultOf(writeOff, "applied").operationId,
        }),
      );
      const after = await readActivityLog(sql, ctx.projectId, AMMAN_TODAY);
      const saleAfter = after.rows.find((r): r is ActivityCompoundRow => r.compound && r.saleId === saleId)!;
      const cancelledMember = saleAfter.members.find(
        m => m.operationId === resultOf(writeOff, "applied").operationId,
      )!;
      expect(cancelledMember.cancelled).toBe(true);
      expect(cancelledMember.amountFils).toBe(25_000);
      expect(cancelledMember.amountText).toBe("25.000 د");
      expect(cancelledMember.direction).toBe("خسارة");
    });
  });
});
