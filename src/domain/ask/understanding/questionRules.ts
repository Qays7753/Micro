import { RULES_ONE } from "./questionRulesPartOne.js";
import { RULES_THREE } from "./questionRulesPartThree.js";
import { RULES_TWO } from "./questionRulesPartTwo.js";

/**
 * قواعد الأسئلة الـ92 — كل سؤال بمجموعات كلمات لازم أن تطابق كلها.
 * القاعدة الأكثر مجموعات هي الأخص؛ و«none» تستبعد القاعدة إن ظهرت إحدى كلماتها.
 * الكلمات من المعجم، وأسماء المنتجات والأشخاص تُمرَّر من أسماء المشروع.
 * القواعد نفسها في ثلاثة أجزاء ليبقى كل ملف صغيراً.
 */
export interface QuestionRule {
  id: number;
  /** مجموعات لازم تُطابق كلها كلمة في النص. */
  all: ReadonlySet<string>[];
  /** إن ظهرت كلمة من إحداها استُبعدت القاعدة. */
  none?: ReadonlySet<string>[];
}

export const QUESTION_RULES: readonly QuestionRule[] = [...RULES_ONE, ...RULES_TWO, ...RULES_THREE];
