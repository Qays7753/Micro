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

function sameWord(token: string, expected: string, isFirst: boolean): boolean {
  if (token === expected) return true;
  if (!isFirst) return false;
  if (token.startsWith("ال") && token.slice(2) === expected) return true;
  for (const prefix of ["وال", "بال", "لل", "كال", "فال", "و", "ب", "ل", "ك", "ف"]) {
    if (token.length > prefix.length && token.slice(0, prefix.length) === prefix) {
      const rest = token.slice(prefix.length);
      if (rest === expected || (rest.startsWith("ال") && rest.slice(2) === expected)) return true;
    }
  }
  return false;
}

/** كل اسم من القائمة وُجد في الكلمات، بأطول ظهور أولاً. */
export function findNames(words: readonly string[], names: readonly string[]): NameHit[] {
  const hits: NameHit[] = [];
  for (const name of names) {
    const expected = nameTokens(name);
    if (expected.length === 0) continue;
    for (let start = 0; start + expected.length <= words.length; start += 1) {
      const found = expected.every((part, offset) =>
        offset === 0
          ? sameFirst(words[start + offset] ?? "", part)
          : sameWord(words[start + offset] ?? "", part, false),
      );
      if (found) hits.push({ name, indexes: expected.map((_, offset) => start + offset) });
    }
  }
  return hits;
}

/** الكلمة الأولى تقبل البادئة اللاصقة قبل «ال» أو قبل الاسم: «للكنافة»، «بكيكة»، «ولرنا». */
function sameFirst(word: string, part: string): boolean {
  if (sameWord(word, part, true)) return true;
  // الجمع: «كيكات» جمع «كيكة»، و«علبات» جمع «علبة».
  if (word.length > 3 && part.length > 3 && word === `${part.slice(0, -1)}ات`) return true;
  if (word.length > 3 && word === `${part}ات`) return true;
  const clitic = word.match(/^(ولل|بال|وال|فل|ول|كال|فال|لل|ل|ب|و|ف|ك)(.*)$/u);
  return clitic !== null && sameWord(clitic[2] ?? "", part, true) && (clitic[2] ?? "").length > 2;
}

/** الكلمات التي دخلت في أسماء (حتى لا تُعدّ غير مقروءة). */
export function hitIndexes(hits: readonly NameHit[]): Set<number> {
  return new Set(hits.flatMap(hit => hit.indexes));
}
