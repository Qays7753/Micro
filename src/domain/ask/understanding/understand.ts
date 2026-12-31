/**
 * الفهم الكامل: `understandMessage({ text, today, names, openDraft, lastAnswer })`.
 * النتيجة `AskUnderstanding` من العقد المشترك. القصد ثم الأجزاء ثم الثقة:
 * كل كلمة مهمة لم تُفهم تجعل النتيجة `confident = false` وتدخل في `unread`.
 * الكود نقي: `today` مدخل، و`names` من الهاتف، ولا شبكة ولا تخزين ولا ساعة.
 */
import type { AskOperationDraft, AskTopic, AskUnderstanding } from "../conversation.js";
import type { AskFilter, AskNamesResponse, AskPeriod, AskReportParams } from "../contract.js";
import { readAmounts } from "./amounts.js";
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
import { ASK_PAIRS, matchQuestions, type QuestionHit } from "./questionMatch.js";
import { QUESTION_RULES } from "./questionRules.js";
import { type Parts, readParts, wordsOf } from "./parts.js";
import {
  emptyUnderstanding,
  hasAmountToRecord,
  looksLikeRecord,
  recordOutcome,
  recordVerbIn,
} from "./recordPath.js";
import { cleanedGroup } from "./lexiconWords.js";
import { normalizeArabic } from "./normalize.js";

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

function has(words: readonly string[], group: ReadonlySet<string>): boolean {
  return words.some(word => inGroup(group, word));
}

/** صيغة سؤال: علامة استفهام أو أداة سؤال. */
function isQuestionForm(text: string, words: readonly string[]): boolean {
  return normalizeArabic(text).text.includes("?") || QUESTION_WORDS.some(group => has(words, group));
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

function questionPath(
  words: readonly string[],
  parts: Parts,
  hits: readonly QuestionHit[],
): AskUnderstanding {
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

/* ---------- الاستشارة والتسجيل ---------- */

/** «كيف أزيد ربحي» استشارة بموضوعها؛ و«كيف ماشي الربح» سؤال أرقام. */
function howTopic(words: readonly string[]): boolean {
  const howQuestion = words.some(word => inGroup(Q.what, word) && inGroup(HOW_WORDS, word));
  return has(words, Q.what) && howQuestion && ADVICE_TOPIC_BY_SET.some(([, set]) => has(words, set));
}

/** استشارة: كلمة استشارة، أو «كيف» مع موضوعها، أو سؤال بموضوعها بلا قاعدة سؤال تطابقه. */
function advicePath(
  words: readonly string[],
  question: boolean,
  hits: readonly QuestionHit[],
  parts: Parts,
): AskUnderstanding | null {
  const topicWords = ADVICE_TOPIC_BY_SET.some(([, set]) => has(words, set));
  const byQuestionForm =
    question && topicWords && !has(words, Q.howMuch) && !has(words, Q.why) && hits.length === 0;
  if (!anyIn(INTENT_WORDS.advice, words) && !howTopic(words) && !byQuestionForm) return null;
  return {
    ...emptyUnderstanding("advice"),
    topic: adviceTopic(words),
    params: parts.params,
    period: parts.readings[0]?.period ?? null,
    unread: unreadWords(words, parts.known, []),
  };
}

/** سؤال أم تسجيل: صيغة سؤال ← سؤال؛ فعل ومبلغ بلا صيغة سؤال ← تسجيل. */
function recordPath(
  text: string,
  words: readonly string[],
  question: boolean,
  names: AskNamesResponse,
): boolean {
  if (!looksLikeRecord(words) || question || !hasAmountToRecord(text, names, words)) return false;
  const pastVerb = recordVerbIn(words);
  const questionish =
    [Q.moreLess, Q.what, Q.who, Q.where, Q.why].some(group => has(words, group)) && !pastVerb;
  return pastVerb || !questionish;
}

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
  const parts = readParts(text, words, names, today);
  if (openDraft && isEdit(words, true, looksLikeRecord(words))) return editPath(words, openDraft, parts);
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
  const hits = matchQuestions(QUESTION_RULES, parts.facts);
  const advice = advicePath(words, question, hits, parts);
  // استشارة بصيغة سؤال ولو فيها رقم («أوظف أحداً بـ250؟»): الرقم مدخل الاستشارة لا عملية.
  if (advice && (question || !hasAmountToRecord(text, names, words))) return advice;
  if (recordPath(text, words, question, names)) {
    const outcome = recordOutcome(text, words, today, names, { verbless: !recordVerbIn(words) });
    return {
      ...emptyUnderstanding("record"),
      ...outcome,
      confident: outcome.choice === null && outcome.operations.length > 0,
    };
  }
  if (anyIn(INTENT_WORDS.outsideTaste, words)) return emptyUnderstanding("outside");
  const understood = questionPath(words, parts, hits);
  if (understood.questionIds.length > 0 || question) return understood;
  if (words.every(word => !isKnownWord(word))) return emptyUnderstanding("outside");
  return { ...emptyUnderstanding("unknown"), confident: false, unread: unreadWords(words, parts.known, []) };
}
