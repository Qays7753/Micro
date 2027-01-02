/**
 * M5.1 (IMPACT §12 — «Presentation (عميل)»): باب طبقة عرض مانج — تنسيق
 * الإدخال المالي (moneyInput) وتنسيق العرض المشترك (display: التواريخ
 * والعمر والاستيفاء). كل مبلغ **معروض** يأتي نصًا جاهزًا من الخادم؛ هذا
 * الباب لا يحمل أي معادلة من §8 أبدًا.
 */
export {
  MANAGE_FILS_PER_JOD,
  parseJodInputToFils,
  jodInputText,
  jodSignedAmountText,
  jodDashboardAmount,
} from "./moneyInput.js";
export {
  fill,
  figureText,
  formatDateR21,
  formatMonthR21,
  ageTextR19,
  profitComparisonDaysText,
  nextLocalDate,
  weekStartAnchor,
  shiftLocalDate,
} from "./display.js";
export { manageErrorText } from "./errorText.js";
/* أمر أساس القالب 2/1/2027 (البند 4): سطر الأثر من أثر الخادم. */
export { boxesAfterDetail, compactEffectLine, effectLines, saleRemainingDetail } from "./effectText.js";
