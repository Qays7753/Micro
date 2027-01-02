/**
 * معجم الفهم (1): أدوات السؤال، والمال والصناديق، وأفعال العمليات — المواصفة §3.
 * كل مجموعة مرادفات لمعنى واحد، تُنظَّف بالتنظيف نفسه، وتُطابق مع «ال» والبادئة اللاصقة.
 * «|» تفصل المرادفات. العبارات المركّبة («لسا ما سلمتها»، «على الحساب») في phraseRules.
 */
import { normalizeArabic, stripClitic } from "./normalize.js";
import { numberWordValue } from "./numberWords.js";

export function cleanedGroup(group: string): ReadonlySet<string> {
  return new Set(
    group
      .split("|")
      .map(word => normalizeArabic(word).text.trim())
      .filter(word => word.length > 0),
  );
}

/** أدوات السؤال والعطف. */
export const Q = {
  howMuch: cleanedGroup("كم|قديش|قداش|قدس|شقد|كام|قده"),
  who: cleanedGroup("مين|ممن|منو|حدا|لمين|لمن|منين|منين|لحدي|لحدى|لحدا"),
  why: cleanedGroup("ليش|ليه|لماذا|سبب|خلى|خلي"),
  what: cleanedGroup("شو|ايش|شنو|ايه|ماذا|كيف|شلون|ازاي|وش|هل"),
  when: cleanedGroup("ايمتي|متى|امتي"),
  where: cleanedGroup("وين|اين|فين"),
  which: cleanedGroup("اي|ايا|انو"),
  or: cleanedGroup("ولا|او|ام"),
  now: cleanedGroup("هلا|هسا|هسه|الحين|الان|حاليا"),
  compare: cleanedGroup("مقارنه|قارن|قارني|قارنها|بالمقارنه"),
  moreLess: cleanedGroup(
    "اكثر|اكتر|ازيد|اعلى|اكبر|احسن|اقل|انقص|ادنى|اصغر|اسوا|افضل|اكتير|أعلى|أكبر|أقل|اغلى|أغلى|الاغلى|عالي|عاليه|كبير|كبيره|أكثر|أكتر",
  ),
  upDown: cleanedGroup(
    "زاد|نزل|طلع|ارتفع|انخفض|بطلع|بنزل|نازل|طالع|بزيد|بيقل|يرتفع|ينخفض|ينزل|يطلع|يزيد|ينقص|نزول|ارتفاع|انخفاض|نازله|طالعه|بتزيد|بتنقص|بتقل|رايحه|توجه|اتجاه",
  ),
  enough: cleanedGroup("لازم|يلزم|لا بد|محتاج|ينبغي|ضروري|يجب|بدي|بده|بدو"),
} as const;

/** المال والصناديق والدفع. */
export const MONEY = {
  money: cleanedGroup("مصاري|فلوس|ليرات|نقود|مال|مبلغ|مبالغ|مصاريحي|مصاريحك|مصاريحنا|المبلغ|المبالغ"),
  cash: cleanedGroup("كاش|نقد|نقدي|نقدا|درج|صندوق|جيب|محفظه"),
  account: cleanedGroup("بنك|حساب|فيزا|كليك|تحويل|مصرف"),
  personal: cleanedGroup("جيبي|جيبتي|جيبك|الخاص|الشخصي|مالي"),
  credit: cleanedGroup("بالدين|دين|عالدفتر|لبعدين|اجل"),
  balance: cleanedGroup("رصيد|رصيدي|بضل|ضايل|معي|عندي|ضايله"),
  paid: cleanedGroup(
    "دفعت|دفع|مدفوع|دفعه|دفعات|مسدد|سدد|سددت|تسديد|دفعلي|سددلي|ادفعه|ادفع|بدفع|المدفوع|المدفوعات|اسدد|اسددت|خارج|الخارج|الخارجه|الخارجة|خارجه|خرج|خرجت|راح|راحت|طلع|طلعت|بيدفع|بيدفعه|بيدفعها|دفعوا|دفعو|دفعها|دفعته|دفعتها|سدت|سدتها|سدتهم|اندفعت|اندفع|دفعا|مسددات",
  ),
  received: cleanedGroup(
    "قبضت|لميت|حصلت|رجعلي|دخل|دخلت|داخل|مقبوض|متحصل|استلمت|استلم|قبض|جابلي|وصلني|وصلتني|بعتتلي|بعثلي|بعثتلي|عطاني|عطتني|الم|اجاني|جاني|جتني|اجتني|جتلي|اجتلي|جا|جت|جات|جاي|جاب|جابت|المقبوض|المقبوضات|الداخل|الداخله|الداخلة|داخله|جاتني|جاتلي",
  ),
  spent: cleanedGroup(
    "صرفت|صرف|عبيت|شحنت|صلحت|طبعت|مصروف|مصاريف|مصروفات|انفقت|انفاق|نفقات|نفقه|بصرف|بصرفه|بصرفها|بصرفو|بمشي|امشي",
  ),
  // «اخذ» المجرّدة ليست هنا: «اخذ سامر 10» غامضة (أخذ منه؟ سحب؟) فلا تُخمَّن مصروفاً ولا بيعاً.
  bought: cleanedGroup(
    "اشتريت|جبت|شريت|اخذت|اشتري|شراء|اشترت|يشتري|اشترى|بياخذ|ياخذ|اشتراه|اشترتها|اشتريات|جابت|جاب|جابتها|جابوا|بياخد|ياخد|باخد|اخد|ياخدون|بياخدوا",
  ),
  sold: cleanedGroup(
    "بعت|بيع|مبيعات|انباع|نباع|بيتبع|بيبيع|ببيع|مبيع|بيعي|مبيعاتي|ابيع|بعتاه|بيعت|الغاءات|بعنا|بيعنا|نبعنا|انباعت|بيعتت",
  ),
} as const;

/** أنواع العمليات بالكلمات. */
export const OPS = {
  order: cleanedGroup(
    "طلب|طلبيه|طلبيات|اوردر|اوردرات|حجز|طلبات|يطلب|يطلبوا|يطلبون|طلبوا|بطلب|بتطلب|يحجز|بحجز",
  ),
  customer: cleanedGroup("زبون|زبونه|زباين|زبائن|عميل|عملاء|زبونا"),
  supplier: cleanedGroup("مورد|موردين|موردي"),
  prepayment: cleanedGroup("عربون|عرابين|رعبون|مقدم|مقدمه|مقدمات|عربونات|العربون"),
  collected: cleanedGroup(
    "لميت|حصيله|تحصيل|لمي|المحصل|رجعتلي|رجعولي|رجعلي|رجعوا|لمني|لمنيت|قبضت|قبض|حصلت|تحصلت|استحصلت|حصلة",
  ),
  paidDebt: cleanedGroup("وفيت|وفي"),
  // «بيت» ليست هنا: «أجار البيت» مصروف، و«مصروف البيت» و«سحبت للبيت» سحب بعبارتهما في `drafts`.
  withdrawal: cleanedGroup("سحبت|سحب|لنفسي|لالي|ليا|سحوبات|اخذت|اخدت"),
  deposit: cleanedGroup("حطيت|حاطط|دخلت|ادخلت|اودعت|ايداع|راس|راس مال|وديعه|زرعت|زرع|ايداعات|الايداعات"),
  // «حوالي 10» ظرف تقريب لا فعل تحويل؛ وأمر التحويل «حوّلي 50 من الكاش للحساب» يُفهم في `transferImperative`.
  transfer: cleanedGroup("حولت|نقلت|نزلت|حوّلت|حولوها|حولها|حولني|حوليت"),
} as const;

const CLITIC_PREFIXES = [
  "وبال",
  "ولل",
  "فبال",
  "وال",
  "بال",
  "كال",
  "فال",
  "لل",
  "هال",
  "عال",
  "و",
  "ب",
  "ل",
  "ك",
  "ف",
];

/** حروف الضمائر التي تتصل بآخر الفعل أو الاسم: «بعتها»، «اشتريته»، «مصاريفي». */
const SUFFIXES = [
  "هما",
  "هم",
  "هن",
  "ها",
  "لي",
  "له",
  "لها",
  "لهم",
  "نا",
  "ني",
  "كم",
  "كن",
  "ك",
  "ت",
  "ه",
  "ي",
];
/** «وفي» حرف عطف مع حرف جر، وليست الفعل «وفى»؛ وكذا «ومن» و«وعلى». */
const PREPOSITIONS = new Set([
  "في",
  "من",
  "على",
  "علي",
  "عن",
  "الى",
  "الي",
  "مع",
  "بس",
  "لان",
  "لانه",
  "اذا",
  "حتى",
  "اما",
  "لكن",
]);

/** الكلمة نفسها في المجموعة، أو نواتها بعد «ال» أو البادئة اللاصقة. */
function stemInGroup(words: ReadonlySet<string>, text: string): boolean {
  if (words.has(text)) return true;
  // «ال» التعريف على كلمة من حرفين فأكثر: «الو» ليست «و».
  if (text.startsWith("ال") && text.length > 3 && words.has(text.slice(2))) return true;
  // «مصروفاً» بلا تنوين تُكتب «مصروفا»: الألف الأخيرة تنوين لا جزء من الكلمة.
  if (text.endsWith("ا") && words.has(text.slice(0, -1))) return true;
  // «عالحساب» = على + الحساب.
  if (text.startsWith("عال") && words.has(text.slice(3, 5) === "ال" ? text.slice(5) : text.slice(3)))
    return true;
  const stripped = stripClitic(text);
  if (stripped !== text && words.has(stripped)) return true;
  return CLITIC_PREFIXES.some(
    prefix =>
      text.length > prefix.length + 1 && text.startsWith(prefix) && words.has(text.slice(prefix.length)),
  );
}

/** الكلمة أو نواتها بعد «ال»، بلا بادئة لاصقة. */
function bareInGroup(words: ReadonlySet<string>, text: string): boolean {
  return words.has(text) || (text.startsWith("ال") && text.length > 3 && words.has(text.slice(2)));
}

/** النوات بعد نزع ضمير متصل أو اثنين: «سلمتها» ← «سلمت» ← «سلم». */
function suffixStems(text: string, depth: number): string[] {
  if (depth === 0) return [];
  return SUFFIXES.filter(suffix => text.length - suffix.length >= 3 && text.endsWith(suffix)).flatMap(
    suffix => {
      const stem = text.slice(0, -suffix.length);
      return [stem, ...suffixStems(stem, depth - 1)];
    },
  );
}

/** الكلمة مع ضمير المتصل أو بدونه، بلا نزع البادئة اللاصقة: «بطلع» (سيخرج) ليست «طلع» (خرج). */
export function inGroupBare(words: ReadonlySet<string>, text: string): boolean {
  // تُجرَّب كل الضمائر: «زبائني» تنتهي بـ«ني» و«ي»، ونواتها «زبائن».
  return [text, ...suffixStems(text, 2)].some(stem => bareInGroup(words, stem));
}

/** الكلمة تطابق المجموعة مع «ال» والبادئة اللاصقة وضمير المتصل أو بدونها. */
export function inGroup(words: ReadonlySet<string>, text: string): boolean {
  if (text.length >= 3 && text.startsWith("و") && PREPOSITIONS.has(text.slice(1))) return false;
  // كلمة عدد («الفين» ألفان) لا تُنزع «ال» منها ولا تُطابق بنواتها: ليست «فين».
  if (numberWordValue(text) !== null) return words.has(text);
  if (stemInGroup(words, text)) return true;
  return inGroupBare(words, text);
}
