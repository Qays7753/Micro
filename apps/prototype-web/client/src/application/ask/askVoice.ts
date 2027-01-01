/**
 * الصوت في «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح6).
 *
 * ضغطة تبدأ التسجيل وضغطة تنهيه (حتى 60 ثانية)، ثم `POST /api/ask/transcribe`،
 * والنص يدخل خانة الكتابة ليراجعه المستخدم ويرسله بنفسه؛ لا يُرسل سؤال ولا
 * يُحفظ ملف على الهاتف. التسجيل نفسه خلف باب مُحقن (`AskVoicePort`) فلا
 * متصفح هنا. الزر لا يظهر إلا والصوت مفعّل والمتصفح يدعم التسجيل (يقرره
 * المتحكّم)، والإذن (القسم 6) يُطلب قبل فتح الميكروفون إن لم يكن معطىً.
 */
import type { AskAssistant } from "./askAssistant";
import { unavailableLine } from "./askAssistantRules";
import type { AskDependencies, AskStore } from "./askState";
import { listeningText, VOICE, VOICE_MAX_SECONDS } from "./askVoiceTexts";
import type { AskVoiceState, VoiceRecording } from "./askVoicePort";

export class AskVoice {
  private recording: VoiceRecording | null = null;

  constructor(
    private readonly store: AskStore,
    private readonly deps: AskDependencies,
    private readonly assistant: AskAssistant,
  ) {}

  private get state() {
    return this.store.getState();
  }

  /** الزر يظهر والمساعد يسمح بالصوت والمتصفح يدعم التسجيل. */
  available(): boolean {
    return this.state.assistant?.voiceEnabled === true && (this.deps.voice?.supported() ?? false);
  }

  /** زر الميكروفون: يبدأ التسجيل، أو ينهيه إن كان يسجّل. */
  toggle(): void {
    const phase = this.state.voice.phase;
    if (phase === "listening") this.recording?.stop();
    else if (phase !== "converting") this.start();
  }

  /** [إلغاء]: يلغي التسجيل ولا يسلّم شيئاً. */
  cancel(): void {
    this.recording?.cancel();
    this.recording = null;
    this.store.set({ voice: { phase: "idle" } });
  }

  /** المستخدم كتب أو أرسل: ملاحظة الصوت تزول. */
  dismiss(): void {
    if (this.state.voice.phase === "notice") this.store.set({ voice: { phase: "idle" } });
  }

  private start(): void {
    if (!this.available() || !this.deps.voice) return;
    /* الإذن (القسم 6) قبل فتح الميكروفون؛ وبعد «أسمح» يضغط المستخدم ثانية. */
    if (this.assistant.hasConsent()) {
      this.record();
      return;
    }
    this.assistant.requestConsent();
  }

  private record(): void {
    const port = this.deps.voice;
    if (!port) return;
    this.store.set({ voice: { phase: "listening", text: listeningText(0), cancel: VOICE.cancel } });
    this.recording = port.start(
      {
        onTick: seconds => {
          if (this.state.voice.phase === "listening")
            this.store.set({
              voice: { phase: "listening", text: listeningText(seconds), cancel: VOICE.cancel },
            });
        },
        onDenied: () => this.notice(VOICE.denied),
        onFailed: () => this.notice(VOICE.failed),
        onDone: audio => void this.transcribe(audio),
      },
      VOICE_MAX_SECONDS,
    );
  }

  private async transcribe(audio: Blob): Promise<void> {
    this.recording = null;
    this.store.set({ voice: { phase: "converting", text: VOICE.converting } });
    let reply;
    try {
      reply = await this.deps.api.transcribe(audio);
    } catch {
      /* انقطاع الاتصال أو خطأ الشبكة: نص تعذّر التحويل (لا شيء محفوظ يُرسل لاحقاً). */
      this.notice(VOICE.failed);
      return;
    }
    if (reply.status === "ok") {
      const current = this.state.composer.trim();
      this.store.set({
        composer: current.length === 0 ? reply.text : `${current} ${reply.text}`,
        voice: { phase: "notice", text: VOICE.review },
      });
      return;
    }
    if (reply.status === "no_speech") {
      this.notice(VOICE.noSpeech);
      return;
    }
    /* أطول من الستين، أو تعطّل الصوت (انتهى الحدّ إلا) : نص تعذّر التحويل المعتمد للصوت؛
     * وانتهى الحدّ اليومي بنصّه المعتمد الوحيد للحدّ. */
    if (reply.status === "too_long") {
      this.notice(VOICE.failed);
      return;
    }
    if (reply.reason === "consent_needed") {
      /* أُوقف الإذن بعد الفتح: بطاقة الإذن، أو نص «رُفض الإذن» وزرّه. */
      this.assistant.requestConsent();
      return;
    }
    this.notice(reply.reason === "daily_limit" ? unavailableLine("daily_limit").text : VOICE.failed);
  }

  private notice(text: string): void {
    this.recording = null;
    this.store.set({ voice: { phase: "notice", text } });
  }
}
