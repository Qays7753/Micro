/**
 * بيانات تجريبية لاختبار تركيب الجواب: لكل حالة من حالات الأسئلة الـ92 يُبنى جواب خادم
 * يحقق شرطها ويدحض ما قبلها، ويملأ مواضع نصها بوحدات تناسبها. القيم تعيينات ثابتة،
 * لا أرقام حقيقية.
 */
import type { AskFigureAnswer, AskGap, AskRow, AskValue } from "../contract.js";
import type { AskQuestion } from "../questions.js";
import { ANSWER_STATES, type StateRule } from "./answerStates.js";
import { APPROVED_QUESTIONS } from "./approvedTexts.js";
import { conditionHolds } from "./conditions.js";
import { placeholders } from "./fill.js";
import type { ComposeOptions } from "./sources.js";

export const PERIOD = { kind: "month", from: "2027-01-01", to: "2027-01-31" } as const;
const PREVIOUS = { kind: "month", from: "2026-12-01", to: "2026-12-31" } as const;
export const money = (dinars: number): AskValue => ({ unit: "fils", amount: dinars * 1000 });
const count = (amount: number): AskValue => ({ unit: "count", amount });

export function sampleRow(key: string, amount: number, previous: number | null = null): AskRow {
  return {
    key,
    label: null,
    value: money(amount),
    ...(previous === null ? {} : { previous: money(previous) }),
    on: "2027-01-10",
    count: 2,
    box: "cash",
  };
}

export function sampleAnswer(overrides: Partial<AskFigureAnswer> = {}): AskFigureAnswer {
  return {
    status: "ok",
    period: PERIOD,
    value: money(5),
    itemsCount: 3,
    compare: { period: PREVIOUS, value: money(3), changeCenti: 6667 },
    rows: [sampleRow("utilities", 4, 2), sampleRow("rent", 2, 1)],
    rowsTotal: 7,
    operations: [
      {
        operationId: "op-1",
        kind: "OP-EXPENSE",
        effectiveOn: "2027-01-10",
        title: "كهرباء",
        personName: "رنا",
        signedFils: -4000,
      },
    ],
    operationsTotal: 9,
    facts: {},
    verdict: "good",
    gaps: [],
    ...overrides,
  };
}

export const LABELS: Record<string, string> = {
  utilities: "كهرباء",
  rent: "إيجار",
  cash: "الكاش",
  account: "الحساب",
  opening: "الرصيد الافتتاحي",
  payment_overdue: "دفعة متأخرة",
  returns: "المرتجعات",
  discounts: "الخصومات",
};

export const WORDS: Record<string, string | number> = {
  firstOn: "2026-03-01",
  rangeTo: "2027-01-12",
  profitWithout: 800_000,
  bigger: "الخصومات",
  topCategory: "كهرباء",
  firstTime: "10:30",
  person: "رنا",
  sales: 1_200_000,
  product: "كيكة",
  price: "3.000",
  cost: "1.500",
  component: "الطحين",
  reason: "المصاريف أعلى من المبيعات",
  step: "تحصيل مستحقات رنا",
  attention: "تحصيل مستحقات رنا",
  gap: 200_000,
  lastOn: "2027-01-14",
  description: "مصروف كهرباء",
};

export const OPTIONS_NO_TODAY: ComposeOptions = {
  labels: LABELS,
  words: WORDS,
  filter: { category: "utilities" },
};

export const OPTIONS: ComposeOptions = {
  labels: LABELS,
  words: WORDS,
  filter: { category: "utilities" },
  today: "2027-01-15",
};

/** قيمة حقيقة بالوحدة التي يوحي بها آخر اسمها. */
function factSample(key: string, value = 3): number | string | null {
  if (key === "orderNumber") return 7;
  if (key.endsWith("Fils")) return value * 1000;
  if (key.endsWith("Centi")) return value * 100;
  if (key.endsWith("Count") || key.endsWith("Days")) return Math.abs(value);
  if (key.endsWith("On")) return "2027-01-10";
  if (key.endsWith("At")) return "2027-01-10T10:30:00Z";
  return "نص";
}

function setValue(answer: AskFigureAnswer, value: AskValue | null): void {
  answer.value = value;
}

/** يجعل عبارة مقارنة صحيحة بتعيين قيمها في الجواب. */
function satisfyTerm(term: string, answer: AskFigureAnswer, truth: boolean): void {
  const status = /^(status|verdict)=(\w+)$/u.exec(term);
  if (status) {
    const wanted =
      status[2] === "ok"
        ? "needs_input"
        : status[2] === "not_found"
          ? "ok"
          : status[2] === "hard"
            ? "good"
            : "hard";
    if (status[1] === "status") answer.status = (truth ? status[2] : wanted) as AskFigureAnswer["status"];
    else answer.verdict = (truth ? status[2] : wanted) as NonNullable<AskFigureAnswer["verdict"]>;
    return;
  }
  const gap = /^gap:(\w+)$/u.exec(term);
  if (gap) {
    if (truth)
      answer.gaps.push({
        kind: gap[1],
        count: 2,
        from: "2027-01-01",
        to: "2027-01-03",
        lastOn: null,
        firstOn: "2027-01-02",
        days: 2,
      } as AskGap);
    else answer.gaps = answer.gaps.filter(entry => entry.kind !== gap[1]);
    return;
  }
  const match = /^(.+?)(!=|<=|>=|=|<|>)(.+)$/.exec(term);
  if (!match) return;
  const [, left, operator, right] = match;
  const number = Number(right);
  // القيمة التي تصيّب العبارة، والتي تكذّبها.
  const truthy = {
    "=": number,
    "!=": number + 7,
    "<": number - 5,
    "<=": number,
    ">": number + 5,
    ">=": number,
  };
  const falsy = {
    "=": number + 7,
    "!=": number,
    "<": number + 5,
    "<=": number + 5,
    ">": number - 5,
    ">=": number - 5,
  };
  const target = (truth ? truthy : falsy)[operator as keyof typeof truthy];
  if (left?.startsWith("f:")) {
    const key = left.slice(2);
    if (right === "null") answer.facts[key] = truth ? null : factSample(key);
    else if (right === "today") answer.facts[key] = truth ? "2027-01-10" : "2027-01-20";
    else if (right?.startsWith("f:")) {
      answer.facts[key] = factSample(key, truth ? 10 : 2);
      answer.facts[right.slice(2)] = factSample(right.slice(2), 5);
    } else answer.facts[key] = factSample(key, target);
    return;
  }
  switch (left) {
    case "v":
      if (right === "null") setValue(answer, truth ? null : money(5));
      else if (right === "n") answer.itemsCount = truth ? (answer.value?.amount ?? 0) : 99;
      else setValue(answer, { ...money(target), unit: answer.value?.unit ?? "fils" });
      break;
    case "c":
      answer.compare = { ...answer.compare!, value: money(target) };
      break;
    case "cmp":
      answer.compare = { ...answer.compare!, changeCenti: truth ? (operator === "=" ? null : target) : 500 };
      break;
    case "n":
      answer.itemsCount = Math.abs(target);
      break;
    case "rt":
      answer.rowsTotal = Math.abs(target);
      break;
    case "rows":
      answer.rows = answer.rows.slice(0, Math.max(0, target));
      break;
    case "rl#":
      answer.rows = Array.from({ length: Math.abs(target) }, (_, index) => sampleRow(`row-${index}`, 3));
      break;
    case "neg#": {
      const total = Math.abs(target);
      answer.rows = Array.from({ length: total }, (_, index) => sampleRow(`neg-${index}`, -3));
      if (total === 0) answer.rows = [sampleRow("pos", 3)];
      break;
    }
    case "up#": {
      const total = Math.abs(target);
      answer.rows =
        total === 0
          ? [sampleRow("flat", 3, 3)]
          : Array.from({ length: total }, (_, index) => sampleRow(`up-${index}`, 5, 1));
      break;
    }
    case "r":
    case "rmin":
      answer.rows = [sampleRow("low", target), ...answer.rows.slice(1)];
      break;
    default:
      break;
  }
}

/** يضبط وحدة كل مصدر على ما يحتاجه موضعه في النص ({كمية} كمية، و{عدد} عدد…). */
function coerceUnits(rule: StateRule, question: AskQuestion, answer: AskFigureAnswer): void {
  const approved = APPROVED_QUESTIONS.find(entry => entry.id === question.id);
  const text = approved?.states.find(state => state.state === rule.state)?.text ?? "";
  const names = placeholders({ text, buttons: [] });
  rule.slots.forEach((source, at) => {
    const name = names[at];
    const index = Number(/^(\d+)\./u.exec(source)?.[1] ?? 0);
    const wantsCount = name === "عدد" || name === "رقم" || (name ?? "").startsWith("عدد:");
    const wantsQuantity = name === "كمية";
    if (index > 0 || (!wantsCount && !wantsQuantity)) return;
    if (source === "v" || source.startsWith("v")) {
      if (wantsCount || wantsQuantity)
        setValue(answer, { ...(answer.value ?? money(0)), unit: wantsCount ? "count" : "milli" });
    }
    if (/^r\d*$/u.test(source) && answer.rows[0] && (wantsCount || wantsQuantity)) {
      answer.rows[0] = {
        ...answer.rows[0],
        value: { ...(answer.rows[0]?.value ?? money(0)), unit: wantsCount ? "count" : "milli" },
      };
    }
  });
}

/** جواب يحقق شرط الحالة ويدحض ما قبلها ويملأ مواضعها؛ null إن لم يتحقق ذلك. */
export function sampleFor(question: AskQuestion, index: number): AskFigureAnswer | null {
  const rules = ANSWER_STATES[question.id] ?? [];
  const rule = rules[index];
  if (!rule) return null;
  const answer = sampleAnswer();
  const sources = [...rule.slots, ...rules.slice(0, index + 1).flatMap(entry => entry.when.split("&"))];
  for (const key of sources.flatMap(source =>
    [...source.matchAll(/f:(\w+)/gu)].map(match => match[1] ?? ""),
  )) {
    if (!(key in answer.facts)) answer.facts[key] = factSample(key);
  }
  coerceUnits(rule, question, answer);
  // دحض ما قبلها: لكل طرف في شروطها قيمةٌ تُكذّب كل عباراته معاً.
  const earlierTerms = rules
    .slice(0, index)
    .flatMap(earlier => earlier.when.split("&"))
    .map(term => term.replace(/^\d+\./u, ""));
  const sides = [...new Set(earlierTerms.map(term => /^(.+?)(!=|<=|>=|=|<|>)/u.exec(term)?.[1] ?? term))];
  for (const side of sides) {
    if (earlierTerms.every(term => !conditionHolds(term, [answer], 0, OPTIONS))) continue;
    const candidate = [-5, 0, 5, 7, 12].find(value => {
      satisfyTerm(`${side}=${value}`, answer, true);
      return earlierTerms.every(term => !conditionHolds(term, [answer], 0, OPTIONS));
    });
    if (candidate === undefined) satisfyTerm(`${side}=${-5}`, answer, true);
  }
  rule.when.split("&").forEach(term => satisfyTerm(term.replace(/^\d+\./u, ""), answer, true));
  const answers = Array.from({ length: Math.max(1, question.requests.length) }, () => answer);
  return conditionHolds(rule.when, answers, 0, OPTIONS) ? answer : null;
}
