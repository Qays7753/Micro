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

/* فهم الكلام — أمر 31/12/2026 (ف1 التنظيف والمبالغ، ف2 الفترات، ف3 القصد والأجزاء، ف5 التخطيط). */
export {
  readAmounts,
  normalizeArabic,
  defaultPeriod,
  planQuestion,
  planRequests,
  readPeriods,
  understandMessage,
  type AskLastAnswer,
  type NumberMention,
  type NumberKind,
  type PeriodReading,
  type ReadAmountsOptions,
  type ReadPeriodsOptions,
  type AskPlan,
  type UnderstandInput,
} from "./understanding/index.js";
