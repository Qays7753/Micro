/**
 * متحكّم «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277).
 *
 * كل منطق الشاشة هنا: الفتح، والسؤال والجواب، وأسئلة الناقص والخيار، وأزرار
 * الجواب، والانتظار والفشل. بلا React ولا DOM؛ الصفحة تشترك في حالته
 * (subscribe/getState) وتمرّر أحداثها إليه، والمكوّنات تعرض الحالة فقط.
 *
 * الشبكة والتنقل والأفعال تدخل بالحقن (`AskDependencies`) فتُختبر بلا شبكة.
 * التسجيل (ح4) والمساعد (ح5) والصوت (ح6) والمحادثات (ح7) تبني على هذا الملف.
 */
import {
  composeFailure,
  formatDate,
  formatMoney,
  understandMessage,
  type AskLastAnswer,
  type AskNamesResponse,
  type AskUnderstanding,
} from "@micro-domain/ask/index.js";
import { isNoProjectError, isOfflineError, isSignedOutError, type AskApi } from "./askApi";
import {
  answerUnderstanding,
  choiceUnderstanding,
  fillNeed,
  readNeedValue,
  routeUnderstanding,
  type AskAnswerItem,
  type AskLine,
  type AskOutcome,
  type AskPending,
  type AskQuestionContext,
} from "./askQuestion";
import { BUTTON_PAGES, FIGURES_FAILED, HOW_COMPUTED, operationKindName } from "./askTexts";

export interface AskDependencies {
  api: AskApi;
  /** اليوم بتوقيت عمّان YYYY-MM-DD — مدخل لا ساعة داخل المنطق. */
  today: () => string;
  /** 401: الجلسة انتهت — الصفحة تخبر مزوّد الجلسة لتظهر بوابة الدخول. */
  onSignedOut?: () => void;
  /** أسماء بالعربية لمفاتيح الخادم (أنواع المصروف والصناديق) — من كتالوج مايكرو. */
  labels?: Readonly<Record<string, string>>;
  /** تنقل داخل التطبيق (أزرار الجواب و«افتح الصفحة»). */
  navigate?: (to: string) => void;
  /** إظهار المبالغ (زر «أظهر المبالغ»). */
  showAmounts?: () => void;
}

/** عملية دخلت في الرقم، بصيغة عرضها (لا تُحفظ). */
export interface AskOperationRow {
  operationId: string;
  title: string;
  date: string | null;
  /** المبلغ بإشارته بصيغة المحرك (ثلاث منازل). */
  amount: string;
}

/** رسالة في خيط المحادثة. */
export type AskTurn =
  | { id: string; who: "user"; text: string }
  | {
      id: string;
      who: "micro";
      kind: "answer";
      item: AskAnswerItem;
      operations: AskOperationRow[];
      operationsOpen: boolean;
    }
  | { id: string; who: "micro"; kind: "ask"; text: string; buttons: string[] }
  | { id: string; who: "micro"; kind: "line"; line: AskLine };

export type AskPhase = "opening" | "ready" | "no-project" | "failed";

export interface AskViewState {
  phase: AskPhase;
  /** فشل الفتح: offline = انقطاع اتصال، other = خطأ آخر. */
  failure: "offline" | "other" | null;
  names: AskNamesResponse | null;
  turns: readonly AskTurn[];
  composer: string;
  /** ينتظر جواب الخادم عن رسالة. */
  busy: boolean;
  /** الرسالة الأخيرة تعذّرت: نصها المعتمد مع «أعد المحاولة»، ونص الرسالة محفوظ لإعادتها. */
  trouble: { kind: "offline" | "failed"; text: string } | null;
  /** آخر فهم واثق، للمتابعة («والشهر الماضي؟»). */
  lastAnswer: AskLastAnswer | null;
}

export type AskEvent =
  | { type: "back" }
  | { type: "create-project" }
  | { type: "retry" }
  | { type: "retry-message" }
  | { type: "composer-change"; value: string }
  | { type: "send" }
  | { type: "choose"; index: number }
  | { type: "toggle-operations"; turnId: string }
  /** زر في جواب أو سطر: نصّه المعتمد كما ظهر. */
  | { type: "button"; label: string; turnId: string }
  /** فتح عملية من «كيف حُسب؟». */
  | { type: "open-operation"; operationId: string };

const initial: AskViewState = {
  phase: "opening",
  failure: null,
  names: null,
  turns: [],
  composer: "",
  busy: false,
  trouble: null,
  lastAnswer: null,
};

const OFFLINE_TEXT = composeFailure("لا إنترنت").text;

const EMPTY_NAMES: AskNamesResponse = { people: [], products: [], components: [], schedules: [], boxes: [], firstOperationOn: null };

let sequence = 0;
const nextId = (): string => `t${++sequence}`;

/** ما ينتظر جواب المستخدم: سؤال ناقص أو خيار، والقيم التي ترجعها أزراره. */
interface Waiting {
  pending: AskPending;
  values: string[];
  /** الرسالة التي أنشأته، لإلغائه برسالة جديدة. */
  afterTurnId: string;
}

export class AskController {
  private state: AskViewState = initial;
  private readonly listeners = new Set<() => void>();
  private openToken = 0;
  /** رسالة تنتظر جوابها: { id رسالة المستخدم، نصها } أو null. */
  private waiting: Waiting | null = null;
  /** الرسالة الأخيرة التي تعذرت، لإعادة محاولتها بالنص نفسه. */
  private failedText = "";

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
      case "retry-message":
        void this.retryMessage();
        return;
      case "composer-change":
        this.set({ composer: event.value });
        return;
      case "send":
        void this.submit();
        return;
      case "choose":
        void this.choose(event.index);
        return;
      case "toggle-operations":
        this.set({
          turns: this.state.turns.map(turn =>
            turn.id === event.turnId && turn.who === "micro" && turn.kind === "answer"
              ? { ...turn, operationsOpen: !turn.operationsOpen }
              : turn,
          ),
        });
        return;
      case "button":
        void this.press(event.label, event.turnId);
        return;
      case "open-operation":
        this.deps.navigate?.(`/manage/activity/${encodeURIComponent(event.operationId)}`);
        return;
      case "back":
      case "create-project":
        /* التنقل ملك الصفحة (تعرف وجهة الرجوع والمسارات)؛ لا شيء هنا. */
        return;
    }
  }

  /* ---------- السؤال والجواب (ح2) ---------- */

  private async submit(): Promise<void> {
    const text = this.state.composer.trim();
    if (text.length === 0 || this.state.phase !== "ready") return;
    this.set({ composer: "" });
    /* سؤال ناقصه مبلغ أو نسبة: الرسالة المكتوبة هي قيمته. */
    const waiting = this.waiting;
    if (waiting?.pending.kind === "missing" && (waiting.pending.need === "newPriceFils" || waiting.pending.need === "markupCenti")) {
      const value = readNeedValue(waiting.pending.need, text, this.state.names ?? EMPTY_NAMES);
      if (value !== null) {
        await this.resolveMissing(waiting.pending, value);
        return;
      }
    }
    this.waiting = null;
    const user: AskTurn = { id: nextId(), who: "user", text };
    this.set({ turns: [...this.state.turns, user], trouble: null });
    await this.run(text, user.id);
  }

  /** ضغط زر في سؤال ناقص أو خيار: يملأ الخانة في الفهم ويكمل بلا إعادة كتابة. */
  private async choose(index: number): Promise<void> {
    const waiting = this.waiting;
    this.waiting = null;
    if (!waiting) return;
    if (waiting.pending.kind === "missing") {
      const value = waiting.values[index];
      if (value !== undefined) await this.resolveMissing(waiting.pending, value);
      return;
    }
    const understood = choiceUnderstanding(waiting.pending, index);
    if (understood) await this.run(understood, waiting.afterTurnId);
  }

  private async resolveMissing(pending: Extract<AskPending, { kind: "missing" }>, value: string): Promise<void> {
    await this.run(fillNeed(pending.understanding, pending.need, value), this.userTurnBefore());
  }

  private async retryMessage(): Promise<void> {
    const text = this.failedText;
    if (text.length === 0) return;
    this.set({ trouble: null });
    await this.run(text, this.userTurnBefore());
  }

  /** آخر رسالة من المستخدم في الخيط: ما يُوضع بعدها من جواب. */
  private userTurnBefore(): string | undefined {
    for (let at = this.state.turns.length - 1; at >= 0; at -= 1) {
      const turn = this.state.turns[at];
      if (turn?.who === "user") return turn.id;
    }
    return undefined;
  }

  /** ينفّذ الطريق على نص أو فهم جاهز، ويضع نتيجته بعد رسالتها (بلا خلط عند التأخر). */
  private async run(input: string | AskUnderstanding, afterTurnId: string | undefined): Promise<void> {
    const names = this.state.names;
    if (!names || this.state.phase !== "ready") return;
    this.set({ busy: true });
    try {
      const spoken = typeof input === "string" ? input : "";
      const understanding =
        typeof input === "string"
          ? understandMessage({
              text: input,
              today: this.deps.today(),
              names,
              openDraft: null,
              lastAnswer: this.state.lastAnswer,
            })
          : input;
      const outcome = await routeUnderstanding(understanding, spoken, this.context(), this.deps.api);
      this.present(outcome, afterTurnId);
    } finally {
      this.set({ busy: false });
    }
  }

  private context(): AskQuestionContext {
    const names = this.state.names;
    if (!names) throw new Error("ask: names missing");
    return { names, today: this.deps.today(), lastAnswer: this.state.lastAnswer, labels: this.deps.labels ?? {} };
  }

  /** يضع نتيجة رسالة بعد رسالتها: أجوبة بالترتيب، أو سؤالاً، أو سطراً. */
  private present(outcome: AskOutcome, afterTurnId: string | undefined): void {
    const insert = (turns: AskTurn[]): AskTurn[] => {
      const at = this.state.turns.findIndex(turn => turn.id === afterTurnId);
      if (at < 0) return [...this.state.turns, ...turns];
      /* بعد رسالتها وما أُدرج بعدها من جوابها (سؤالان في رسالة: جوابان متتاليان). */
      let end = at + 1;
      while (end < this.state.turns.length && this.state.turns[end]?.who === "micro") end += 1;
      return [...this.state.turns.slice(0, end), ...turns, ...this.state.turns.slice(end)];
    };
    switch (outcome.kind) {
      case "answers": {
        const answers: AskTurn[] = outcome.items.map(item => ({
          id: nextId(),
          who: "micro",
          kind: "answer",
          item,
          operations: item.operations.map(operation => ({
            operationId: operation.operationId,
            title: operation.title ?? operation.personName ?? operationKindName(operation.kind) ?? "",
            date: formatDate(operation.effectiveOn),
            amount: formatMoney(operation.signedFils) ?? "",
          })),
          operationsOpen: false,
        }));
        const last = outcome.items[outcome.items.length - 1];
        this.set({
          turns: insert(answers),
          trouble: null,
          lastAnswer: last
            ? {
                questionIds: outcome.items.map(item => item.questionId),
                period: last.period,
                filter: outcome.understanding.filter,
                params: outcome.understanding.params,
                topic: outcome.understanding.topic,
              }
            : this.state.lastAnswer,
        });
        return;
      }
      case "ask": {
        const id = nextId();
        this.waiting = { pending: outcome.ask.pending, values: outcome.ask.values, afterTurnId: afterTurnId ?? id };
        this.set({ turns: insert([{ id, who: "micro", kind: "ask", text: outcome.ask.text, buttons: outcome.ask.buttons }]) });
        return;
      }
      case "line": {
        this.set({ turns: insert([{ id: nextId(), who: "micro", kind: "line", line: outcome.line }]) });
        return;
      }
      case "offline": {
        /* لا إنترنت: النص يبقى في الخانة (نص الأمر ح2) — يُعاد إلى الكتابة وتُمسد رسالته من الخيط. */
        const user = this.state.turns.find(turn => turn.id === afterTurnId);
        const text = user?.who === "user" ? user.text : this.failedText;
        this.failedText = text;
        this.set({
          trouble: { kind: "offline", text: OFFLINE_TEXT },
          turns: this.state.turns.filter(turn => turn.id !== afterTurnId),
          composer: this.state.composer.length === 0 ? text : this.state.composer,
        });
        return;
      }
      case "failed": {
        const user = this.state.turns.find(turn => turn.id === afterTurnId);
        this.failedText = user?.who === "user" ? user.text : this.failedText;
        this.set({ trouble: { kind: "failed", text: FIGURES_FAILED } });
        return;
      }
      case "signed-out":
        this.deps.onSignedOut?.();
        return;
    }
  }

  /* ---------- أزرار الجواب ---------- */

  /** زر معتمد إلى فعله: صفحة في مايكرو، أو إظهار المبالغ، أو «كيف حُسب؟». */
  private async press(label: string, turnId: string): Promise<void> {
    const turn = this.state.turns.find(item => item.id === turnId);
    if (!turn || turn.who !== "micro" || (turn.kind !== "answer" && turn.kind !== "line")) return;
    if (label === "أظهر المبالغ") {
      this.deps.showAmounts?.();
      return;
    }
    if (label === HOW_COMPUTED) {
      this.dispatch({ type: "toggle-operations", turnId });
      return;
    }
    if (label === "أعد المحاولة") {
      await this.retryMessage();
      return;
    }
    if (label === "أرسل السؤال لتحسين مايكرو") {
      const user = this.state.turns.filter(item => item.who === "user").at(-1);
      if (user?.who === "user") await this.deps.api.sendImprovement(user.text);
      return;
    }
    if (label === "اعرضها") {
      await this.run("ما المنتجات الأكثر مبيعاً؟", turnId);
      return;
    }
    if (label === "قارن") {
      await this.run("ما المنتجات الأكثر ربحاً؟", turnId);
      return;
    }
    const page = turn.kind === "line" && label === "افتحها" ? turn.line.page : BUTTON_PAGES[label];
    if (page) this.deps.navigate?.(page);
  }
}

