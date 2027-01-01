/**
 * قواعد المساعد الذكي النقية (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح5): نص
 * التعذّر المعتمد لكل `AskUnavailableReason` من النصوص المعتمدة، والتمييز
 * التقريبي لطلب شرح تحت رقم ظاهر، وشكل بطاقة الإذن. بلا شبكة ولا حالة.
 */
import { composeFailure, type AskUnavailableReason } from "@micro-domain/ask/index.js";

/** بطاقة الإذن (القسم 6) كما تُعرض. */
export interface ConsentCard {
  title: string;
  explanation: string;
  sent: string;
  notSent: string;
  note: string;
  /** سطر الصوت مع الصوت المفعّل فقط. */
  voice: string | null;
  allow: string;
  later: string;
  footer: string;
  /** لمن وافق سابقاً على نسخة أقدم؛ null لغيره. */
  renewed: string | null;
}

/** سطر معتمد مع أزراره. */
export interface ApprovedLine {
  text: string;
  buttons: string[];
}

/** نص التعذّر المعتمد لكل سبب (القسم 5). */
export function unavailableLine(reason: AskUnavailableReason): ApprovedLine {
  const key = failureKey(reason);
  const line = composeFailure(key);
  return { text: line.text, buttons: line.buttons };
}

/** مفتاح نص القسم 5 لكل سبب من أسباب العقد. */
export function failureKey(reason: AskUnavailableReason): string {
  return reason === "daily_limit"
    ? "انتهى الحد"
    : reason === "timeout" || reason === "failed"
      ? "لم يصل الشرح"
      : reason === "consent_needed"
        ? "رُفض الإذن"
        : "توقف الذكاء عند الجميع";
}

/** «المبالغ مخفية والسؤال استشارة». */
export function hiddenAmountsLine(): ApprovedLine {
  const line = composeFailure("المبالغ مخفية والسؤال استشارة");
  return { text: line.text, buttons: line.buttons };
}

/** زر «رُفض الإذن» الذي يعيد بطاقة الإذن؛ نصّه من المحرّك ويُثبت في الاختبار. */
export const SWITCH_ON = "شغّله";

/** طلب شرح تحت رقم ظاهر: يبدأ بكلام يطلب السبب أو الشرح («لماذا؟»، «اشرح»، «ما السبب؟»). */
const EXPLANATION_OPENINGS = [
  "لماذا",
  "اشرح",
  "وضح",
  "وضّح",
  "فسر",
  "فسّر",
  "ما سبب",
  "ما السبب",
  "كيف حسب",
  "كيف حُسب",
  "علل",
  "علّل",
];

export function isExplanationRequest(text: string): boolean {
  const trimmed = text.trim();
  return EXPLANATION_OPENINGS.some(opening => trimmed.startsWith(opening));
}
