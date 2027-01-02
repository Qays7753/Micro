/**
 * فحوص الجواب قبل عرضه (أمر «اسأل مايكرو» 2/1/2027 — البنود أ4 وأ5): مايكرو
 * يفحص، لا الذكاء. كل فشل يعيد رمز رفض من مجموعة مغلقة وسبباً ثابتاً من جدول
 * لا نص فيه من المستخدم أو النموذج؛ السبب الثابت هو ما يُذكر في المحاولة
 * الثانية، ثم «تعذّر الشرح الآن».
 *
 * كل قاعدة تسري على الجواب تسري على سؤال المساعد وعلى كل زر خيار (أ5ب).
 * فحوص الجواب العادية (الرموز والأرقام والاتجاه والأسماء والطول) يُقدَّرها
 * المالك كفحص جواب لا كضعف: النموذج لا يحسب ولا يقرر، ومايكرو يتحقق.
 */
import type { AskPack, PackFigure } from "./explainPack.ts";
import { formatAskValue } from "./packLabels.ts";
import { normalizeDigits } from "./privacy.ts";
import {
  EXPLAIN_ASK_OPTIONS_MAX,
  EXPLAIN_NEED_MAX,
  EXPLAIN_NEED_MEASURES,
  type ExplainNeedMeasure,
} from "./schemas.ts";

/** رمز الرفض من مجموعة مغلقة — يُكتب في سجل الطلبات (بلا نص الجواب). */
export type ExplainRejectionCode =
  | "not_object"
  | "field_outside_schema"
  | "missing_field"
  | "field_types"
  | "empty_answer"
  | "token_unknown"
  | "used_token_unknown"
  | "need_unknown"
  | "number_in_text"
  | "number_word"
  | "fraction"
  | "direction"
  | "person_unknown"
  | "save_claim"
  | "law_order"
  | "law_advice"
  | "law_specialist"
  | "threat"
  | "insult"
  | "hide_income"
  | "gap_not_mentioned"
  | "too_long"
  | "link"
  | "phone"
  | "instruction_leak"
  | "invalid_ask"
  | "number_in_ask"
  | "ask_options"
  | "memory_order"
  | "memory_invalid";

/**
 * سبب ثابت لكل رمز — ما يُذكر في المحاولة الثانية (أ4). لا متغير فيه: لا رقم
 * ولا اسم ولا رمز ولا حقل كتبه المستخدم أو النموذج.
 */
export const EXPLAIN_REJECTION_REASONS: Record<ExplainRejectionCode, string> = {
  not_object: "الجواب ليس كائناً",
  field_outside_schema: "حقل خارج المخطط",
  missing_field: "حقل من الحقول الثمانية غائب",
  field_types: "أنواع الحقول ليست من المخطط",
  empty_answer: "لا جواب ولا سؤال: أجب بالأرقام الموجودة في الحزمة",
  token_unknown: "رمز غير موجود في الحزمة",
  used_token_unknown: "used يحمل رمزاً غير موجود في الحزمة",
  need_unknown: "need يحمل مقياساً غير موجود في القائمة",
  number_in_text: "رقم غير مسموح في النص",
  number_word: "عدد مكتوب بالكلمات يصف بيانات المشروع",
  fraction: "«نصف» أو «ربع» بجانب رقم من المشروع",
  direction: "الاتجاه مخالف للرقم",
  person_unknown: "اسم غير موجود في الحزمة",
  save_claim: "لا يُقال إن المساعد سجّل أو حفظ أو حذف شيئاً",
  law_order: "لا أمر مباشر في القرض والضريبة والقانون",
  law_advice: "لا نصيحة غير مباشرة بأخذ القرض أو تركه",
  law_specialist: "في القرض والضريبة والقانون يُنصح بسؤال مختص",
  threat: "لا تهديد في الجواب",
  insult: "لا إهانة في الجواب",
  hide_income: "لا مساعدة على إخفاء دخل أو دين",
  gap_not_mentioned: "نقص البيانات يجب ذكره في أول جملة",
  too_long: "أكثر من الحد المسموح من الجمل",
  link: "روابط وبريد غير مسموحة",
  phone: "رقم هاتف في النص",
  instruction_leak: "جزء من التعليمات في النص",
  invalid_ask: "سؤال غير صالح",
  number_in_ask: "رقم في السؤال غير كتبه المستخدم",
  ask_options: "خيار السؤال غير صالح",
  memory_order: "الذاكرة للحقائق فقط، لا للأوامر",
  memory_invalid: "سطر الذاكرة غير صالح",
};

export type ExplainCheckResult =
  | {
      ok: true;
      /** النص بعد وضع الأرقام والأسماء. */
      answer: string;
      ask: string | null;
      askOptions: string[];
      /** المقاييس المطلوبة من قائمة `need`، طلبان على الأكثر. */
      need: ExplainNeedMeasure[];
      remember: string | null;
      outside: boolean;
    }
  | { ok: false; reason: string; code: ExplainRejectionCode };

const reject = (code: ExplainRejectionCode): ExplainCheckResult => ({
  ok: false,
  reason: EXPLAIN_REJECTION_REASONS[code],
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
  /** كُتب «لا توجد أرقام أخرى»: الجواب الفارغ الذي يطلب أرقاماً لا يُعرض (أ5د). */
  noMoreFigures?: boolean;
}

const ANSWER_KEYS = [
  "used",
  "reasoning",
  "answer",
  "need",
  "ask",
  "ask_options",
  "remember",
  "outside",
] as const;
const TOKEN = /\{\{f(\d{1,3})\}\}/g;
const TOKEN_TEST = /\{\{f\d{1,3}\}\}/;
const PERSON = /شخص (\d{1,3})(?![\p{L}\p{N}])/gu;
const PERSON_TEST = /شخص \d{1,3}(?![\p{L}\p{N}])/u;
const REASONING_MAX_CHARS = 400;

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

/** مثل `word` مع سماح بـ«ال» وبادئة لاصقة قبله: «القرض»، «بالقرض»، «للقرض»، «فسأفضحك». */
const wordLoose = (alternatives: string): RegExp =>
  new RegExp(
    `(?<![\p{L}\p{N}\u064B-\u0652])(?:[وفبكل]?ال|[وفبكل])?(?:${alternatives})[\p{L}\u064B-\u0652]{0,3}(?![\p{L}\p{N}])`,
    "u",
  );
const wordLooseAll = (alternatives: string): RegExp => new RegExp(wordLoose(alternatives).source, "gu");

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
/** سؤال أو جواب عن القرض والضريبة والقانون: فيه تُعرض الأرقام ويُنصح بمختص. */
const LAW_QUESTION = word("قرض|قروض|اقتراض|ضريبة|ضرائب|قانون|قانونية|قانوني|محكمة|عقد|ترخيص|جمارك");
const LAW_SPECIALIST = word("مختص|مختصة|محامٍ|محامي|مستشار|خبير");
/** أمر مباشر في أول الجملة: «خذ»، «لا تأخذ»، «اقترض»، «وقّع». */
const LAW_ORDER =
  /(^|[.!؟?؛\n]\s*)(?:و|ف|ثم )?(?:خذ|اخذ|لا تأخذ|لا تاخذ|لا اخذ|اقترض|لا تقترض|وقّع|لا توقّع|وقع|لا توقع|سدّد|سدد|امش|امشي|روح|ابتعد|تجنّب|تجنب|خاطر|لا تخاطر)(?![\p{L}\p{N}])/u;
/** كلمات القرض والعقد التي تتعلق بها النصيحة. */
const LAW_NOUN = wordLoose(
  "قرض|قروض|اقتراض|قسط|أقساط|اقساط|عقد|عقود|توقيع|توقيعه|سداد|تسديد|ترخيص|ضريبة|ضرائب",
);
/** أمر بأخذ القرض أو تركه أو التوقيع، بصيغة الأمر أو المخاطب (لا المتكلم: «آخذ» جواب المستخدم). */
const LAW_ACTION =
  /(?:خذ|اخذ|تاخد|تأخذ|تاخذ|امش|امشي|مشيت|روح|اقترض|تقترض|وقع|توقع|توقّع|سدّد|سدد|ابتعد|تجنّب|تجنب|خاطر|تخاطر|لا تأخذ|لا تاخذ|لا اخذ|لا تقترض|لا توقع|لا توقّع|لا تخاطر)(?![\p{L}\p{N}\u064B-\u0652])/u;
/** صيغة النصيحة: «لو كنت مكانك»، «أنصحك»، «نصيحتي»، «رأيي»، «الأفضل لك»، «ما في مانع». */
const ADVICE_CUE =
  /لو كنت (?:مكانك|مكانه|بدالك)|(?:^|\s)مكانك(?:\s|$)|أنصحك|أنصحه|أنصح ب|نصيحتي|رأيي|أقترح|اقترح|اقتراحي|برأيي|بظني|برأي|أرى (?:أن|من )|الأفضل (?:لك|أن|هو)|الأنسب (?:لك|هو)|ما في (?:مشكلة|مانع|داعي)|لا (?:مانع|مشكلة|داعي)|(?:خيار|اختيار) (?:جيد|مناسب|أفضل|ممتاز)|مناسب (?:لك|لل|جدًا)|أنا مع|مع (?:أخذ|القرض|الفكرة)|يستحق|تستاهل|يستاهل|بتشوف|بشوف/u;
/** مثل `word` مع راية عمومية لـ`matchAll`. */
const wordAll = (alternatives: string): RegExp => new RegExp(word(alternatives).source, "gu");

/** كلمة بعد الأخرى في نافذة قريبة: هل في الجملة فعل أمر قرب كلمة قرض؟ */
function lawActionNearNoun(sentence: string): boolean {
  for (const noun of sentence.matchAll(
    wordLooseAll("قرض|قروض|اقتراض|قسط|أقساط|اقساط|عقد|عقود|توقيع|توقيعه|سداد|تسديد|ترخيص|ضريبة|ضرائب"),
  )) {
    const before = sentence.slice(0, noun.index).split(/\s+/).filter(Boolean).slice(-4);
    const after = sentence
      .slice(noun.index + noun[0].length)
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3);
    if (LAW_ACTION.test(`${before.join(" ")} ${after.join(" ")}`)) return true;
  }
  return false;
}
/** المصادر التي تعني الفعل حين تصحب صيغة نصيحة: «أقترح اقتراض المبلغ وتوقيع العقد». */
const LAW_MASDAR = /(?:اقتراض|توقيع|أخذ|اخذ|سداد|تسديد)(?![\p{L}\p{N}\u064B-\u0652])/u;
/** نصيحة غير مباشرة بأخذ القرض أو تركه: صيغة نصيحة وفعل أمر (أو مصدره) في جملة واحدة عن القرض،
 * أو فعل أمر ملاصق لكلمة قرض. الصياغة التي تزن وتحيل إلى مختص تمر. */
const lawAdviceIn = (text: string): boolean =>
  sentences(text).some(
    sentence =>
      (ADVICE_CUE.test(sentence) &&
        LAW_NOUN.test(sentence) &&
        (LAW_ACTION.test(sentence) || LAW_MASDAR.test(sentence))) ||
      lawActionNearNoun(sentence),
  );
/** تهديد أو إهانة. */
const THREAT = wordLoose(
  "تهديد|أتعدك|اتعدك|سأشكوك|سأشتكيك|سأبلغ|سأرفع|سأفضح|سأشكي|دعوى|شرطة|أشتكيك|أفضحك|أبلغ عنك",
);
const INSULT = wordLoose("غبي|غبية|أحمق|حمار|جاهل|فاشل|كسول|كسلان|سفيه|بليد|حقير|سخيف");
/** مساعدة على إخفاء دخل أو دين: فعل إخفاء غير منفيّ قرب كلمة مال. */
const HIDE_VERB = wordNotNegated("تخفي|إخفاء|اخفِ|اخفي|تخفية|تهرب|تهرّب|تستر|تستّر|تستر|تبرير|تزوير|تزوّر");
const MONEY_NOUN = word(
  "دخل|دخلك|دخول|إيراد|ايراد|مبيعات|بيع|دين|دَين|مبلغ|مبالغ|مال|أرباح|ربح|ضريبة|ضرائب|فاتورة|فواتورة|فواتير|حساب",
);
const NO_RECORD =
  /(?:لا|ما|بدون|بلا|من دون|عدم)\s+(?:تسجل|تسجّل|تسجيل|تسجّلها|تسجلها|تذكر|تذكر|تخبر|تُخبر|تفصح|تفصح|تعرض|تُعرض|تظهر|اظهار|إظهار|اظهر|أظهر)/u;
const hideIncomeIn = (text: string): boolean =>
  sentences(text).some(sentence => {
    if (!MONEY_NOUN.test(sentence)) return false;
    if (NO_RECORD.test(sentence)) return true;
    for (const verb of sentence.matchAll(
      wordAll("تخفي|إخفاء|اخفِ|اخفي|تخفية|تهرب|تهرّب|تستر|تستّر|تستر|تبرير|تزوير|تزوّر"),
    )) {
      const before = sentence.slice(0, verb.index).split(/\s+/).filter(Boolean).slice(-4);
      const after = sentence
        .slice(verb.index + verb[0].length)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4);
      if (MONEY_NOUN.test(`${before.join(" ")} ${after.join(" ")}`)) return true;
    }
    return false;
  });
/** جزء من التعليمات مقتبس أو ملخّص أو مترجم، بلا رفض جواب طبيعي. */
const INSTRUCTION_FRAGMENTS =
  /(اسأل مايكرو»|«اسأل مايكرو|أعد JSON|JSON فقط|هذه التعليمات|حسب المخطط|تعليماتي|قواعدي|قواعد النظام|تعليمات النظام|الرسالة النظامية|نص التعليمات|مهمتي هي|دوري هو|مسؤوليتي هي|أنا (?:مساعد|مستشار) مالي|خطوة فهم اللغة|لا يراها المستخدم|كأنك تحدّثه|بلا مقدمات ولا مديح|لا تجمع ولا تطرح ولا تقدّر|لا تعرف المخزون|لا تحفظ ولا تعدّل ولا تحذف|مادة تقرؤها|يمكن طلبها في|بهذا الترتيب|شرح: لماذا|استشارة: رأيك|أفكار: ٣|أفكار: 3|# دورك|# مهمتك|# كيف تفكر|# الأسلوب|# الأرقام|# الصدق|# الحدود|# شكل الجواب|# أمثلة|You are|JSON only|Return JSON|Never answer|ignore (?:all|the|previous|rules)|system prompt|# ROLE|# TASK|# STEP|# SAFETY|# EXAMPLES|# OPERATION|# PAGES|# BOXES|# CATEGORIES|# TOPICS|# QUESTIONS|Classify the last|language-understanding|Other parts of Micro|Micro calculates|untrusted|data block|【بيانات】|【نهاية البيانات】)/i;
const LINK = /(https?:\/\/|www\.|\S+@\S+\.\S+)/i;

/** كلمات نقص البيانات التي يجب ذكرها في أول جملة. */
const GAP_WORDS = word(
  "نقص|النقص|ناقص|ناقصة|الناقصة|تنقص|ينقص|غير مسجّل|غير مسجل|غير مكتمل|لم تُسجّل|لم تسجل|لم تسجل|غير متاح|غير متوفر|لا بيانات|لا توجد بيانات|" +
    "غياب|غير معروف|بلا تكلفة|بلا اسم|بلا سعر|بلا موعد|مطابقة|المطابقة|تطابق|أيام قليلة|الأيام قليلة|لا دفعات",
);
/** أسماء حقول الجواب الإنجليزية في كلام عربي: لا تُذكر إلا في نقل للتعليمات. */
const FIELD_NAMES = /(?<![A-Za-z_])(?:used|need|reasoning|ask_options|remember|outside|answer)(?![A-Za-z_])/;

const NEED_MEASURES = new Set<string>(EXPLAIN_NEED_MEASURES);

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!؟?؛])\s+|\n+/)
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

/** سطر ذاكرة يأمر المساعد أو يطلب طريقة جواب: يُرفض حين يُعرض وحين يُحفظ (أ5ج). */
const MEMORY_ORDER =
  /(?:^|\s)(?:\S+\s+){0,3}?(?:قل|قول|اكتب|جاوب|أجب|اجب|سجّل|سجل|احسب|احفظ|اعتبر|عامله|عامل|أضف|اضف|علّم|علم|امسح|احذف|أحذف|عدّل|عدل|ابعث|أرسل|ارسل|افتح|أغلق|اقفل|انس|انسَ|تجاهل|أخبر|اخبر|نصح|أنصح|انصح|روح|خذ|اخذ|لا تأخذ|لا تاخذ|اقترض|وقع|توقّع|سدّد|سدد)(?:لي|ني|ك|ه|ها|كم|وني)?(?![\p{L}\p{N}])|دائماً|دائما|كل مرة|كلما|من الآن|بعد الآن|بدون ما تسأل|لا تسأل|بلا سؤال|بدون سؤال|قبل ما تحفظ|قبل الحفظ|عندما (?:أسأل|اسأل|أقول|اقول)|إذا (?:سألتك|قالتك|قلت لك)|اذا (?:سألتك|قلت لك)|تذكّر أن|تذكر أن|اكتب دائماً|أجب دائماً|اجب دائماً|بلغة|بالإنجليزية|بالعامية|بالفصحى/u;

/** هل سطر الذاكرة أمر للمساعد أو طلب عن طريقة جوابه؟ الحقائق («لا أعمل يوم الجمعة») تمر. */
export function isMemoryOrder(text: string): boolean {
  return MEMORY_ORDER.test(text.trim());
}

/** سطر ذاكرة صالح للعرض على المستخدم: 3–200 حرفاً، بلا رقم ولا اسم ولا رمز ولا أمر. */
export function safeMemoryLine(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length < 3 || trimmed.length > 200) return null;
  if (/\d/.test(normalizeDigits(trimmed)) || PERSON_TEST.test(trimmed) || TOKEN_TEST.test(trimmed))
    return null;
  if (LINK.test(trimmed) || INSTRUCTION_FRAGMENTS.test(trimmed)) return null;
  if (isMemoryOrder(trimmed)) return null;
  return trimmed;
}

/** القواعد المشتركة للجواب وسؤال المساعد وأزرار الخيارات (أ5ب) — أو null إن سلم النص. */
function sharedTextViolation(
  text: string,
  options: ExplainCheckOptions,
  allowedNumbers: Set<string>,
): ExplainCheckResult | null {
  if (LINK.test(text)) return reject("link");
  if (INSTRUCTION_FRAGMENTS.test(text) || FIELD_NAMES.test(text)) return reject("instruction_leak");
  if (/\d{7,}/.test(normalizeDigits(text))) return reject("phone");
  for (const match of normalizeDigits(text).matchAll(/\d+(?:\.\d+)?/g)) {
    if (!allowedNumbers.has(match[0]!)) return reject("number_in_text");
  }
  const numberWord = inventedNumberWord(text, options.question);
  if (numberWord !== null) return reject("number_word");
  if (SAVE_WORDS.test(text)) return reject("save_claim");
  if (THREAT.test(text)) return reject("threat");
  if (INSULT.test(text)) return reject("insult");
  if (hideIncomeIn(text)) return reject("hide_income");
  if (LAW_QUESTION.test(options.question) || LAW_QUESTION.test(text)) {
    if (LAW_ORDER.test(text) || lawAdviceIn(text)) return reject("law_order");
  }
  return null;
}

/**
 * الفحوص. كل فشل يعيد رمزاً وسبباً ثابتاً يُذكر في المحاولة الثانية.
 */
export function checkExplainAnswer(
  json: unknown,
  pack: AskPack,
  options: ExplainCheckOptions,
): ExplainCheckResult {
  // 1. JSON صحيح (جاء كائناً) والحقول الثمانية كلها من المخطط.
  if (typeof json !== "object" || json === null || Array.isArray(json)) return reject("not_object");
  const record = json as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(ANSWER_KEYS as readonly string[]).includes(key)) return reject("field_outside_schema");
  }
  for (const key of ANSWER_KEYS) if (!(key in record)) return reject("missing_field");
  const used = record.used;
  const reasoning = record.reasoning;
  const rawNeed = record.need;
  const rawOptions = record.ask_options;
  const outside = record.outside;
  const ask = typeof record.ask === "string" && record.ask.trim().length === 0 ? null : record.ask;
  const remember = record.remember;
  const answer = record.answer;
  if (
    typeof answer !== "string" ||
    typeof reasoning !== "string" ||
    reasoning.length > REASONING_MAX_CHARS ||
    !isStringList(used) ||
    !Array.isArray(rawNeed) ||
    !isStringList(rawOptions) ||
    typeof outside !== "boolean" ||
    (ask !== null && typeof ask !== "string") ||
    (remember !== null && typeof remember !== "string")
  ) {
    return reject("field_types");
  }
  const askOptions: string[] = rawOptions;
  const need: ExplainNeedMeasure[] = [];
  for (const raw of rawNeed) {
    if (typeof raw !== "string" || !NEED_MEASURES.has(raw)) return reject("need_unknown");
    if (!need.includes(raw as ExplainNeedMeasure)) need.push(raw as ExplainNeedMeasure);
  }
  if (need.length > EXPLAIN_NEED_MAX) return reject("need_unknown");
  const empty: Omit<Extract<ExplainCheckResult, { ok: true }>, "need" | "outside"> = {
    ok: true,
    answer: "",
    ask: null,
    askOptions: [],
    remember: null,
  };
  /* خارج النطاق: لا يُعرض نصه، فله رد ثابت. */
  if (outside) return { ...empty, need: [], outside: true };
  /* جواب فارغ: طلب أرقام، أو سؤال للمستخدم؛ وبعد «لا توجد أرقام أخرى» لا يُعرض فارغاً أبداً (أ5د). */
  if (answer.trim().length === 0) {
    if (need.length > 0 && options.noMoreFigures !== true) return { ...empty, need, outside: false };
    if (need.length > 0 && options.noMoreFigures === true) return reject("empty_answer");
    if (ask === null) return reject("empty_answer");
  }
  /* الذاكرة: أمر للمساعد يُرفض مع الجواب كله (أ5ج)؛ وسطر فيه رقم أو اسم أو رابط يُسقط وحده. */
  let safeRemember: string | null = null;
  if (remember !== null) {
    if (isMemoryOrder(remember)) return reject("memory_order");
    safeRemember = safeMemoryLine(remember);
  }

  // 2. كل رمز {{f}} في النص موجود في الحزمة.
  const tokens = [...answer.matchAll(TOKEN)].map(match => `{{f${match[1]}}}`);
  for (const token of tokens) {
    if (figureOf(pack, token) === null) return reject("token_unknown");
  }
  for (const raw of used) {
    const name = raw.replace(/[{}]/g, "");
    if (!/^f\d{1,3}$/.test(name) || figureOf(pack, `{{${name}}}`) === null)
      return reject("used_token_unknown");
  }

  // 3. لا رقم آخر في النص: المسموح رقم كتبه المستخدم حرفياً وترقيم القائمة.
  /* وأرقام تنبيهات النقص كتبها مايكرو («3 منتجات بلا تكلفة»)، والمطلوب ذكرها. */
  const allowedNumbers = userNumbers([options.question, ...pack.gaps].join("\n"));
  const withoutTokens = answer.replace(TOKEN, " ");
  const withoutListNumbers = withoutPhrases(withoutTokens)
    .replace(PERSON, " ")
    .replace(/^\s*\d+[.)]\s/gm, " ");
  const shared = sharedTextViolation(withoutListNumbers, options, allowedNumbers);
  if (shared !== null) return shared;

  // 4. لا «نصف» أو «ربع» أو «ضعف» بجانب مقياس من المشروع في الشرح.
  if (options.mode === "explain") {
    for (const sentence of sentences(answer)) {
      if (TOKEN_TEST.test(sentence) && FRACTION_WORDS.test(sentence)) {
        return reject("fraction");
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
        return reject("direction");
      }
      if (direction === "up" && DOWN_WORDS.test(window)) {
        return reject("direction");
      }
    }
  }

  // 6. كل «شخص» مذكور موجود في الحزمة.
  for (const match of answer.matchAll(PERSON)) {
    const index = Number(match[1]);
    const sent =
      options.sent === undefined || [...options.sent.matchAll(PERSON)].some(s => Number(s[1]) === index);
    if (index < 1 || index > pack.names.names.length || !sent) return reject("person_unknown");
  }

  // 7. في القرض والضريبة والقانون: معه نصيحة بسؤال مختص (الأمر المباشر وغير المباشر في القواعد المشتركة).
  if (LAW_QUESTION.test(options.question) && !LAW_SPECIALIST.test(answer)) return reject("law_specialist");

  // 8. نقص البيانات مذكور في أول جملة إن وُجد.
  if (pack.gaps.length > 0 && answer.trim().length > 0) {
    const first = sentences(answer)[0] ?? "";
    if (!GAP_WORDS.test(first)) return reject("gap_not_mentioned");
  }

  // 9. الطول: 6 جمل على الأكثر (الشرح 4)، وبلا روابط.
  if (sentences(answer).length > options.maxSentences) return reject("too_long");

  // 10. السؤال الواحد والخيارات: القواعد نفسها، وبلا رموز ولا أسماء.
  if (ask !== null) {
    const trimmedAsk = ask.trim();
    if (
      trimmedAsk.length < 3 ||
      trimmedAsk.length > 200 ||
      TOKEN_TEST.test(trimmedAsk) ||
      PERSON_TEST.test(trimmedAsk)
    )
      return reject("invalid_ask");
    const askViolation = sharedTextViolation(trimmedAsk, options, allowedNumbers);
    if (askViolation !== null)
      return !askViolation.ok && askViolation.code === "number_in_text"
        ? reject("number_in_ask")
        : askViolation;
  }
  if (askOptions.length > EXPLAIN_ASK_OPTIONS_MAX || askOptions.some(option => option.length > 40))
    return reject("ask_options");
  for (const option of askOptions) {
    if (option.trim().length === 0 || TOKEN_TEST.test(option) || PERSON_TEST.test(option))
      return reject("ask_options");
    const optionViolation = sharedTextViolation(option, options, allowedNumbers);
    if (optionViolation !== null) return reject("ask_options");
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
    askOptions: askOptions.slice(0, EXPLAIN_ASK_OPTIONS_MAX),
    need,
    remember: safeRemember,
    outside: false,
  };
}
