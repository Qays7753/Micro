/**
 * مطابقة الأسماء والمنتجات والمكوّنات بعد التنظيف.
 * الاسم يطابق كلماته المتتالية في النص، مع «ال» والبادئة اللاصقة على كلمته الأولى.
 * اسم واحد يطابق أكثر من شخص يُعيد كلهم: القرار للسؤال القصير (`which_person`).
 */
import { normalizeArabic } from "./normalize.js";

export interface NameHit {
  /** الاسم كما هو مسجّل في مايكرو. */
  name: string;
  /** فهارس كلمات الاسم في النص. */
  indexes: number[];
}

function nameTokens(name: string): string[] {
  return normalizeArabic(name).text.split(" ").filter(Boolean);
}

/** «ال» اختيارية على كل كلمة من الاسم: «طحين» و«الطحين» اسم واحد، و«علبة بقلاوة» هي «علبة البقلاوة». */
function bare(word: string): string {
  return word.startsWith("ال") && word.length > 3 ? word.slice(2) : word;
}

const CLITICS = ["وال", "بال", "لل", "كال", "فال", "و", "ب", "ل", "ك", "ف"];

function sameWord(token: string, expected: string): boolean {
  if (bare(token) === bare(expected)) return true;
  // بادئة لاصقة واحدة: «ورنا»، «بكيكة»، «للكنافة».
  return CLITICS.some(
    prefix =>
      token.length > prefix.length &&
      token.startsWith(prefix) &&
      bare(token.slice(prefix.length)) === bare(expected),
  );
}

/** كل اسم من القائمة وُجد في الكلمات، بأطول ظهور أولاً. */
export function findNames(words: readonly string[], names: readonly string[]): NameHit[] {
  const hits: NameHit[] = [];
  for (const name of names) {
    const expected = nameTokens(name);
    if (expected.length === 0) continue;
    for (let start = 0; start + expected.length <= words.length; start += 1) {
      const found = expected.every((part, offset) =>
        offset === 0 ? sameFirst(words[start] ?? "", part) : sameWord(words[start + offset] ?? "", part),
      );
      if (found) hits.push({ name, indexes: expected.map((_, offset) => start + offset) });
    }
  }
  // الأطول يغلب: «رنا الحسن» شخص واحد، لا «رنا» و«رنا الحسن».
  return hits.filter(
    hit =>
      !hits.some(
        other =>
          other.indexes.length > hit.indexes.length &&
          hit.indexes.every(index => other.indexes.includes(index)),
      ),
  );
}

/** المثنى: «كيكتين» من «كيكة»، و«صحنين» من «صحن». */
export function isDualOf(word: string, name: string): boolean {
  const part = nameTokens(name)[0] ?? "";
  if (part.length < 3) return false;
  const dual = part.endsWith("ه") ? `${part.slice(0, -1)}تين` : `${part}ين`;
  return sameWord(word, dual);
}

/** الكلمة الأولى تقبل بادئتين معاً: «ولرنا»، «وبالكيكة». */
function sameFirst(word: string, part: string): boolean {
  if (sameWord(word, part)) return true;
  // الجمع: «كيكات» جمع «كيكة»، و«علبات» جمع «علبة».
  if (word.length > 3 && part.length > 3 && word === `${part.slice(0, -1)}ات`) return true;
  if (word.length > 3 && word === `${part}ات`) return true;
  if (isDualOf(word, part)) return true;
  const clitic = word.match(/^(ول|فل|ولل|فلل|وبال|فبال)(.*)$/u);
  return clitic !== null && sameWord(clitic[2] ?? "", part) && (clitic[2] ?? "").length > 2;
}

/** الكلمات التي دخلت في أسماء (حتى لا تُعدّ غير مقروءة). */
export function hitIndexes(hits: readonly NameHit[]): Set<number> {
  return new Set(hits.flatMap(hit => hit.indexes));
}
