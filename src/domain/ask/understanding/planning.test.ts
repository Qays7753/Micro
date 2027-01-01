/**
 * اختبار ف5: من الفهم إلى طلب الأرقام.
 * فترة المستخدم تحل محل الافتراضية، والأجزاء تملأ التصفية والمدخلات، والناقص يسأل
 * ولا يُرسل طلب ناقص، وفترة مع سؤال وضع اليوم لا جواب لها بعد.
 */
import sentencesJson from "../../../../docs/ask/spec-2026-12-31/ask-test-sentences.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import {
  ASK_MONEY_MEASURES,
  ASK_ORDER_MEASURES,
  ASK_POSITION_MEASURES,
  ASK_PRODUCT_MEASURES,
  ASK_REPORT_FACTS,
  ASK_SCHEDULE_MEASURES,
  type AskFilter,
  type AskPeriod,
  type AskReportParams,
} from "../contract.js";
import type { AskOperationDraft, AskTopic, AskUnderstanding } from "../conversation.js";
import { ASK_QUESTIONS, type AskDefaultPeriod, type AskQuestionNeed } from "../questions.js";
import { parseExpect } from "./expectations.fixture.js";
import { planQuestion, planRequests } from "./planning.js";
import { NAMES, TODAY } from "./sentences.fixture.js";
import { understandMessage } from "./understand.js";

const BY_ID = new Map<number, (typeof ASK_QUESTIONS)[number]>(ASK_QUESTIONS.map(q => [q.id, q]));

/** فهم سؤال جاهز بلا كلام: رقم السؤال وما يملأه من أجزاء. */
function understandingOf(
  ids: number[],
  parts: { period?: AskPeriod; filter?: AskFilter; params?: AskReportParams } = {},
): AskUnderstanding {
  return {
    kind: "question",
    source: "micro",
    confident: true,
    questionIds: ids,
    period: parts.period ?? null,
    compare: null,
    filter: parts.filter ?? {},
    params: parts.params ?? {},
    operations: [] as AskOperationDraft[],
    topic: null as AskTopic | null,
    choice: null,
    unread: [],
  };
}

function planned(text: string) {
  return planQuestion(
    understandMessage({ text, today: TODAY, names: NAMES, openDraft: null, lastAnswer: null }),
    TODAY,
  );
}

/** قيمة حقيقية لكل ما يحتاجه السؤال. */
const NEED_VALUE: Record<AskQuestionNeed, [AskFilter, AskReportParams]> = {
  category: [{ category: "utilities" }, {}],
  personName: [{}, { personName: "رنا" }],
  personOrOrder: [{}, { orderNumber: 7 }],
  productId: [{}, { productId: "p-cake" }],
  componentName: [{}, { componentName: "الطحين" }],
  newPriceFils: [{}, { newPriceFils: 150_000 }],
  markupCenti: [{}, { markupCenti: 3000 }],
};

function allNeeds(question: (typeof ASK_QUESTIONS)[number]): { filter: AskFilter; params: AskReportParams } {
  return (question.needs ?? []).reduce(
    (filled, need) => {
      const [filter, params] = NEED_VALUE[need];
      return { filter: { ...filled.filter, ...filter }, params: { ...filled.params, ...params } };
    },
    { filter: {}, params: {} },
  );
}

// كل اختبار مستقل: «الفترة» و«الأجزاء» و«الناقص» و«كل الأسئلة».
it("الفترة الافتراضية تُحسب بتاريخين من اليوم", () => {
  const expected: Record<AskDefaultPeriod, AskPeriod> = {
    today: { kind: "day", from: "2027-01-15", to: "2027-01-15" },
    this_week: { kind: "week", from: "2027-01-10", to: "2027-01-16" },
    this_month: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
    rest_of_month: { kind: "range", from: "2027-01-15", to: "2027-01-31" },
    next_month: { kind: "month", from: "2027-02-01", to: "2027-02-28" },
    last_30_days: { kind: "last_days", from: "2026-12-17", to: "2027-01-15" },
    last_90_days: { kind: "last_days", from: "2026-10-18", to: "2027-01-15" },
    last_12_months: { kind: "range", from: "2026-02-01", to: "2027-01-15" },
    since_start: { kind: "since_start", from: null, to: "2027-01-15" },
  };
  for (const [kind, period] of Object.entries(expected) as [AskDefaultPeriod, AskPeriod][]) {
    const question = ASK_QUESTIONS.find(candidate =>
      candidate.requests.some(request => request.period === kind),
    );
    expect(question, kind).toBeDefined();
    if (!question) continue;
    const requests = planRequests(understandingOf([question.id], allNeeds(question)), TODAY);
    const withKind = requests.filter(request => request.period?.kind === period.kind);
    expect(withKind.length, kind).toBeGreaterThan(0);
    expect(
      withKind.every(request => JSON.stringify(request.period) === JSON.stringify(period)),
      kind,
    ).toBe(true);
  }
});

it("فترة المستخدم تحل محل الفترة الافتراضية", () => {
  const profit = planned("كم ربحت الشهر الماضي").requests;
  expect(profit).toEqual([
    {
      type: "measure",
      measure: "net_profit",
      period: { kind: "month", from: "2026-12-01", to: "2026-12-31" },
    },
  ]);
  const sales = planned("قديش مبيعاتي الشهر الماضي").requests;
  expect(sales.every(request => request.period?.from === "2026-12-01")).toBe(true);
  expect(sales.length).toBeGreaterThan(0);
});

it("الأجزاء تملأ التصفية والمدخلات", () => {
  expect(planned("قديش دفعت كهربا هالشهر").requests).toEqual([
    {
      type: "measure",
      measure: "expenses",
      period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
      filter: { category: "utilities" },
    },
  ]);
  const cake = planned("كم بعت كيكة هالشهر").requests;
  expect(cake.length).toBeGreaterThan(0);
  expect(cake.every(request => request.type === "measure" && request.filter?.productId === "p-cake")).toBe(
    true,
  );
  // «رنا» ثلاثة أسماء في المشروع فيسأل الفهم أيّهم (أمر 1/1/2027، 3أ)؛ التصفية تُختبر باسم وحيد.
  const person = planned("كم على سامر").requests;
  expect(person.length).toBeGreaterThan(0);
  expect(
    person.every(request =>
      request.type === "report"
        ? request.params?.personName === "سامر"
        : request.filter?.personName === "سامر",
    ),
  ).toBe(true);
  const flour = planned("لو صار كيلو الطحين بدينارين شو رح يصير بالربح").requests;
  expect(flour).toEqual([
    {
      type: "report",
      report: "what_if_component",
      params: { componentName: "الطحين", newPriceFils: 2000 },
    },
  ]);
  const price = planned("بكم ابيع كيكة عشان اربح 30 بالمية").requests;
  expect(price).toEqual([
    { type: "report", report: "suggested_price", params: { productId: "p-cake", markupCenti: 3000 } },
  ]);
});

it("الناقص يسأل عنه سؤالاً قصيراً، ولا يُرسل طلب ناقص", () => {
  const plan = planQuestion(understandingOf([68], { params: { markupCenti: 3000 } }), TODAY);
  expect(plan.requests).toEqual([]);
  expect(plan.missing).toEqual(["productId"]);
  const both = planQuestion(understandingOf([67], {}), TODAY);
  expect(both.requests).toEqual([]);
  expect(both.missing).toEqual(["componentName", "newPriceFils"]);
});

it("فترة مع سؤال وضع اليوم: لا جواب بعد", () => {
  const plan = planQuestion(
    understandingOf([1], { period: { kind: "month", from: "2027-01-01", to: "2027-01-31" } }),
    TODAY,
  );
  expect(plan.unsupported).toBe(true);
  expect(plan.requests).toEqual([]);
  expect(planned("كم رصيدي هالشهر").unsupported).toBe(true);
  expect(planned("كم رصيدي").unsupported).toBe(false);
});

it("غير الواثق أو غير السؤال أو خيار معروض: لا طلب", () => {
  expect(planRequests({ ...understandingOf([11]), confident: false }, TODAY)).toEqual([]);
  expect(planRequests({ ...understandingOf([11]), kind: "record" }, TODAY)).toEqual([]);
  expect(planned("قديش طلعت هالشهر").requests).toEqual([]);
});

it("كل سؤال من الـ92 يخطط طلبات مطابقة لتعريفه", () => {
  expect(ASK_QUESTIONS.length).toBe(92);
  const measures = new Set<string>([
    ...ASK_MONEY_MEASURES,
    ...ASK_POSITION_MEASURES,
    ...ASK_SCHEDULE_MEASURES,
    ...ASK_ORDER_MEASURES,
    ...ASK_PRODUCT_MEASURES,
  ]);
  for (const question of ASK_QUESTIONS) {
    const requests = planRequests(understandingOf([question.id], allNeeds(question)), TODAY);
    expect(requests.length, `س${question.id}`).toBe(question.requests.length);
    for (const request of requests) {
      if (request.type === "measure") expect(measures.has(request.measure), `س${question.id}`).toBe(true);
      else expect(request.report in ASK_REPORT_FACTS, `س${question.id}`).toBe(true);
      const period = request.period;
      if (period?.from !== null && period?.from !== undefined) {
        expect(period.from <= period.to, `س${question.id}`).toBe(true);
      }
    }
  }
});

it("سؤال بلا احتياجات لا يسأل شيئاً", () => {
  for (const question of ASK_QUESTIONS) {
    if (question.needs !== undefined) continue;
    const plan = planQuestion(understandingOf([question.id]), TODAY);
    expect(plan.missing, `س${question.id}`).toEqual([]);
    expect(plan.requests.length, `س${question.id}`).toBe(question.requests.length);
  }
  expect(BY_ID.get(33)?.needs).toEqual(["category"]);
});

it("كل جملة من الـ200 فُهمت سؤالاً واثقاً بخطط واحد: طلبات أو نقص، لا صمت", () => {
  const sentences = sentencesJson as { id: number; text: string; expect: string }[];
  const silent: string[] = [];
  let plannedCount = 0;
  for (const sentence of sentences) {
    const got = understandMessage({
      text: sentence.text,
      today: TODAY,
      names: NAMES,
      openDraft: null,
      lastAnswer: null,
    });
    const expected = parseExpect(sentence.id, sentence.expect);
    const single =
      got.kind === "question" &&
      got.confident &&
      got.choice === null &&
      expected.ids.length === 1 &&
      got.questionIds.includes(expected.ids[0] ?? -1);
    if (!single) continue;
    const plan = planQuestion(got, TODAY);
    if (plan.requests.length === 0 && plan.missing.length === 0 && !plan.unsupported)
      silent.push(`${sentence.id} ${sentence.text} => ${JSON.stringify(plan)}`);
    else plannedCount += 1;
  }
  expect(silent, silent.join("\n")).toEqual([]);
  // 101 كانت الحد؛ والجملتان 44 و91 («قديش ضايل على رنا»، «شو اشترت رنا») صارتا تسألان «أي رنا؟»
  // بأمر 1/1/2027 (3أ: اسمان متشابهان)، فلم تعودا سؤالاً واحداً واثقاً.
  expect(plannedCount).toBeGreaterThanOrEqual(99);
});
