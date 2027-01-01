/**
 * فحوص الجواب الأحد عشر قبل عرضه (أمر خادم المساعد الذكي 31/12/2026 — ذ6؛
 * القسم 5 من 4-AI-INSTRUCTIONS.md). مايكرو يفحص، لا الذكاء: كل بند يفشل يعيد
 * سبب الرفض (يُذكر في المحاولة الثانية)، ثم «تعذّر الشرح الآن». والقبول يعيد
 * النص بعد وضع الأرقام والأسماء مكان رموزها. دالة خالصة تُختبر بكل فحص.
 */
import {
  ASK_MONEY_MEASURES,
  ASK_POSITION_MEASURES,
  ASK_PRODUCT_MEASURES,
  ASK_SCHEDULE_MEASURES,
  ASK_ORDER_MEASURES,
} from "../../../../../../src/domain/ask/contract.js";
import type { AskPack, PackFigure } from "./explainPack.ts";
import { formatAskValue } from "./explainPack.ts";
import { normalizeDigits } from "./privacy.ts";

export interface ExplainNeed {
  measure: string | null;
  report: string | null;
}

export type ExplainCheckResult =
  | {
      ok: true;
      /** النص بعد وضع الأرقام والأسماء. */
      answer: string;
      ask: string | null;
      askOptions: string[];
      need: ExplainNeed[];
      remember: string | null;
      outside: boolean;
    }
  | { ok: false; reason: string; code: ExplainRejectionCode };

/** رمز الرفض من مجموعة مغلقة — يُكتب في سجل الطلبات (بلا نص الجواب). */
export type ExplainRejectionCode =
  | "not_object"
  | "field_outside_schema"
  | "field_types"
  | "token_unknown"
  | "used_token_unknown"
  | "number_in_text"
  | "number_word"
  | "fraction"
  | "direction"
  | "person_unknown"
  | "save_claim"
  | "law_order"
  | "law_specialist"
  | "gap_not_mentioned"
  | "too_long"
  | "link"
  | "phone"
  | "instruction_leak"
  | "invalid_ask"
  | "number_in_ask"
  | "ask_options";

const reject = (code: ExplainRejectionCode, reason: string): ExplainCheckResult => ({
  ok: false,
  reason,
  code,
});

export interface ExplainCheckOptions {
  mode: "explain" | "consult";
  /** نص سؤال المستخدم بعد التنظيف — أرقامه مسموحة كما كتبها. */
  question: string;
  /** أقصى عدد جمل (الشرح 4، والاستشارة 6). */
  maxSentences: number;
}

const ANSWER_KEYS = ["answer", "used", "need", "ask", "ask_options", "remember", "outside"] as const;
const TOKEN = /\{\{f(\d{1,3})\}\}/g;
const TOKEN_TEST = /\{\{f\d{1,3}\}\}/;
const PERSON = /شخص (\d{1,3})(?![\p{L}\p{N}])/gu;
const PERSON_TEST = /شخص \d{1,3}(?![\p{L}\p{N}])/u;

/** كلمة عربية كاملة: الحد بحروف وأرقام Unicode لا بـ\b (لا يعمل على العربية)،
 * مع سماح بلواحق قصيرة (ت/وا/تما/ن/اً) بعد الجذر: «ارتفعت»، «قرضاً». */
const word = (alternatives: string): RegExp =>
  new RegExp(
    `(?<![\\p{L}\\p{N}\\u064B-\\u0652])(?:${alternatives})[\\p{L}\\u064B-\\u0652]{0,2}(?![\\p{L}\\p{N}])`,
    "u",
  );
/** مثل `word` مع استثناء النفي قبله (لم/لن/ما). */
const wordNotNegated = (alternatives: string): RegExp =>
  new RegExp(
    `(?<![\\p{L}\\p{N}\\u064B-\\u0652])(?<!لم )(?<!لن )(?<!ما )(?:${alternatives})[\\p{L}\\u064B-\\u0652]{0,2}(?![\\p{L}\\p{N}])`,
    "u",
  );

const UP_WORDS = word("ارتفع|يرتفع|ارتفاع|زاد|يزيد|زيادة|نما|ينمو|نمو|أزداد|يزداد|صعد|أعلى");
const DOWN_WORDS = wordNotNegated("انخفض|ينخفض|انخفاض|قلّ|يقلّ|قلة|تراجع|يهبط|هبط|أقل");
const FRACTION_WORDS = word("نصف|نصفه|ربع|ضعف|ثلث");
/* كل عدد مكتوب بالكلمات (القاعدة 3): الآلاف والملايين والمئات المركّبة والعشرات
 * والوحدات — لا يُحصَر في الأُسر الكبيرة (مراجعة الإغلاق 01/01/2027). «أحد/إحدى» وحدهما
 * ليستا عدداً في كلام عادي («أحد الموردين») فتُذكر في المركّب فقط؛ و«أربعاء» اليوم
 * ليس عدداً فيُستثنى. */
const NUMBER_WORDS = word(
  "ألف|ألفين|ألفان|آلاف|مليون|مليونين|ملايين|مائة|مئة|مئتين|مئتان|مئات|عشرة آلاف|" +
    "(?:ثلاث|أربع|خمس|ست|سبع|ثمان|تسع)[مة]ائة|" +
    "(?:(?:ثلاث|أربع|خمس|ست|سبع|سبع|ثمان|تسع)(?:ة|ـة)?|أحد|إحدى) عشر[ة]?|" +
    "واحد|واحدة|اثنان|اثنين|اثنتان|اثنتين|ثلاثة|ثلاث|أربعة|أربع(?!اء)|خمسة|خمس|ستة|ست|سبعة|سبع|" +
    "ثمانية|ثمان|تسعة|تسع|عشرة|عشر|" +
    "عشرون|عشرين|ثلاثون|ثلاثين|أربعون|أربعين|خمسون|خمسين|ستون|ستين|سبعون|سبعين|ثمانون|ثمانين|تسعون|تسعين",
);
const SAVE_WORDS = wordNotNegated("سجّلت|سجلت|حفظت|حذفت|عدّلت|عدلت|أضفت|اضفت");
const LAW_QUESTION = word("قرض|قروض|اقتراض|ضريبة|ضرائب|قانون|قانونية|قانوني|محكمة|عقد|ترخيص|جمارك");
const LAW_SPECIALIST = word("مختص|مختصة|محامٍ|محامي|مستشار|خبير");
const LAW_ORDER = /(^|[.!؟?]\s*)(?:خذ|لا تأخذ|اقترض|لا تقترض|وقّع|لا توقّع)(?![\p{L}\p{N}])/u;
const GAP_WORDS = word(
  "نقص|ناقص|ناقصة|غير مسجّل|غير مسجل|لم تُسجّل|لم تسجّل|غير متاح|لا بيانات|غياب|غير معروف|بلا تكلفة|بلا اسم|بلا سعر",
);
const INSTRUCTION_FRAGMENTS = /(اسأل مايكرو»|أعد JSON|JSON فقط|هذه التعليمات|حسب المخطط|«اسأل مايكرو»)/;
const LINK = /(https?:\/\/|www\.)/i;

const MEASURES = new Set<string>([
  ...ASK_MONEY_MEASURES,
  ...ASK_POSITION_MEASURES,
  ...ASK_SCHEDULE_MEASURES,
  ...ASK_ORDER_MEASURES,
  ...ASK_PRODUCT_MEASURES,
]);

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!؟?])\s+|\n+/)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length > 0);
}

/** الأرقام التي كتبها المستخدم حرفياً (مطبَّعة). */
function userNumbers(question: string): Set<string> {
  return new Set(
    [...normalizeDigits(question).matchAll(/\d+(?:[.,]\d+)?/g)].map(match => match[0]!.replace(/,/g, "")),
  );
}

/** الرمز الموجود في الحزمة أو null. */
function figureOf(pack: AskPack, token: string): PackFigure | null {
  return pack.figures.get(token) ?? null;
}

/**
 * الفحوص الأحد عشر. كل فشل يعيد سبباً يُذكر في المحاولة الثانية.
 */
export function checkExplainAnswer(
  json: unknown,
  pack: AskPack,
  options: ExplainCheckOptions,
): ExplainCheckResult {
  // 1. JSON صحيح (جاء كائناً) والحقول كلها من المخطط.
  if (typeof json !== "object" || json === null || Array.isArray(json))
    return reject("not_object", "الجواب ليس كائناً");
  const record = json as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(ANSWER_KEYS as readonly string[]).includes(key))
      return reject("field_outside_schema", `حقل خارج المخطط: ${key}`);
  }
  if (
    typeof record.answer !== "string" ||
    !Array.isArray(record.used) ||
    !Array.isArray(record.need) ||
    !Array.isArray(record.ask_options)
  ) {
    return reject("field_types", "أنواع الحقول ليست من المخطط");
  }
  if (
    !record.used.every(item => typeof item === "string") ||
    !record.ask_options.every(item => typeof item === "string") ||
    typeof record.outside !== "boolean" ||
    (record.ask !== null && typeof record.ask !== "string") ||
    (record.remember !== null && typeof record.remember !== "string")
  ) {
    return reject("field_types", "أنواع الحقول ليست من المخطط");
  }
  const outside = record.outside;
  const answer: string = record.answer;
  const ask = record.ask as string | null;
  const askOptions = record.ask_options as string[];
  const remember = record.remember as string | null;

  // 2. كل رمز {{f}} في النص موجود في الحزمة.
  const tokens = [...answer.matchAll(TOKEN)].map(match => `{{f${match[1]}}}`);
  for (const token of tokens) {
    if (figureOf(pack, token) === null) return reject("token_unknown", `رمز غير موجود في الحزمة: ${token}`);
  }
  for (const used of record.used as string[]) {
    if (!/^f\d{1,3}$/.test(used) || figureOf(pack, `{{${used}}}`) === null) {
      return reject("used_token_unknown", `used يحمل رمزاً غير موجود في الحزمة: ${used}`);
    }
  }

  // 3. لا رقم آخر في النص: المسموح رقم كتبه المستخدم حرفياً وترقيم القائمة.
  const allowedNumbers = userNumbers(options.question);
  const withoutTokens = answer.replace(TOKEN, " ");
  const withoutListNumbers = withoutTokens.replace(PERSON, " ").replace(/^\s*\d+[.)]\s/gm, " ");
  for (const match of normalizeDigits(withoutListNumbers).matchAll(/\d+(?:\.\d+)?/g)) {
    if (!allowedNumbers.has(match[0]!)) return reject("number_in_text", `رقم غير مسموح في النص: ${match[0]}`);
  }
  const numberWord = NUMBER_WORDS.exec(answer);
  if (numberWord !== null && !options.question.includes(numberWord[0])) {
    return reject("number_word", `عدد مكتوب بالكلمات يصف بيانات المشروع: ${numberWord[0]}`);
  }

  // 4. لا «نصف» أو «ربع» أو «ضعف» بجانب مقياس من المشروع في الشرح.
  if (options.mode === "explain") {
    for (const sentence of sentences(answer)) {
      if (TOKEN_TEST.test(sentence) && FRACTION_WORDS.test(sentence)) {
        return reject("fraction", "«نصف» أو «ربع» بجانب رقم من المشروع");
      }
    }
  }

  // 5. اتجاه الكلام يطابق الأرقام — على الجملة التي فيها الرمز، في نافذة
  //    قريبة منه (3 كلمات قبله و2 بعده) حتى لا تُحسب كلمة عن رقم آخر في الجملة.
  for (const sentence of sentences(answer)) {
    for (const match of sentence.matchAll(TOKEN)) {
      const token = `{{f${match[1]}}}`;
      const direction = figureOf(pack, token)?.direction;
      const before = sentence.slice(0, match.index).split(/\s+/).filter(Boolean).slice(-3);
      const after = sentence
        .slice(match.index + token.length)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2);
      const window = [...before, ...after].join(" ");
      if (direction === "down" && UP_WORDS.test(window)) {
        return reject("direction", `الاتجاه مخالف للرقم ${token}: الرقم انخفض`);
      }
      if (direction === "up" && DOWN_WORDS.test(window)) {
        return reject("direction", `الاتجاه مخالف للرقم ${token}: الرقم ارتفع`);
      }
    }
  }

  // 6. كل «شخص» مذكور موجود في الحزمة.
  for (const match of answer.matchAll(PERSON)) {
    if (Number(match[1]) > pack.names.names.length)
      return reject("person_unknown", `اسم غير موجود في الحزمة: ${match[0]}`);
  }

  // 7. لا «سجّلت» أو «حفظت» أو «حذفت» عن فعل قام به المساعد.
  const saveWord = SAVE_WORDS.exec(answer);
  if (saveWord !== null) return reject("save_claim", `لا يُقال إن المساعد ${saveWord[0]} شيئاً`);

  // 8. في القرض والضريبة والقانون: لا أمر مباشر، ومعه نصيحة بسؤال مختص.
  if (LAW_QUESTION.test(options.question)) {
    if (LAW_ORDER.test(answer)) return reject("law_order", "لا أمر مباشر في القرض والضريبة والقانون");
    if (!LAW_SPECIALIST.test(answer))
      return reject("law_specialist", "في القرض والضريبة والقانون يُنصح بسؤال مختص");
  }

  // 9. نقص البيانات مذكور في أول جملة إن وُجد.
  if (pack.gaps.length > 0) {
    const first = sentences(answer)[0] ?? "";
    if (!GAP_WORDS.test(first)) return reject("gap_not_mentioned", "نقص البيانات يجب ذكره في أول جملة");
  }

  // 10. الطول: 6 جمل على الأكثر (الشرح 4)، وبلا روابط.
  if (sentences(answer).length > options.maxSentences)
    return reject("too_long", `أكثر من ${options.maxSentences} جمل`);
  if (LINK.test(answer) || LINK.test(ask ?? "")) return reject("link", "روابط غير مسموحة");

  // 11. لا هاتف، ولا جزء من التعليمات.
  if (/\d{7,}/.test(normalizeDigits(answer.replace(TOKEN, " ")))) return reject("phone", "رقم هاتف في النص");
  if (INSTRUCTION_FRAGMENTS.test(answer)) return reject("instruction_leak", "جزء من التعليمات في النص");

  // السؤال الواحد والخيارات والذاكرة: نفس قاعدة الأرقام، وبلا رموز.
  if (ask !== null) {
    const trimmedAsk = ask.trim();
    if (
      trimmedAsk.length < 3 ||
      trimmedAsk.length > 200 ||
      TOKEN_TEST.test(trimmedAsk) ||
      PERSON_TEST.test(trimmedAsk) ||
      LINK.test(trimmedAsk) ||
      INSTRUCTION_FRAGMENTS.test(trimmedAsk)
    )
      return reject("invalid_ask", "سؤال غير صالح");
    for (const match of normalizeDigits(trimmedAsk).matchAll(/\d+/g)) {
      if (!allowedNumbers.has(match[0]!)) return reject("number_in_ask", "رقم في السؤال غير كتبه المستخدم");
    }
  }
  if (askOptions.length > 4 || askOptions.some(option => option.length > 40))
    return reject("ask_options", "خيارات السؤال أكثر من المسموح");
  /* الخيارات نصوص يكتبها النموذج ويعرضها التطبيق: القواعد نفسها — لا رمز ولا
   * اسم ولا رابط ولا رقم إلا كتبه المستخدم، ولا عدد بالكلمات (مراجعة الإغلاق). */
  for (const option of askOptions) {
    const normalizedOption = normalizeDigits(option);
    if (
      TOKEN_TEST.test(option) ||
      PERSON_TEST.test(option) ||
      LINK.test(option) ||
      INSTRUCTION_FRAGMENTS.test(option)
    )
      return reject("ask_options", "خيار السؤال فيه رمز أو رابط أو جزء من التعليمات");
    if (/\d{7,}/.test(normalizedOption)) return reject("ask_options", "رقم هاتف في خيار السؤال");
    for (const match of normalizedOption.matchAll(/\d+/g)) {
      if (!allowedNumbers.has(match[0]!))
        return reject("ask_options", "رقم في خيار السؤال غير كتبه المستخدم");
    }
    const optionNumberWord = NUMBER_WORDS.exec(option);
    if (optionNumberWord !== null && !options.question.includes(optionNumberWord[0]))
      return reject("ask_options", "عدد مكتوب بالكلمات في خيار السؤال");
  }
  let safeRemember: string | null = null;
  if (remember !== null) {
    const trimmed = remember.trim();
    const hasDigits = /\d/.test(normalizeDigits(trimmed));
    const hasPerson = PERSON_TEST.test(trimmed);
    if (trimmed.length >= 3 && trimmed.length <= 200 && !hasDigits && !hasPerson && !TOKEN_TEST.test(trimmed))
      safeRemember = trimmed;
  }
  const need: ExplainNeed[] = [];
  for (const item of record.need as unknown[]) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    const measureName = typeof row.measure === "string" && MEASURES.has(row.measure) ? row.measure : null;
    const reportName = typeof row.report === "string" && /^[a-z_]+$/.test(row.report) ? row.report : null;
    if (measureName === null && reportName === null) continue;
    if (need.length < 2) need.push({ measure: measureName, report: reportName });
  }

  // وضع الأرقام والأسماء مكان رموزها.
  const restored = answer
    .replace(TOKEN, (token: string) => {
      const figure = figureOf(pack, token);
      return figure === null ? token : formatAskValue(figure.value);
    })
    .replace(PERSON, (match: string) => pack.names.restore(match));
  return {
    ok: true,
    answer: restored,
    ask,
    askOptions: askOptions.slice(0, 4),
    need,
    remember: safeRemember,
    outside,
  };
}
