/**
 * الفهم الكامل: `understandMessage({ text, today, names, openDraft, lastAnswer })`.
 * النتيجة `AskUnderstanding` من العقد المشترك. القصد ثم الأجزاء ثم الثقة:
 * كل كلمة مهمة لم تُفهم تجعل النتيجة `confident = false` وتدخل في `unread`.
 * الكود نقي: `today` مدخل، و`names` من الهاتف، ولا شبكة ولا تخزين ولا ساعة.
 */
import type { AskOperationDraft, AskTopic, AskUnderstanding } from "../conversation.js";
import type { AskFilter, AskNamesResponse, AskPeriod, AskReportParams } from "../contract.js";
import { localDateDayNumber } from "../../shared/index.js";
import { readAmounts } from "./amounts.js";
import { findCategory } from "./categories.js";
import {
  dangerCase,
  isDispute,
  isEdit,
  isFollowup,
  isHowto,
  isTerm,
  pressConfirm,
  smalltalkKind,
  specialCase,
} from "./intent.js";
import { ADVICE_TOPICS, anyIn, inGroup, INTENT_WORDS, isKnownWord, MONEY, Q, TOPIC } from "./lexicon.js";
import { findNames, hitIndexes } from "./names.js";
import { ASK_PAIRS, matchQuestions, type QuestionHit, type TextFacts } from "./questionMatch.js";
import { QUESTION_RULES } from "./questionRules.js";
import { readPeriods, type PeriodReading } from "./periods.js";
import { emptyUnderstanding, hasAmountToRecord, looksLikeRecord, recordOutcome } from "./recordPath.js";
import { cleanedGroup } from "./lexiconWords.js";
import { normalizeArabic, tokenizeArabic } from "./normalize.js";
import { isRecordVerb } from "./segments.js";

/** آخر جواب، للمتابعة («والشهر الماضي؟»، «وبالحساب؟»). */
export interface AskLastAnswer {
  questionIds: number[];
  period: AskPeriod | null;
  filter: AskFilter;
  params: AskReportParams;
  topic: AskTopic | null;
}

export interface UnderstandInput {
  text: string;
  today: string;
  names: AskNamesResponse;
  openDraft: AskOperationDraft | null;
  lastAnswer: AskLastAnswer | null;
}

const QUESTION_WORDS = [Q.howMuch, Q.what, Q.who, Q.where, Q.why, Q.when, Q.compare];
const HOW_WORDS = cleanedGroup("كيف|شلون|ازاي");
const ADVICE_TOPIC_BY_SET: ReadonlyArray<[AskTopic, ReadonlySet<string>]> = [
  ["big_purchase", ADVICE_TOPICS.big_purchase],
  ["recurring_cost", ADVICE_TOPICS.recurring_cost],
  ["stop_product", ADVICE_TOPICS.stop_product],
  ["give_credit", ADVICE_TOPICS.give_credit],
  ["bulk_or_price", ADVICE_TOPICS.bulk_or_price],
  ["collect_debts", ADVICE_TOPICS.collect_debts],
  ["cut_expenses", ADVICE_TOPICS.cut_expenses],
  ["grow_profit", ADVICE_TOPICS.grow_profit],
  ["weak_sales", ADVICE_TOPICS.weak_sales],
];

function wordsOf(text: string): string[] {
  return tokenizeArabic(normalizeArabic(text).text)
    .map(token => token.text)
    .filter(word => /^[\p{Script=Arabic}\d]/u.test(word));
}

function has(words: readonly string[], group: ReadonlySet<string>): boolean {
  return words.some(word => inGroup(group, word));
}

/** صيغة سؤال: علامة استفهام أو أداة سؤال. */
function isQuestionForm(text: string, words: readonly string[]): boolean {
  return normalizeArabic(text).text.includes("?") || QUESTION_WORDS.some(group => has(words, group));
}

/* ---------- الأجزاء المشتركة ---------- */

interface Parts {
  facts: TextFacts;
  readings: PeriodReading[];
  filter: AskFilter;
  params: AskReportParams;
  known: Set<number>;
  amount: number | null;
}

/** نوع الفترة بالنسبة إلى اليوم: اليوم، أمس، غداً… */
function relativeKinds(readings: readonly PeriodReading[], today: string): Set<string> {
  const kinds = new Set<string>();
  const todayNumber = localDateDayNumber(today) ?? 0;
  for (const reading of readings) {
    kinds.add(reading.period.kind);
    if (reading.period.kind !== "day" || reading.period.from === null) continue;
    const day = (localDateDayNumber(reading.period.from) ?? todayNumber) - todayNumber;
    if (day === 0) kinds.add("today");
    else if (day === -1) kinds.add("yesterday");
    else if (day === 1) kinds.add("tomorrow");
  }
  return kinds;
}

/** فهرس الكلمة التي يبدأ عندها الرقم في قائمة الكلمات. */
function wordIndexOf(text: string, mention: { start: number }): number {
  const { text: cleaned, origins } = normalizeArabic(text);
  const cleanedIndex = origins.indexOf(mention.start);
  if (cleanedIndex < 0) return -1;
  return cleaned
    .slice(0, cleanedIndex)
    .split(/\s+/)
    .filter(part => /^[\p{Script=Arabic}\d]/u.test(part)).length;
}

function buildParts(text: string, words: readonly string[], names: AskNamesResponse, today: string): Parts {
  const people = findNames(
    words,
    names.people.map(person => person.name),
  );
  const products = findNames(
    words,
    names.products.map(product => product.name),
  );
  const components = findNames(words, names.components);
  const category = findCategory(words);
  const amounts = readAmounts(text, { products: names.products.map(product => product.name) });
  const percent = amounts.find(mention => mention.kind === "percent");
  const afterBa = amounts.find(
    mention => mention.afterBa && (mention.kind === "amount" || mention.kind === "unit_price"),
  );
  const orderNumber = amounts.find(mention => mention.kind === "order_number");
  const known = new Set([...hitIndexes(people), ...hitIndexes(products), ...hitIndexes(components)]);
  const readings = readPeriods(text, today);
  const filter: AskFilter = {};
  const params: AskReportParams = {};
  if (has(words, MONEY.account)) filter.box = "account";
  else if (has(words, MONEY.cash)) filter.box = "cash";
  if (category) {
    filter.category = category.category;
    known.add(category.index);
  }
  if (people[0]) {
    filter.personName = people[0].name;
    params.personName = people[0].name;
  }
  const product = products[0]
    ? names.products.find(candidate => candidate.name === products[0]?.name)
    : undefined;
  if (product) params.productId = product.id;
  if (components[0]) params.componentName = components[0].name;
  if (percent?.value !== null && percent?.value !== undefined) params.markupCenti = percent.value;
  if (afterBa?.fils !== null && afterBa?.fils !== undefined) params.newPriceFils = afterBa.fils;
  if (orderNumber?.value !== null && orderNumber?.value !== undefined) {
    filter.orderNumber = orderNumber.value;
    params.orderNumber = orderNumber.value;
  }
  const quantity = amounts.find(mention => mention.kind === "quantity");
  if (quantity?.value !== null && quantity?.value !== undefined) params.quantityMilli = quantity.value;
  const facts: TextFacts = {
    words,
    category: category?.category ?? null,
    categoryIndex: category?.index ?? null,
    persons: [...hitIndexes(people)],
    products: [...hitIndexes(products)],
    components: [...hitIndexes(components)],
    percentIndex: percent ? wordIndexOf(text, percent) : null,
    notPaidIndex: words.findIndex(
      (word, index) =>
        (word === "ما" || word === "وما" || word === "لسا") && inGroup(MONEY.paid, words[index + 1] ?? ""),
    ),
    amountAfterBaIndex: afterBa ? wordIndexOf(text, afterBa) : null,
    orderNumberIndex: orderNumber ? wordIndexOf(text, orderNumber) : null,
    periodKinds: relativeKinds(readings, today),
  };
  const money = amounts.find(
    mention => (mention.kind === "amount" || mention.kind === "unit_price") && mention.fils !== null,
  );
  return { facts, readings, filter, params, known, amount: money?.fils ?? null };
}

/* ---------- المسارات ---------- */

function unreadWords(
  words: readonly string[],
  known: ReadonlySet<number>,
  matched: readonly number[],
): string[] {
  const taken = new Set([...known, ...matched]);
  return words.filter((word, index) => !taken.has(index) && !isKnownWord(word) && !/^\d/.test(word));
}

/** سؤالان متعادلان على الكلمات نفسها: يسأل أيّهما. */
function askPair(hits: readonly QuestionHit[]): AskUnderstanding["choice"] {
  const ids = hits.map(hit => hit.id);
  const pair = ASK_PAIRS.find(([left, right]) => ids.includes(left) && ids.includes(right));
  if (!pair) return null;
  const options = pair.map(id => ({
    label: "",
    understanding: { ...emptyUnderstanding("question"), questionIds: [id], confident: true },
  }));
  return { reason: "which_question", options };
}

/** «قديش طلعت هالشهر»: ربح أم مبيعات؟ */
function vagueAmountChoice(words: readonly string[]): AskUnderstanding["choice"] {
  const vague =
    has(words, Q.howMuch) && has(words, Q.upDown) && !has(words, TOPIC.profit) && !has(words, MONEY.spent);
  if (!vague) return null;
  return askPair([
    { id: 11, score: 0, matched: [] },
    { id: 85, score: 0, matched: [] },
  ]);
}

function questionPath(text: string, words: readonly string[], parts: Parts, today: string): AskUnderstanding {
  const hits = matchQuestions(QUESTION_RULES, parts.facts);
  const matched = hits.flatMap(hit => hit.matched).filter(index => index >= 0);
  const unread = unreadWords(words, parts.known, matched);
  const base = emptyUnderstanding("question");
  const periods = parts.readings.length > 1 ? { periods: parts.readings.map(reading => reading.period) } : {};
  const params = { ...parts.params };
  // «بنزل سعر الكيكة لدينارين»: السعر الجديد هو الرقم المذكور مع المنتج.
  if (hits.some(hit => hit.id === 64) && parts.amount !== null) params.newPriceFils = parts.amount;
  return {
    ...base,
    ...periods,
    questionIds: hits.map(hit => hit.id),
    period: parts.readings[0]?.period ?? null,
    filter: parts.filter,
    params,
    choice: askPair(hits) ?? vagueAmountChoice(words),
    unread,
    confident: unread.length === 0 && (hits.length > 0 || vagueAmountChoice(words) !== null),
  };
}

function adviceTopic(words: readonly string[]): AskTopic | null {
  for (const [topic, set] of ADVICE_TOPIC_BY_SET) if (has(words, set)) return topic;
  return "general";
}

function followupPath(
  words: readonly string[],
  parts: Parts,
  last: NonNullable<UnderstandInput["lastAnswer"]>,
): AskUnderstanding {
  const reading = parts.readings[0];
  const box = has(words, MONEY.account) ? "account" : has(words, MONEY.cash) ? "cash" : null;
  const compared = has(words, Q.compare) ? (reading?.period ?? null) : null;
  return {
    ...emptyUnderstanding("followup"),
    questionIds: last.questionIds,
    period: reading && !compared ? reading.period : last.period,
    compare: compared,
    filter: { ...last.filter, ...(box ? { box } : {}), ...parts.filter },
    params: { ...last.params, ...parts.params },
    topic: last.topic,
  };
}

function editPath(words: readonly string[], openDraft: AskOperationDraft, parts: Parts): AskUnderstanding {
  const amounts = readAmounts(words.join(" ")).filter(
    mention => mention.kind === "amount" && mention.fils !== null,
  );
  const box = has(words, MONEY.account) ? "account" : has(words, MONEY.cash) ? "cash" : null;
  const day = parts.readings.find(reading => reading.period.kind === "day");
  const resolved = new Set<string>();
  if (amounts.length > 0) resolved.add("amount");
  if (box) resolved.add("box");
  if (day) resolved.add("date");
  const draft: AskOperationDraft = {
    ...openDraft,
    amountFils: amounts[0]?.fils ?? openDraft.amountFils,
    box: box ?? openDraft.box,
    effectiveOn: day?.period.from ?? openDraft.effectiveOn,
    missing: openDraft.missing.filter(field => !resolved.has(field)),
  };
  return { ...emptyUnderstanding("edit"), operations: [draft] };
}

/* ---------- الباب ---------- */

/** يفهم رسالة واحدة. بلا شبكة ولا ذكاء؛ وإن لم يتأكد سأل. */
export function understandMessage(input: UnderstandInput): AskUnderstanding {
  const { text, today, names, openDraft, lastAnswer } = input;
  const words = wordsOf(text);
  if (words.length === 0) return { ...emptyUnderstanding("unknown"), confident: false };
  const question = isQuestionForm(text, words);
  if (isHowto(words)) return emptyUnderstanding("howto");
  const danger = dangerCase(words);
  if (danger) return { ...emptyUnderstanding("edit"), special: danger, operations: [] };
  const greeting = smalltalkKind(words);
  if (greeting) return emptyUnderstanding(greeting);
  if (pressConfirm(words)) {
    return {
      ...emptyUnderstanding(openDraft ? "edit" : "unknown"),
      special: "press_confirm",
      confident: openDraft !== null,
    };
  }
  const parts = buildParts(text, words, names, today);
  const recordVerb = looksLikeRecord(words);
  if (openDraft && isEdit(words, true, recordVerb)) return editPath(words, openDraft, parts);
  if (isDispute(words)) return emptyUnderstanding("dispute");
  if (lastAnswer && isFollowup(words, true)) return followupPath(words, parts, lastAnswer);
  if (isTerm(words)) return emptyUnderstanding("term");
  const special = specialCase(words);
  if (special)
    return {
      ...emptyUnderstanding(
        special === "forecast" || special === "concern" || special === "tax_or_loan" ? "question" : "unknown",
      ),
      special,
    };
  // «كيف أزيد ربحي» استشارة بموضوعها؛ و«كيف ماشي الربح» سؤال أرقام.
  const howTopic =
    has(words, Q.what) &&
    words.some(word => inGroup(Q.what, word) && inGroup(HOW_WORDS, word)) &&
    ADVICE_TOPIC_BY_SET.some(([, set]) => has(words, set));
  const advice =
    anyIn(INTENT_WORDS.advice, words) ||
    howTopic ||
    (question &&
      ADVICE_TOPIC_BY_SET.some(([, set]) => has(words, set)) &&
      !has(words, Q.howMuch) &&
      !has(words, Q.why));
  // استشارة بصيغة سؤال ولو فيها رقم («أوظف أحداً بـ250؟»): الرقم مدخل الاستشارة لا عملية.
  if (advice && (question || !hasAmountToRecord(text, names))) {
    return {
      ...emptyUnderstanding("advice"),
      topic: adviceTopic(words),
      params: parts.params,
      period: parts.readings[0]?.period ?? null,
      unread: unreadWords(words, parts.known, []),
    };
  }
  const pastVerb = words.some(word => isRecordVerb(word));
  const questionish =
    has(words, Q.moreLess) ||
    has(words, Q.what) ||
    has(words, Q.who) ||
    has(words, Q.where) ||
    has(words, Q.why);
  if (recordVerb && !question && hasAmountToRecord(text, names) && (pastVerb || !questionish)) {
    const outcome = recordOutcome(text, words, today, names);
    return {
      ...emptyUnderstanding("record"),
      ...outcome,
      confident: outcome.choice === null && outcome.operations.length > 0,
    };
  }
  if (anyIn(INTENT_WORDS.outsideTaste, words)) return emptyUnderstanding("outside");
  const understood = questionPath(text, words, parts, today);
  if (understood.questionIds.length > 0 || question) return understood;
  if (words.every(word => !isKnownWord(word))) return emptyUnderstanding("outside");
  return { ...emptyUnderstanding("unknown"), confident: false, unread: unreadWords(words, parts.known, []) };
}

/** أدوات فحص مؤقتة. */
export const wordsOfForDebug = wordsOf;
export const buildPartsForDebug = buildParts;
