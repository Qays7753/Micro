/**
 * نمط الجملة التي فهمها الذكاء قبل حفظها على الهاتف (المواصفة §2): الجملة بلا الأسماء
 * والمبالغ والتواريخ، فلا يُحفظ ما لا يجب أن يُحفظ منها، ويبقى القصد بكلماته.
 * الكود نقي: `today` مدخل.
 */
import type { AskNamesResponse } from "../contract.js";
import { readParts, wordsOf } from "./parts.js";

/** الكلمات الباقية (بتهجئة التنظيف) بعد حذف الأسماء والمنتجات والمكوّنات والمبالغ وأرقامها والفترات. */
export function sentencePattern(text: string, names: AskNamesResponse, today: string): string {
  const words = wordsOf(text);
  const parts = readParts(text, words, names, today);
  const category = parts.facts.categoryIndex ?? -1;
  const dropped = new Set([...parts.known].filter(index => index !== category));
  // حرف الجر قبل اسمٍ أو مبلغٍ محذوف يُحذف معه: «من رنا»، «لـ5».
  const beforeDropped = words.flatMap((word, index) =>
    PREPOSITIONS.has(word) && dropped.has(index + 1) && !dropped.has(index) ? [index] : [],
  );
  return words.filter((_, index) => !dropped.has(index) && !beforeDropped.includes(index)).join(" ");
}

const PREPOSITIONS = new Set(["من", "ل", "لل", "علي", "الي", "عن", "ب", "مع"]);
