/**
 * الفهم الكامل: `understandMessage({ text, today, names, openDraft, lastAnswer })`.
 * النتيجة `AskUnderstanding` من العقد المشترك. القصد ثم الأجزاء ثم الثقة:
 * كل كلمة مهمة لم تُفهم تجعل النتيجة `confident = false` وتدخل في `unread`.
 * الكود نقي: `today` مدخل، و`names` من الهاتف، ولا شبكة ولا تخزين ولا ساعة.
 */
import type { AskChoice, AskOperationDraft, AskTopic, AskUnderstanding } from "../conversation.js";
import type { AskFilter, AskNamesResponse, AskPeriod, AskReportParams } from "../contract.js";
import { readAmounts } from "./amounts.js";
import { findCategory } from "./categories.js";
import {
  isDispute,
  isEdit,
  isFollowup,
  isHowto,
  isTerm,
  pressConfirm,
  smalltalkKind,
  specialCase,
  dangerCase,
} from "./intent.js";
import { ADVICE_TOPICS, anyIn, inGroup, INTENT_WORDS, isKnownWord, MONEY, OPS, Q, TOPIC } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { findNames, hitIndexes } from "./names.js";
import { matchQuestions, type TextFacts } from "./questionMatch.js";
import { QUESTION_RULES } from "./questionRules.js";
import { readPeriods, type PeriodReading } from "./periods.js";
import { emptyUnderstanding, looksLikeRecord, recordOutcome } from "./recordPath.js";
import { normalizeArabic, tokenizeArabic } from "./normalize.js";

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

function isQuestionForm(text: string, words: readonly string[]): boolean {
  return text.includes("?") || QUESTION_WORDS.some(group => has(words, group));
}

/* ---------- الأجزاء المشتركة ---------- */

interface Parts {
  facts: TextFacts;
  readings: PeriodReading[];
  filter: AskFilter;
  params: AskReportParams;
  known: Set<number>;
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
    mention =>
      (mention.kind === "amount" || mention.kind === "unit_price") &&
      words[wordBefore(text, words, mention)] === "ب",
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
    percentIndex: percent ? wordBefore(text, words, percent) : null,
    amountAfterBaIndex: afterBa ? wordBefore(text, words, afterBa) : null,
  };
  return { facts, readings, filter, params, known };
}

/** فهرس الكلمة التي يبدأ عندها الرقم في قائمة الكلمات. */
function wordBefore(text: string, words: readonly string[], mention: { start: number }): number {
  const { text: cleaned, origins } = normalizeArabic(text);
  const cleanedIndex = origins.indexOf(mention.start);
  if (cleanedIndex < 0) return -1;
  return cleaned
    .slice(0, cleanedIndex)
    .split(/\s+/)
    .filter(part => /^[\p{Script=Arabic}\d]/u.test(part)).length;
}

/* ---------- المسارين ---------- */

function unreadWords(
  words: readonly string[],
  known: ReadonlySet<number>,
  matched: readonly number[],
): string[] {
  const taken = new Set([...known, ...matched]);
  return words.filter((word, index) => !taken.has(index) && !isKnownWord(word) && !/^\d/.test(word));
}

function questionPath(text: string, words: readonly string[], parts: Parts, today: string): AskUnderstanding {
  const hits = matchQuestions(QUESTION_RULES, parts.facts);
  const understanding = emptyUnderstanding("question");
  const matched = hits.flatMap(hit => hit.matched);
  const period = pickPeriod(parts.readings);
  const periods = parts.readings.length > 1 ? { periods: parts.readings.map(reading => reading.period) } : {};
  return {
    ...understanding,
    ...periods,
    questionIds: hits.map(hit => hit.id),
    period,
    filter: parts.filter,
    params: parts.params,
    unread: unreadWords(words, parts.known, matched),
    confident: unreadWords(words, parts.known, matched).length === 0 && hits.length > 0,
  };
}

/** الفترة الأولى، إلا إن كانت يوماً واحداً والنص سؤالاً عن شهر: فالأولى تبقى. */
function pickPeriod(readings: readonly PeriodReading[]): AskPeriod | null {
  return readings[0]?.period ?? null;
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
  const compared = words.some(word => inGroup(Q.compare, word)) ? (reading?.period ?? null) : null;
  return {
    ...emptyUnderstanding("followup"),
    questionIds: last.questionIds,
    period: reading?.period ?? last.period,
    compare: compared,
    filter: { ...last.filter, ...(box ? { box } : {}), ...parts.filter },
    params: { ...last.params, ...parts.params },
    topic: last.topic,
  };
}

function editPath(
  words: readonly string[],
  openDraft: AskOperationDraft,
  parts: Parts,
  today: string,
): AskUnderstanding {
  const amounts = readAmounts(words.join(" ")).filter(
    mention => mention.kind === "amount" && mention.fils !== null,
  );
  const box = has(words, MONEY.account) ? "account" : has(words, MONEY.cash) ? "cash" : null;
  const day = parts.readings.find(reading => reading.period.kind === "day");
  const draft: AskOperationDraft = {
    ...openDraft,
    amountFils: amounts[0]?.fils ?? openDraft.amountFils,
    box: box ?? openDraft.box,
    effectiveOn: day?.period.from ?? openDraft.effectiveOn,
    missing: openDraft.missing.filter(
      field =>
        !(amounts.length > 0 && field === "amount") &&
        !(box && field === "box") &&
        !(day && field === "date"),
    ),
  };
  return { ...emptyUnderstanding("edit"), operations: [draft], filter: parts.filter };
}

/* ---------- الباب ---------- */

/** يفهم رسالة واحدة. بلا شبكة ولا ذكاء؛ وإن لم يتأكد سأل. */
export function understandMessage(input: UnderstandInput): AskUnderstanding {
  const { text, today, names, openDraft, lastAnswer } = input;
  const words = wordsOf(text);
  if (words.length === 0) return { ...emptyUnderstanding("unknown"), confident: false };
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
  if (openDraft && isEdit(words, true, recordVerb)) return editPath(words, openDraft, parts, today);
  if (isDispute(words) && !recordVerb) return emptyUnderstanding("dispute");
  if (lastAnswer && isFollowup(words, true) && !recordVerb) return followupPath(words, parts, lastAnswer);
  if (isHowto(words) && !recordVerb) return emptyUnderstanding("howto");
  if (isTerm(words) && !recordVerb) return emptyUnderstanding("term");
  const special = specialCase(words);
  if (special && !recordVerb)
    return {
      ...emptyUnderstanding(
        special === "forecast" || special === "concern" || special === "tax_or_loan" ? "question" : "unknown",
      ),
      special,
    };
  if (recordVerb && !isQuestionForm(text, words)) {
    const outcome = recordOutcome(text, words, today, names);
    return {
      ...emptyUnderstanding("record"),
      ...outcome,
      confident: outcome.choice === null && outcome.operations.length > 0,
    };
  }
  if (anyIn(INTENT_WORDS.advice, words) && !has(words, Q.howMuch) && !recordVerb) {
    return {
      ...emptyUnderstanding("advice"),
      topic: adviceTopic(words),
      params: parts.params,
      unread: unreadWords(words, parts.known, []),
    };
  }
  const question = questionPath(text, words, parts, today);
  if (question.questionIds.length > 0 || isQuestionForm(text, words)) return question;
  const outside = words.every(word => !isKnownWord(word)) || anyIn(INTENT_WORDS.outsideTaste, words);
  if (outside) return emptyUnderstanding("outside");
  return { ...emptyUnderstanding("unknown"), confident: false, unread: unreadWords(words, parts.known, []) };
}
