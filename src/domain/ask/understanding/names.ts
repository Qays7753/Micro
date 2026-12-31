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
        sameWord(words[start + offset] ?? "", part, offset === 0),
      );
      if (found) hits.push({ name, indexes: expected.map((_, offset) => start + offset) });
    }
  }
  return hits;
}

/** الكلمات التي دخلت في أسماء (حتى لا تُعدّ غير مقروءة). */
export function hitIndexes(hits: readonly NameHit[]): Set<number> {
  return new Set(hits.flatMap(hit => hit.indexes));
}
