/**
 * متحكّم «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277).
 *
 * كل منطق الشاشة هنا: فتح الصفحة، والسؤال والجواب، والتسجيل، والمساعد،
 * والصوت، والمحادثات. بلا React ولا DOM؛ الصفحة تشترك في حالته
 * (subscribe/getState) وتمرّر أحداثها إليه، والمكوّنات تعرض الحالة فقط.
 *
 * الشبكة والتخزين تدخل بالحقن (`AskDependencies`) فتُختبر بلا شبكة، وكذلك
 * دوال حفظ مانج: بيت «اسأل» لا يستورد بيت مانج (حارس R9)، فالصفحة تمرّرها.
 */
import { isNoProjectError, isOfflineError, isSignedOutError, type AskApi } from "./askApi";
import type { AskNamesResponse } from "@micro-domain/ask/index.js";

export interface AskDependencies {
  api: AskApi;
  /** اليوم بتوقيت عمّان YYYY-MM-DD — مدخل لا ساعة داخل المنطق. */
  today: () => string;
  /** 401: الجلسة انتهت — الصفحة تخبر مزوّد الجلسة لتظهر بوابة الدخول. */
  onSignedOut?: () => void;
}

/** ما يظهر في الصفحة من رسائل المحادثة الجارية. */
export interface AskTurn {
  id: string;
  who: "user" | "micro";
  text: string;
}

export type AskPhase = "opening" | "ready" | "no-project" | "failed";

export interface AskViewState {
  phase: AskPhase;
  /** فشل الفتح: 0 = انقطاع اتصال، 1 = خطأ آخر. */
  failure: "offline" | "other" | null;
  names: AskNamesResponse | null;
  turns: readonly AskTurn[];
  composer: string;
}

export type AskEvent =
  | { type: "back" }
  | { type: "create-project" }
  | { type: "retry" }
  | { type: "composer-change"; value: string }
  | { type: "send" };

const initial: AskViewState = {
  phase: "opening",
  failure: null,
  names: null,
  turns: [],
  composer: "",
};

export class AskController {
  private state: AskViewState = initial;
  private readonly listeners = new Set<() => void>();
  private openToken = 0;

  constructor(private readonly deps: AskDependencies) {}

  getState = (): AskViewState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(patch: Partial<AskViewState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** فتح الصفحة: الأسماء التي يحتاجها فهم الكلام؛ و404 «لا مشروع» حالة خاصة. */
  async open(): Promise<void> {
    const token = ++this.openToken;
    this.set({ phase: "opening", failure: null });
    try {
      const names = await this.deps.api.getNames();
      if (token !== this.openToken) return;
      this.set({ phase: "ready", names });
    } catch (error) {
      if (token !== this.openToken) return;
      if (isNoProjectError(error)) {
        this.set({ phase: "no-project", names: null });
        return;
      }
      if (isSignedOutError(error)) {
        /* الجلسة انتهت: بوابة الدخول تُظهرها الصفحة بمزوّد الجلسة. */
        this.deps.onSignedOut?.();
        this.set({ phase: "failed", failure: "other" });
        return;
      }
      this.set({ phase: "failed", failure: isOfflineError(error) ? "offline" : "other" });
    }
  }

  /** الأسماء تُحدَّث بعد كل حفظ (أمر الشاشة ح2)؛ الفشل يبقي القديمة. */
  async refreshNames(): Promise<void> {
    try {
      const names = await this.deps.api.getNames();
      if (this.state.phase === "ready") this.set({ names });
    } catch {
      /* الأسماء القديمة تبقى صالحة حتى الفتح القادم. */
    }
  }

  dispatch(event: AskEvent): void {
    switch (event.type) {
      case "retry":
        void this.open();
        return;
      case "composer-change":
        this.set({ composer: event.value });
        return;
      case "send":
        void this.submit();
        return;
      case "back":
      case "create-project":
        /* التنقل ملك الصفحة (تعرف وجهة الرجوع والمسارات)؛ لا شيء هنا. */
        return;
    }
  }

  /** السؤال والجواب — ح2. */
  private async submit(): Promise<void> {
    const text = this.state.composer.trim();
    if (text.length === 0 || this.state.phase !== "ready") return;
    this.set({ composer: "" });
  }
}
