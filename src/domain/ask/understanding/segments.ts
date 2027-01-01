/**
 * تقسيم جملة التسجيل إلى عمليات: كل فعل عملية يبدأ جزءاً جديداً، وكل «و» يتبعها
 * رقم بعد رقم سابق يبدأ جزءاً جديداً من النوع نفسه.
 * «سجل مصروف 3 كهربا و 5 غاز كاش» جزآن، و«بعت ب 30 ودفعت كهربا 20 واخذت من سامر 10» ثلاثة.
 */
import { normalizeArabic, tokenizeArabic } from "./normalize.js";
import { inGroup } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { numberWordValue } from "./numberWords.js";
import { isDinar, isSubUnit } from "./currencies.js";
import { findCategory } from "./categories.js";
import { findNames } from "./names.js";

const PAID_VERBS = cleanedGroup("دفعت|دفعلي|سددلي|دفعتلي");
const RECORD_WORD = cleanedGroup("سجل|سجلي|سجلو");

export interface Segment {
  /** كلمات الجزء (بلا الترقيم). */
  words: string[];
  start: number;
  end: number;
}

/** أفعال العمليات بالماضي: تبدأ جزءاً جديداً. الأسماء («مصروف»، «مبيعات») لا تبدأ. */
const VERBS = cleanedGroup(
  "دفعت|صرفت|عبيت|شحنت|صلحت|طبعت|اشتريت|جبت|شريت|بعت|سحبت|حطيت|حولت|نزلت|نقلت|دخلت|ادخلت|اودعت|لميت|حصلت|قبضت|سددت|اخذت|اعطيت|عملت|رجعت|وفيت|سجلت|وصلني|وصلتني|بعتتلي|بعثلي|بعثتلي|عطاني|عطتني",
);

export function isRecordVerb(word: string): boolean {
  return inGroup(VERBS, word);
}

function isNumber(word: string): boolean {
  return /^\d/.test(word) || numberWordValue(word) !== null;
}

interface Scan {
  verbSeen: boolean;
  hasNumber: boolean;
}

/** «3 دنانير و 50 قرش»: مبلغ واحد بعملتين، لا رقم عملية جديدة. */
function smallerUnitAfter(words: readonly string[], index: number): boolean {
  return isSubUnit(words[index + 2]) && isDinar(words[index - 1]);
}

/** «ب 7 و نص»، «ب 12 والنص»: نصف المبلغ السابق لا رقم عملية جديدة. */
function halfAfter(word: string, next: string): boolean {
  return (word === "و" && /^نص/u.test(next)) || /^ونص/u.test(word) || /^والنص/u.test(word);
}

/** «و 5» بعد رقم: رقم عملية جديدة من النوع نفسه. */
function newNumber(words: readonly string[], index: number, next: string, scan: Scan): boolean {
  return (
    scan.verbSeen &&
    words[index] === "و" &&
    isNumber(next) &&
    scan.hasNumber &&
    !smallerUnitAfter(words, index) &&
    !halfAfter(words[index] ?? "", next)
  );
}

/** «بعت كيكة ب 5 وكنافة ب 8»: «و» قبل منتج معروف بعد رقم عملية ثانية من النوع نفسه. */
function newProduct(word: string, scan: Scan, products: readonly string[]): boolean {
  return (
    scan.verbSeen &&
    scan.hasNumber &&
    word.startsWith("و") &&
    word.length > 1 &&
    products.some(product => findNames([word], [product]).length > 0)
  );
}

/** فعل الدفع داخل بيع أو شراء («دفعتلي 30 كاش») مدفوع لا عملية جديدة، إلا إن تبعه نوع مصروف. */
function newVerb(word: string, words: readonly string[], index: number, scan: Scan): boolean {
  const paidVerb = inGroup(PAID_VERBS, word);
  const categoryLater = words.slice(index + 1).some(later => findCategory([later]) !== null);
  return scan.verbSeen && isRecordVerb(word) && !(paidVerb && !categoryLater);
}

/** هل تبدأ هنا عملية جديدة؟ فعل بعد فعل، أو «و» قبل رقم بعد رقم، أو «و» قبل منتج بعد رقم. */
function startsOperation(
  word: string,
  next: string,
  words: readonly string[],
  index: number,
  scan: Scan,
  products: readonly string[],
): boolean {
  return (
    newVerb(word, words, index, scan) ||
    newNumber(words, index, next, scan) ||
    newProduct(word, scan, products)
  );
}

/** أجزاء الجملة، كل جزء عملية. الجزء الأول يشمل ما قبل الفعل الأول (سياق مشترك). */
export function splitSegments(text: string, products: readonly string[] = []): Segment[] {
  const tokens = tokenizeArabic(normalizeArabic(text).text).filter(token =>
    /^[\p{Script=Arabic}\d]/u.test(token.text),
  );
  const words = tokens.map(token => token.text);
  const bounds: number[] = [0];
  const scan: Scan = { verbSeen: false, hasNumber: false };
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? "";
    if (startsOperation(word, words[index + 1] ?? "", words, index, scan, products)) {
      bounds.push(index);
      scan.hasNumber = false;
      continue;
    }
    if (isRecordVerb(word) || inGroup(RECORD_WORD, word)) scan.verbSeen = true;
    if (isNumber(word)) scan.hasNumber = true;
  }
  const starts = [...new Set(bounds)];
  return starts.map((start, position) => ({
    words: words.slice(start, starts[position + 1] ?? words.length),
    start,
    end: starts[position + 1] ?? words.length,
  }));
}
