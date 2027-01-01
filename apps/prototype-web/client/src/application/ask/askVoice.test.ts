/**
 * ح6 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): نصوص الصوت وباب التسجيل.
 *
 * القبول: النصوص الستة و[إلغاء] حرفياً من أمر الشاشة (ليست في 1-TEXTS.md)،
 * و«أستمع… {وقت}» بصيغة دقائق:ثوانٍ لا تتجاوز الستين؛ وباب التسجيل: بلا
 * `MediaRecorder` غير مدعوم، والإلغاء قبل فتح الميكروفون يوقف مساره ولا يسلّم
 * شيئاً، والإيقاف قبل فتحه لا يسلّم شيئاً، والملف بنوع الصيغة المدعومة
 * (webm أو mp4) وبما سُجّل فقط.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserVoicePort, type VoiceHandlers } from "./askVoicePort";
import { listeningText, VOICE, VOICE_MAX_SECONDS } from "./askVoiceTexts";

const ORDER = readFileSync(
  new URL("../../../../../../docs/system/orders/ask-screen-2026-12-31.md", import.meta.url),
  "utf8",
);

function handlers() {
  const h = { done: [] as Blob[], ticks: [] as number[], denied: 0, failed: 0 };
  return Object.assign(h, {
    onTick: (seconds: number) => h.ticks.push(seconds),
    onDenied: () => (h.denied += 1),
    onDone: (audio: Blob) => h.done.push(audio),
    onFailed: () => (h.failed += 1),
  }) satisfies VoiceHandlers;
}

/** متصفح وهمي: مسار بأزرار توقف، و`MediaRecorder` يسلّم ما يُعطى له. */
function fakeBrowser(types: string[], chunks: string[]) {
  class Recorder {
    static isTypeSupported = (type: string): boolean => types.includes(type);
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    state = "inactive";
    constructor(
      public readonly stream: { getTracks: () => { stop: () => void }[] },
      public readonly options?: { mimeType?: string },
    ) {}
    start(): void {
      this.state = "recording";
      for (const chunk of chunks) this.ondataavailable?.({ data: new Blob([chunk]) });
    }
    stop(): void {
      this.state = "inactive";
      this.onstop?.();
    }
  }
  const stop = vi.fn();
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
  const created: Recorder[] = [];
  const Original = Recorder;
  vi.stubGlobal(
    "MediaRecorder",
    class extends Original {
      constructor(stream: never, options?: { mimeType?: string }) {
        super(stream, options);
        created.push(this);
      }
    },
  );
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  return { created, stop, getUserMedia };
}

afterEach(() => vi.unstubAllGlobals());

describe("ح6 — نصوص الصوت", () => {
  it("النصوص الستة و[إلغاء] حرفياً من أمر الشاشة", () => {
    for (const text of [
      VOICE.listening,
      VOICE.converting,
      VOICE.review,
      VOICE.noSpeech,
      VOICE.denied,
      VOICE.failed,
    ])
      expect(ORDER, text).toContain(`«${text}»`);
    expect(ORDER).toContain("مع الوقت و[إلغاء]");
    expect(VOICE.cancel).toBe("إلغاء");
  });

  it("«أستمع… {وقت}» بدقائق وثوانٍ، ولا تتجاوز ستين ثانية", () => {
    expect(listeningText(0)).toBe("أستمع… 00:00");
    expect(listeningText(12)).toBe("أستمع… 00:12");
    expect(VOICE_MAX_SECONDS).toBe(60);
    /* لا تتجاوز الستين: ما بعدها يُعرض بحدّها. */
    expect(listeningText(61)).toBe("أستمع… 01:00");
    expect(listeningText(75)).toBe("أستمع… 01:00");
  });
});

describe("ح6 — باب التسجيل في المتصفح", () => {
  it("بلا MediaRecorder أو getUserMedia: غير مدعوم", () => {
    vi.stubGlobal("MediaRecorder", undefined);
    vi.stubGlobal("navigator", { mediaDevices: {} });
    expect(browserVoicePort.supported()).toBe(false);
    vi.stubGlobal("MediaRecorder", class {});
    expect(browserVoicePort.supported()).toBe(false);
  });

  it("المدعوم: يبدأ ويسلّم ملفاً بنوع الصيغة المدعومة الأولى وبما سُجّل، ويوقف المسار", async () => {
    const { created, getUserMedia, stop } = fakeBrowser(["audio/mp4"], ["a", "b"]);
    expect(browserVoicePort.supported()).toBe(true);
    const h = handlers();
    const recording = browserVoicePort.start(h, 60);
    await vi.waitFor(() => expect(created).toHaveLength(1));
    recording.stop();
    await vi.waitFor(() => expect(h.done).toHaveLength(1));
    expect(h.done[0]!.type).toBe("audio/mp4");
    expect(await h.done[0]!.text()).toBe("ab");
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(stop).toHaveBeenCalled();
    expect(h.denied).toBe(0);
  });

  it("الإلغاء قبل فتح الميكروفون: المسار يُوقف ولا شيء يُسلَّم؛ والإيقاف قبله لا يسلّم شيئاً", async () => {
    const { created, stop } = fakeBrowser(["audio/webm"], ["a"]);
    const h = handlers();
    const recording = browserVoicePort.start(h, 60);
    recording.stop();
    recording.cancel();
    await vi.waitFor(() => expect(stop).toHaveBeenCalled());
    /* الميكروفون فُتح بعد الإلغاء: يُغلق مساره ولا يُنشأ مسجّل ولا يُسلَّم شيء. */
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(created).toHaveLength(0);
    expect(h.done).toHaveLength(0);
    expect(h.ticks).toHaveLength(0);
  });

  it("رفض إذن الميكروفون: onDenied ولا ملف", async () => {
    vi.stubGlobal("MediaRecorder", class {});
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn(async () => {
          throw new DOMException("no", "NotAllowedError");
        }),
      },
    });
    const h = handlers();
    browserVoicePort.start(h, 60);
    await vi.waitFor(() => expect(h.denied).toBe(1));
    expect(h.done).toHaveLength(0);
  });
});
