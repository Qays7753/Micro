/** باب «اسأل مايكرو» الوحيد: `@micro-domain/ask`. */
export * from "./contract.js";
export * from "./conversation.js";
export {
  ASK_QUESTIONS,
  type AskDefaultPeriod,
  type AskQuestion,
  type AskQuestionGroup,
  type AskQuestionNeed,
  type AskQuestionRequest,
} from "./questions.js";

/* فهم الكلام — أمر 31/12/2026 (ف1: التنظيف وقارئ المبالغ). */
export {
  readAmounts,
  normalizeArabic,
  type NumberMention,
  type NumberKind,
  type ReadAmountsOptions,
} from "./understanding/index.js";
