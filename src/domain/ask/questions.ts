/**
 * الأسئلة الـ92 والأرقام التي يحتاجها كل سؤال (31/12/2026).
 *
 * المصدر الوحيد لربط السؤال بطلباته: الهاتف يرسلها إلى
 * POST /api/ask/figures، والمساعد الذكي يختار رقم السؤال من القائمة نفسها.
 * النصوص في docs/ask/spec-2026-12-31/1-TEXTS.md.
 *
 * `period` هنا الافتراضية؛ فترة ذكرها المستخدم تحل محلها. و`needs` يملؤها
 * الفهم في `filter` أو `params` قبل الإرسال.
 */
import type { AskFilter, AskGroupBy, AskMeasure, AskMeasureRequest, AskReportName } from "./contract.js";
import { ASK_QUESTIONS_PART_ONE } from "./questionsPartOne.js";
import { ASK_QUESTIONS_PART_TWO } from "./questionsPartTwo.js";

export type AskDefaultPeriod =
  | "today"
  | "this_week"
  | "this_month"
  | "rest_of_month"
  | "next_month"
  | "last_30_days"
  | "last_90_days"
  | "last_12_months"
  | "since_start";

export type AskQuestionNeed =
  | "category"
  | "personName"
  | "personOrOrder"
  | "productId"
  | "componentName"
  | "newPriceFils"
  | "markupCenti";

export type AskQuestionGroup =
  | "balance"
  | "profit"
  | "sales"
  | "expenses"
  | "receivables"
  | "payables"
  | "orders"
  | "products"
  | "people"
  | "owner"
  | "overview";

export type AskQuestionRequest =
  | {
      type: "measure";
      measure: AskMeasure;
      period?: AskDefaultPeriod;
      filter?: AskFilter;
      groupBy?: AskGroupBy;
      compare?: "previous";
      average?: "day";
      sort?: AskMeasureRequest["sort"];
      limit?: number;
    }
  | { type: "report"; report: AskReportName; period?: AskDefaultPeriod };

export interface AskQuestion {
  id: number;
  group: AskQuestionGroup;
  title: string;
  needs?: readonly AskQuestionNeed[];
  requests: readonly AskQuestionRequest[];
}

export const ASK_QUESTIONS: readonly AskQuestion[] = [...ASK_QUESTIONS_PART_ONE, ...ASK_QUESTIONS_PART_TWO];
