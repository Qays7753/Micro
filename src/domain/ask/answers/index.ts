/** باب تركيب الجواب — ما يُصدَّر منه إلى بقية «اسأل مايكرو». الاستيراد من `src/domain/ask/index.ts` وحده. */
export {
  askForField,
  composeAnswer,
  composeFailure,
  composeGeneral,
  composeGapNotes,
  composeRecording,
  composeSpecial,
  composeTerm,
  howToUse,
  periodLabel,
  type ComposedAnswer,
  type ComposedLine,
  type FailureKey,
  type GeneralKey,
  type HowToKey,
  type RecordingKey,
  type SpecialKey,
  type TermKey,
} from "./compose.js";
/* أمر «شاشة اسأل مايكرو» 01/01/2027 (DOC-079/WS-277 — ح2): صيغتا العرض
 * (formatMoney وformatDate) للشاشة، لتعرض عمليات «كيف حُسب؟» بنفس صيغة الجمل. */
export { formatDate, formatDuration, formatMoney } from "./format.js";
export type { ComposeOptions, Raw } from "./sources.js";
export type { SlotValues } from "./fill.js";
