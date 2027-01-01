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
  isHowto,
  isTerm,
  pressConfirm,
  smalltalkKind,
  specialCase,
} from "./intent.js";
import { ADVICE_TOPICS, anyIn, inGroup, INTENT_WORDS, MONEY, OPS, Q, STOP, TOPIC } from "./lexicon.js";
import { matchQuestions, type QuestionHit } from "./questionMatch.js";
import { type AskLastAnswer, type Message, questionPath, unreadWords } from "./questionPath.js";
import { QUESTION_RULES } from "./questionRules.js";
import { followupPath, isFollowup, mentionedBox, pointsBack } from "./followup.js";
import { type Parts, readParts, wordsOf } from "./parts.js";
import {
  emptyUnderstanding,
  hasAmountToRecord,
  isLoan,
  looksLikeRecord,
  recordOutcome,
  recordVerbIn,
} from "./recordPath.js";
import { cleanedGroup } from "./lexiconWords.js";
import { normalizeArabic } from "./normalize.js";
import { isRecordVerb } from "./segments.js";
import { wantsItem } from "./drafts.js";

export type { AskLastAnswer } from "./questionPath.js";

export interface UnderstandInput {
  text: string;
  today: string;
  names: AskNamesResponse;
  openDraft: AskOperationDraft | null;
  lastAnswer: AskLastAnswer | null;
}

const QUESTION_WORDS = [Q.howMuch, Q.what, Q.who, Q.where, Q.why, Q.when, Q.compare, Q.which];
const ABILITY = cleanedGroup("بقدر|بنقدر|فيني|فيي|ممكن|بنفع|بيزبط|بزبط|معقول|بنصحك|بتنصحني");
const RETURN_VERBS = cleanedGroup("رجعت|رجع|رجعلي|رجعتلي|رجعو|رجعوا|رجعولي");
const ORDER_NOUNS = cleanedGroup("طلب|طلبيه|اوردر|حجز");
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
  // «بقدر اشتري فرن ب 500»: سؤال رأي ولو بلا علامة استفهام.
  const asksAbility = words.some(
    (word, index) => ABILITY.has(word) && /^[اني]/u.test(words[index + 1] ?? ""),
  );
  return (
    asksAbility || normalizeArabic(text).text.includes("?") || QUESTION_WORDS.some(group => has(words, group))
  );
}

/* ---------- المسارات ---------- */

function adviceTopic(words: readonly string[]): AskTopic | null {
  for (const [topic, set] of ADVICE_TOPIC_BY_SET) if (has(words, set)) return topic;
  return "general";
}

/** تعديل البطاقة: «خليها 8»، «مش 20 قصدي 12» — الصحيح آخر رقم ذُكر، أو الصندوق، أو التاريخ. */
function editPath(words: readonly string[], openDraft: AskOperationDraft, parts: Parts): AskUnderstanding {
  const amounts = readAmounts(words.join(" ")).filter(
    mention => mention.kind === "amount" && mention.fils !== null,
  );
  const box = mentionedBox(words);
  const day = parts.readings.find(reading => reading.period.kind === "day");
  // «بنزين» جواباً عن «ما النوع؟»: يملأ النوع الناقص، ولا يبدّل نوعاً موجوداً بلا كلمة تعديل.
  const category = openDraft.missing.includes("category") ? parts.facts.category : null;
  const resolved = new Set<string>();
  if (category) resolved.add("category");
  if (amounts.length > 0) resolved.add("amount");
  if (box) resolved.add("box");
  if (day) resolved.add("date");
  const draft: AskOperationDraft = {
    ...openDraft,
    amountFils: amounts.at(-1)?.fils ?? openDraft.amountFils,
    box: box ?? openDraft.box,
    category: category ?? openDraft.category,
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

/** استشارة بصيغة سؤال: موضوعها موجود، ولا قاعدة سؤال تطابق النص («الطحين أثر على ربحي؟» سؤال أرقام). */
function adviceByQuestionForm(
  words: readonly string[],
  question: boolean,
  hits: readonly QuestionHit[],
): boolean {
  const noAmountQuestion = !has(words, Q.howMuch) && !has(words, Q.why);
  const topic = ADVICE_TOPIC_BY_SET.some(([, set]) => has(words, set));
  return question && topic && noAmountQuestion && hits.length === 0;
}

/** استشارة: كلمة استشارة، أو «كيف» مع موضوعها، أو سؤال بموضوعها بلا قاعدة سؤال تطابقه. */
function advicePath(message: Message, parts: Parts, hits: readonly QuestionHit[]): AskUnderstanding | null {
  const { words, question } = message;
  const asked =
    anyIn(INTENT_WORDS.advice, words) || howTopic(words) || adviceByQuestionForm(words, question, hits);
  // استشارة بصيغة سؤال ولو فيها رقم («أوظف أحداً بـ250؟»): الرقم مدخل الاستشارة لا عملية.
  const recordable = !question && hasAmountToRecord(message.text, message.names, words);
  if (!asked || recordable) return null;
  return {
    ...emptyUnderstanding("advice"),
    topic: adviceTopic(words),
    params: parts.params,
    period: parts.readings[0]?.period ?? null,
    unread: unreadWords(words, parts.known, []),
  };
}

/** «دفعت الايجار»، «بعت كيكة»: فعل ماضٍ في أول الجملة وشيء معروف بلا مبلغ؛ تسأل البطاقة عن المبلغ. */
function recordWithoutAmount(message: Message, parts: Parts): boolean {
  const { words, question } = message;
  const known = parts.facts.category !== null || parts.facts.products.length > 0;
  const wholePeriod = parts.readings.some(reading => reading.period.kind !== "day");
  return !question && known && !wholePeriod && words.length <= 5 && isRecordVerb(words[0] ?? "");
}

/** «رنا بدها كيكة الخميس ب 40»، «طلب من سارة 3 كيكات غداً»: طلب جديد بمنتج ومبلغ أو كمية؛ والمبلغ الناقص تسأل عنه البطاقة. */
function isOrderSentence(message: Message, parts: Parts): boolean {
  const { words, question } = message;
  const sized = parts.amount !== null || parts.params.quantityMilli !== undefined;
  const orderLike = wantsItem(words) || ORDER_NOUNS.has(words[0] ?? "");
  return !question && orderLike && parts.facts.products.length > 0 && sized;
}

/** «كهربا 20»، «مبيعات 5»: نوع أو اسم عملية ومبلغ بلا فعل؛ يسأل: هل تسجّل؟ */
function isShorthand(message: Message, parts: Parts): boolean {
  const { words, question } = message;
  const plain = parts.readings.every(reading => reading.period.kind === "day") && words.length <= 5;
  const named = parts.facts.category !== null ? parts.facts.persons.length === 0 : looksLikeRecord(words);
  const asks =
    question || [Q.upDown, Q.moreLess, TOPIC.average, TOPIC.profit].some(group => has(words, group));
  return !asks && plain && named && parts.amount !== null;
}

/** «سامر رجعلي الكيكة واعطيته 15»: إرجاع منتج يوجَّه إلى صفحته ولا يُسجَّل تحصيلاً. */
function returnsProduct(message: Message, parts: Parts): boolean {
  return !message.question && parts.facts.products.length > 0 && anyIn(RETURN_VERBS, message.words);
}

/** سؤال أم تسجيل: صيغة سؤال ← سؤال؛ فعل ومبلغ بلا صيغة سؤال ← تسجيل. */
function isRecordSentence(message: Message): boolean {
  const { words, question } = message;
  // «قسط الايجار» و«كل الي عليها» مبلغ بلا رقم بشرط فعل عملية («دفعت»، «سددت»)، لا اسم («المدفوعات»).
  const due = hasAmountToRecord(message.text, message.names, words) && recordVerbIn(words);
  if (!looksLikeRecord(words) || question || !due) return false;
  const pastVerb = words.some(word => isRecordVerb(word));
  // «أكبر خمس مبالغ صرفتها»: صيغة سؤال أرقام ولو فيها فعل ماضٍ.
  if (has(words, Q.moreLess)) return false;
  // «آخر شي سجلته»: سؤال عن آخر عملية، لا أمر تسجيل.
  if (words.some(word => word === "اخر" || word === "الاخر")) return false;
  const questionish =
    [Q.moreLess, Q.what, Q.who, Q.where, Q.why].some(group => has(words, group)) && !pastVerb;
  return pastVerb || !questionish;
}

/** تسجيل: بطاقة أو أكثر، أو سؤال قصير. «مبيعات 5» بلا فعل تسأل: هل تسجّل؟
 * وكل كلمة مهمة لم تُفهم («للزونة»، «سمسرة»، اسم غير مسجل) تُظهر البطاقة غير واثقة مع «تأكّد منه». */
function recordPath(message: Message, parts: Parts): AskUnderstanding {
  const { text, words, today, names } = message;
  const outcome = recordOutcome(text, words, today, names, { verbless: !recordVerbIn(words) });
  const unread = [...outcome.unread, ...unreadWords(words, parts.known, [])];
  return {
    ...emptyUnderstanding("record"),
    ...outcome,
    unread,
    confident: outcome.choice === null && outcome.operations.length > 0 && unread.length === 0,
  };
}

/** سؤال أرقام، أو خارج الموضوع إن كانت كل الكلمات مجهولة، أو «لم أفهم». */
function questionOrUnknown(message: Message, parts: Parts, hits: readonly QuestionHit[]): AskUnderstanding {
  const { words } = message;
  const asked = questionPath(message, parts, hits);
  // «ما دفعت الكهربا» خبر لا سؤال: لا يُجاب عنه برقم بثقة.
  const statement = !message.question && words[0] === "ما" && isRecordVerb(words[1] ?? "");
  const understood = statement ? { ...asked, confident: false } : asked;
  if (understood.questionIds.length > 0 || message.question) return understood;
  return { ...emptyUnderstanding("unknown"), confident: false, unread: unreadWords(words, parts.known, []) };
}

/* ---------- الباب ---------- */

function messageOf(input: UnderstandInput): Message {
  const words = wordsOf(input.text);
  return { ...input, words, question: isQuestionForm(input.text, words) };
}

/** الخطوات التي تسبق قراءة الأجزاء: أول خطوة تعيد نتيجة تفصل الجواب. */
function beforeParts(message: Message): AskUnderstanding | null {
  const { words, openDraft } = message;
  if (isHowto(words)) return emptyUnderstanding("howto");
  const danger = dangerCase(words, message.question, message.names);
  if (danger) return { ...emptyUnderstanding("edit"), special: danger, operations: [] };
  if (!pressConfirm(words)) return null;
  return {
    ...emptyUnderstanding(openDraft ? "edit" : "unknown"),
    special: "press_confirm",
    confident: openDraft !== null,
  };
}

/** رسالة كلماتها كلها سياق (صندوق أو فترة أو نوع أو اسم أو حشو): «وبالحساب»، «وفي الكاش» تصفية للجواب السابق لا سؤال جديد. */
function onlyContext(parts: Parts, words: readonly string[]): boolean {
  const contextWord = (word: string, index: number): boolean =>
    parts.known.has(index) || inGroup(MONEY.cash, word) || inGroup(MONEY.account, word) || STOP.has(word);
  return words.length > 0 && words.every(contextWord);
}

/** رسالة لها معناها وحدها: تسجيل، أو استشارة، أو حالة خاصة، أو سؤال جديد مفهوم كله. */
function standsAlone(message: Message, parts: Parts, hits: readonly QuestionHit[]): boolean {
  if (isRecord(message, parts) || advicePath(message, parts, hits) !== null) return true;
  if (specialCase(message.words) !== null || anyIn(INTENT_WORDS.outsideTaste, message.words)) return true;
  if (onlyContext(parts, message.words)) return false;
  return hits.length > 0 && !pointsBack(message.words) && questionPath(message, parts, hits).confident;
}

/** الخطوات التي تحتاج الأجزاء: تعديل البطاقة، اعتراض، مصطلح، متابعة. */
function directed(message: Message, parts: Parts, hits: readonly QuestionHit[]): AskUnderstanding | null {
  const { words, openDraft, lastAnswer } = message;
  if (openDraft && isEdit(words, true, looksLikeRecord(words))) return editPath(words, openDraft, parts);
  if (isDispute(words)) return emptyUnderstanding("dispute");
  if (isTerm(words, parts.readings.length)) return emptyUnderstanding("term");
  // السؤال الجديد والتسجيل والاستشارة بعد جواب رسائل قائمة بذاتها، لا متابعات له.
  if (!lastAnswer || !isFollowup(words, parts) || standsAlone(message, parts, hits)) return null;
  return followupPath(words, parts, lastAnswer);
}

/** الحالة الخاصة من قسم 4 من النصوص: توجيه لا رقماً. */
function specialPath(words: readonly string[]): AskUnderstanding | null {
  const special = specialCase(words);
  if (!special) return null;
  const numeric = special === "forecast" || special === "concern" || special === "tax_or_loan";
  return { ...emptyUnderstanding(numeric ? "question" : "unknown"), special };
}

/** تسجيل: فعل ومبلغ، أو فعل بلا مبلغ، أو طلب، أو اسم ومبلغ. القرض ليس من عمليات مايكرو. */
function isRecord(message: Message, parts: Parts): boolean {
  if (isLoan(message.words)) return false;
  const withVerb = isRecordSentence(message) || recordWithoutAmount(message, parts);
  return withVerb || isOrderSentence(message, parts) || isShorthand(message, parts);
}

/** يفهم رسالة واحدة. بلا شبكة ولا ذكاء؛ وإن لم يتأكد سأل. */
export function understandMessage(input: UnderstandInput): AskUnderstanding {
  const understood = understandContent(messageOf(input));
  // «مرحبا كم ربحت اليوم» سؤال، و«الساعة 5 مساء» وقت؛ والتحية وحدها تحية.
  const empty = !understood.confident && !understood.special && understood.questionIds.length === 0;
  const greeting = empty && understood.operations.length === 0 ? smalltalkKind(messageOf(input).words) : null;
  return greeting ? emptyUnderstanding(greeting) : understood;
}

function understandContent(message: Message): AskUnderstanding {
  if (message.words.length === 0) return { ...emptyUnderstanding("unknown"), confident: false };
  const early = beforeParts(message);
  if (early) return early;
  const parts = readParts(message.text, message.words, message.names, message.today);
  const hits = matchQuestions(QUESTION_RULES, parts.facts);
  // سؤال محدد من القائمة أخص من حالة عامة («توقع»، «قلق») تشترك معه في كلمة.
  if (!message.openDraft && returnsProduct(message, parts))
    return { ...emptyUnderstanding("edit"), special: "return", operations: [] };
  return (
    directed(message, parts, hits) ??
    advicePath(message, parts, hits) ??
    (isRecord(message, parts) ? recordPath(message, parts) : null) ??
    (hits.length === 0 ? specialPath(message.words) : null) ??
    outsideOrQuestion(message, parts, hits)
  );
}

/** خارج الموضوع بذوق صاحبه («شو أحسن مطعم»)، وإلا سؤال أو «لم أفهم». */
function outsideOrQuestion(message: Message, parts: Parts, hits: readonly QuestionHit[]): AskUnderstanding {
  if (anyIn(INTENT_WORDS.outsideTaste, message.words)) return emptyUnderstanding("outside");
  return questionOrUnknown(message, parts, hits);
}
