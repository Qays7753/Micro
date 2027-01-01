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
  ASK_QUESTIONS,
  composeFailure,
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
import { FIGURES_FAILED, HOW_COMPUTED } from "./askTexts";
import { ACTION_LABELS, BUTTON_QUESTIONS, pageForButton } from "./askButtons";
import {
  EXAMPLE_ADVICE,
  EXAMPLE_FIGURE,
  EXAMPLE_RECORD,
  groupQuestions,
  questionUnderstanding,
  startRequests,
  startView,
  type QuestionGroupView,
  type StartView,
} from "./askStart";
import {
  answerTurn,
  askTurn,
  insertTurns,
  lastUserText,
  lastUserTurnId,
  lineTurn,
  nextTurnId,
  userTurn,
  type AskTurn,
} from "./askTurns";

export type { AskOperationRow, AskTurn } from "./askTurns";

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
  /** البداية (ح3): نص «لا بيانات أبداً» للمشروع الفارغ، وإلا السطر المهم إن وُجد. */
  start: StartView | null;
  /** «كل الأسئلة» مفتوح، ونص بحثه، وأسئلته بأقسامها بعد البحث. */
  allQuestionsOpen: boolean;
  search: string;
  questions: QuestionGroupView[];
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
  | { type: "open-operation"; operationId: string }
  /* ---------- البداية وكل الأسئلة (ح3) ---------- */
  | { type: "toggle-all-questions" }
  | { type: "search-change"; value: string }
  /** مثال من أمثلة البداية، بنصّه المعتمد. */
  | { type: "example"; key: "figure" | "record" | "advice" }
  /** عنوان مختار من «كل الأسئلة»: يُجاب عن سؤاله برقمه. */
  | { type: "ask-question"; questionId: number }
  /** ضغط السطر المهم: يفتح صفحته. */
  | { type: "important" }
  /** زر نص المشروع الفارغ («سجّل أول عملية»). */
  | { type: "start-action" };

const initial: AskViewState = {
  phase: "opening",
  failure: null,
  names: null,
  turns: [],
  composer: "",
  busy: false,
  trouble: null,
  lastAnswer: null,
  start: null,
  allQuestionsOpen: false,
  search: "",
  questions: groupQuestions(""),
};

const OFFLINE_TEXT = composeFailure("لا إنترنت").text;

/** أمثلة البداية الثلاثة (القسم 8) بنصّها المعتمد. */
const EXAMPLES = { figure: EXAMPLE_FIGURE, record: EXAMPLE_RECORD, advice: EXAMPLE_ADVICE } as const;

const EMPTY_NAMES: AskNamesResponse = {
  people: [],
  products: [],
  components: [],
  schedules: [],
  boxes: [],
  firstOperationOn: null,
};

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
      await this.applyNames(names, token);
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

  /** الأسماء تُحدَّث بعد كل حفظ (أمر الشاشة ح2)؛ الفشل يبقي القديمة. وإن
   * صار المشروع فيه عمليات (أو لم يعد) تُعاد البداية معه. */
  async refreshNames(): Promise<void> {
    try {
      const names = await this.deps.api.getNames();
      if (this.state.phase !== "ready") return;
      const wasEmpty = this.state.names?.firstOperationOn === null;
      if (wasEmpty !== (names.firstOperationOn === null)) await this.applyNames(names, this.openToken);
      else this.set({ names });
    } catch {
      /* الأسماء القديمة تبقى صالحة حتى الفتح القادم. */
    }
  }

  /** الأسماء تحدد البداية: المشروع الفارغ بنصّه المعتمد بلا أي رقم؛ وإلا
   * يُطلب السطر المهم من الخادم بنداء واحد، وإن تعذّرت أرقامه فبلا سطر. */
  private async applyNames(names: AskNamesResponse, token: number): Promise<void> {
    const today = this.deps.today();
    this.set({ phase: "ready", names, start: startView(names, [], today) });
    if (names.firstOperationOn === null) return;
    try {
      const { answers } = await this.deps.api.postFigures(startRequests(today));
      if (token === this.openToken) this.set({ start: startView(names, answers, today) });
    } catch {
      /* السطر المهم زيادة عن الأسماء: تعذّره لا يفتح صفحة الفشل. */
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
      case "toggle-all-questions":
        this.set({ allQuestionsOpen: !this.state.allQuestionsOpen });
        return;
      case "search-change":
        this.set({ search: event.value, questions: groupQuestions(event.value) });
        return;
      case "example":
        void this.sendText(EXAMPLES[event.key]);
        return;
      case "ask-question":
        void this.askQuestion(event.questionId);
        return;
      case "important": {
        const start = this.state.start;
        if (start?.kind === "start" && start.important) this.deps.navigate?.(start.important.page);
        return;
      }
      case "start-action": {
        const start = this.state.start;
        if (start?.kind === "empty") this.deps.navigate?.(pageForButton(start.button, undefined));
        return;
      }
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
    if (
      waiting?.pending.kind === "missing" &&
      (waiting.pending.need === "newPriceFils" || waiting.pending.need === "markupCenti")
    ) {
      const value = readNeedValue(waiting.pending.need, text, this.state.names ?? EMPTY_NAMES);
      if (value !== null) {
        await this.resolveMissing(waiting.pending, value);
        return;
      }
    }
    await this.sendText(text);
  }

  /** رسالة جديدة (مكتوبة أو مثال): تُضاف إلى الخيط ويُجاب عنها، وتلغي ما كان ينتظر جواباً. */
  private async sendText(text: string): Promise<void> {
    if (this.state.phase !== "ready") return;
    this.waiting = null;
    const user = userTurn(text);
    this.set({ turns: [...this.state.turns, user], trouble: null });
    await this.run(text, user.id);
  }

  /* ---------- البداية وكل الأسئلة (ح3) ---------- */

  /** عنوان مختار من القائمة: رسالة المستخدم عنوانه، والفهم سؤاله برقمه —
   * فلا يعتمد على فهم نصّه (بعض العناوين لا تُفهم منه كنص). */
  private async askQuestion(questionId: number): Promise<void> {
    const question = ASK_QUESTIONS.find(item => item.id === questionId);
    if (!question || this.state.phase !== "ready") return;
    this.waiting = null;
    const user = userTurn(question.title);
    this.set({ turns: [...this.state.turns, user], trouble: null });
    await this.run(questionUnderstanding(question.id), user.id);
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

  private async resolveMissing(
    pending: Extract<AskPending, { kind: "missing" }>,
    value: string,
  ): Promise<void> {
    await this.run(fillNeed(pending.understanding, pending.need, value), this.userTurnBefore());
  }

  private async retryMessage(): Promise<void> {
    const text = this.failedText;
    if (text.length === 0) return;
    this.set({ trouble: null });
    await this.run(text, this.userTurnBefore());
  }

  private userTurnBefore(): string | undefined {
    return lastUserTurnId(this.state.turns);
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
    return {
      names,
      today: this.deps.today(),
      lastAnswer: this.state.lastAnswer,
      labels: this.deps.labels ?? {},
    };
  }

  /** يضع نتيجة رسالة بعد رسالتها: أجوبة بالترتيب، أو سؤالاً، أو سطراً. */
  private present(outcome: AskOutcome, afterTurnId: string | undefined): void {
    const turns = this.state.turns;
    const insert = (added: AskTurn[]): AskTurn[] => insertTurns(turns, afterTurnId, added);
    switch (outcome.kind) {
      case "answers": {
        const answers = outcome.items.map(answerTurn);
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
        const turn = askTurn(outcome.ask.text, outcome.ask.buttons);
        this.waiting = {
          pending: outcome.ask.pending,
          values: outcome.ask.values,
          afterTurnId: afterTurnId ?? turn.id,
        };
        this.set({ turns: insert([turn]) });
        return;
      }
      case "line":
        this.set({ turns: insert([lineTurn(outcome.line)]) });
        return;
      case "offline": {
        /* لا إنترنت: النص يبقى في الخانة (نص الأمر ح2) — يُعاد إلى الكتابة وتُمسح رسالته من الخيط. */
        const text = this.userTextOf(afterTurnId) ?? this.failedText;
        this.failedText = text;
        this.set({
          trouble: { kind: "offline", text: OFFLINE_TEXT },
          turns: turns.filter(turn => turn.id !== afterTurnId),
          composer: this.state.composer.length === 0 ? text : this.state.composer,
        });
        return;
      }
      case "failed": {
        this.failedText = this.userTextOf(afterTurnId) ?? this.failedText;
        this.set({ trouble: { kind: "failed", text: FIGURES_FAILED } });
        return;
      }
      case "signed-out":
        this.deps.onSignedOut?.();
        return;
    }
  }

  private userTextOf(turnId: string | undefined): string | undefined {
    const turn = this.state.turns.find(item => item.id === turnId);
    return turn?.who === "user" ? turn.text : undefined;
  }

  /* ---------- أزرار الجواب ---------- */

  /** زر معتمد إلى فعله: صفحة في مايكرو، أو سؤال يُجاب، أو إظهار المبالغ، أو «كيف حُسب؟». */
  private async press(label: string, turnId: string): Promise<void> {
    const turn = this.state.turns.find(item => item.id === turnId);
    if (!turn || turn.who !== "micro" || (turn.kind !== "answer" && turn.kind !== "line")) return;
    if (label === HOW_COMPUTED) {
      this.dispatch({ type: "toggle-operations", turnId });
      return;
    }
    if (label === ACTION_LABELS.showAmounts) {
      this.deps.showAmounts?.();
      return;
    }
    if (label === "أعد المحاولة") {
      await this.retryMessage();
      return;
    }
    if (label === "أرسل السؤال لتحسين مايكرو") {
      const text = lastUserText(this.state.turns);
      if (text !== undefined) await this.deps.api.sendImprovement(text);
      return;
    }
    const question = BUTTON_QUESTIONS[label];
    if (question) {
      await this.run(question, turnId);
      return;
    }
    const page = pageForButton(label, turn);
    if (page) this.deps.navigate?.(page);
  }
}
