/**
 * معجم الفهم — المواصفة §3. يجمع المجموعات ويجيب: هل الكلمة معروفة؟
 * الكلمة غير المعروفة (ليست في المعجم، ولا اسماً، ولا رقماً، ولا أداة) «غير مقروءة»،
 * ووجود كلمة مهمة غير مقروءة يعني `confident = false`.
 */
import { inGroup, Q, MONEY, OPS } from "./lexiconWords.js";
import { TOPIC, CATEGORIES } from "./lexiconTopics.js";
import { STOP, SMALLTALK, DANGER, EDIT, INTENT_WORDS, ADVICE_TOPICS } from "./lexiconMisc.js";

export {
  inGroup,
  Q,
  MONEY,
  OPS,
  TOPIC,
  CATEGORIES,
  STOP,
  SMALLTALK,
  DANGER,
  EDIT,
  INTENT_WORDS,
  ADVICE_TOPICS,
};

const ALL: ReadonlySet<string>[] = [
  ...Object.values(Q),
  ...Object.values(MONEY),
  ...Object.values(OPS),
  ...Object.values(TOPIC),
  ...CATEGORIES.map(entry => entry.words),
  STOP,
  ...Object.values(SMALLTALK),
  ...Object.values(DANGER),
  ...Object.values(EDIT),
  ...Object.values(INTENT_WORDS),
  ...Object.values(ADVICE_TOPICS),
];

/** كل مجموعة في المعجم: للبحث «أي مجموعة تطابق هذه الكلمة؟». */
export const ALL_GROUPS: readonly ReadonlySet<string>[] = ALL;

/** هل الكلمة معروفة في أي مجموعة، مع «ال» والبادئة اللاصقة؟ */
export function isKnownWord(word: string): boolean {
  // «وفي» (و + في) كلمة معروفة وإن لم تطابق فعل «وفى».
  if (STOP.has(word)) return true;
  return ALL.some(set => inGroup(set, word));
}

/** هل إحدى الكلمات تقع في المجموعة؟ */
export function anyIn(group: ReadonlySet<string>, words: readonly string[]): boolean {
  return words.some(word => inGroup(group, word));
}
