/**
 * M1.7 (§9 / IMPACT §4 / قرار المالك D-4): برميل وحدة الفلس — السطح الكامل
 * لموديول مال مانج (`src/domain/manage/money/`). لا يضيف ولا يعيد تسمية؛
 * يجمِّع فقط حتى يكون للاستهلاك بوابة واحدة.
 */
export type { MoneyFils } from "./types.js";
/* F3 (§14.2): تعريف R-1 انتقل إلى ملف الإعدادات الوحيد (config.ts) —
 * البرميل يجمعه من بيته الجديد. */
export { FILS_PER_JOD } from "../config.js";
export {
  filsFromJodText,
  jodTextFromFils,
  addFils,
  subFils,
  mulFilsByQuantityMilli,
  divFils,
} from "./fils.js";
