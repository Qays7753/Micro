/**
 * تنظيف النص العربي — المواصفة docs/ask/spec-2026-12-31/2-UNDERSTANDING.md §1.
 *
 * حذف التشكيل والتطويل، وتوحيد أ إ آ ا وى ي وة ه، وتحويل ٠–٩ إلى 0–9،
 * وتوحيد علامات الترقيم العربية. الناتج خالص من الحركة، وكل حرف فيه يعرف
 * موضعه في النص الأصلي، حتى تشير الشاشة إلى الرقم كما كتبه المستخدم.
 *
 * الكود نقي: بلا شبكة ولا تخزين ولا ساعة.
 */
export interface NormalizedText {
  /** النص بعد التنظيف. */
  text: string;
  /** `origins[i]` موضع الحرف `text[i]` في النص الأصلي. */
  origins: number[];
}

export interface Token {
  text: string;
  /** الموضعان في النص المنظَّف `[start, end)`. */
  start: number;
  end: number;
}

/** حركة وتشكيل وتطويل: تُحذف كلها. */
const SKIPPED = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/u;
const WHITESPACE = /\s/u;

/** الأحرف التي تُوحَّد بصيغة واحدة. */
const LETTERS: Record<string, string> = {
  "\u0623": "\u0627",
  "\u0625": "\u0627",
  "\u0622": "\u0627",
  "\u0671": "\u0627",
  "\u0649": "\u064A",
  "\u0629": "\u0647",
  "\u06CC": "\u064A",
  "\u06A9": "\u0643",
  // الهمزة على الواو والياء تكتب بحرفها في العامية: «رائحة» = «رايحة»، «مؤخر» = «مؤخر».
  "\u0624": "\u0648",
  "\u0626": "\u064A",
};

/** الأرقام الهندية (الصيغتان) والفاصلة العشرية والألف والنسبة. */
const SYMBOLS: Record<string, string> = {
  "\u066B": ".",
  "\u066C": ",",
  "\u066A": "%",
  "\u060C": ",",
  "\u061B": ";",
  "\u061F": "?",
};

const ARABIC_DIGITS = "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669";
const EXTENDED_DIGITS = "\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9";
for (let digit = 0; digit <= 9; digit += 1) {
  SYMBOLS[ARABIC_DIGITS[digit] ?? ""] = String(digit);
  SYMBOLS[EXTENDED_DIGITS[digit] ?? ""] = String(digit);
}

/** ينظّف النص ويحتفظ بخريطة المواضع إلى الأصل. */
export function normalizeArabic(input: string): NormalizedText {
  const chars: string[] = [];
  const origins: number[] = [];
  let pendingSpace = false;
  let pendingOrigin = 0;
  let index = 0;
  for (const char of input) {
    const at = index;
    index += char.length;
    if (SKIPPED.test(char)) continue;
    if (WHITESPACE.test(char)) {
      if (chars.length > 0 && !pendingSpace) {
        pendingSpace = true;
        pendingOrigin = at;
      }
      continue;
    }
    if (pendingSpace) {
      chars.push(" ");
      origins.push(pendingOrigin);
      pendingSpace = false;
    }
    chars.push(SYMBOLS[char] ?? LETTERS[char] ?? char);
    origins.push(at);
  }
  return { text: chars.join(""), origins };
}

/** كلمة، أو رقم بفواصله، أو علامة ترقيم واحدة — بمواضعها في النص المنظَّف. */
const TOKEN_PATTERN = /[\p{Script=Arabic}\p{Script=Latin}]+|\d+(?:[.,:/-]\d+)*|\S/gu;

export function tokenizeArabic(normalized: string): Token[] {
  const tokens: Token[] = [];
  for (const match of normalized.matchAll(TOKEN_PATTERN)) {
    const start = match.index;
    tokens.push({ text: match[0], start, end: start + match[0].length });
  }
  return tokens;
}

/** البادئات التي تلتصق بالكلمة: و، ب، ل، ك، ف، وال، بال، لل، كال، فال. */
const CLITIC_PREFIXES = ["وبال", "ولل", "فبال", "وال", "بال", "كال", "فال", "لل", "و", "ب", "ل", "ك", "ف"];

/** نواة الكلمة بعد نزع البادئة اللاصقة إن وُجدت؛ الكلمة نفسها إن لم توجد.
 * النواة ثلاثة أحرف على الأقل، حتى لا تُنزع «ب» من «بعت» و«بيت». */
export function stripClitic(word: string): string {
  for (const prefix of CLITIC_PREFIXES) {
    if (word.length >= prefix.length + 3 && word.startsWith(prefix)) return word.slice(prefix.length);
  }
  return word;
}

/** الكلمة نفسها أو نواتها: للمطابقة في المعجم. */
export function matchesWord(word: string, entry: string): boolean {
  return word === entry || stripClitic(word) === entry;
}

/** يطابق الكلمة مع «ال» التعريف أيضاً؛ للأسماء والأفعال في المعجم. */
export function matchesLexeme(word: string, entry: string): boolean {
  if (matchesWord(word, entry)) return true;
  const stripped = stripClitic(word);
  return stripped.length > 3 && stripped.startsWith("ال") && stripped.slice(2) === entry;
}
