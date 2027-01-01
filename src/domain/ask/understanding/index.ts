/**
 * باب وحدة الفهم — ما يُصدَّر منها إلى بقية «اسأل مايكرو».
 * الاستيراد من `src/domain/ask/index.ts` وحده.
 */
export { readAmounts, type NumberMention, type NumberKind, type ReadAmountsOptions } from "./amounts.js";
export { normalizeArabic, type NormalizedText, type Token } from "./normalize.js";
export { splitByPeriod } from "./comparison.js";
export { readPeriods, type PeriodReading, type ReadPeriodsOptions } from "./periods.js";
export { understandMessage, type AskLastAnswer, type UnderstandInput } from "./understand.js";
export { defaultPeriod, planQuestion, planRequests, type AskPlan } from "./planning.js";
export { sentencePattern } from "./pattern.js";
