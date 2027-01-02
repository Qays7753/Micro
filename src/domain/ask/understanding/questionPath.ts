/**
 * مسار السؤال: من قواعد الأسئلة وأجزاء الجملة إلى سؤال مفهوم، أو سؤال بين معنيين.
 * كل كلمة أو رقم أو مدة لم تُستعمل تدخل في `unread` وتُسقط الثقة.
 */
import type { AskFilter, AskNamesResponse, AskPeriod, AskReportParams } from "../contract.js";
import type { AskOperationDraft, AskTopic, AskUnderstanding } from "../conversation.js";
import { comparisonOf } from "./comparison.js";
import { inGroup, isKnownWord, MONEY, OPS, Q, TOPIC } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { normalizeArabic } from "./normalize.js";
import { ASK_QUESTIONS } from "../questions.js";
import type { Parts } from "./parts.js";
import { ASK_PAIRS, type QuestionHit } from "./questionMatch.js";
import { emptyUnderstanding } from "./recordPath.js";

/** آخر جواب، للمتابعة («والشهر الماضي؟»، «وبالحساب؟»). */
export interface AskLastAnswer {
  questionIds: number[];
  period: AskPeriod | null;
  filter: AskFilter;
  params: AskReportParams;
  topic: AskTopic | null;
}

/** الرسالة وما يُستخلص منها قبل الأجزاء. */
export interface Message {
  text: string;
  today: string;
  names: AskNamesResponse;
  openDraft: AskOperationDraft | null;
  lastAnswer: AskLastAnswer | null;
  words: string[];
  /** الكلمات كما كُتبت (قبل التنظيم)، بنفس ترتيب `words`. */
  original: string[];
  question: boolean;
}

/** الأسئلة التي تستعمل رقماً يذكره المستخدم: نصيب كل مبلغ، و«أكبر خمس»، والسعر الجديد. */
const PRICED = new Set([14, 35, 64, 67, 68]);

function has(words: readonly string[], group: ReadonlySet<string>): boolean {
  return words.some(word => inGroup(group, word));
}

/** «من 3 أيام»: مدة لم تُفهم فترةً، فلا يُجاب عن فترة أخرى مكانها. */
function unreadSpan(words: readonly string[], parts: Parts): string[] {
  const at = words.findIndex(
    (word, index) =>
      /^\d+$/u.test(word) && /^(ايام|يوم|اسابيع|اسبوع|شهور|اشهر|شهر)$/u.test(words[index + 1] ?? ""),
  );
  return at >= 0 && parts.readings.length === 0 ? [words.slice(at, at + 2).join(" ")] : [];
}

export function unreadWords(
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

/** الأسئلة التي تسأل عن القادم بطبيعتها. */
const FUTURE_QUESTIONS = new Set([53, 57, 91]);

/** اسم يحتمل شخصين («رنا» و«رنا الحسن»): سؤال أيهما، وخيار كل واحد باسمه. */
function personChoice(
  options: readonly string[],
  ids: readonly number[],
  period: AskUnderstanding["period"],
  parts: Parts,
  params: AskReportParams,
): AskUnderstanding["choice"] {
  if (options.length < 2) return null;
  return {
    reason: "which_person",
    options: options.map(name => ({
      label: "",
      understanding: {
        ...emptyUnderstanding("question"),
        questionIds: [...ids],
        period,
        filter: { ...parts.filter, personName: name },
        params: { ...params, personName: name },
        confident: true,
      },
    })),
  };
}

/**
 * العنوان المعتمد كما يُكتب في «كل الأسئلة» مع لاهه المكتوب («كم المتبقي على [اسم]؟»):
 * يُفهم بسؤاله، واللاه الناقص يسأل عنه العميل («ممن؟»، «أي منتج؟») بأزرار المشروع.
 */
export function slottedTitle(text: string): AskUnderstanding | null {
  const typed = normalizeArabic(text)
    .text.replace(/[؟?,.]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!typed) return null;
  const slot = new RegExp(
    `(?:\\[[^\\]]{1,14}\\]|(?:[\\p{Script=Arabic}]+(?: او [\\p{Script=Arabic}]+)?))`,
    "u",
  );
  for (const question of ASK_QUESTIONS) {
    if (!question.title.includes("[")) continue;
    const literal = normalizeArabic(question.title)
      .text.replace(/[؟?,.]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
      .split(/\[[^\]]*\]/gu)
      .map(part => part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
    const pattern = new RegExp(`^${literal.join(slot.source)}$`, "u");
    if (pattern.test(typed))
      return { ...emptyUnderstanding("question"), questionIds: [question.id], confident: true };
  }
  return null;
}

/** «قديش طلعت هالشهر»: ربح أم مبيعات؟ */
function vagueAmountChoice(words: readonly string[], parts: Parts): AskUnderstanding["choice"] {
  const specific = [TOPIC.profit, MONEY.spent, TOPIC.average, OPS.order, OPS.customer].some(group =>
    has(words, group),
  );
  const entity = parts.facts.products.length + parts.facts.persons.length + parts.facts.components.length;
  const vague = entity === 0 && has(words, Q.howMuch) && has(words, Q.upDown) && !specific;
  if (!vague) return null;
  return askPair([
    { id: 11, score: 0, matched: [] },
    { id: 85, score: 0, matched: [] },
  ]);
}

/** «كم باقي أدفع من الايجار؟»: المتبقي من الموعد ليس مجموع مصروف من نوعه، فلا رقم واثق إلا لسؤال الموعد. */
function remainingToPay(words: readonly string[], ids: readonly number[]): string[] {
  const remaining = has(words, cleanedGroup("باقي|بقي|ضل|ضايل|متبقي|المتبقي"));
  const paying = has(words, cleanedGroup("ادفع|أدفع|بدفع|ادفعه|ندفع|بندفع"));
  const scheduleQuestion = ids.some(id => [46, 47, 49, 91].includes(id));
  return remaining && paying && !scheduleQuestion ? ["باقي أدفع"] : [];
}

/** كل ما ذُكر ولم يُفهم أو لم يستعمله السؤال. */
function unreadOf(words: readonly string[], parts: Parts, hits: readonly QuestionHit[]): string[] {
  const matched = hits.flatMap(hit => hit.matched).filter(index => index >= 0);
  const ids = hits.map(hit => hit.id);
  // «ربحت 50 اليوم»: رقم لا يستعمله أي سؤال، فلا يُجاب كأنه لم يُذكر.
  const priced = hits.some(hit => PRICED.has(hit.id));
  const extra = parts.amount !== null && !priced ? [String(parts.amount / 1000)] : [];
  return [
    ...unreadWords(words, parts.known, matched),
    ...extra,
    ...unreadSpan(words, parts),
    ...remainingToPay(words, ids),
  ];
}

/** فترات من نوع واحد؛ أما «من 1 ل 10 الشهر» فمدى واحد وكلمة «الشهر» توضحه. */
function periodsOf(parts: Parts): Pick<AskUnderstanding, "periods"> {
  const periods = parts.readings.map(reading => reading.period);
  const sameKind = new Set(periods.map(period => period.kind)).size === 1;
  return periods.length > 1 && sameKind ? { periods } : {};
}

/** «قديش بعت الشهر الجاي»: فترة قادمة لا بيانات فيها، فلا رقم واثق إلا لأسئلة القادم (53، 57، 91). */
function futureUnread(message: Message, parts: Parts, ids: readonly number[]): string[] {
  const reading = parts.readings[0];
  const period = reading?.period ?? null;
  const future =
    period !== null && period.from !== null && period.from > message.today && period.kind !== "since_start";
  return future && !ids.every(id => FUTURE_QUESTIONS.has(id)) && reading ? [reading.raw] : [];
}

/** سؤال أرقام: أرقام الأسئلة وفترتها ومقارنتها وتصفيتها، وما لم يُفهم. */
export function questionPath(message: Message, parts: Parts, hits: readonly QuestionHit[]): AskUnderstanding {
  const { words } = message;
  let unread = unreadOf(words, parts, hits);
  const params = { ...parts.params };
  // «بنزل سعر الكيكة لدينارين»: السعر الجديد هو الرقم المذكور مع المنتج.
  if (hits.some(hit => hit.id === 64) && parts.amount !== null) params.newPriceFils = parts.amount;
  const ids = hits.map(hit => hit.id);
  // «قديش ضايل على رنا» و«رنا» اسمان في المشروع: أيهما؟ (أمر 1/1/2027، 3أ).
  // «قديش بعت الشهر الجاي»: فترة قادمة لا بيانات فيها، فلا رقم واثق إلا لأسئلة القادم (53، 57، 91).
  const period = parts.readings[0]?.period ?? null;
  unread = [...unread, ...futureUnread(message, parts, ids)];
  const who = personChoice(parts.facts.personOptions, ids, period, parts, params);
  const choice = who ?? askPair(hits) ?? vagueAmountChoice(words, parts);
  return {
    ...emptyUnderstanding("question"),
    ...periodsOf(parts),
    questionIds: ids,
    period,
    ...comparisonOf(message.text, parts.readings, ids, message.today),
    filter: parts.filter,
    params,
    choice,
    unread,
    // خيار الاسم يُعرض للمستخدم بغير الواثق فقط؛ واثق معه يعني الاسم الأول مختاراً بصمت.
    confident:
      unread.length === 0 && hits.length > 0 && (choice === null || choice.reason === "which_question"),
  };
}
