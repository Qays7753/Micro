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
import { formatAskValue } from "./packLabels.ts";
import { normalizeDigits } from "./privacy.ts";

export interface ExplainNeed {
  measure: string | null;
  report: string | null;
  person: string | null;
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
  | "empty_answer"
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
  /** كل ما أُرسل إلى النموذج: «شخص N» لا يُذكر إلا إن كان فيه. */
  sent?: string;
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
const UNIT_WORDS =
  "اثنان|اثنين|اثنتان|اثنتين|ثلاثة|ثلاث|أربعة|أربع|خمسة|خمس|ستة|ست|سبعة|سبع|ثمانية|ثماني|ثمان|تسعة|تسع|عشرة|عشر";
/* مطابقة تامة بلا لواحق («ستجد» ليست «ست»)، مع البادئات («بخمسين»، «والألف»). */
const NUMBER_WORDS = new RegExp(
  "(?<![\\p{L}\\p{N}\\u064B-\\u0652])[وفبلك]{0,2}(?:ال)?(?:" +
    "ألف|ألفاً|ألفا|ألفين|ألفان|آلاف|مليون|مليوناً|مليونين|ملايين|مائة|مئة|مئتين|مئتان|مئات|" +
    "(?:ثلاث|أربع|خمس|ست|سبع|ثمان|ثماني|تسع)[مة]?(?:ائة|ئة)|(?:أحد|إحدى) عشرة?|" +
    "عشرون|عشرين|ثلاثون|ثلاثين|أربعون|أربعين|خمسون|خمسين|ستون|ستين|سبعون|سبعين|ثمانون|ثمانين|تسعون|تسعين|" +
    "واحد|واحدة|" +
    UNIT_WORDS +
    ")(?![\\p{L}\\p{N}\\u064B-\\u0652])",
  "gu",
);
/** ما ليس عدداً من بيانات المشروع: «خطوة واحدة»، و«آخر 3 أشهر» كما في الحزمة. */
const ONE_THING =
  /(?:خطوة|فكرة|مرة|دفعة|شيء|شيئاً|أمر|أمراً|سؤال|طريقة|جهة|وقت|يوم|قرار)(?:اً)? واحدة?(?![\p{L}\p{N}])/gu;
const PERIOD_PHRASE =
  /(?:آخر|خلال) (?:3|30|90|ثلاثة|ثلاثين|تسعين) (?:أشهر|شهور|أيام|يوم|يوماً)(?![\p{L}\p{N}])|الأشهر الثلاثة(?: الأخيرة)?/gu;

const withoutPhrases = (text: string): string => text.replace(ONE_THING, " ").replace(PERIOD_PHRASE, " ");

/** أول عدد بالكلمات لم يكتبه المستخدم، أو null. */
function inventedNumberWord(text: string, question: string): string | null {
  for (const match of withoutPhrases(text).matchAll(NUMBER_WORDS)) {
    if (!question.includes(match[0].replace(/^[وفبلك]{1,2}(?=\p{L}{3})/u, ""))) return match[0];
  }
  return null;
}

/* «سجّلت» عن المساعد نفسه مرفوضة؛ و«التي سجّلتها» و«لأنك سجّلت» كلام عن المستخدم. */
const SAVE_WORDS =
  /(?<![\p{L}\p{N}\u064B-\u0652])(?<!(?:لم|لن|ما|التي|الذي|لأنك|أنك|إذا|إن|كما|كنت|منذ|حين|عندما) )(?:و|ف|قد )?(?:سجّلت|سجلت|سجّلتُ|حفظت|حذفت|عدّلت|عدلت|أضفت|اضفت)(?![\p{L}\p{N}])|(?:تم|تمّ|تمت) (?:تسجيل|حفظ|حذف|تعديل|إضافة|التسجيل|الحفظ|الحذف|التعديل|الإضافة)(?![\p{L}\p{N}])/u;
const LAW_QUESTION = word("قرض|قروض|اقتراض|ضريبة|ضرائب|قانون|قانونية|قانوني|محكمة|عقد|ترخيص|جمارك");
const LAW_SPECIALIST = word("مختص|مختصة|محامٍ|محامي|مستشار|خبير");
const LAW_ORDER = /(^|[.!؟?]\s*)(?:خذ|لا تأخذ|اقترض|لا تقترض|وقّع|لا توقّع)(?![\p{L}\p{N}])/u;
const GAP_WORDS = word(
  "نقص|النقص|ناقص|ناقصة|الناقصة|تنقص|ينقص|غير مسجّل|غير مسجل|غير مكتمل|لم تُسجّل|لم تسجّل|لم تسجل|غير متاح|غير متوفر|لا بيانات|لا توجد بيانات|" +
    "غياب|غير معروف|بلا تكلفة|بلا اسم|بلا سعر|بلا موعد|مطابقة|المطابقة|تطابق|أيام قليلة|الأيام قليلة|لا دفعات",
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

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === "string");

/** طلبات الأرقام الناقصة: أسماء معروفة فقط، وطلبان على الأكثر. */
function needsOf(raw: readonly unknown[]): ExplainNeed[] {
  const need: ExplainNeed[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    const measure = typeof row.measure === "string" && MEASURES.has(row.measure) ? row.measure : null;
    const report = typeof row.report === "string" && /^[a-z_]+$/.test(row.report) ? row.report : null;
    const person = typeof row.person === "string" && row.person.trim().length > 0 ? row.person : null;
    if (measure === null && report === null) continue;
    if (need.length < 2) need.push({ measure, report, person });
  }
  return need;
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
  /* الحقل الغائب يأخذ قيمته الفارغة: أمثلة التعليمات نفسها لا تكتب كل الحقول. */
  const used = record.used ?? [];
  const rawNeed = record.need ?? [];
  const rawOptions = record.ask_options ?? [];
  const outside = record.outside ?? false;
  const ask = typeof record.ask === "string" && record.ask.trim().length === 0 ? null : (record.ask ?? null);
  const remember = record.remember ?? null;
  const answer = record.answer ?? "";
  if (
    typeof answer !== "string" ||
    !isStringList(used) ||
    !Array.isArray(rawNeed) ||
    !isStringList(rawOptions) ||
    typeof outside !== "boolean" ||
    (ask !== null && typeof ask !== "string") ||
    (remember !== null && typeof remember !== "string")
  ) {
    return reject("field_types", "أنواع الحقول ليست من المخطط");
  }
  const askOptions: string[] = rawOptions;
  const need = needsOf(rawNeed);
  const empty: Omit<Extract<ExplainCheckResult, { ok: true }>, "need" | "outside"> = {
    ok: true,
    answer: "",
    ask: null,
    askOptions: [],
    remember: null,
  };
  /* خارج النطاق: لا يُعرض نصه، فله رد ثابت. وطلب رقم بلا جواب: لا نص يُفحص بعد. */
  if (outside) return { ...empty, need: [], outside: true };
  if (answer.trim().length === 0) {
    if (need.length > 0) return { ...empty, need, outside: false };
    if (ask === null) return reject("empty_answer", "لا جواب ولا سؤال: أجب بالأرقام الموجودة في الحزمة");
  }

  // 2. كل رمز {{f}} في النص موجود في الحزمة.
  const tokens = [...answer.matchAll(TOKEN)].map(match => `{{f${match[1]}}}`);
  for (const token of tokens) {
    if (figureOf(pack, token) === null) return reject("token_unknown", `رمز غير موجود في الحزمة: ${token}`);
  }
  for (const raw of used) {
    const name = raw.replace(/[{}]/g, "");
    if (!/^f\d{1,3}$/.test(name) || figureOf(pack, `{{${name}}}`) === null) {
      return reject("used_token_unknown", `used يحمل رمزاً غير موجود في الحزمة: ${raw}`);
    }
  }

  // 3. لا رقم آخر في النص: المسموح رقم كتبه المستخدم حرفياً وترقيم القائمة.
  /* وأرقام تنبيهات النقص كتبها مايكرو («3 منتجات بلا تكلفة»)، والمطلوب ذكرها. */
  const allowedNumbers = userNumbers([options.question, ...pack.gaps].join("\n"));
  const withoutTokens = answer.replace(TOKEN, " ");
  const withoutListNumbers = withoutPhrases(withoutTokens)
    .replace(PERSON, " ")
    .replace(/^\s*\d+[.)]\s/gm, " ");
  for (const match of normalizeDigits(withoutListNumbers).matchAll(/\d+(?:\.\d+)?/g)) {
    if (!allowedNumbers.has(match[0]!)) return reject("number_in_text", `رقم غير مسموح في النص: ${match[0]}`);
  }
  const numberWord = inventedNumberWord(answer, options.question);
  if (numberWord !== null)
    return reject("number_word", `عدد مكتوب بالكلمات يصف بيانات المشروع: ${numberWord}`);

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
    const index = Number(match[1]);
    const sent =
      options.sent === undefined || [...options.sent.matchAll(PERSON)].some(s => Number(s[1]) === index);
    if (index < 1 || index > pack.names.names.length || !sent)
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
  if (pack.gaps.length > 0 && answer.trim().length > 0) {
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
    if (inventedNumberWord(option, options.question) !== null)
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
    outside: false,
  };
}
