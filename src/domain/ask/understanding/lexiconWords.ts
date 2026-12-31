/**
 * معجم الفهم (1): أدوات السؤال، والمال والصناديق، وأفعال العمليات — المواصفة §3.
 * كل مجموعة مرادفات لمعنى واحد، تُنظَّف بالتنظيف نفسه، وتُطابق مع «ال» والبادئة اللاصقة.
 * «|» تفصل المرادفات. العبارات المركّبة («لسا ما سلمتها»، «على الحساب») في phraseRules.
 */
import { normalizeArabic, stripClitic } from "./normalize.js";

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
  who: cleanedGroup("مين|منو|حدا|لمين|لمن"),
  why: cleanedGroup("ليش|ليه|لماذا|سبب"),
  what: cleanedGroup("شو|ايش|شنو|ايه|ماذا|كيف|شلون|ازاي"),
  when: cleanedGroup("ايمتي|متى|امتي"),
  where: cleanedGroup("وين|اين|فين"),
  which: cleanedGroup("اي|ايا|انو"),
  or: cleanedGroup("ولا|او|ام"),
  now: cleanedGroup("هلا|هسا|هسه|الحين|الان|حاليا"),
  compare: cleanedGroup("مقارنه|قارن|قارني|قارنها|بالمقارنه"),
  moreLess: cleanedGroup("اكثر|ازيد|اعلى|اكبر|احسن|اقل|انقص|ادنى|اصغر|اسوا|افضل|اكتير"),
  upDown: cleanedGroup("زاد|نزل|طلع|ارتفع|انخفض|بطلع|بنزل|نازل|طالع|بزيد|بيقل|يرتفع|ينخفض"),
  enough: cleanedGroup("لازم|يلزم|لا بد|محتاج|ينبغي|ضروري|يجب|بدي|بده|بدو"),
} as const;

/** المال والصناديق والدفع. */
export const MONEY = {
  money: cleanedGroup("مصاري|فلوس|ليرات|نقود|مال|مبلغ|مبالغ"),
  cash: cleanedGroup("كاش|نقد|نقدي|درج|صندوق|جيب|محفظه"),
  account: cleanedGroup("بنك|حساب|فيزا|كليك|تحويل"),
  personal: cleanedGroup("جيبي|جيبتي|جيبك|الخاص|الشخصي"),
  credit: cleanedGroup("بالدين|دين|عالدفتر|لبعدين|اجل"),
  balance: cleanedGroup("رصيد|رصيدي|بضل|ضايل|معي|عندي|ضايله"),
  paid: cleanedGroup("دفعت|دفع|مدفوع|دفعه|دفعات|مسدد|سدد|سددت|تسديد|دفعلي|سددلي|ادفعه|ادفع|بدفع"),
  received: cleanedGroup("قبضت|لميت|حصلت|رجعلي|دخل|دخلت|مقبوض|متحصل|استلمت|استلم|قبض|جابلي"),
  spent: cleanedGroup("صرفت|صرف|مصروف|مصاريف|مصروفات|انفقت|انفاق"),
  bought: cleanedGroup("اشتريت|جبت|شريت|اخذت|اشتري|شراء|اشترت|يشتري|اشترى"),
  sold: cleanedGroup("بعت|بيع|مبيعات|انباع|نباع|بيتبع|بيبيع|ببيع|مبيع|بيعي|مبيعاتي|ابيع"),
} as const;

/** أنواع العمليات بالكلمات. */
export const OPS = {
  order: cleanedGroup("طلب|طلبيه|طلبيات|اوردر|اوردرات|حجز|طلبات"),
  customer: cleanedGroup("زبون|زبونه|زباين|زبائن|عميل|عملاء"),
  supplier: cleanedGroup("مورد|موردين|موردي"),
  prepayment: cleanedGroup("عربون|عرابين|رعبون|مقدم|مقدمه|عربونات"),
  collected: cleanedGroup("لميت|حصيله|تحصيل|لمي|المحصل|رجعتلي|رجعولي|رجعلي|رجعوا"),
  paidDebt: cleanedGroup("وفيت|وفي"),
  withdrawal: cleanedGroup("سحبت|سحب|لنفسي|لالي|ليا|مصروف البيت|سحوبات|اخذت"),
  deposit: cleanedGroup("حطيت|حاطط|دخلت|ادخلت|اودعت|ايداع|راس مال|وديعه"),
  transfer: cleanedGroup("حولت|نقلت|نزلت|حوّلت"),
} as const;

const CLITIC_PREFIXES = ["وال", "بال", "كال", "فال", "لل", "هال", "عال", "و", "ب", "ل", "ك", "ف"];

/** الكلمة تطابق المجموعة مع «ال» والبادئة اللاصقة أو بدونهما: «بالكاش»، «وشهر». */
export function inGroup(words: ReadonlySet<string>, text: string): boolean {
  if (words.has(text)) return true;
  if (text.startsWith("ال") && words.has(text.slice(2))) return true;
  // «عالحساب» = على + الحساب.
  if (text.startsWith("عال") && words.has(text.slice(3, 5) === "ال" ? text.slice(5) : text.slice(3)))
    return true;
  const stripped = stripClitic(text);
  if (stripped !== text && words.has(stripped)) return true;
  for (const prefix of CLITIC_PREFIXES) {
    if (text.length > prefix.length + 1 && text.startsWith(prefix) && words.has(text.slice(prefix.length)))
      return true;
  }
  return false;
}
