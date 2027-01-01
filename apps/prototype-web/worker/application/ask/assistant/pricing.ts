/**
 * استهلاك «اسأل مايكرو» بوحدة Neurons (أمر خادم المساعد الذكي 31/12/2026 —
 * ذ4): من عدد الرموز في رد المزوّد وجدول الأسعار في `models.ts` (ملف إعداد
 * واحد). بلا عدد رموز: تقدير بالأحرف بالزيادة لا بالنقص — حرف واحد لكل
 * رمز، وهو أعلى من واقع النماذج العربية (رمز لكل حرفين تقريباً) فيُحجز
 * به ولا يُنقص به الاستهلاك أبداً.
 */
import { askModelSpec, ASK_VOICE_NEURONS_PER_MINUTE } from "./models.ts";
import { ASK_VOICE_MAX_SECONDS } from "../../../../../../src/domain/ask/conversation.js";

/** التقدير الحذر: رمز لكل حرف. */
export const ASK_ESTIMATE_CHARS_PER_TOKEN = 1;

/** تقدير عدد الرموز لعدد أحرف (بالزيادة). */
export function tokensForChars(chars: number): number {
  return Math.ceil(Math.max(0, chars) / ASK_ESTIMATE_CHARS_PER_TOKEN);
}

/** تقدير عدد الرموز لنص (بالأحرف، بالزيادة). */
export function estimateTokens(text: string): number {
  return tokensForChars(text.length);
}

/** استهلاك رموز بالأسعار — بالزيادة إلى صحيح. بلا سعر معروف: 0. */
export function neuronsOfTokens(model: string, tokensIn: number, tokensOut: number): number {
  const spec = askModelSpec(model);
  if (spec === null) return 0;
  const inNeurons = (Math.max(0, tokensIn) / 1_000_000) * spec.inputNeuronsPerMillion;
  const outNeurons = (Math.max(0, tokensOut) / 1_000_000) * spec.outputNeuronsPerMillion;
  return Math.ceil(inNeurons + outNeurons);
}

/** الاستهلاك من رد المزوّد إن أعطى عدد الرموز، وإلا تقدير بالأحرف. */
export function neuronsOfUsage(
  model: string,
  usage: { tokensIn: number; tokensOut: number } | null,
  inputChars: number,
  outputChars: number,
): number {
  if (usage !== null && Number.isFinite(usage.tokensIn) && Number.isFinite(usage.tokensOut)) {
    return neuronsOfTokens(model, usage.tokensIn, usage.tokensOut);
  }
  return neuronsOfTokens(model, tokensForChars(inputChars), tokensForChars(outputChars));
}

/** ما يُحجز قبل الطلب: الدخل بالأحرف + أقصى خروج بالرموز. */
export function reserveNeuronsFor(model: string, inputChars: number, maxOutputTokens: number): number {
  return neuronsOfTokens(model, tokensForChars(inputChars), maxOutputTokens);
}

/**
 * استهلاك الصوت من المدة الفعلية (ذ9): 46.6 Neurons للدقيقة، بالزيادة إلى
 * صحيح. بلا مدة تُحسب ستون ثانية (أقصى تسجيل مسموح).
 */
export function voiceNeuronsOf(seconds: number | null): number {
  return Math.ceil((ASK_VOICE_NEURONS_PER_MINUTE * Math.max(0, seconds ?? 60)) / 60);
}

/** ما يُحجز قبل نداء الصوت: دقيقة كاملة على الأقل. */
export const ASK_VOICE_RESERVE_NEURONS = voiceNeuronsOf(ASK_VOICE_MAX_SECONDS);

/** كل هذا الحجم من الملف دقيقة محجوزة (16 كيلوبت/ثانية — أدنى معدل عملي
 * لكلام مضغوط)، فالحجز يتبع حجم الملف: الملف الكبير قد يحمل مدة أطول من
 * ستين ثانية تُستهلك عند المزوّد قبل أن يُرفض `too_long`، والحجز يغطيها
 * فلا يتجاوز نداءٌ سقف الحساب (مراجعة الإغلاق 01/01/2027). */
export const ASK_VOICE_RESERVE_BYTES_PER_MINUTE = 120_000;

/** حجز نداء الصوت لحجم ملف بايت: دقيقة لكل 120,000 بايت، ودقيقة على الأقل. */
export function voiceReserveNeuronsOf(bytes: number): number {
  return ASK_VOICE_RESERVE_NEURONS * Math.max(1, Math.ceil(bytes / ASK_VOICE_RESERVE_BYTES_PER_MINUTE));
}
