/**
 * قائمة النماذج (أمر خادم المساعد الذكي 31/12/2026 — ذ4): لكل نموذج اسمه
 * وشكل طلبه وجوابه وسعره، من docs/ask/spec-2026-12-31/4-AI-INSTRUCTIONS.md §7
 * (أسعار صفحة Cloudflare Workers AI في 31/12/2026). **إضافة نموذج = سطر
 * واحد** هنا. الشكل «أ» لـgranite-4.0-h-micro، والشكل «ب» لـglm وgemma؛
 * والقراءة تقبل الشكلين دائماً.
 */
export type AskModelShape = "a" | "b";

export interface AskModelSpec {
  id: string;
  shape: AskModelShape;
  /** Neurons لكل مليون رمز دخول. */
  inputNeuronsPerMillion: number;
  /** Neurons لكل مليون رمز خروج. */
  outputNeuronsPerMillion: number;
}

const MODEL = (
  id: string,
  shape: AskModelShape,
  inputNeuronsPerMillion: number,
  outputNeuronsPerMillion: number,
): AskModelSpec => ({
  id,
  shape,
  inputNeuronsPerMillion,
  outputNeuronsPerMillion,
});

/** النماذج الثلاثة المدرجة في الأمر — الدرجة 1 أولاً. */
export const ASK_MODELS: ReadonlyArray<AskModelSpec> = [
  MODEL("@cf/ibm-granite/granite-4.0-h-micro", "a", 1_542, 10_158),
  MODEL("@cf/zai-org/glm-4.7-flash", "b", 5_500, 36_400),
  MODEL("@cf/google/gemma-4-26b-a4b-it", "b", 9_091, 27_273),
];

/** نموذج الصوت (ذ9): الاستهلاك بالمدة لا بالرموز. */
export const ASK_VOICE_MODEL = "@cf/openai/whisper-large-v3-turbo";
/** Neurons للدقيقة الواحدة تسجيل. */
export const ASK_VOICE_NEURONS_PER_MINUTE = 46.6;

/** مواصفات نموذج باسمه، أو null إن لم يكن في القائمة. */
export function askModelSpec(model: string): AskModelSpec | null {
  return ASK_MODELS.find(spec => spec.id === model) ?? null;
}

/** أسماء النماذج المدرجة (لقوائم الإعداد). */
export const ASK_MODEL_IDS: ReadonlyArray<string> = ASK_MODELS.map(spec => spec.id);
