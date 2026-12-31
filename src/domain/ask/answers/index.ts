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
export type { ComposeOptions, Raw } from "./sources.js";
export type { SlotValues } from "./fill.js";
