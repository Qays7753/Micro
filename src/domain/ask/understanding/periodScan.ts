/**
 * أدوات مسح الفترات: الوصول إلى الكلمات، ومطابقة المعجم مع «ال» والبادئات اللاصقة،
 * وقراءة الأعداد والسنة والاتجاه («الماضي»، «الجاي»، «اللي فات»، «الي قبل»).
 */
import type { AskPeriod } from "../contract.js";
import type { Token } from "./normalize.js";
import { numberWordValue } from "./numberWords.js";
import { BEFORE_WORDS, FUTURE_WORDS, PASSED_WORDS, PAST_WORDS, THAT_PASSED } from "./periodWords.js";

export interface Scanner {
  tokens: readonly Token[];
  today: string;
  dayMode: "past" | "future";
}

export type Direction = "past" | "future" | null;

export interface MatchSpan {
  period: AskPeriod;
  approximate?: boolean;
  yearKnown?: boolean;
  /** «نفس الشهر السنة الماضية»: مقارنة بالفترة نفسها قبل سنة. */
  sameLastYear?: boolean;
}

export interface Match {
  spans: MatchSpan[];
  /** فهرس أول رمز بعد التعبير. */
  next: number;
}

const CLITIC_PREFIXES = ["وال", "بال", "كال", "فال", "لل", "هال", "وب", "ول", "فل", "و", "ب", "ل", "ك", "ف"];

export function word(s: Scanner, index: number): string | null {
  return s.tokens[index]?.text ?? null;
}

/** الكلمة تطابق واحدة من المجموعة، مع «ال» أو بادئة لاصقة أو بدونهما: «بشهر»، «وهالشهر». */
export function is(words: ReadonlySet<string>, text: string | null): boolean {
  if (text === null) return false;
  if (words.has(text)) return true;
  for (const entry of words) {
    if (entry.length < 3 || !text.endsWith(entry)) continue;
    const prefix = text.slice(0, text.length - entry.length);
    if (prefix === "ال" || CLITIC_PREFIXES.includes(prefix)) return true;
  }
  return false;
}

export function at(s: Scanner, index: number, words: ReadonlySet<string>): boolean {
  return is(words, word(s, index));
}

/** عدد صحيح مكتوب بالأرقام أو بالكلمات، أو null. */
export function numberAt(s: Scanner, index: number): number | null {
  const text = word(s, index);
  if (text === null) return null;
  if (/^\d{1,3}$/.test(text)) return Number(text);
  const value = numberWordValue(text);
  return value !== null && value % 1000 === 0 ? value / 1000 : null;
}

/** سنة بأربعة أرقام (2000–2100)، أو null. */
export function yearAt(s: Scanner, index: number): number | null {
  const text = word(s, index);
  if (text === null || !/^\d{4}$/.test(text)) return null;
  const year = Number(text);
  return year >= 2000 && year <= 2100 ? year : null;
}

/** الاتجاه بعد كلمة: «الماضي»، أو «الجاي»، أو «اللي فات»، أو «الي قبل». */
export function directionAt(s: Scanner, index: number): { direction: Direction; next: number } {
  if (at(s, index, PAST_WORDS)) return { direction: "past", next: index + 1 };
  if (at(s, index, FUTURE_WORDS)) return { direction: "future", next: index + 1 };
  const passed = at(s, index + 1, PASSED_WORDS) || at(s, index + 1, BEFORE_WORDS);
  if (passed && at(s, index, THAT_PASSED)) return { direction: "past", next: index + 2 };
  return { direction: null, next: index };
}

export function match(
  first: number,
  next: number,
  period: AskPeriod,
  extra?: Omit<MatchSpan, "period">,
): Match {
  return { next, spans: [{ period, ...extra }] };
}
