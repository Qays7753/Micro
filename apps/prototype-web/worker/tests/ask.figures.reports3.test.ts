/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير الأشخاص والصورة الكاملة
 * (3-CALCULATIONS §5) على المشروع الثابت (جدول قيوده في رأس
 * `ask.figures.seed.ts`) — كل رقم محسوب يدوياً في التعليق فوقه. «اليوم» 2027-01-15.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AskFigureAnswer, AskFigureRequest, AskReportName } from "../../../../src/domain/ask/index.js";
import { ASK_REPORT_ROW_KEYS } from "../../../../src/domain/ask/index.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planReconcile } from "../../../../src/domain/manage/operations/reconcile.js";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient } from "./manage.v2.helpers.ts";
import { answerAskRequests } from "../application/ask/figures/askFigures.js";
import { beginAskSeed, deliverAskSale, type AskApplied } from "./ask.figures.seedContext.ts";
import { ASK_TODAY, seedAskProject, type AskSeed } from "./ask.figures.seed.js";

let worker: WorkerInstance;
let dbUrl = "";
const MONTH = { kind: "month", from: "2027-01-01", to: "2027-01-31" } as const;
const DEC = { kind: "range", from: "2026-12-01", to: "2026-12-31" } as const;

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});
afterAll(async () => {
  await worker.close();
});

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

const report = (name: AskReportName, extra: Record<string, unknown> = {}): AskFigureRequest => ({
  type: "report",
  report: name,
  ...extra,
});
async function reports(
  sql: postgres.Sql,
  projectId: string,
  requests: AskFigureRequest[],
): Promise<AskFigureAnswer[]> {
  return answerAskRequests(sql, projectId, ASK_TODAY, requests);
}
const amount = (a: AskFigureAnswer) => (a.value === null ? null : a.value.amount);
const rowsOf = (a: AskFigureAnswer) => a.rows.map(r => [r.key, r.value.amount]);
/** تطبيق مخطط بالطريقة نفسها في البذر. */
const appliedOf =
  (sql: postgres.Sql) =>
  async (make: () => unknown): Promise<AskApplied> =>
    resultOf(await runPlan(sql, () => make() as never), "applied");

let seed: AskSeed;
/** مشروع رصيده 5.000 ثم مصروف 500 نقداً: شهر خاسر وغير متعثر. */
let losing: string;
/** مشروع كاش صفر ثم مصروف 500 نقداً: الرصيد لا يغطي دفعات الشهر. */
let hard: string;

describe("أ3 — تقارير الأشخاص والصورة الكاملة", () => {
  beforeAll(async () => {
    await withSql(async sql => {
      seed = await seedAskProject(sql);
      const expense = (projectId: string, owner: string) => () =>
        planExpense({
          projectId,
          createdByAccountId: owner,
          requestId: crypto.randomUUID(),
          today: ASK_TODAY,
          amountFils: 500,
          category: "other",
          payment: { type: "full" },
          source: "cash",
        });
      const l = await beginAskSeed(sql, { boxes: [{ kind: "cash", opening: { openingFils: 5_000 } }] });
      await runPlan(sql, expense(l.projectId, l.owner));
      losing = l.projectId;
      const h = await beginAskSeed(sql, { boxes: [{ kind: "cash", opening: { openingFils: 0 } }] });
      await runPlan(sql, expense(h.projectId, h.owner));
      hard = h.projectId;
    });
  });

  it("inactive_customers: طلبان مسلَّمان بلا طلب مفتوح وآخرها أقدم من 45 يوماً وضعف المدة المعتادة", async () => {
    await withSql(async sql => {
      /* رنا (آخر طلب 8/1) وسارة (15/1) طلبات حديثة؛ ليان طلب واحد؛ هلا طلب
       * مفتوح؛ عمر ملغى → لا أحد. */
      const [a] = await reports(sql, seed.projectId, [report("inactive_customers")]);
      expect(a.facts).toEqual({ customersCount: 0 });
      expect(amount(a)).toBe(0);
      expect(a.rows).toEqual([]);
      expect(a.period).toBeNull();
      /* «مازن»: طلبان 2026-11-05 و2026-11-20 → مضى 56 يوماً (> 45)، والمدة
       * المعتادة 15 يوماً (56 > 30) → متوقف. */
      const s = await seedAskProject(sql);
      for (const day of ["2026-11-05", "2026-11-20"]) {
        await deliverAskSale(
          {
            projectId: s.projectId,
            owner: s.owner,
            applied: appliedOf(sql),
            rid: () => crypto.randomUUID(),
            ctx: { projectId: s.projectId, createdByAccountId: s.owner },
            P: s.products,
          },
          { day, customer: "مازن", product: s.products.chocolate, quantity: 1, price: 2_500 },
        );
      }
      const [b] = await reports(sql, s.projectId, [report("inactive_customers")]);
      expect(b.facts).toEqual({ customersCount: 1 });
      expect(amount(b)).toBe(1);
      expect(b.rows.map(r => [r.label, r.value.amount, r.open?.kind])).toEqual([["مازن", 2, "person"]]);
      expect(typeof b.rows[0]?.open?.id).toBe("string");
    });
  });

  it("repeat_customers: من كرَّر ÷ كل الأسماء في آخر 12 شهراً؛ أقل من 10 أسماء: العدد فقط", async () => {
    await withSql(async sql => {
      /* الأسماء المسلَّمة: رنا 4 طلبات، سارة 3، ليان 1 → 2 من 3 = 66.67%،
       * لكن الأسماء أقل من 10 فلا نسبة. أول الأشهر الاثني عشر 2026-02-01. */
      const [a] = await reports(sql, seed.projectId, [report("repeat_customers")]);
      expect(a.facts).toEqual({ repeatCount: 2, allCount: 3, ratioCenti: null });
      expect(amount(a)).toBe(2);
      expect(a.itemsCount).toBe(3);
      expect(a.period).toEqual({ kind: "range", from: "2026-02-01", to: ASK_TODAY });
      expect(a.gaps).toContainEqual({ kind: "no_data_in_period", firstOn: "2026-10-20" });
    });
  });

  it("new_customers: أول طلب مسلَّم بالاسم يقع في الفترة", async () => {
    await withSql(async sql => {
      /* يناير: ليان (3/1) فقط — رنا وسبقها 12/5 وسارة 12/15. ديسمبر: رنا وسارة. */
      const [jan, dec] = await reports(sql, seed.projectId, [
        report("new_customers"),
        report("new_customers", { period: DEC }),
      ]);
      expect(jan.facts).toEqual({ customersCount: 1 });
      expect(amount(jan)).toBe(1);
      expect(jan.rows.map(r => [r.label, r.on])).toEqual([["ليان", "2027-01-03"]]);
      expect(jan.period).toEqual(MONTH);
      expect(dec.facts).toEqual({ customersCount: 2 });
      expect(dec.rows.map(r => r.label).sort()).toEqual(["رنا", "سارة"].sort());
    });
  });

  it("net_worth_sources: الافتتاح + الإيداع − السحب + الربح منذ البداية = صافي القيمة", async () => {
    await withSql(async sql => {
      /* الافتتاح: 100.000 + 40.000 + 3.000 (سابق لنا) − 4.000 (سابق علينا) = 139.000.
       * الإيداع: أدوات 800 من المال الخاص + 3.000 = 3.800؛ السحب 2.000.
       * الربح منذ البداية: مبيعات 32.500 − مرتجعات 1.000 − مصاريف 10.500 = 21.000.
       * 139.000 + 3.800 − 2.000 + 21.000 = 161.800 = صافي القيمة في شاشة الموقف
       * (161.000 رصيد + 7.000 مستحقات لك − 6.200 عليها ومقدمة = 161.800). */
      const [a] = await reports(sql, seed.projectId, [report("net_worth_sources")]);
      expect(a.facts).toEqual({ netWorthFils: 161_800 });
      expect(amount(a)).toBe(161_800);
      expect(rowsOf(a)).toEqual([
        ["opening", 139_000],
        ["owner_deposits", 3_800],
        ["personal_withdrawals", -2_000],
        ["net_profit", 21_000],
      ]);
      for (const r of a.rows) expect(ASK_REPORT_ROW_KEYS.net_worth_sources).toContain(r.key);
      expect(a.rows.reduce((s, r) => s + r.value.amount, 0)).toBe(161_800);
      expect(a.period).toBeNull();
    });
  });

  it("situation: بترتيب §5 — متعثر، خاسر، يحتاج متابعة؛ وافتتاح مجهول: لا حكم", async () => {
    await withSql(async sql => {
      /* الرصيد 161.000 يغطي دفعات الشهر (18.500)، والشهر رابح (9.800)، لكن في
       * الأولويات أمر (اشتراك متأخر) → «يحتاج متابعة». */
      const [a] = await reports(sql, seed.projectId, [report("situation")]);
      expect(a.verdict).toBe("attention");
      expect(a.status).toBe("ok");
      expect(a.facts).toEqual({
        balanceFils: 161_000,
        dueFils: 18_500,
        receivablesFils: 7_000,
        payablesFils: 6_200,
        netProfitFils: 9_800,
      });
      expect(amount(a)).toBe(161_000);
      expect(a.period).toEqual(MONTH);
      /* 5.000 − 500 = 4.500 رصيد بلا دفعات، وربح الشهر −500 → «خسارة». */
      const [l] = await reports(sql, losing, [report("situation")]);
      expect(l.verdict).toBe("loss");
      expect(l.facts).toMatchObject({ balanceFils: 4_500, dueFils: 0, netProfitFils: -500 });
      /* رصيد −500 لا يغطي 0 → «صعب». */
      const [h] = await reports(sql, hard, [report("situation")]);
      expect(h.verdict).toBe("hard");
      /* افتتاح مجهول: يُذكر أولاً ولا يُحكم. */
      const u = await seedAskProject(sql, {
        boxes: [
          { kind: "cash", opening: { unknown: true } },
          { kind: "account", opening: { unknown: true } },
        ],
      });
      const [unknown] = await reports(sql, u.projectId, [report("situation")]);
      expect(unknown.verdict).toBe("unknown");
      expect(unknown.status).toBe("unknown");
      expect(unknown.facts).toMatchObject({ balanceFils: null, netProfitFils: 9_800 });
      expect(unknown.gaps).toContainEqual({ kind: "opening_balance_unknown" });
    });
  });

  it("priorities: بترتيب §5 وبأسماء ASK_REPORT_ROW_KEYS حرفياً", async () => {
    await withSql(async sql => {
      /* 1. اشتراك 10/1 لم يُدفع → 1. 2. دفعات 7 أيام (مخبز 2.500) يغطيها
       * الرصيد → 0. 3. لا طلب متأخر. 4. لا طلب اليوم. 5. مستحق عمره ≥ 14
       * يوماً: خالد (منذ 20/10) و س3 (28/12؛ 18 يوماً) → 2 (س5 عمره 7 أيام).
       * 6. ردّ 500 لزبون س9 → 1. 7. لا مطابقة منذ إنشاء المشروع (75 يوماً)
       * وحركات بعده → 1. 8. منتج بلا تكلفة → 1. المجموع 5. */
      const [a] = await reports(sql, seed.projectId, [report("priorities")]);
      expect(a.facts).toEqual({ itemsCount: 5 });
      expect(amount(a)).toBe(5);
      expect(a.value?.unit).toBe("count");
      expect(rowsOf(a)).toEqual([
        ["payment_overdue", 1],
        ["receivable_old", 2],
        ["refund_due", 1],
        ["reconciliation_due", 1],
        ["products_without_cost", 1],
      ]);
      const order = [...ASK_REPORT_ROW_KEYS.priorities];
      const ranks = a.rows.map(r => (order as readonly string[]).indexOf(r.key));
      expect(ranks.every(i => i >= 0)).toBe(true);
      expect([...ranks].sort((x, y) => x - y)).toEqual(ranks);
      expect(a.period).toBeNull();
    });
  });

  it("data_gaps: أنواع النقص في بيانات المشروع، وتسقط المطابقة المستحقة بعد المطابقة", async () => {
    await withSql(async sql => {
      const s = await seedAskProject(sql);
      /* مطابقة مستحقة + منتج بلا تكلفة = 2. */
      const [before] = await reports(sql, s.projectId, [report("data_gaps")]);
      expect(before.facts).toEqual({ gapsCount: 2 });
      expect(amount(before)).toBe(2);
      expect(rowsOf(before)).toEqual([
        ["reconciliation_due", 1],
        ["products_without_cost", 1],
      ]);
      await runPlan(sql, () =>
        planReconcile({
          projectId: s.projectId,
          createdByAccountId: s.owner,
          requestId: crypto.randomUUID(),
          today: ASK_TODAY,
          context: "routine",
          boxes: [
            { box: "cash", countedFils: 107_500, recordedAtStartFils: 107_500 },
            { box: "account", countedFils: 53_500, recordedAtStartFils: 53_500 },
          ],
        }),
      );
      /* بعد مطابقة اليوم لا مطابقة مستحقة: 1 (المنتج بلا تكلفة). */
      const [after] = await reports(sql, s.projectId, [report("data_gaps")]);
      expect(after.facts).toEqual({ gapsCount: 1 });
      expect(rowsOf(after)).toEqual([["products_without_cost", 1]]);
    });
  });
});
