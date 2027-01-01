/**
 * أزرار «اسأل مايكرو» المعتمدة (أمر الشاشة 31/12/2026 — DOC-079/WS-277): كل زر
 * بنصّه من 1-TEXTS.md إلى فعله — صفحة في مايكرو، أو سؤال يُجاب مباشرة، أو فعل
 * في الشاشة. دوال نقية؛ المتحكّم ينفّذ.
 */
import { BUTTON_PAGES, HOW_COMPUTED, SHOW_AMOUNTS } from "./askTexts";
import type { AskTurn } from "./askTurns";

/** زر يفتح صفحة في مايكرو، أو يسأل سؤالاً معتمداً مباشرة بعنوانه. */
export const BUTTON_QUESTIONS: Readonly<Record<string, string>> = {
  /* «المخزون: أعرض لك المنتجات الأكثر مبيعاً؟ [اعرضها]» */
  اعرضها: "ما المنتجات الأكثر مبيعاً؟",
  /* «أسعار المنافسين: أقارن لك سعرك بتكلفتك؟ [قارن]» */
  قارن: "ما المنتجات الأكثر ربحاً؟",
};

/** ما يفتحه الزر من صفحة: [افتحها] تفتح صفحة السطر نفسها، وباقي الأزرار مسارها الثابت. */
export function pageForButton(label: string, turn: AskTurn | undefined): string | undefined {
  if (turn?.who === "micro" && turn.kind === "line" && (label === "افتحها" || label === "افتح الصفحة")) {
    return turn.line.page;
  }
  return BUTTON_PAGES[label];
}

export const ACTION_LABELS = { howComputed: HOW_COMPUTED, showAmounts: SHOW_AMOUNTS } as const;
