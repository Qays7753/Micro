/**
 * الفهم الكامل: `understandMessage({ text, today, names, openDraft, lastAnswer })`.
 * النتيجة `AskUnderstanding` من العقد المشترك. القصد ثم الأجزاء ثم الثقة:
 * كل كلمة مهمة لم تُفهم تجعل النتيجة `confident = false` وتدخل في `unread`.
 * الكود نقي: `today` مدخل، و`names` من الهاتف، ولا شبكة ولا تخزين ولا ساعة.
 */
import type { AskOperationDraft, AskSpecialCase, AskTopic, AskUnderstanding } from "../conversation.js";
import type { AskBox, AskFilter, AskNamesResponse, AskPeriod, AskReportParams } from "../contract.js";
import { readAmounts, type NumberMention } from "./amounts.js";
import { pageAct } from "./pages.js";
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
import {
  ADVICE_TOPICS,
  anyIn,
  EDIT,
  inGroup,
  INTENT_WORDS,
  MONEY,
  OPS,
  Q,
  SMALLTALK,
  STOP,
  TOPIC,
} from "./lexicon.js";
import { matchQuestions, type QuestionHit } from "./questionMatch.js";
import { type AskLastAnswer, type Message, questionPath, slottedTitle, unreadWords } from "./questionPath.js";
import { QUESTION_RULES } from "./questionRules.js";
import { followupPath, isFollowup, mentionedBox, pointsBack } from "./followup.js";
import { originalWordsOf, type Parts, readParts, wordsOf } from "./parts.js";
import { ASK_QUESTIONS } from "../questions.js";
import { findNames } from "./names.js";
import { PAID_VERB } from "./draftParts.js";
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

/** «بنزين» جواباً عن «ما النوع؟» يملأ النوع الناقص؛ و«النوع غاز» أو «خلي النوع غاز» يبدّل نوعاً موجوداً. */
function editedCategory(words: readonly string[], openDraft: AskOperationDraft, parts: Parts): string | null {
  const says =
    parts.facts.category !== null &&
    (openDraft.missing.includes("category") ||
      has(words, cleanedGroup("نوع|النوع")) ||
      anyIn(EDIT.setAmount, words));
  return says ? parts.facts.category : null;
}

/** «لرنا الحسن»، «خليها على ابو محمد»: اسم في رسالة التعديل يبدّل شخص البطاقة. */
function editedPerson(
  words: readonly string[],
  openDraft: AskOperationDraft,
  names: AskNamesResponse,
): string | null {
  const withPerson = ["sale", "collect", "pay_debt", "credit_purchase", "order"].includes(openDraft.type);
  return withPerson && !has(words, EDIT.notThis)
    ? (findNames(
        words,
        names.people.map(person => person.name),
      )[0]?.name ?? null)
    : null;
}

/** المبلغ بعد التعديل: في «دفعلي 5» يبقى المبلغ كما هو؛ وإلا آخر رقم ذُكر. */
function editedAmount(
  openDraft: AskOperationDraft,
  amounts: readonly NumberMention[],
  paidOnly: boolean,
): number | null {
  return paidOnly ? openDraft.amountFils : (amounts.at(-1)?.fils ?? openDraft.amountFils);
}

/** المدفوع بعد التعديل: «دفع نصفه» نصف المبلغ؛ و«دفعلي 5» الرقم المذكور؛ وإلا كما كان. */
function editedPaid(
  openDraft: AskOperationDraft,
  amounts: readonly NumberMention[],
  half: boolean,
  paidOnly: boolean,
): number | null {
  if (!paidOnly) return openDraft.paidFils;
  if (half) return (openDraft.amountFils ?? 0) / 2;
  return amounts.at(-1)?.fils ?? openDraft.paidFils;
}

/** تعديل البطاقة: «خليها 8»، «مش 20 قصدي 12» — الصحيح آخر رقم ذُكر، أو الصندوق، أو التاريخ. */
function editPath(
  words: readonly string[],
  openDraft: AskOperationDraft,
  parts: Parts,
  names: AskNamesResponse,
  paidOnly: boolean,
): AskUnderstanding {
  const amounts = readAmounts(words.join(" ")).filter(
    mention => mention.kind === "amount" && mention.fils !== null,
  );
  const box = mentionedBox(words);
  const day = parts.readings.find(reading => reading.period.kind === "day");
  const category = editedCategory(words, openDraft, parts);
  const person = editedPerson(words, openDraft, names);
  // «دفع نصفه»: المدفوع نصف مبلغ البطاقة.
  const half = paidOnly && openDraft.amountFils !== null && anyIn(RELATIVE_HALF, words);
  const draft: AskOperationDraft = {
    ...openDraft,
    amountFils: editedAmount(openDraft, amounts, paidOnly),
    paidFils: editedPaid(openDraft, amounts, half, paidOnly),
    personName: person ?? openDraft.personName,
    box: box ?? openDraft.box,
    category: category ?? openDraft.category,
    effectiveOn: day?.period.from ?? openDraft.effectiveOn,
    missing: openDraft.missing.filter(
      field => !resolvedFields({ category, person, amounts, half, box, day, paidOnly }).has(field),
    ),
  };
  return { ...emptyUnderstanding("edit"), operations: [draft] };
}

interface EditFields {
  category: string | null;
  person: string | null;
  amounts: readonly NumberMention[];
  half: boolean;
  box: AskBox | null;
  day: Parts["readings"][number] | undefined;
  paidOnly: boolean;
}

/** الحقول التي ملأها التعديل فتُرفع من الناقص. */
function resolvedFields(fields: EditFields): Set<string> {
  const resolved = new Set<string>();
  if (fields.category) resolved.add("category");
  if (fields.person) resolved.add("person");
  if (fields.amounts.length > 0 || fields.half) resolved.add(fields.paidOnly ? "paid" : "amount");
  if (fields.box) resolved.add("box");
  if (fields.day) resolved.add("date");
  return resolved;
}

/** «نصفه»، «نصه»: نصف مبلغ البطاقة المفتوحة. */
const RELATIVE_HALF = cleanedGroup("نصفه|نصه|نصفها|نصها|نصهم|نصفهم");

/** «دفعلي 5»، «دفعت 10» بعد بطاقة بيع أو طلب مفتوحة: المدفوع لا عملية جديدة. */
function paidOnlyEdit(message: Message, parts: Parts, openDraft: AskOperationDraft): boolean {
  const { words } = message;
  return (
    ["sale", "order", "credit_purchase"].includes(openDraft.type) &&
    words.length <= 4 &&
    has(words, PAID_VERB) &&
    (parts.amount !== null || anyIn(RELATIVE_HALF, words)) &&
    ![MONEY.sold, MONEY.bought, MONEY.spent, OPS.collected].some(group => has(words, group))
  );
}

/** «شو اشترت»، «وهي كم أخذت» بعد جواب عن شخص: السؤال عن مشترياته (س88) باسمه من الجواب السابق. */
function aboutLastPerson(message: Message, parts: Parts, last: AskLastAnswer): AskUnderstanding | null {
  const person = last.params.personName ?? last.filter.personName;
  const { words } = message;
  const took = cleanedGroup("اشترت|اشترى|اشتري|شريت|شري|اخذت|اخذ|اخدت|جابت|جاب|ياخد|بياخد|باخد|اخذوا");
  if (person === undefined || words.length > 4 || !has(words, took)) return null;
  if (!has(words, Q.howMuch) && !has(words, Q.what)) return null;
  const unread = unreadWords(words, parts.known, []);
  return {
    ...emptyUnderstanding("question"),
    questionIds: [88],
    filter: { ...parts.filter, personName: person },
    params: { ...parts.params, personName: person },
    unread,
    confident: unread.length === 0,
  };
}

/** الأسئلة التي تأخذ فترة؛ سؤال قصير بلا فترة بعد جواب يأخذ فترة الجواب. */
const PERIOD_QUESTIONS = new Set(
  ASK_QUESTIONS.filter(question => question.requests.some(request => request.period !== undefined)).map(
    question => question.id,
  ),
);

/** «وكم صرفت»، «والمبيعات» بعد جواب بشهر: الفترة نفسها لا الشهر الجاري. */
function inheritsPeriod(message: Message, parts: Parts, hits: readonly QuestionHit[], last: AskLastAnswer) {
  const { words } = message;
  if (last.period === null || parts.readings.length > 0 || words.length > 5) return null;
  if (anyIn(INTENT_WORDS.outsideTaste, words)) return null;
  if (hits.length === 0 || !hits.every(hit => PERIOD_QUESTIONS.has(hit.id))) return null;
  const asked = questionPath(message, parts, hits);
  // سؤال غير مفهوم كله («شو أخبار الطقس») يمرّ إلى طريقه العادي.
  return asked.confident ? { ...asked, period: last.period } : null;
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

/** أسماء منتجات المشروع كما يرسلها الهاتف: لفهم «اخذ» المجرّدة بمنتج بعدها. */
function productsOf(message: Message): string[] {
  return message.names.products.map(product => product.name);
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
  // «رنا طلبت كيكة» بلا رقم: طلب جديد يسأل البطاقة عن المبلغ والموعد.
  const numberless = parts.mentions.length === 0;
  const orderLike = wantsItem(words) || ORDER_NOUNS.has(words[0] ?? "");
  return !question && orderLike && parts.facts.products.length > 0 && (sized || numberless);
}

/** «كهربا 20»، «مبيعات 5»: نوع أو اسم عملية ومبلغ بلا فعل؛ يسأل: هل تسجّل؟ */
function isShorthand(message: Message, parts: Parts): boolean {
  const { words, question } = message;
  // الاسم قد يكون من كلمتين («رنا الحسن») فلا يُحسب من طول الجملة.
  const length = words.length - parts.facts.persons.length;
  const plain = parts.readings.every(reading => reading.period.kind === "day") && length <= 5;
  const named =
    parts.facts.category !== null
      ? parts.facts.persons.length === 0
      : looksLikeRecord(words, productsOf(message));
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
  const products = productsOf(message);
  // «قسط الايجار» و«كل الي عليها» مبلغ بلا رقم بشرط فعل عملية («دفعت»، «سددت»)، لا اسم («المدفوعات»).
  const due = hasAmountToRecord(message.text, message.names, words) && recordVerbIn(words, products);
  if (!looksLikeRecord(words, products) || question || !due) return false;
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
  const outcome = recordOutcome(text, words, today, names, {
    verbless: !recordVerbIn(words, productsOf(message)),
  });
  // «دفعت 10 كهربا الشهر الماضي»: فترة لا تشمل اليوم ليست يوماً للعملية، فلا يُختار يوم بصمت؛
  // و«ايجار الشهر» (هذا الشهر) وصف للمصروف فلا يُعلَّم.
  const wholePeriods = parts.readings
    .filter(
      reading =>
        reading.period.kind !== "day" &&
        reading.period.from !== null &&
        (reading.period.from > message.today || reading.period.to < message.today),
    )
    .map(reading => reading.raw);
  const unknown = unreadWords(words, parts.known, []);
  const unread = [...outcome.unread, ...unknown, ...wholePeriods];
  // «بعت كيكة لرنا ب 5 وسمسرة»: الكلمة المجهولة باقية معلَّمة في خيارات السؤال، فلا تُسقط بعد اختيار الاسم.
  const choice =
    outcome.choice === null || unknown.length === 0
      ? outcome.choice
      : {
          ...outcome.choice,
          options: outcome.choice.options.map(option => ({
            ...option,
            understanding: {
              ...option.understanding,
              unread: [...option.understanding.unread, ...unknown],
              confident: false,
            },
          })),
        };
  return {
    ...emptyUnderstanding("record"),
    ...outcome,
    choice,
    unread,
    confident: choice === null && outcome.operations.length > 0 && unread.length === 0,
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
  return {
    ...input,
    words,
    original: originalWordsOf(input.text),
    question: isQuestionForm(input.text, words),
  };
}

/** «شو أخبارك»، «كيفك»: تحية قصيرة كل كلماتها تحية أو حشو أو أداة سؤال؛ و«كيفك كم بيعت» سؤال. */
const GREETING = cleanedGroup("كيفك|كيفكم|شلونك|شلونكم|اخبارك|اخباركم|عامل ايه|عامل اي|عامل");

function isShortGreeting(words: readonly string[]): boolean {
  const greeting = (word: string): boolean =>
    inGroup(GREETING, word) ||
    inGroup(SMALLTALK.greet, word) ||
    inGroup(SMALLTALK.thanks, word) ||
    inGroup(STOP, word) ||
    inGroup(Q.what, word);
  return words.length <= 3 && anyIn(GREETING, words) && words.every(greeting);
}

/** الخطوات التي تسبق قراءة الأجزاء: أول خطوة تعيد نتيجة تفصل الجواب. */
function beforeParts(message: Message): AskUnderstanding | null {
  const { words, openDraft } = message;
  if (isHowto(words)) return emptyUnderstanding("howto");
  if (isShortGreeting(words)) return emptyUnderstanding("smalltalk");
  const danger = dangerCase(words, message.question, message.names);
  if (danger) return { ...emptyUnderstanding("edit"), special: danger, operations: [] };
  // «سلّمت طلب سلمى»، «شطبت دين سلمى»، «الطلبية انلغت»: فعل له صفحته يفتحها ولا يُسجَّل (النسخة الثالثة، ب7).
  const act = message.question ? null : pageAct(words, message.names);
  if (act)
    return {
      ...emptyUnderstanding("page"),
      page: act.page,
      filter: act.personName === null ? {} : { personName: act.personName },
      operations: [],
    };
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
  const edited = openDraft ? openDraftEdit(message, parts, openDraft) : null;
  if (edited) return edited;
  if (isDispute(words)) return emptyUnderstanding("dispute");
  if (isTerm(words, parts.readings.length)) return emptyUnderstanding("term");
  if (!lastAnswer) return null;
  const aboutPerson = aboutLastPerson(message, parts, lastAnswer);
  if (aboutPerson) return aboutPerson;
  // السؤال الجديد والتسجيل والاستشارة بعد جواب رسائل قائمة بذاتها، لا متابعات له.
  if (isFollowup(words, parts) && !standsAlone(message, parts, hits))
    return followupPath(words, parts, lastAnswer);
  if (isRecord(message, parts) || advicePath(message, parts, hits) !== null) return null;
  return inheritsPeriod(message, parts, hits, lastAnswer);
}

/** تعديل البطاقة المفتوحة بكلام المستخدم، أو null. سؤال أثناء تسجيل مفتوح (مرجع الرحلات
 *  2/1/2027، ف30) يُجاب ولا يُفهم تعديلاً؛ وكلام التسجيل الناقص («كاش»، «خليها 7») يُفهم
 *  تعديلاً ولو كان فيه كلمة سؤال، لأن كلمات التعديل فيه صريحة. */
function openDraftEdit(
  message: Message,
  parts: Parts,
  openDraft: AskOperationDraft,
): AskUnderstanding | null {
  const { words } = message;
  const editWords = anyIn(EDIT.setAmount, words) || anyIn(EDIT.notThis, words);
  const asking = message.question && !editWords;
  if (asking) return null;
  const paidOnly = paidOnlyEdit(message, parts, openDraft);
  if (!isEdit(words, true, looksLikeRecord(words, productsOf(message)) && !paidOnly)) return null;
  return editPath(words, openDraft, parts, message.names, paidOnly);
}

/** الحالات التي توجّه إلى صفحة أو نص لا رقم لها فيها: تغلب أي سؤال أرقام يشاركها في كلمة. */
const REDIRECTING = new Set<AskSpecialCase>([
  "inventory",
  "competitors",
  "tax_or_loan",
  "market_or_delivery",
]);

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
  if (greeting) return emptyUnderstanding(greeting);
  // «تأكّد منه» يعرض الكلمة كما كتبها الصاحب («وسمسره» المنظَّمة تصير «وسمرة» كما كتبها).
  const message = messageOf(input);
  const asTyped = (word: string): string => {
    const index = message.words.indexOf(word);
    return index >= 0 ? (message.original[index] ?? word) : word;
  };
  const unread = understood.unread.map(asTyped);
  const choice =
    understood.choice === null
      ? null
      : {
          ...understood.choice,
          options: understood.choice.options.map(option => ({
            ...option,
            understanding: { ...option.understanding, unread: option.understanding.unread.map(asTyped) },
          })),
        };
  return unread.some((word, index) => word !== understood.unread[index]) || choice !== null
    ? { ...understood, unread, choice }
    : understood;
}

/** «قديش رح اربح الشهر الجاي» و«حاسس حالي عم بخسر»: توقع وقلق نصان معتمدان لا رقم واثق؛
 * و«قديش ضايل عندي طحين» و«وين السائق»: توجيه، لا سؤال رصيد ولا مستحقات. null = لا حالة خاصة. */
/** أول فترة في الرسالة قادمة (بعد اليوم) وليست «منذ البداية». */
function isFuturePeriod(parts: Parts, today: string): boolean {
  const from = parts.readings[0]?.period.from;
  return (
    from !== null && from !== undefined && from > today && parts.readings[0]?.period.kind !== "since_start"
  );
}

function redirectSpecial(
  message: Message,
  parts: Parts,
  hits: readonly QuestionHit[],
): AskUnderstanding | null {
  const redirect = specialCase(message.words);
  if (!redirect || isRecord(message, parts)) return null;
  const future = isFuturePeriod(parts, message.today);
  // «قديش رح اربح الشهر الجاي» و«حاسس حالي عم بخسر»: توقع وقلق نصان معتمدان لا رقم واثق.
  const mood = redirect === "forecast" || redirect === "concern";
  if (!REDIRECTING.has(redirect) && !(mood && (hits.length === 0 || future))) return null;
  return specialPath(message.words);
}

/** العنوان بلاهه المكتوب يُفهم بسؤاله إلا إن كان الفهم العادي واثقاً بالسؤال نفسه (فاللاه قيمة حقيقية). */
function slottedOrRegular(message: Message, regular: AskUnderstanding): AskUnderstanding {
  const slotted = slottedTitle(message.text);
  const sameQuestion =
    regular.confident &&
    regular.kind === "question" &&
    slotted?.questionIds.every(id => regular.questionIds.includes(id));
  return slotted !== null && !sameQuestion ? slotted : regular;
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
  const special = redirectSpecial(message, parts, hits);
  if (special) return special;
  const regular =
    directed(message, parts, hits) ??
    advicePath(message, parts, hits) ??
    (isRecord(message, parts) ? recordPath(message, parts) : null) ??
    (hits.length === 0 ? specialPath(message.words) : null) ??
    outsideOrQuestion(message, parts, hits);
  return slottedOrRegular(message, regular);
}

/** خارج الموضوع بذوق صاحبه («شو أحسن مطعم»)، وإلا سؤال أو «لم أفهم». */
function outsideOrQuestion(message: Message, parts: Parts, hits: readonly QuestionHit[]): AskUnderstanding {
  if (anyIn(INTENT_WORDS.outsideTaste, message.words)) return emptyUnderstanding("outside");
  return questionOrUnknown(message, parts, hits);
}
