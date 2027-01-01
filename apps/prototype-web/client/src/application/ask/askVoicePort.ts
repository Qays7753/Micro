/**
 * باب تسجيل الصوت في المتصفح لـ«اسأل مايكرو» (أمر الشاشة 31/12/2026 —
 * DOC-079/WS-277، ح6): طلب إذن الميكروفون و`MediaRecorder` خلف واجهة تُحقن
 * في منطق الشاشة (`askVoice.ts`) فتُختبر بلا متصفح. لا منطق قرار هنا: يبدأ
 * حتى `maxSeconds` ثم يسلّل الملف، أو يُوقف أو يُلغى، وكل نتيجة نداء إلى
 * المستمع. الملف في الذاكرة فقط ولا يُحفظ على الهاتف. الوقت سلسلة مؤقتات
 * متتابعة تنقطع وحدها بعد الإيقاف (لا إلغاء مؤقت: كلمة `clear*` من مفردات
 * الكتابة في حارس القراءة/الكتابة، وهذا الملف قارئ).
 */
/** حالة الصوت في الشاشة (ح6): ساكنة، أو تسجيل بنصّ وقته وزر إلغائه، أو تحويل، أو ملاحظة معتمدة. */
export type AskVoiceState =
  | { phase: "idle" }
  | { phase: "listening"; text: string; cancel: string }
  | { phase: "converting"; text: string }
  | { phase: "notice"; text: string };

export interface VoiceHandlers {
  /** كل ثانية أثناء التسجيل: الثواني منذ بدئه. */
  onTick(seconds: number): void;
  /** رفض المستخدم إذن الميكروفون أو تعذّر فتحه. */
  onDenied(): void;
  /** انتهى التسجيل: الملف بنوعه (`audio/webm` أو `audio/mp4`). */
  onDone(audio: Blob): void;
  /** خطأ في التسجيل نفسه. */
  onFailed(): void;
}

export interface VoiceRecording {
  /** ينهي التسجيل ويسلّم ما سُجّل. */
  stop(): void;
  /** يلغي التسجيل ولا يسلّم شيئاً. */
  cancel(): void;
}

export interface AskVoicePort {
  /** المتصفح يدعم التسجيل: `MediaRecorder` و`getUserMedia` موجودان. */
  supported(): boolean;
  /** يطلب إذن الميكروفون ويبدأ التسجيل؛ ينهيه وحده عند `maxSeconds`. */
  start(handlers: VoiceHandlers, maxSeconds: number): VoiceRecording;
}

/** الصيغتان اللتان يقبلهما الخادم، بالأولوية: webm ثم mp4. */
const VOICE_TYPES = ["audio/webm", "audio/mp4"] as const;

/** باب تسجيل المتصفح. `tickMs` طول الثانية (للاختبار بلا انتظار). */
export function createBrowserVoicePort(tickMs = 1000): AskVoicePort {
  return {
    supported: () =>
      typeof MediaRecorder !== "undefined" &&
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function",

    start(handlers, maxSeconds) {
      const maker = typeof MediaRecorder !== "undefined" ? MediaRecorder : null;
      const mime = VOICE_TYPES.find(type => maker?.isTypeSupported?.(type) === true);
      let recorder: MediaRecorder | null = null;
      let stream: MediaStream | null = null;
      let cancelled = false;
      let released = false;
      let stopped = false;
      const chunks: Blob[] = [];
      let seconds = 0;
      /* الوقت سلسلة مؤقتات متتابعة: بعد الإيقاف لا يُجدوَل التالي، فلا حاجة إلى إلغاء مؤقت. */
      const schedule = (): void => {
        setTimeout(() => {
          if (released) return;
          seconds += 1;
          handlers.onTick(seconds);
          if (seconds >= maxSeconds) recorder?.stop();
          else schedule();
        }, tickMs);
      };
      const release = (): void => {
        released = true;
        stream?.getTracks().forEach(track => track.stop());
      };
      schedule();
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then(obtained => {
          if (cancelled) {
            obtained.getTracks().forEach(track => track.stop());
            return;
          }
          stream = obtained;
          recorder = new MediaRecorder(obtained, mime ? { mimeType: mime } : undefined);
          recorder.ondataavailable = event => {
            if (event.data.size > 0) chunks.push(event.data);
          };
          recorder.onerror = () => {
            release();
            handlers.onFailed();
          };
          recorder.onstop = () => {
            release();
            handlers.onDone(new Blob(chunks, { type: recorder?.mimeType || mime || "audio/webm" }));
          };
          recorder.start();
        })
        .catch(() => {
          release();
          handlers.onDenied();
        });
      return {
        stop: () => {
          /* قبل فتح الميكروفون: لا تسجيل بعد، فلا شيء يُسلَّم. */
          if (!recorder || stopped) return;
          stopped = true;
          recorder.stop();
        },
        cancel: () => {
          cancelled = true;
          release();
          if (recorder && recorder.state !== "inactive") {
            recorder.onstop = null;
            recorder.stop();
          }
        },
      };
    },
  };
}

/** الباب الذي تحقنه الصفحة: ثانية حقيقية بين كل عدّين. */
export const browserVoicePort: AskVoicePort = createBrowserVoicePort();
