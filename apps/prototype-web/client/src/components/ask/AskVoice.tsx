/**
 * الصوت في «اسأل مايكرو» — عرض فقط (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح6).
 *
 * زر الميكروفون يظهر فقط حين يقرر المتحكّم أن الصوت متاح (مفعّل والمتصفح
 * يدعم التسجيل)، وسطر الحالة تحته: «أستمع… {وقت}» مع [إلغاء] أثناء التسجيل،
 * أو «أحوّل الصوت إلى نص…»، أو ملاحظة معتمدة. كل نص جاهز من بيت التطبيق،
 * وكل ضغط حدث إلى الأعلى. بلا شبكة ولا تسجيل هنا.
 */
import { Mic } from "lucide-react";
import { Button } from "@/components/primitives";
import type { AskVoiceState } from "@/application/ask";

export interface AskVoiceEvents {
  voiceToggle(): void;
  voiceCancel(): void;
}

/** اسم زر الميكروفون لقارئ الشاشة (ليس نصاً معتمداً — سؤال للمالك). */
const MIC_LABEL = "الميكروفون";

/** زر الميكروفون في سطر الكتابة: يبدأ التسجيل أو ينهيه؛ لا يظهر إلا والصوت متاح. */
export function AskVoiceButton({
  voice,
  available,
  on,
}: {
  voice: AskVoiceState;
  available: boolean;
  on: AskVoiceEvents;
}) {
  if (!available) return null;
  return (
    <Button
      action="quiet"
      type="button"
      aria-label={MIC_LABEL}
      aria-pressed={voice.phase === "listening"}
      data-testid="ask-mic"
      disabled={voice.phase === "converting"}
      onClick={on.voiceToggle}
    >
      <Mic aria-hidden="true" />
    </Button>
  );
}

/** سطر حالة الصوت تحت سطر الكتابة: الوقت مع [إلغاء] أثناء التسجيل، أو نص التحويل أو الملاحظة. */
export function AskVoiceStatus({ voice, on }: { voice: AskVoiceState; on: AskVoiceEvents }) {
  if (voice.phase === "idle") return null;
  const listening = voice.phase === "listening";
  return (
    <div className="micro-ask-voice" data-testid="ask-voice" role="status" aria-live="polite">
      <span className="micro-ask-voice__text">{voice.text}</span>
      {listening ? (
        <Button action="quiet" type="button" onClick={on.voiceCancel}>
          {voice.cancel}
        </Button>
      ) : null}
    </div>
  );
}
