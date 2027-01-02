/**
 * الأعداد بالكلمات — عامية وفصحى — من 0 إلى 99,999، ومعها «نص» و«ربع».
 * القيمة بألف الدينار (milli) دائماً: واحد = 1000، ونص = 500، ومية = 100000،
 * وألف = 1000000. حساب صحيح بلا تقريب.
 *
 * التركيب: «ميه وخمسه وسبعين ونص» = 175.5. المئة تُضرب بما قبلها («تلات ميه»)،
 * والألف يُضرب بما قبله («عشرين الف»)، والباقي يُجمع.
 */
import { normalizeArabic, tokenizeArabic, type Token } from "./normalize.js";

const UNITS: Record<string, number> = {
  صفر: 0,
  واحد: 1000,
  واحده: 1000,
  احد: 1000,
  احدى: 1000,
  اثنين: 2000,
  اثنا: 2000,
  اثنان: 2000,
  اثنتين: 2000,
  اثنتان: 2000,
  اثني: 2000,
  اثنتي: 2000,
  تلاته: 3000,
  ثلاثه: 3000,
  تلات: 3000,
  ثلاث: 3000,
  اربعه: 4000,
  اربع: 4000,
  خمسه: 5000,
  خمس: 5000,
  سته: 6000,
  ست: 6000,
  /* «بستى» و«بستي»: ستة بلهجة أردنية بعد البادئة. */
  ستى: 6000,
  ستي: 6000,
  سبعه: 7000,
  سبع: 7000,
  تمانيه: 8000,
  ثمانيه: 8000,
  تمنيه: 8000,
  تمان: 8000,
  ثمان: 8000,
  تسعه: 9000,
  تسع: 9000,
};
const TEENS: Record<string, number> = {
  عشر: 10_000,
  عشره: 10_000,
  حدعش: 11_000,
  احدعش: 11_000,
  احدعشر: 11_000,
  حداشر: 11_000,
  اثنعش: 12_000,
  اثنعشر: 12_000,
  تلتعش: 13_000,
  اربعتعش: 14_000,
  خمستعش: 15_000,
  ستعش: 16_000,
  سبتعش: 17_000,
  تمانتعش: 18_000,
  تمنتعش: 18_000,
  تمانتش: 18_000,
  تمنتش: 18_000,
  تستعش: 19_000,
  /* «تسعتعش» وعائلتها (أمر النسخة الثالثة 2/1/2027): صيغ العامية الأردنية للعدد 19
   * ولإخوته بالتاء والطاء، بلا راء وبها. تُنظَّف الكلمات قبل البحث فلا همزات. */
  تسعتعش: 19_000,
  تسعطعش: 19_000,
  تسعتشر: 19_000,
  تسعطشر: 19_000,
  تسعتش: 19_000,
  تسعطش: 19_000,
  تسعتاش: 19_000,
  تسعطاش: 19_000,
  اتنعش: 12_000,
  طنعش: 12_000,
  تلتعشر: 13_000,
  تلاتعش: 13_000,
  تلتش: 13_000,
  تلاتش: 13_000,
  اربعتشر: 14_000,
  اربعطعش: 14_000,
  اربعطشر: 14_000,
  خمستشر: 15_000,
  خمسطعش: 15_000,
  خمسطشر: 15_000,
  ستعشر: 16_000,
  ستطعش: 16_000,
  سبتعشر: 17_000,
  سبطعش: 17_000,
  سبطشر: 17_000,
};
const TENS: Record<string, number> = {
  عشرين: 20_000,
  عشرون: 20_000,
  تلاتين: 30_000,
  ثلاثين: 30_000,
  ثلاثون: 30_000,
  اربعين: 40_000,
  اربعون: 40_000,
  خمسين: 50_000,
  خمسون: 50_000,
  ستين: 60_000,
  ستون: 60_000,
  سبعين: 70_000,
  سبعون: 70_000,
  تمانين: 80_000,
  ثمانين: 80_000,
  تمانون: 80_000,
  ثمانون: 80_000,
  تسعين: 90_000,
  تسعون: 90_000,
};
const FRACTIONS: Record<string, number> = { نص: 500, نصف: 500, ربع: 250 };
const TWO_HUNDREDS: Record<string, number> = {
  ميتين: 200_000,
  مئتين: 200_000,
  ميتان: 200_000,
  مئتان: 200_000,
};
const TWO_THOUSANDS: Record<string, number> = { الفين: 2_000_000, الفان: 2_000_000 };
/** 100 بذاتها: تُضرب بما قبلها، أو تُضاف إن لم يسبقها عدد. */
const HUNDRED = 100_000;
/** 1000 بذاتها: تُضرب بما قبلها، أو تُضاف إن لم يسبقها عدد. */
const THOUSAND = 1_000_000;
const HUNDRED_BASES = new Set(["ميه", "ميت", "مئه", "مائه"]);
const THOUSAND_BASES = new Set(["الف", "الاف"]);

/** «خمسمائة» و«تلات ميه» الصيغ الملتصقة: كلمة الوحدة + مئة. */
const FUSED_HUNDREDS: Record<string, number> = {};
for (const [unit, value] of Object.entries(UNITS)) {
  if (value < 1000 || value > 9000) continue;
  for (const base of ["مائه", "مئه", "ميه", "مئة"]) {
    // المفتاح منظَّف كالنص: «خمسمائة» و«خمسمئة» صورتان للحرف نفسه بعد التنظيف.
    FUSED_HUNDREDS[normalizeArabic(`${unit}${base}`).text] = value * 100;
  }
}

const WORDS: Record<string, number> = {
  ...UNITS,
  ...TEENS,
  ...TENS,
  ...FRACTIONS,
  ...TWO_HUNDREDS,
  ...TWO_THOUSANDS,
  ...FUSED_HUNDREDS,
  ميه: HUNDRED,
  ميت: HUNDRED,
  مئه: HUNDRED,
  مائه: HUNDRED,
  الف: THOUSAND,
  الاف: THOUSAND,
};

/** بادئة لاصقة واحدة قبل كلمة عدد قصيرة: «ونص»، «بنص»، «وسبعين». */
// بلا «ل»: «لميت» (حصّلت) فعل لا عدد.
const SHORT_CLITICS = ["وال", "بال", "لل", "و", "ب", "ك", "ف"];
/** أسماء الأيام التي تبدأ بلفظ عدد: «الاحد» و«الاثنين» و«الاتنين» أيام لا أعداد. */
const DAY_LOOK_ALIKES = new Set(["الاحد", "الاحدى", "الاثنين", "الاتنين", "الاثنين", "السبت", "الجمعه"]);

/**
 * قيمة كلمة عدد، أو null. «الاحد» و«وحده» ليستا عدداً.
 * «ال» التعريف وبادئة واحدة تُنزعان قبل البحث: «الثلاثين» و«بالخمسين» و«والعشرين»
 * أعداد (أمر النسخة الثالثة 2/1/2027)؛ وأسماء الأيام التي تشبه الأعداد تبقى أياماً.
 */
/** الكلمة بعد نزع «ال» التعريف إن بقيت عدداً: «الثلاثين» ← «ثلاثين»؛ وإلا كما هي. */
function withoutArticle(word: string): string {
  if (!word.startsWith("ال") || word.length <= 3) return word;
  return WORDS[word.slice(2)] !== undefined ? word.slice(2) : word;
}

/** الكلمة بعد نزع بادئة لاصقة واحدة (و/ب/ك/ف/وال/بال/لل): «بالخمسين» ← «الخمسين»، «وسبعين» ← «سبعين». */
function withoutClitic(word: string): string | null {
  // «لميت» (حصّلت) فعل، فالبادئة «ل» لا تُنزع هنا.
  for (const prefix of SHORT_CLITICS) {
    if (word.length > prefix.length && word.startsWith(prefix)) return word.slice(prefix.length);
  }
  return null;
}

export function numberWordValue(word: string, depth = 0): number | null {
  const direct = WORDS[word];
  if (direct !== undefined) return direct;
  if (depth >= 2 || DAY_LOOK_ALIKES.has(word)) return null;
  const bare = withoutArticle(word);
  if (bare !== word) return numberWordValue(bare, depth + 1);
  // «ونص» و«بنص» أعداد.
  const unprefixed = withoutClitic(word);
  return unprefixed === null ? null : numberWordValue(unprefixed, depth + 1);
}

export interface NumberWords {
  /** القيمة بألف الدينار. */
  milli: number;
  /** فهرس أول رمز بعد العدد. */
  end: number;
}

interface Accumulator {
  total: number;
  current: number;
}

/** يضع كلمة عدد في مكانها: المئة تُضرب بما قبلها، والألف يُضرب بما قبله، والكبيرة تُضاف كاملة. */
function applyNumberWord(word: string, value: number, acc: Accumulator): void {
  if (HUNDRED_BASES.has(word)) {
    if (acc.current > 0 && acc.current < HUNDRED) acc.current *= 100;
    else {
      acc.total += acc.current + HUNDRED;
      acc.current = 0;
    }
    return;
  }
  if (THOUSAND_BASES.has(word)) {
    acc.total += acc.current > 0 ? acc.current * 1000 : THOUSAND;
    acc.current = 0;
    return;
  }
  if (value >= HUNDRED) {
    // «الفين» و«ميتين» و«خمسمائة»: ما بعدها يُبنى فوقها.
    acc.total += value;
    acc.current = 0;
    return;
  }
  acc.current += value;
}

/** يقرأ عدداً بالكلمات من الرمز `start`: كلمات عددية يصلها «و»، أو لا شيء. */
export function readNumberWords(tokens: readonly Token[], start: number): NumberWords | null {
  const acc: Accumulator = { total: 0, current: 0 };
  let count = 0;
  let index = start;
  while (index < tokens.length) {
    const word = tokens[index]?.text ?? "";
    const nextValue = numberWordValue(tokens[index + 1]?.text ?? "");
    if (word === "و" && index + 1 < tokens.length && nextValue !== null) {
      index += 1;
      continue;
    }
    const value = numberWordValue(word);
    if (value === null) break;
    count += 1;
    applyNumberWord(word, value, acc);
    index += 1;
  }
  return count === 0 ? null : { milli: acc.total + acc.current, end: index };
}

/** قيمة نص كله عدد بالكلمات، أو null إن بقي فيه ما ليس عدداً. */
export function numberWordsMilli(text: string): number | null {
  const tokens = tokenizeArabic(normalizeArabic(text).text);
  const read = readNumberWords(tokens, 0);
  return read && read.end === tokens.length ? read.milli : null;
}
