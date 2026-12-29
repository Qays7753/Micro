/**
 * #31 (المرحلة 2-ج — أمر المالك 26/12/2026): باب بيت «إجابات تدفق العودة» —
 * تخزين جلسة إجابات بطاقات العودة بعد الانقطاع (P-12/P-13) بمفتاح حدث
 * الانقطاع. باب البيت وفق R6 (STR-615): الصفحات تستورد من هنا حصرًا لا من
 * دواخل البيت.
 */
export {
  clearReviewAnswers,
  pruneReturnFlowAnswers,
  readReturnFlowAnswers,
  returnBalancesAnswersKey,
  returnOrdersAnswersKey,
  reviewAnswersKey,
  saveReturnFlowAnswers,
} from "./returnFlowAnswers.js";

export {
  isReviewReturnPath,
  savedAnswerOf,
  withSavedOperations,
  type ReviewSavedKind,
} from "./formReturn.js";
