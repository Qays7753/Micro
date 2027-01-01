/**
 * نصوص الصوت في «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح6)،
 * حرفياً من الأمر (ليست في 1-TEXTS.md) — يثبتها `askVoice.test.ts` مقابل
 * ملف الأمر نفسه. وما للأعطال المشتركة نصّه من المحرّك (`composeFailure`).
 */

export const VOICE = {
  /** `{وقت}` = الثواني منذ بدء التسجيل بالصيغة 00:00 (دقائق:ثوانٍ). */
  listening: "أستمع… {وقت}",
  converting: "أحوّل الصوت إلى نص…",
  review: "راجع النص قبل الإرسال.",
  noSpeech: "لم أسمع كلاماً واضحاً. حاول مرة أخرى أو اكتب.",
  denied: "الميكروفون متوقف. اسمح به من إعدادات الهاتف، أو اكتب سؤالك.",
  failed: "تعذّر تحويل الصوت. حاول مرة أخرى أو اكتب.",
  cancel: "إلغاء",
} as const;

/** أطول تسجيل بالثواني (عقد الخادم `ASK_VOICE_MAX_SECONDS`). */
export const VOICE_MAX_SECONDS = 60;

/** «أستمع… 00:12»: الثواني منذ بدء التسجيل بدقيقتين وثانيتين. */
export function listeningText(seconds: number): string {
  const safe = Math.max(0, Math.min(VOICE_MAX_SECONDS, seconds));
  const rest = safe % 60;
  const minutes = (safe - rest) / 60;
  const clock = `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  return VOICE.listening.replace("{وقت}", clock);
}
