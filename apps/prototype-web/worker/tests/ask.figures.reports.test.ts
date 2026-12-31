/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير المال والحالة على
 * مشروع الاختبار الثابت (جدول قيوده في رأس `ask.figures.seed.ts`) — كل رقم
 * محسوب يدوياً في التعليق فوقه، ولا يُنسخ من خرج الكود. «اليوم» 2027-01-15.
 * لكل تقرير الحالة العادية وحالة النقص («غير معروف» بسببها في gaps).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AskFigureAnswer, AskFigureRequest, AskReportName } from "../../../../src/domain/ask/index.js";
import { ASK_REPORT_FACTS, ASK_REPORT_ROW_KEYS } from "../../../../src/domain/ask/index.js";
import { planAddBox } from "../../../../src/domain/manage/operations/addBox.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planReconcile } from "../../../../src/domain/manage/operations/reconcile.js";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient } from "./manage.v2.helpers.ts";
import { answerAskRequests } from "../application/ask/figures/askFigures.js";
import { reportNamesMatchContract } from "../application/ask/figures/askReports.js";
import { beginAskSeed } from "./ask.figures.seedContext.ts";
import { ASK_TODAY, seedAskProject, type AskSeed } from "./ask.figures.seed.js";

let worker: WorkerInstance;
let dbUrl = "";
/** الشهر الحالي كاملاً — فترة التقرير الافتراضية كما تُعلن. */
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

let seed: AskSeed;
/** مشروع بلا مواعيد شهرية ولا عمليات إلا منتجاته — لحالات النقص. */
let bare: string;
/** مشروع كاش صفر ثم مصروف 500 نقداً: الحركة أنزلت الصندوق تحت الصفر. */
let negative: { projectId: string; expenseId: string };
/** مشروع رصيده 5.000 ثم مصروف 500 نقداً: شهر خاسر وغير متعثر. */
let losing: { projectId: string };

describe("أ3 — الجدول كامل بلا زيادة", () => {
  it("كل اسم في ASK_REPORT_FACTS له تقرير، ومفاتيح الصفوف من ASK_REPORT_ROW_KEYS", async () => {
    expect(reportNamesMatchContract()).toBe(true);
    expect(Object.keys(ASK_REPORT_FACTS)).toHaveLength(32);
    for (const name of Object.keys(ASK_REPORT_ROW_KEYS) as Array<keyof typeof ASK_REPORT_ROW_KEYS>) {
      expect(ASK_REPORT_ROW_KEYS[name].every(k => typeof k === "string")).toBe(true);
      expect(name in ASK_REPORT_FACTS).toBe(true);
    }
  });
});

describe("أ3 — تقارير المال والحالة", () => {
  beforeAll(async () => {
    await withSql(async sql => {
      seed = await seedAskProject(sql);
      const b = await beginAskSeed(sql);
      bare = b.projectId;
      const n = await beginAskSeed(sql, { boxes: [{ kind: "cash", opening: { openingFils: 0 } }] });
      const expense = (c: typeof n) =>
        planExpense({
          projectId: c.projectId,
          createdByAccountId: c.owner,
          requestId: crypto.randomUUID(),
          today: ASK_TODAY,
          amountFils: 500,
          category: "other",
          payment: { type: "full" },
          source: "cash",
        });
      const applied = resultOf(await runPlan(sql, () => expense(n)), "applied");
      negative = { projectId: n.projectId, expenseId: String(applied.operationId) };
      const l = await beginAskSeed(sql, { boxes: [{ kind: "cash", opening: { openingFils: 5_000 } }] });
      await runPlan(sql, () => expense(l));
      losing = { projectId: l.projectId };
    });
  });

  it("remaining_after_payments: الرصيد − دفعات الشهر المفتوحة (ومنها المتأخرة)", async () => {
    await withSql(async sql => {
      /* كاش 107.500 + حساب 53.500 = 161.000 (كل حركات BOX في جدول البذر).
       * المفتوحة حتى 31/1: اشتراك 1.000 (10/1) + مخبز 2.500 (20/1) + رخصة
       * 15.000 (25/1) = 18.500. يبقى 161.000 − 18.500 = 142.500. */
      const [a] = await reports(sql, seed.projectId, [report("remaining_after_payments")]);
      expect(a.status).toBe("ok");
      expect(a.facts).toEqual({ balanceFils: 161_000, dueFils: 18_500, remainingFils: 142_500 });
      expect(amount(a)).toBe(142_500);
      expect(a.itemsCount).toBe(3);
      expect(a.period).toEqual(MONTH);
      expect(a.rows.map(r => r.on)).toEqual(["2027-01-10", "2027-01-20", "2027-01-25"]);
      expect(a.rows.map(r => r.value.amount)).toEqual([1_000, 2_500, 15_000]);
    });
  });

  it("remaining_after_payments وbig_purchase: افتتاح مجهول — «غير معروف» بلا رقم جزئي", async () => {
    await withSql(async sql => {
      const s = await seedAskProject(sql, {
        boxes: [
          { kind: "cash", opening: { unknown: true } },
          { kind: "account", opening: { unknown: true } },
        ],
      });
      const [a, b] = await reports(sql, s.projectId, [
        report("remaining_after_payments"),
        report("big_purchase", { params: { amountFils: 20_000 } }),
      ]);
      expect(a.status).toBe("unknown");
      expect(a.facts).toEqual({ balanceFils: null, dueFils: 18_500, remainingFils: null });
      expect(amount(a)).toBeNull();
      expect(a.gaps).toContainEqual({ kind: "opening_balance_unknown" });
      expect(b.status).toBe("unknown");
      expect(b.facts).toEqual({
        amountFils: 20_000,
        balanceFils: null,
        dueFils: 18_500,
        remainingFils: null,
      });
    });
  });

  it("big_purchase: الرصيد بعد الدفعات − المبلغ، وبدون مبلغ: طلب المدخل", async () => {
    await withSql(async sql => {
      /* 161.000 − 18.500 − 20.000 = 122.500. */
      const [a, b] = await reports(sql, seed.projectId, [
        report("big_purchase", { params: { amountFils: 20_000 } }),
        report("big_purchase"),
      ]);
      expect(a.facts).toEqual({
        amountFils: 20_000,
        balanceFils: 161_000,
        dueFils: 18_500,
        remainingFils: 122_500,
      });
      expect(amount(a)).toBe(122_500);
      expect(b.status).toBe("needs_input");
      expect(b.missing).toEqual(["amountFils"]);
      expect(amount(b)).toBeNull();
    });
  });

  it("profit_vs_balance (يناير): الربح + مجموع الأجزاء = تغيّر الرصيد بالفلس", async () => {
    await withSql(async sql => {
      /* الربح 9.800 (مبيعات 15.500 − مرتجعات 1.000 − مصاريف 4.700).
       * Δالمستحقات لك = +3.000 (س5) − 500 (شطب س3) − 1.000 (تحصيل س3) − 3.500
       *   (تحصيل س8) = −2.000 → الجزء +2.000.
       * Δما عليك = +700 (رواتب عامل) − 1.500 (سداد مخبز) + 1.500 (تغليف بكداش)
       *   + 500 (رد لزبون س9) = +1.200. Δالدفعات المقدمة = +1.000 (س7).
       * إيداع 3.000، سحب −2.000، فرق غير مفسَّر 0، افتتاح داخل الفترة 0.
       * Σالأجزاء = 2.000 + 1.200 + 1.000 + 3.000 − 2.000 = 5.200.
       * تغيّر الرصيد في يناير = +3.000 (إيداع) − 500 (رواتب نقداً) + 0 (تحويل)
       *   − 2.000 (كهرباء) − 1.500 (مخبز) − 2.000 (سحب) + 2.000 (س9) + 5.000 (س5)
       *   + 1.000 (مقدمة س7) + 1.000 (تحصيل س3) + 3.500 (تحصيل س8) + 3.000 (س4)
       *   + 2.500 (س6) = 15.000. 9.800 + 5.200 = 15.000 ✓
       * الرصيد قبل 1/1: كاش 100.000 (100.000 − 2.000 + 5.000 − 3.000) + حساب 46.000 = 146.000. */
      const [a] = await reports(sql, seed.projectId, [report("profit_vs_balance")]);
      expect(a.facts).toEqual({
        netProfitFils: 9_800,
        balanceChangeFils: 15_000,
        openingBalanceFils: 146_000,
      });
      expect(amount(a)).toBe(15_000);
      /* التي أنقصت الرصيد أولاً، الأكبر أولاً. */
      expect(a.rows.map(r => r.key)).toEqual([
        "personal_withdrawals",
        "owner_deposits",
        "receivables",
        "payables",
        "prepayments",
      ]);
      expect(a.rows.map(r => r.value.amount)).toEqual([-2_000, 3_000, 2_000, 1_200, 1_000]);
      for (const r of a.rows) expect(ASK_REPORT_ROW_KEYS.profit_vs_balance).toContain(r.key);
      const partsSum = a.rows.reduce((s, r) => s + r.value.amount, 0);
      expect(partsSum).toBe((a.facts.balanceChangeFils as number) - (a.facts.netProfitFils as number));
      expect(a.itemsCount).toBe(5);
      expect(a.period).toEqual(MONTH);
    });
  });

  it("profit_vs_balance (ديسمبر): دفع من المال الخاص وإلغاء — المعادلة بالفلس", async () => {
    await withSql(async sql => {
      /* الربح 11.200 = مبيعات 17.000 (5.000 + 3.500 + 6.000 + 2.500) − مصاريف
       *   5.800 (إيجار 2.000 + بنزين 3.000 + أدوات 800). الأدوات دُفعت من
       *   المال الخاص: مصروف في الربح وإيداع مالك في الأجزاء (Q8) بلا كاش.
       * Δالمستحقات لك = +3.500 (س8 بعد تصحيح السعر) + 2.500 (س3) = +6.000 → −6.000.
       * إلغاء بنزين 10.000: القيد ومعكوسه يتلاشيان. طلب س10 الملغى بلا قيود.
       * Σالأجزاء = −6.000 + 800 = −5.200. تغيّر الرصيد = −2.000 + 5.000 − 3.000
       *   + 6.000 = +6.000. 11.200 − 5.200 = 6.000 ✓
       * الرصيد قبل 1/12: 100.000 + 40.000 = 140.000. */
      const [a] = await reports(sql, seed.projectId, [report("profit_vs_balance", { period: DEC })]);
      expect(a.facts).toEqual({
        netProfitFils: 11_200,
        balanceChangeFils: 6_000,
        openingBalanceFils: 140_000,
      });
      expect(a.rows.map(r => [r.key, r.value.amount])).toEqual([
        ["receivables", -6_000],
        ["owner_deposits", 800],
      ]);
      const partsSum = a.rows.reduce((s, r) => s + r.value.amount, 0);
      expect(partsSum).toBe((a.facts.balanceChangeFils as number) - (a.facts.netProfitFils as number));
      expect(a.period).toEqual(DEC);
    });
  });

  it("profit_vs_balance: دين مشطوب ومرتجع (يناير) — الشطب والمرتجع في الربح وفي المستحقات/ما عليك معاً", async () => {
    await withSql(async sql => {
      /* في يناير شطب 500 من دين س3 (الربح −500 وΔالمستحقات −500) ومرتجع س9
       * 500 بردّ لاحق (الربح −500 وΔما عليك +500): كل واحد يدخل في الربح وفي
       * أحد الأجزاء معاً فلا يختلّ الفرق. الفحص من القاعدة مباشرة: Σ قيود AR
       * وAP في يناير (3.000 − 500 − 1.000 − 3.500 = −2.000؛ 700 − 1.500 +
       * 1.500 + 500 = 1.200) هما ما يُعرض في الجزأين. */
      const [a] = await reports(sql, seed.projectId, [report("profit_vs_balance")]);
      /* مجموع قيود يناير من القاعدة مباشرة (الفعالة غير المعكوسة). */
      const sums = await sql`
        SELECT p.account, SUM(p.delta_minor)::bigint AS t FROM ledger_posting p
        JOIN ledger_entry e ON e.id = p.entry_id AND e.project_id = p.project_id
        WHERE p.project_id = ${seed.projectId} AND p.account IN ('BOX', 'AR', 'AP')
          AND e.effective_on >= '2027-01-01' AND e.effective_on <= '2027-01-31'
          AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
        GROUP BY p.account`;
      const total = Object.fromEntries(sums.map(r => [r.account, Number(r.t)]));
      expect(total).toEqual({ AR: -2_000, AP: 1_200, BOX: 15_000 });
      expect(a.rows.find(r => r.key === "receivables")?.value.amount).toBe(-(total.AR ?? 0));
      expect(a.rows.find(r => r.key === "payables")?.value.amount).toBe(total.AP ?? 0);
    });
  });

  it("profit_vs_balance: رصيد افتتاحي أُضيف داخل الفترة يُعرض وحده", async () => {
    await withSql(async sql => {
      /* مشروع كاش 50.000 فقط، ثم صندوق حساب بافتتاح 40.000 اليوم: لا ربح،
       * تغيّر الرصيد +40.000، جزء واحد «opening_balance» = 40.000. */
      const c = await beginAskSeed(sql, { boxes: [{ kind: "cash", opening: { openingFils: 50_000 } }] });
      await runPlan(sql, () =>
        planAddBox({
          projectId: c.projectId,
          createdByAccountId: c.owner,
          requestId: crypto.randomUUID(),
          today: ASK_TODAY,
          kind: "account",
          opening: { openingFils: 40_000 },
        }),
      );
      const [a] = await reports(sql, c.projectId, [report("profit_vs_balance")]);
      expect(a.facts).toEqual({ netProfitFils: 0, balanceChangeFils: 40_000, openingBalanceFils: 50_000 });
      expect(a.rows.map(r => [r.key, r.value.amount])).toEqual([["opening_balance", 40_000]]);
      const partsSum = a.rows.reduce((s, r) => s + r.value.amount, 0);
      expect(partsSum).toBe((a.facts.balanceChangeFils as number) - (a.facts.netProfitFils as number));
    });
  });

  it("last_reconciliation: قبل أي مطابقة «لا بيانات» ومطابقة مستحقة؛ وبعدها فرق الصناديق", async () => {
    await withSql(async sql => {
      /* المشروع أُنشئ 2026-11-01: مضى ≥ 7 أيام وحركات مالية بعده → مستحقة.
       * (مشروع مستقل: المطابقة تغيّر رصيده فلا تدخل في بقية الاختبارات.) */
      const own = await seedAskProject(sql);
      const [before] = await reports(sql, own.projectId, [report("last_reconciliation")]);
      expect(before.status).toBe("no_data");
      expect(before.facts).toEqual({ reconciledOn: null, differenceFils: null });
      expect(before.gaps).toContainEqual({ kind: "reconciliation_due", lastOn: null });
      /* مطابقة اليوم: كاش المعدود 107.000 (المسجَّل 107.500) → فرق +500؛ حساب
       * 53.500 = 53.500 → 0. الفرق = Σ(المسجَّل − المعدود) = 500. */
      await runPlan(sql, () =>
        planReconcile({
          projectId: own.projectId,
          createdByAccountId: own.owner,
          requestId: crypto.randomUUID(),
          today: ASK_TODAY,
          context: "routine",
          boxes: [
            { box: "cash", countedFils: 107_000, recordedAtStartFils: 107_500 },
            { box: "account", countedFils: 53_500, recordedAtStartFils: 53_500 },
          ],
        }),
      );
      const [after] = await reports(sql, own.projectId, [report("last_reconciliation")]);
      expect(after.status).toBe("ok");
      expect(after.facts).toEqual({ reconciledOn: "2027-01-15", differenceFils: 500 });
      expect(amount(after)).toBe(500);
      expect(after.itemsCount).toBe(2);
      expect(after.rows.map(r => [r.key, r.box, r.value.amount])).toEqual([
        ["cash", "cash", 500],
        ["account", "account", 0],
      ]);
      expect(after.gaps).not.toContainEqual({ kind: "reconciliation_due", lastOn: null });
      expect(after.period).toBeNull();
    });
  });

  it("negative_balance_moves: لا حركة تحت الصفر في المشروع الثابت، ومصروف من صندوق صفر يُعلَّم", async () => {
    await withSql(async sql => {
      const [none] = await reports(sql, seed.projectId, [report("negative_balance_moves")]);
      expect(none.facts).toEqual({ movesCount: 0 });
      expect(amount(none)).toBe(0);
      expect(none.rows).toEqual([]);
      /* صندوق بافتتاح صفر معروف ثم 500 نقداً: العلامة على المصروف وحده. */
      const [one] = await reports(sql, negative.projectId, [report("negative_balance_moves")]);
      expect(one.facts).toEqual({ movesCount: 1 });
      expect(amount(one)).toBe(1);
      expect(one.rows.map(r => [r.key, r.on, r.value.amount])).toEqual([
        [negative.expenseId, ASK_TODAY, 500],
      ]);
    });
  });

  it("profit_reason: هذا الشهر والسابق وتغيّرهما؛ وقبل أول بيانات «لا بيانات»", async () => {
    await withSql(async sql => {
      /* الشهر لم ينتهِ: يُقارن بالأيام نفسها من ديسمبر (1–15). يناير حتى
       * اليوم: 15.500 − 1.000 − 4.700 = 9.800؛ 1–15/12: مبيعات 5.000 (س1) +
       * 3.500 (س8) = 8.500، مصاريف 2.000 (إيجار) + 3.000 (بنزين) = 5.000 →
       * 3.500. التغيّر = 9.800 − 3.500 = 6.300. */
      const [month] = await reports(sql, seed.projectId, [report("profit_reason")]);
      expect(month.facts).toEqual({ currentFils: 9_800, previousFils: 3_500, changeFils: 6_300 });
      expect(amount(month)).toBe(6_300);
      expect(month.status).toBe("ok");
      expect(month.period).toEqual(MONTH);
      /* فترة منتهية كاملة (ديسمبر) تُقارن بشهر كامل (نوفمبر: لا قيود → 0): +11.200. */
      const [dec] = await reports(sql, seed.projectId, [report("profit_reason", { period: DEC })]);
      expect(dec.facts).toEqual({ currentFils: 11_200, previousFils: 0, changeFils: 11_200 });
      /* سبتمبر كله قبل أول قيد (2026-10-20): لا بيانات. */
      const [none] = await reports(sql, seed.projectId, [
        report("profit_reason", { period: { kind: "range", from: "2026-09-01", to: "2026-09-30" } }),
      ]);
      expect(none.status).toBe("no_data");
      expect(amount(none)).toBeNull();
      expect(none.facts).toEqual({ currentFils: null, previousFils: null, changeFils: null });
      expect(none.gaps).toContainEqual({ kind: "no_data_in_period", firstOn: "2026-10-20" });
    });
  });

  it("kept_of_ten: من كل 10 دنانير مبيعات صافية — الأعشار × 100 فلس؛ الشهر الخاسر بلا رقم", async () => {
    await withSql(async sql => {
      /* من كل 10 دنانير مبيعات صافية يبقى: يناير 9.800 ÷ 14.500 × 10 = 6.7586
       * دينار → بتقريب رقم عشري واحد 6.8 (68 عُشراً) → 6.800 فلس.
       * ديسمبر: 11.200 ÷ 17.000 × 10 = 6.588 → 6.6 → 6.600. */
      const [jan, dec] = await reports(sql, seed.projectId, [
        report("kept_of_ten"),
        report("kept_of_ten", { period: DEC }),
      ]);
      expect(jan.facts).toEqual({ keptFils: 6_800 });
      expect(amount(jan)).toBe(6_800);
      expect(dec.facts).toEqual({ keptFils: 6_600 });
      /* مصروف 500 بلا مبيعات: الشهر خاسر → لا نسبة. */
      const [loss] = await reports(sql, losing.projectId, [report("kept_of_ten")]);
      expect(loss.status).toBe("no_data");
      expect(loss.facts).toEqual({ keptFils: null });
      expect(amount(loss)).toBeNull();
    });
  });

  it("large_purchases: مواد وتغليف وعدّات الفترة وأكبرها؛ وديسمبر بلا شراء كبير", async () => {
    await withSql(async sql => {
      /* يناير: تغليف بكداش 1.500 (14/1)، عدّات 0؛ صافي المبيعات 14.500. */
      const [jan] = await reports(sql, seed.projectId, [report("large_purchases")]);
      expect(jan.facts).toEqual({ materialsFils: 1_500, equipmentFils: 0, netSalesFils: 14_500 });
      expect(amount(jan)).toBe(1_500);
      expect(jan.rows.map(r => [r.on, r.value.amount])).toEqual([["2027-01-14", 1_500]]);
      /* ديسمبر: أدوات 800 من نوع tools لا من النوعين → صفر. */
      const [dec] = await reports(sql, seed.projectId, [report("large_purchases", { period: DEC })]);
      expect(dec.facts).toEqual({ materialsFils: 0, equipmentFils: 0, netSalesFils: 17_000 });
      expect(dec.itemsCount).toBe(0);
    });
  });

  it("recurring_cost: أقل من 3 أشهر كاملة «غير معروف»؛ ومعها متوسط الربح − المبلغ", async () => {
    await withSql(async sql => {
      /* أول قيد 2026-10-20 وأول الأشهر الثلاثة الكاملة (أكتوبر) = 2026-10-01 → لا يغطيه. */
      const [short] = await reports(sql, seed.projectId, [
        report("recurring_cost", { params: { amountFils: 1_000 } }),
      ]);
      expect(short.status).toBe("unknown");
      expect(short.facts).toEqual({ amountFils: 1_000, averageProfitFils: null, remainingFils: null });
      expect(short.gaps).toContainEqual({ kind: "no_data_in_period", firstOn: "2026-10-20" });
      /* مشروع يبدأ 2026-09-01: أكتوبر 0 + نوفمبر 0 + ديسمبر 11.200 = 11.200 ÷ 3
       * = 3.733.33 → 3.733؛ 3.733 − 1.000 = 2.733. */
      const early = await seedAskProject(sql, { startOn: "2026-09-01" });
      const [ok, missing] = await reports(sql, early.projectId, [
        report("recurring_cost", { params: { amountFils: 1_000 } }),
        report("recurring_cost"),
      ]);
      expect(ok.facts).toEqual({ amountFils: 1_000, averageProfitFils: 3_733, remainingFils: 2_733 });
      expect(amount(ok)).toBe(2_733);
      expect(ok.itemsCount).toBe(3);
      expect(missing.status).toBe("needs_input");
      expect(missing.missing).toEqual(["amountFils"]);
    });
  });

  it("withdrawals_vs_profit وperiod_summary: أرقام يناير", async () => {
    await withSql(async sql => {
      /* سحب 2.000، ربح 9.800 → 7.800. المسلَّم في يناير: س4، س9، س5، س6 = 4. */
      const [w, p] = await reports(sql, seed.projectId, [
        report("withdrawals_vs_profit"),
        report("period_summary"),
      ]);
      expect(w.facts).toEqual({ withdrawalsFils: 2_000, netProfitFils: 9_800, differenceFils: 7_800 });
      expect(amount(w)).toBe(7_800);
      expect(p.facts).toEqual({
        netSalesFils: 14_500,
        expensesFils: 4_700,
        netProfitFils: 9_800,
        deliveredCount: 4,
        balanceFils: 161_000,
      });
      expect(amount(p)).toBe(9_800);
      expect(p.itemsCount).toBe(4);
    });
  });

  it("last_operation: آخر عملية بتسجيلها — آخر ما سُجَّل في البذر تحصيل س8 3.500", async () => {
    await withSql(async sql => {
      /* آخر ما سُجَّل في البذر: تحصيل س8 (13/1) 3.500 إلى الحساب. */
      const [a] = await reports(sql, seed.projectId, [report("last_operation")]);
      expect(a.facts).toMatchObject({ effectiveOn: "2027-01-13", amountFils: 3_500 });
      expect(typeof a.facts.recordedAt).toBe("string");
      expect(amount(a)).toBe(3_500);
      expect(a.rows[0]?.on).toBe("2027-01-13");
      expect(a.period).toBeNull();
      /* مشروع جديد بلا حركات: آخر عمليةه إعداد المشروع (1/11) بلا مبلغ. */
      const [b] = await reports(sql, bare, [report("last_operation")]);
      expect(b.status).toBe("ok");
      expect(b.facts).toMatchObject({ effectiveOn: "2026-11-01" });
      expect(typeof b.facts.recordedAt).toBe("string");
      expect(Object.keys(b.facts).sort()).toEqual(["amountFils", "effectiveOn", "recordedAt"]);
    });
  });

  it("next_month_recorded: طلبات ودفعات الشهر القادم", async () => {
    await withSql(async sql => {
      /* فبراير: لا طلبات موعده فيه (س7 موعده 20/1)؛ اشتراك إنترنت 10/2 = 1.000. */
      const [a] = await reports(sql, seed.projectId, [report("next_month_recorded")]);
      expect(a.facts).toEqual({ ordersFils: 0, paymentsFils: 1_000 });
      expect(amount(a)).toBe(1_000);
      expect(a.itemsCount).toBe(2);
      expect(a.period).toEqual({ kind: "range", from: "2027-02-01", to: "2027-02-28" });
      /* فترة معلنة تُحترم: يناير → طلب س7 4.000، ودفعاته 1.000 + 2.500 + 15.000. */
      const [b] = await reports(sql, seed.projectId, [
        report("next_month_recorded", { period: { kind: "range", from: "2027-01-01", to: "2027-01-31" } }),
      ]);
      expect(b.facts).toEqual({ ordersFils: 4_000, paymentsFils: 18_500 });
    });
  });
});
