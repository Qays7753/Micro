/**
 * أنواع المصروف بكلمات العامية — المواصفة §3. الكلمة الواحدة تحدد النوع،
 * وبعض الكلمات تخمّنه فقط («خلاط» معدات، «بضاعة» مواد، «عامل» رواتب) فتدخل في `guessed`.
 */
import { CATEGORIES } from "./lexicon.js";
import { inGroup } from "./lexiconWords.js";
import { cleanedGroup } from "./lexiconWords.js";

/** كلمات تحدد النوع تخميناً: تُقبل وتظهر معها «تأكّد منه». */
const GUESSED = cleanedGroup("خلاط|جهاز|اجهزه|الات|ماكينه|معدات|عدات|فرن|بضاعه|عامل|عمل");

export interface CategoryHit {
  category: string;
  index: number;
  guessed: boolean;
}

/** أول كلمة نوع مصروف في الكلمات. */
export function findCategory(words: readonly string[]): CategoryHit | null {
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? "";
    const entry = CATEGORIES.find(candidate => inGroup(candidate.words, word));
    if (!entry) continue;
    return { category: entry.category, index, guessed: inGroup(GUESSED, word) };
  }
  return null;
}
