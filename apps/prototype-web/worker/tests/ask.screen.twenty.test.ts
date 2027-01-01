/**
 * ح2 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): القبول «20 سؤالاً من
 * أقسام مختلفة على مشروع اختبار، ورقم كل جواب يساوي شاشته في مايكرو بالفلس».
 *
 * طريق الشاشة نفسه: السؤال كما يكتبه صاحب المشروع يُفهم على الهاتف
 * (`understandMessage`) ويُخطط (`planQuestion`)، ثم يُرسل إلى POST /api/ask/figures.
 * والمرجع واحد من اثنين: شاشة مايكرو نفسها كما يعيدها الخادم للهاتف
 * (`GET /api/manage-v2/figures?period=…` — المالية/قائمة الدخل/الوضع)، أو رقم
 * محسوب يدوياً من جدول البذر (رأس `ask.figures.seed.ts`، «اليوم» 2027-01-15)
 * وحسابه مكتوب بجانبه.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import { seedAskProject } from "./ask.figures.seed.js";
import { ASK_TODAY } from "./ask.figures.seedContext.ts";
import {
  planQuestion,
  understandMessage,
  type AskFigureAnswer,
  type AskNamesResponse,
  type AskQuestionGroup,
} from "../../../../src/domain/ask/index.js";

let worker: WorkerInstance;
let dbUrl = "";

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

/** حقول شاشة المالية التي تُقارن بها الأجوبة، كما يعيدها الخادم للهاتف. */
interface Figure {
  fils: number;
}
interface Screen {
  netProfit: Figure;
  expenses: Figure;
  sales: Figure;
  totalBalance: Figure;
  receivables: Figure;
  payables: Figure;
  netWorth: Figure;
  personalWithdrawals: Figure;
  ownerDeposits: Figure;
  dailyFigures: { orderAverage: { averageFils: number } };
  orderRatios: { collection: { numeratorFils: number }; payment: { numeratorFils: number } };
  boxes: Array<{ kind: string; balanceFils: number | null }>;
}

interface Case {
  id: number;
  group: AskQuestionGroup;
  text: string;
  pick: (answer: AskFigureAnswer) => number | null | undefined;
  oracle:
    | { screen: (month: Screen, week: Screen, all: Screen) => number | null | undefined }
    | { manual: number | null };
  calc: string;
}

/* جدول بذر يناير حتى 15/1 (لكل سطر قيده): س4 3.000 كاش (03-01)؛ س9 2.000 كاش
 * ثم مرتجع 500 (06/07-01)؛ س5 8.000 دفع 5.000 (08-01)؛ س6 2.500 كاش (15-01)؛
 * رواتب 1.200؛ كهرباء 2.000؛ سداد 1.500؛ تحصيل 1.000 و3.500؛ شطب 500؛ تغليف 1.500؛
 * سحب 2.000؛ إيداع 3.000؛ دفعة مقدمة 1.000؛ تحويل 4.000. */
const CASES: readonly Case[] = [
  {
    id: 11,
    group: "profit",
    text: "كم صافي الربح هذا الشهر؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.netProfit.fils },
    calc: "شاشة المالية: صافي الربح لهذا الشهر",
  },
  {
    id: 17,
    group: "profit",
    text: "كم صافي الربح منذ البداية؟",
    pick: a => a.value?.amount,
    oracle: { screen: (_m, _w, all) => all.netProfit.fils },
    calc: "شاشة المالية بفترة «منذ البداية»",
  },
  {
    id: 29,
    group: "expenses",
    text: "كم مصاريف هذا الشهر؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.expenses.fils },
    calc: "شاشة المالية: المصاريف لهذا الشهر",
  },
  {
    id: 85,
    group: "sales",
    text: "كم مبيعات هذا الشهر؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.sales.fils },
    calc: "شاشة المالية: المبيعات لهذا الشهر",
  },
  {
    id: 22,
    group: "sales",
    text: "كم مبيعات هذا الأسبوع؟",
    pick: a => a.value?.amount,
    oracle: { screen: (_m, w) => w.sales.fils },
    calc: "شاشة المالية بفترة الأسبوع",
  },
  {
    id: 21,
    group: "sales",
    text: "كم مبيعات اليوم مقارنة بأمس؟",
    pick: a => a.value?.amount,
    oracle: { manual: 2_500 },
    calc: "اليوم 15/1: س6 2.500 وحدها",
  },
  {
    id: 25,
    group: "sales",
    text: "كم متوسط قيمة الطلب؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.dailyFigures.orderAverage.averageFils },
    calc: "قائمة الدخل: متوسط الطلب",
  },
  {
    id: 26,
    group: "sales",
    text: "كم طلب سلمت هذا الشهر؟",
    pick: a => a.value?.amount,
    oracle: { manual: 4 },
    calc: "س4 وس9 وس5 وس6 = 4 مبيعات مسلّمة في يناير",
  },
  {
    id: 1,
    group: "balance",
    text: "كم الرصيد المتوفر الآن؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.totalBalance.fils },
    calc: "شاشة المالية: الرصيد الإجمالي",
  },
  /* ملاحظة (خارج الأمر): عنوان السؤال 2 نفسه يجعل الفهم يصفّي بالحساب وحده، فالجواب
   * رصيد الحساب لا الصندوقين؛ قُورن برصيد الحساب في الشاشة (مبلغاه 53.500). */
  {
    id: 2,
    group: "balance",
    text: "كم الرصيد في الكاش وفي الحساب؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.boxes.reduce((sum, box) => sum + (box.balanceFils ?? 0), 0) },
    calc: "شاشة المالية: رصيد الكاش والحساب معاً",
  },
  {
    id: 3,
    group: "balance",
    text: "كم يتبقى بعد دفعات هذا الشهر؟",
    pick: a => a.facts.balanceFils as number | null,
    oracle: { screen: m => m.totalBalance.fils },
    calc: "الرصيد قبل دفعات الشهر = الرصيد الحالي",
  },
  {
    id: 38,
    group: "receivables",
    text: "كم إجمالي المستحقات لي؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.receivables.fils },
    calc: "شاشة المالية: المستحقات لك",
  },
  {
    id: 43,
    group: "receivables",
    text: "كم المبالغ المحصَّلة هذا الشهر؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.orderRatios.collection.numeratorFils },
    calc: "قائمة الدخل: المحصَّل (التحصيل يشمل ما قُبض عند التسليم)",
  },
  {
    id: 45,
    group: "payables",
    text: "كم المستحق علي؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.payables.fils },
    calc: "شاشة المالية: المستحق عليك",
  },
  {
    id: 50,
    group: "payables",
    text: "كم المبالغ المسددة هذا الشهر؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.orderRatios.payment.numeratorFils },
    calc: "قائمة الدخل: المسدَّد",
  },
  {
    id: 4,
    group: "balance",
    text: "كم المقبوض والمدفوع هذا الشهر؟",
    pick: a => a.value?.amount,
    oracle: { manual: 21_000 },
    calc: "المقبوض في يناير: 3.000 + 2.000 + 5.000 + 2.500 (مبيعات كاش) + إيداع 3.000 + دفعة مقدمة 1.000 + تحصيل 1.000 + 3.500 = 21.000",
  },
  {
    id: 61,
    group: "products",
    text: "ما المنتجات الأكثر مبيعاً؟",
    pick: a => a.rows[0]?.value.amount,
    oracle: { manual: 5_000 },
    calc: "الأكثر مبيعاً بالكمية: كيك فانيليا 1 (س9) + 4 (س5) = 5 وحدات = 5.000 بالألف",
  },
  {
    id: 75,
    group: "owner",
    text: "كم السحوبات الشخصية هذا الشهر؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.personalWithdrawals.fils },
    calc: "شاشة المالية: السحب الشخصي = 2.000 (09-01)",
  },
  {
    id: 77,
    group: "owner",
    text: "كم أودعت في المشروع من مالي الخاص؟",
    pick: a => a.value?.amount,
    oracle: { screen: (_m, _w, all) => all.ownerDeposits.fils },
    calc: "شاشة المالية بفترة «منذ البداية»: الإيداع 3.800 (3.000 + أدوات 800 من المال الخاص)",
  },
  {
    id: 78,
    group: "owner",
    text: "كم صافي قيمة المشروع؟",
    pick: a => a.value?.amount,
    oracle: { screen: m => m.netWorth.fils },
    calc: "شاشة المالية: صافي القيمة",
  },
];

describe("ح2 — 20 سؤالاً من أقسام مختلفة: رقم كل جواب يساوي شاشته في مايكرو بالفلس", () => {
  let cookie = "";

  beforeAll(async () => {
    const sub = `ask-screen-20-${Date.now()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.test` });
    cookie = session.cookieHeader;
    await withSql(async sql => {
      const identity = await sql`SELECT id::text AS id FROM network_identity WHERE google_sub = ${sub}`;
      await seedAskProject(sql, { owner: String(identity[0]!.id) });
    });
  });

  it("كل جواب بحالة ok ورقمه بالفلس يساوي شاشته", async () => {
    const names = (await (await apiGet(worker, cookie, "/api/ask/names")).json()) as AskNamesResponse;
    const screen = async (period: string) =>
      (await (await apiGet(worker, cookie, `/api/manage-v2/figures?period=${period}`)).json()) as Screen;
    const [month, week, all] = await Promise.all([screen("month"), screen("week"), screen("since_start")]);

    expect(new Set(CASES.map(c => c.id)).size).toBe(20);
    expect(new Set(CASES.map(c => c.group)).size).toBeGreaterThanOrEqual(8);

    /* كما في الشاشة: نداء لكل رسالة (حتى 6 طلبات في النداء)، والأجوبة بترتيب الطلبات. */
    for (const c of CASES) {
      const understood = understandMessage({
        text: c.text,
        today: ASK_TODAY,
        names,
        openDraft: null,
        lastAnswer: null,
      });
      const plan = planQuestion(understood, ASK_TODAY);
      /* الشاشة لا ترسل طلباً ناقصاً: كل سؤال من العشرين واثق وكامل الطلبات. */
      expect(understood.confident, `س${c.id} واثق`).toBe(true);
      expect(understood.questionIds, `س${c.id} فُهم`).toContain(c.id);
      expect(plan.missing, `س${c.id} بلا نقص`).toEqual([]);
      expect(plan.unsupported, `س${c.id} مدعوم`).toBe(false);
      expect(plan.requests.length, `س${c.id} له طلبات`).toBeGreaterThan(0);
      const response = await apiPost(worker, cookie, "/api/ask/figures", { requests: plan.requests });
      expect(response.status, `س${c.id}`).toBe(200);
      const { answers } = (await response.json()) as { answers: AskFigureAnswer[] };
      expect(answers, `س${c.id}`).toHaveLength(plan.requests.length);
      const answer = answers[0]!;
      expect(answer.status, `س${c.id}`).toBe("ok");
      const got = c.pick(answer);
      expect(got, `س${c.id} له رقم`).not.toBeNull();
      const expected = "manual" in c.oracle ? c.oracle.manual : c.oracle.screen(month, week, all);
      expect(got, `س${c.id} — ${c.calc}`).toBe(expected);
    }
  });
});
