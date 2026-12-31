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
const CANDIDATES = [-5, 0, 5, 7, 12];
const REFILLS = [0, -3, 3, 7];
const COMPARISON = /^(.+?)(!=|<=|>=|=|<|>)(.+)$/u;
const LEFT = /^(.+?)(!=|<=|>=|=|<|>)/u;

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
  price: 3000,
  cost: 1500,
  component: "الطحين",
  reason: "المصاريف أعلى من المبيعات",
  step: "تحصيل مستحقات رنا",
  attention: "تحصيل مستحقات رنا",
  gap: 200_000,
  lastOn: "2027-01-14",
  description: "مصروف كهرباء",
  time: "10:30",
};

export const OPTIONS_NO_TODAY: ComposeOptions = {
  labels: LABELS,
  words: WORDS,
  filter: { category: "utilities" },
};

export const OPTIONS: ComposeOptions = { ...OPTIONS_NO_TODAY, today: "2027-01-15" };

const holds = (terms: readonly string[], answer: AskFigureAnswer) =>
  terms.every(term => !conditionHolds(term, [answer], 0, OPTIONS));

/** قيمة حقيقة بالوحدة التي يوحي بها آخر اسمها. */
function factSample(key: string, value = 3): number | string | null {
  if (key === "orderNumber") return 7;
  if (key.endsWith("Fils")) return value * 1000;
  if (key.endsWith("Centi")) return value * 100;
  if (key.endsWith("Count") || key.endsWith("Days")) return Math.abs(value);
  if (key.endsWith("On")) return value > 5 ? "2027-01-20" : "2027-01-10";
  if (key.endsWith("At")) return "2027-01-10T10:30:00Z";
  return "نص";
}

const factKeys = (sources: readonly string[]) =>
  sources.flatMap(source => [...source.matchAll(/(?<![a-z])f:(\w+)/gu)].map(match => match[1] ?? ""));

function satisfyStatus(term: string, answer: AskFigureAnswer, truth: boolean): void {
  const status = /^(status|verdict)=(\w+)$/u.exec(term);
  if (!status) return;
  const other =
    status[2] === "ok"
      ? "needs_input"
      : status[2] === "not_found"
        ? "ok"
        : status[2] === "hard"
          ? "good"
          : "hard";
  const wanted = truth ? status[2] : other;
  if (status[1] === "status") answer.status = wanted as AskFigureAnswer["status"];
  else answer.verdict = wanted as NonNullable<AskFigureAnswer["verdict"]>;
}

function satisfyGap(term: string, answer: AskFigureAnswer, truth: boolean): void {
  const kind = /^gap:(\w+)$/u.exec(term)?.[1];
  if (!kind) return;
  if (truth) {
    answer.gaps.push({
      kind,
      count: 2,
      from: "2027-01-01",
      to: "2027-01-03",
      lastOn: null,
      firstOn: "2027-01-02",
      days: 2,
    } as AskGap);
  } else answer.gaps = answer.gaps.filter(entry => entry.kind !== kind);
}

function satisfyFact(
  key: string,
  right: string,
  operator: string,
  truth: boolean,
  target: number,
  answer: AskFigureAnswer,
): void {
  if (right === "null") {
    answer.facts[key] = (operator === "=" ? !truth : truth) ? factSample(key) : null;
    return;
  }
  if (right === "today") {
    answer.facts[key] = truth ? "2027-01-10" : "2027-01-20";
    return;
  }
  if (right.startsWith("f:")) {
    const lower = operator === "<" || operator === "<=";
    answer.facts[key] = factSample(key, truth ? (lower ? 2 : 10) : lower ? 10 : 2);
    answer.facts[right.slice(2)] = factSample(right.slice(2), 5);
    return;
  }
  answer.facts[key] = factSample(key, target);
}

function satisfyMain(right: string, truth: boolean, target: number, answer: AskFigureAnswer): void {
  if (right === "null") answer.value = truth ? null : money(5);
  else if (right === "n") answer.itemsCount = truth ? (answer.value?.amount ?? 0) : 99;
  else answer.value = { ...money(target), unit: answer.value?.unit ?? "fils" };
}

function satisfyValue(
  left: string,
  right: string,
  operator: string,
  truth: boolean,
  target: number,
  answer: AskFigureAnswer,
): void {
  if (left === "v") satisfyMain(right, truth, target, answer);
  if (left === "c") answer.compare = { ...answer.compare!, value: money(target) };
  if (left === "cmp")
    answer.compare = {
      ...answer.compare!,
      changeCenti: truth ? (operator === "=" && right === "null" ? null : target) : 500,
    };
  if (left === "n") answer.itemsCount = Math.abs(target);
}

function satisfyRows(left: string, target: number, answer: AskFigureAnswer): void {
  const total = Math.abs(target);
  const rows = (amount: number, previous: number | null = null) =>
    Array.from({ length: total }, (_, at) => sampleRow(`${left}-${at}`, amount, previous));
  switch (left) {
    case "rt":
      answer.rowsTotal = total;
      break;
    case "rows":
    case "rl#":
      answer.rows = rows(3);
      break;
    case "neg#":
      answer.rows = total === 0 ? [sampleRow("pos", 3)] : rows(-3);
      break;
    case "up#":
      answer.rows = total === 0 ? [sampleRow("flat", 3, 3)] : rows(5, 1);
      break;
    case "r":
    case "rmin":
      answer.rows = [sampleRow("low", target), ...answer.rows.slice(1)];
      break;
    default:
      break;
  }
}

/** يجعل عبارة صحيحة أو كاذبة بتعيين قيمها في الجواب. */
function satisfyTerm(term: string, answer: AskFigureAnswer, truth: boolean): void {
  satisfyStatus(term, answer, truth);
  satisfyGap(term, answer, truth);
  const match = COMPARISON.exec(term);
  if (!match) return;
  const left = match[1] ?? "";
  const operator = match[2] ?? "=";
  const right = match[3] ?? "";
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
  if (left?.startsWith("f:")) satisfyFact(left.slice(2), right, operator, truth, target, answer);
  else if (["v", "c", "cmp", "n"].includes(left ?? ""))
    satisfyValue(left ?? "", right, operator, truth, target, answer);
  else satisfyRows(left ?? "", target, answer);
}

/** وحدة الموضع في النص: عدد أو كمية أو غيرهما. */
function unitWanted(name: string | undefined): "count" | "milli" | null {
  if (name === "كمية") return "milli";
  return name === "عدد" || name === "رقم" || (name ?? "").startsWith("عدد:") ? "count" : null;
}

/** يضبط وحدة قيمة الجواب وصفّه الأول على ما يحتاجه موضع النص من عدد أو كمية. */
function coerceUnits(rule: StateRule, question: AskQuestion, answer: AskFigureAnswer): void {
  const text =
    APPROVED_QUESTIONS.find(entry => entry.id === question.id)?.states.find(
      state => state.state === rule.state,
    )?.text ?? "";
  const names = placeholders({ text, buttons: [] });
  rule.slots.forEach((source, at) => {
    const unit = unitWanted(names[at]);
    const bare = source.replace(/^0\./u, "");
    if (!unit || !/^(v|r)$/u.test(bare)) return;
    if (bare === "v") answer.value = { ...(answer.value ?? money(0)), unit };
    else if (answer.rows[0]) answer.rows[0] = { ...answer.rows[0], value: { ...answer.rows[0].value, unit } };
  });
}

/** لكل طرف في الشروط السابقة قيمةٌ تُكذّب عباراته، ثم قيمة تُكذّب الشروط كلها معاً. */
function falsifyEarlier(earlierTerms: readonly string[], answer: AskFigureAnswer): void {
  const sideOf = (term: string) => LEFT.exec(term)?.[1] ?? term;
  const sides = [...new Set(earlierTerms.map(sideOf))];
  const tryValues = (side: string, terms: readonly string[], candidates: readonly (string | number)[]) =>
    candidates.find(value => {
      satisfyTerm(`${side}=${value}`, answer, true);
      return holds(terms, answer);
    });
  for (const side of sides) {
    const mine = earlierTerms.filter(term => sideOf(term) === side);
    const candidates = [...(side.startsWith("f:") ? ["null"] : []), ...CANDIDATES];
    if (tryValues(side, mine, candidates) === undefined) satisfyTerm(`${side}=-5`, answer, true);
  }
  for (const side of sides) {
    if (holds(earlierTerms, answer)) continue;
    tryValues(side, earlierTerms, CANDIDATES);
  }
}

/** موضع نُصّف بالدحض يُعاد إليه مبلغ يُكذّب ما قبلها أيضاً، حتى يمتلئ النص. */
function refillFacts(rule: StateRule, earlierTerms: readonly string[], answer: AskFigureAnswer): void {
  for (const key of factKeys(rule.slots)) {
    if (answer.facts[key] !== null && answer.facts[key] !== undefined) continue;
    for (const value of REFILLS) {
      answer.facts[key] = factSample(key, value);
      if (holds(earlierTerms, answer)) break;
    }
  }
}

/** قيمة الجواب نفسها إن صارت سالبة أو معدومة بالدحض وهي موضع، يُعاد إليها رقم موجب. */
function refillValue(rule: StateRule, earlierTerms: readonly string[], answer: AskFigureAnswer): void {
  const before = answer.value;
  if (!rule.slots.some(source => /^\d*\.?v$/u.test(source)) || (before !== null && before.amount >= 0))
    return;
  const kept = [5, 7, 12].find(value => {
    answer.value = { unit: before?.unit ?? "fils", amount: value };
    return holds(earlierTerms, answer);
  });
  if (kept === undefined) answer.value = before;
}

/** جواب يحقق شرط الحالة ويدحض ما قبلها ويملأ مواضعها؛ null إن لم يتحقق ذلك. */
export function sampleFor(question: AskQuestion, index: number): AskFigureAnswer | null {
  const rules = ANSWER_STATES[question.id] ?? [];
  const rule = rules[index];
  if (!rule) return null;
  const answer = sampleAnswer();
  const earlierTerms = rules
    .slice(0, index)
    .flatMap(earlier => earlier.when.split("&"))
    .map(term => term.replace(/^\d+\./u, ""));
  for (const key of factKeys([...rule.slots, ...earlierTerms, ...rule.when.split("&")])) {
    if (!(key in answer.facts)) answer.facts[key] = factSample(key);
  }
  coerceUnits(rule, question, answer);
  falsifyEarlier(earlierTerms, answer);
  refillFacts(rule, earlierTerms, answer);
  refillValue(rule, earlierTerms, answer);
  rule.when.split("&").forEach(term => satisfyTerm(term.replace(/^\d+\./u, ""), answer, true));
  const answers = Array.from({ length: Math.max(1, question.requests.length) }, () => answer);
  return conditionHolds(rule.when, answers, 0, OPTIONS) ? answer : null;
}

/** أجوبة طلبات السؤال من عيّنته: طلبٌ له رقم في مصادر الحالة يأخذ وحدة موضعه (عددٌ أو مال). */
export function answersFor(question: AskQuestion, index: number, sample: AskFigureAnswer): AskFigureAnswer[] {
  const rule = ANSWER_STATES[question.id]?.[index];
  const approved = APPROVED_QUESTIONS.find(entry => entry.id === question.id);
  const text = approved?.states.find(state => state.state === rule?.state)?.text ?? "";
  const names = placeholders({ text, buttons: [] });
  const answers = Array.from({ length: Math.max(1, question.requests.length) }, () =>
    structuredClone(sample),
  );
  rule?.slots.forEach((source, at) => {
    const prefixed = /^(\d+)\.(v|r\d*)$/u.exec(source);
    if (!prefixed) return;
    const target = answers[Number(prefixed[1])];
    const unit = unitWanted(names[at]) ?? "fils";
    if (prefixed[2] === "v" && target?.value) target.value = { ...target.value, unit };
    if (prefixed[2] !== "v" && target?.rows[0])
      target.rows[0] = { ...target.rows[0], value: { ...target.rows[0].value, unit } };
  });
  return answers;
}
