/**
 * أ5 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): الأسئلة الـ92 على 4 مشاريع
 * (رابح، خاسر، ناقص البيانات، فارغ). كل سؤال يُحوَّل إلى طلبات أرقام: الفترة
 * الافتراضية تصير فترتين بتاريخيهما (بتوقيت عمّان، من نواة التاريخ نفسها)،
 * و`needs` تُملأ من المشروع. القبول: 92 × 4 بلا استثناء (لا 500 ولا
 * bad_request)، وكل جواب حالة من العقد؛ وفي المشروع الرابح كل سؤال «ok» إلا
 * ما ذُكر سببه هنا. وقياس زمن 6 طلبات على مشروع 5,000 عملية يُطبع للقراءة.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AskDefaultPeriod,
  AskFigureAnswer,
  AskFigureRequest,
  AskPeriod,
  AskQuestion,
} from "../../../../src/domain/ask/index.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { localDatePlusDays } from "../../../../src/domain/shared/index.js";
import { ASK_QUESTIONS } from "../../../../src/domain/ask/index.js";
import { periodRangeOf, rangeOf } from "../../../../src/domain/manage/figures/index.js";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient } from "./manage.v2.helpers.ts";
import { answerAskRequests } from "../application/ask/figures/askFigures.js";
import {
  beginAskSeed,
  deliverAskSale,
  type AskApplied,
  type AskSeedContext,
} from "./ask.figures.seedContext.ts";
import { ASK_TODAY, seedAskProject, type AskSeed } from "./ask.figures.seed.js";

let worker: WorkerInstance;
let dbUrl = "";
const STATUS = new Set(["ok", "no_data", "unknown", "needs_input", "not_found"]);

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
const appliedOf =
  (sql: postgres.Sql) =>
  async (make: () => unknown): Promise<AskApplied> =>
    resultOf(await runPlan(sql, () => make() as never), "applied");

/** الفترة الافتراضية بتاريخين (اليوم 2027-01-15) — من نواة التاريخ نفسها. */
function periodOf(kind: AskDefaultPeriod): AskPeriod {
  const dates = (r: { from: string; to: string }) => ({ kind: "range" as const, from: r.from, to: r.to });
  switch (kind) {
    case "today":
      return { kind: "day", from: ASK_TODAY, to: ASK_TODAY };
    case "this_week":
      return dates(periodRangeOf("week", ASK_TODAY));
    case "this_month":
      return dates(periodRangeOf("month", ASK_TODAY));
    case "rest_of_month":
      return dates({ from: ASK_TODAY, to: periodRangeOf("month", ASK_TODAY).to });
    case "next_month":
      return dates(periodRangeOf("month", "2027-02-01"));
    case "last_30_days":
      return dates(rangeOf("2026-12-17", ASK_TODAY)!);
    case "last_90_days":
      return dates(rangeOf("2026-10-18", ASK_TODAY)!);
    case "last_12_months":
      return dates(rangeOf("2026-02-01", ASK_TODAY)!);
    case "since_start":
      return { kind: "since_start", from: null, to: ASK_TODAY };
  }
}

interface Fill {
  /** شخص معروف في المشروع (null: لا أحد). */
  person: string | null;
  chocolate: string;
}

/** سؤال ← طلبات أرقام كاملة: الفترة بتاريخين، و`needs` من المشروع. */
function requestsOf(q: AskQuestion, fill: Fill): AskFigureRequest[] {
  const needs = q.needs ?? [];
  const params = {
    ...(needs.includes("personOrOrder") ? { personName: fill.person ?? "لا أحد" } : {}),
    ...(needs.includes("productId") ? { productId: fill.chocolate } : {}),
    ...(needs.includes("componentName") ? { componentName: "سكر" } : {}),
    ...(needs.includes("newPriceFils") ? { newPriceFils: 250 } : {}),
    ...(needs.includes("markupCenti") ? { markupCenti: 3_000 } : {}),
  };
  return q.requests.map((r): AskFigureRequest => {
    if (r.type === "report") {
      const { period, ...rest } = r;
      return {
        ...rest,
        ...(needs.length > 0 ? { params } : {}),
        ...(period ? { period: periodOf(period) } : {}),
      };
    }
    const { period, filter, ...rest } = r;
    const filled = {
      ...(needs.includes("category") ? { category: "rent" } : {}),
      ...(needs.includes("personName") ? { personName: fill.person ?? "لا أحد" } : {}),
      ...(needs.includes("productId") ? { productId: fill.chocolate } : {}),
    };
    return { ...rest, filter: { ...filled, ...filter }, ...(period ? { period: periodOf(period) } : {}) };
  });
}

/** كل أسئلة العقد على مشروع: لا استثناء، وكل جواب حالة معروفة. */
async function askAll(sql: postgres.Sql, projectId: string, fill: Fill): Promise<Map<number, string[]>> {
  const summary = new Map<number, string[]>();
  for (const q of ASK_QUESTIONS) {
    const requests = requestsOf(q, fill);
    const answers: AskFigureAnswer[] = [];
    for (let i = 0; i < requests.length; i += 6) {
      try {
        answers.push(...(await answerAskRequests(sql, projectId, ASK_TODAY, requests.slice(i, i + 6))));
      } catch (error) {
        /* الاستثناء يُسمّي السؤال وطلبه — لا يمرّ صامتاً. */
        throw new Error(
          `س${q.id} ${JSON.stringify(requests.slice(i, i + 6))}: ${String((error as { details?: unknown }).details ?? error)}`,
          { cause: error },
        );
      }
    }
    expect(answers).toHaveLength(requests.length);
    for (const a of answers) {
      if (!STATUS.has(a.status)) throw new Error(`س${q.id}: حالة مجهولة ${String(a.status)}`);
    }
    summary.set(
      q.id,
      answers.map(a => a.status),
    );
  }
  return summary;
}

describe("أ5 — الأسئلة الـ92 على أربعة مشاريع", () => {
  let profitable: AskSeed;
  let losing: { projectId: string; chocolate: string };
  let incomplete: { projectId: string; chocolate: string };
  let empty: { projectId: string; chocolate: string };

  beforeAll(async () => {
    await withSql(async sql => {
      profitable = await seedAskProject(sql);
      const applied = appliedOf(sql);
      /* خاسر: صندوق 5.000 ومصاريف 5.000 بلا مبيعات. */
      const l = await beginAskSeed(sql, { boxes: [{ kind: "cash", opening: { openingFils: 5_000 } }] });
      for (const [category, amountFils] of [
        ["rent", 3_000],
        ["gas", 2_000],
      ] as const) {
        await applied(() =>
          planExpense({
            projectId: l.projectId,
            createdByAccountId: l.owner,
            requestId: crypto.randomUUID(),
            today: ASK_TODAY,
            amountFils,
            category,
            payment: { type: "full" },
            source: "cash",
          }),
        );
      }
      losing = { projectId: l.projectId, chocolate: l.P.chocolate };
      /* ناقص البيانات: افتتاح مجهول، وبيع بمنتج بلا تكلفة. */
      const m = await beginAskSeed(sql, {
        boxes: [
          { kind: "cash", opening: { unknown: true } },
          { kind: "account", opening: { unknown: true } },
        ],
      });
      const mc: AskSeedContext = { ...m, applied, rid: () => crypto.randomUUID() };
      await deliverAskSale(mc, {
        day: "2027-01-10",
        customer: "ليان",
        product: m.P.nocost,
        quantity: 2,
        price: 1_500,
      });
      incomplete = { projectId: m.projectId, chocolate: m.P.chocolate };
      /* فارغ: مشروع بمنتجاته بلا أي عملية بعدها. */
      const e = await beginAskSeed(sql);
      empty = { projectId: e.projectId, chocolate: e.P.chocolate };
    });
  });

  it("92 سؤالاً × 4 مشاريع: بلا استثناء وكل جواب حالة من العقد", async () => {
    expect(ASK_QUESTIONS).toHaveLength(92);
    expect(new Set(ASK_QUESTIONS.map(q => q.id)).size).toBe(92);
    await withSql(async sql => {
      await askAll(sql, losing.projectId, { person: null, chocolate: losing.chocolate });
      await askAll(sql, incomplete.projectId, { person: "ليان", chocolate: incomplete.chocolate });
      await askAll(sql, empty.projectId, { person: null, chocolate: empty.chocolate });
    });
  });

  it("المشروع الرابح: كل سؤال ok إلا ما لا بيانات له بسببه (آخر مطابقة لم تكن)", async () => {
    await withSql(async sql => {
      const summary = await askAll(sql, profitable.projectId, {
        person: "رنا",
        chocolate: profitable.products.chocolate,
      });
      const notOk = [...summary].filter(([, statuses]) => statuses.some(s => s !== "ok"));
      /* 8 و9 «آخر مطابقة»: لم تُطابق بعد → no_data مع reconciliation_due. */
      expect(notOk.map(([id]) => id)).toEqual([8, 9]);
      for (const [id, statuses] of notOk)
        expect(
          statuses.every(s => s === "no_data"),
          `س${id}`,
        ).toBe(true);
    });
  });

  it("زمن 6 طلبات على مشروع 5,000 عملية — يُقاس ويُطبع للقراءة في التقرير", async () => {
    await withSql(async sql => {
      const applied = appliedOf(sql);
      const c = await beginAskSeed(sql);
      /* 1.000 بيع مسلَّم (إنشاء + تسليم = 2.000 عملية) + 3.000 مصروف = 5.000
       * عملية، موزَّعة على 90 يوماً قبل اليوم. */
      for (let i = 0; i < 1_000; i += 1) {
        const day = localDatePlusDays("2026-10-18", Math.floor(i / 12)) ?? "2026-10-18";
        await deliverAskSale(
          { ...c, applied },
          { day, customer: `عميل ${i % 40}`, product: c.P.vanilla, quantity: 1, price: 2_000 },
        );
      }
      for (let i = 0; i < 3_000; i += 1) {
        const day = localDatePlusDays("2026-10-18", Math.floor(i / 34)) ?? "2026-10-18";
        await applied(() =>
          planExpense({
            projectId: c.projectId,
            createdByAccountId: c.owner,
            requestId: crypto.randomUUID(),
            today: ASK_TODAY,
            effectiveOn: day,
            amountFils: 50 + (i % 7) * 10,
            category: "other",
            payment: { type: "full" },
            source: "cash",
          }),
        );
      }
      const count = await sql`SELECT COUNT(*)::int AS n FROM operation WHERE project_id = ${c.projectId}`;
      expect(Number((count[0] as { n: number }).n)).toBeGreaterThanOrEqual(5_000);
      const requests: AskFigureRequest[] = [
        { type: "measure", measure: "sales", period: periodOf("this_month"), compare: "previous" },
        { type: "measure", measure: "expenses", period: periodOf("this_month"), groupBy: "category" },
        {
          type: "measure",
          measure: "net_profit",
          period: periodOf("last_90_days"),
          groupBy: "day",
          limit: 50,
        },
        { type: "measure", measure: "receivables", groupBy: "person" },
        { type: "report", report: "profit_vs_balance", period: periodOf("this_month") },
        { type: "report", report: "situation", period: periodOf("this_month") },
      ];
      /* إحماء مرة (قياس بعد أول قراءة لا يشمل تهيئة العميل). */
      await answerAskRequests(sql, c.projectId, ASK_TODAY, requests);
      const started = Date.now();
      const answers = await answerAskRequests(sql, c.projectId, ASK_TODAY, requests);
      const ms = Date.now() - started;
      for (const a of answers) expect(a.status).toBe("ok");
      process.stdout.write(`\n[أ5] 6 طلبات على ${(count[0] as { n: number }).n} عملية: ${ms} ms\n`);
    });
  });
});
