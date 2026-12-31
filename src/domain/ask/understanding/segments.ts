/**
 * تقسيم جملة التسجيل إلى عمليات: كل فعل عملية يبدأ جزءاً جديداً، وكل «و» يتبعها
 * رقم بعد رقم سابق يبدأ جزءاً جديداً من النوع نفسه.
 * «سجل مصروف 3 كهربا و 5 غاز كاش» جزآن، و«بعت ب 30 ودفعت كهربا 20 واخذت من سامر 10» ثلاثة.
 */
import { normalizeArabic, tokenizeArabic } from "./normalize.js";
import { inGroup } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { numberWordValue } from "./numberWords.js";
import { findCategory } from "./categories.js";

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
  "دفعت|صرفت|اشتريت|جبت|شريت|بعت|سحبت|حطيت|حولت|نزلت|نقلت|دخلت|ادخلت|اودعت|لميت|حصلت|قبضت|سددت|اخذت|اعطيت|عملت|رجعت|وفيت|سجلت",
);

export function isRecordVerb(word: string): boolean {
  return inGroup(VERBS, word);
}

function isNumber(word: string): boolean {
  return /^\d/.test(word) || numberWordValue(word) !== null;
}

/** أجزاء الجملة، كل جزء عملية. الجزء الأول يشمل ما قبل الفعل الأول (سياق مشترك). */
export function splitSegments(text: string): Segment[] {
  const tokens = tokenizeArabic(normalizeArabic(text).text).filter(token =>
    /^[\p{Script=Arabic}\d]/u.test(token.text),
  );
  const words = tokens.map(token => token.text);
  const bounds: number[] = [0];
  let hasNumber = false;
  let verbSeen = false;
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? "";
    const next = words[index + 1] ?? "";
    // فعل الدفع داخل بيع أو شراء («دفعتلي 30 كاش») مدفوع لا عملية جديدة، إلا إن تبعه نوع مصروف.
    const paidVerb = inGroup(PAID_VERBS, word);
    const categoryLater = words.slice(index + 1).some(later => findCategory([later]) !== null);
    if (verbSeen && isRecordVerb(word) && !(paidVerb && !categoryLater)) {
      bounds.push(index);
      hasNumber = false;
      continue;
    }
    if (verbSeen && word === "و" && isNumber(next) && hasNumber) {
      bounds.push(index);
      hasNumber = false;
      continue;
    }
    if (isRecordVerb(word) || inGroup(RECORD_WORD, word)) verbSeen = true;
    if (isNumber(word)) hasNumber = true;
  }
  const starts = [...new Set(bounds)];
  return starts.map((start, position) => {
    const end = starts[position + 1] ?? words.length;
    return { words: words.slice(start, end), start, end };
  });
}
