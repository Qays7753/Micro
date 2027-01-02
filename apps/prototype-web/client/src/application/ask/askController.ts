/**
 * متحكّم «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277).
 *
 * يفتح الشاشة (الأسماء، والبداية بسطرها المهم) ويوزّع أحداثها على أجزائها:
 * المحادثة (`askConversation`)، والبداية و«كل الأسئلة» هنا؛ والتسجيل (ح4)
 * والمساعد (ح5) والصوت (ح6) والمحادثات (ح7) أجزاء على المخزن نفسه.
 * بلا React ولا DOM؛ الصفحة تشترك في الحالة (subscribe/getState) وتمرّر
 * أحداثها إليه، والمكوّنات تعرض الحالة فقط. الشبكة والتنقل والأفعال تدخل
 * بالحقن (`AskDependencies`) فتُختبر بلا شبكة.
 */
import type { AskNamesResponse } from "@micro-domain/ask/index.js";
import { isNoProjectError, isOfflineError, isSignedOutError } from "./askApi";
import { pageForButton } from "./askButtons";
import { AskAssistant } from "./askAssistant";
import { AskConversation } from "./askConversation";
import { AskVoice } from "./askVoice";
import { AskHistory } from "./askHistory";
import { AskRecording } from "./askRecording";
import {
  EXAMPLE_ADVICE,
  EXAMPLE_FIGURE,
  EXAMPLE_RECORD,
  groupQuestions,
  startRequests,
  startView,
} from "./askStart";
import { AskStore, type AskDependencies, type AskPhase, type AskViewState } from "./askState";

export type { AskDependencies, AskPhase, AskViewState } from "./askState";
export type { AskOperationRow, AskTurn } from "./askTurns";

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
  /* ---------- بطاقة التسجيل (ح4) ---------- */
  /** زر في سؤال البطاقة أو في ملاحظات فحصها. */
  | { type: "card-answer"; turnId: string; label: string }
  | { type: "card-review"; turnId: string; answer: string }
  | { type: "card-notice"; turnId: string; index: number; label: string }
  /** تعديل حقل من البطاقة: قيمته نصّ كما يُكتب. */
  | { type: "card-edit"; turnId: string; operation: number; field: string; value: string }
  | { type: "card-confirm"; turnId: string }
  | { type: "card-retry"; turnId: string }
  | { type: "card-recheck"; turnId: string }
  | { type: "card-cancel"; turnId: string }
  /* ---------- المساعد الذكي (ح5) ---------- */
  /** [أسمح] أو [ليس الآن] في بطاقة الإذن: نصّ الزر كما ظهر. */
  | { type: "assistant-consent"; turnId: string; label: string }
  /** زر من أزرار سؤال المساعد: الخيار يُرسل رسالةً من المستخدم. */
  | { type: "assistant-ask"; turnId: string; option: string }
  /** [نعم] أو [لا] على «هل أتذكّر هذا؟»: نصّ الزر كما ظهر. */
  | { type: "assistant-remember"; turnId: string; label: string }
  /* ---------- الصوت (ح6) ---------- */
  /** زر الميكروفون: يبدأ التسجيل أو ينهيه. */
  | { type: "voice-toggle" }
  /** [إلغاء] أثناء التسجيل. */
  | { type: "voice-cancel" }
  /* ---------- المحادثات (ح7) ---------- */
  /** فتح قائمة المحادثات أو إغلاقها. */
  | { type: "history-toggle" }
  /** فتح محادثة قديمة في الخيط. */
  | { type: "history-open"; id: string }
  | { type: "history-delete"; id: string }
  /** «احذف كل المحادثات»: أول ضغطة تعرض التأكيد. */
  | { type: "history-delete-all" }
  | { type: "history-confirm-all" }
  | { type: "history-cancel-all" }
  /** مثال من أمثلة البداية، بنصّه المعتمد. */
  | { type: "example"; key: "figure" | "record" | "advice" }
  /** عنوان مختار من «كل الأسئلة»: يُجاب عن سؤاله برقمه. */
  | { type: "ask-question"; questionId: number }
  /** ضغط السطر المهم: يفتح صفحته. */
  | { type: "important" }
  /** زر نص المشروع الفارغ («سجّل أول عملية»). */
  | { type: "start-action" };

/** أمثلة البداية الثلاثة (القسم 8) بنصّها المعتمد. */
const EXAMPLES = { figure: EXAMPLE_FIGURE, record: EXAMPLE_RECORD, advice: EXAMPLE_ADVICE } as const;

export class AskController {
  private readonly store = new AskStore();
  private readonly conversation: AskConversation;
  private readonly recording: AskRecording;
  private readonly assistant: AskAssistant;
  private readonly voice: AskVoice;
  private readonly history: AskHistory;
  private openToken = 0;

  constructor(private readonly deps: AskDependencies) {
    this.recording = new AskRecording(this.store, deps);
    this.recording.onSaved = () => void this.refreshNames();
    /* النسخة الثالثة (ج12): سؤال رافق عملية يُجاب بعد تأكيد بطاقتها أو إلغائها. */
    this.recording.onSettled = (turnId, saved) => void this.conversation.cardSettled(turnId, saved);
    this.assistant = new AskAssistant(this.store, deps);
    this.conversation = new AskConversation(this.store, deps, this.recording, this.assistant);
    this.voice = new AskVoice(this.store, deps, this.assistant);
    this.history = new AskHistory(this.store, deps);
    this.conversation.history = this.history;
    /* فهم المساعد يُوجَّه كرسالة مايكرو، وانقطاع الاتصال في طلبه بطريق الشاشة الموحّد. */
    this.assistant.route = (understanding, afterTurnId) =>
      this.conversation.runUnderstanding(understanding, afterTurnId);
    this.assistant.offline = afterTurnId => this.conversation.presentOffline(afterTurnId);
  }

  getState = (): AskViewState => this.store.getState();

  /** الصوت متاح (ح6): مفعّل من الخادم والمتصفح يدعم التسجيل. */
  voiceAvailable = (): boolean => this.voice.available();

  subscribe = (listener: () => void): (() => void) => this.store.subscribe(listener);

  /** فتح الصفحة: الأسماء التي يحتاجها فهم الكلام؛ و404 «لا مشروع» حالة خاصة. */
  async open(): Promise<void> {
    const token = ++this.openToken;
    this.store.set({ phase: "opening", failure: null });
    try {
      const names = await this.deps.api.getNames();
      if (token !== this.openToken) return;
      await this.applyNames(names, token);
      /* حالة المساعد الذكي عند الفتح (ح5): تعذّرها = مطفأ، ولا تؤخر الشاشة. */
      void this.assistant.load();
    } catch (error) {
      if (token !== this.openToken) return;
      if (isNoProjectError(error)) {
        this.store.set({ phase: "no-project", names: null });
        return;
      }
      if (isSignedOutError(error)) {
        this.deps.onSignedOut?.();
        this.store.set({ phase: "failed", failure: "other" });
        return;
      }
      this.store.set({ phase: "failed", failure: isOfflineError(error) ? "offline" : "other" });
    }
  }

  /** الأسماء تُحدَّث بعد كل حفظ (أمر الشاشة ح2)؛ الفشل يبقي القديمة. وإن
   * صار المشروع فيه عمليات (أو لم يعد) تُعاد البداية معه. */
  async refreshNames(): Promise<void> {
    try {
      const names = await this.deps.api.getNames();
      if (this.store.getState().phase !== "ready") return;
      const wasEmpty = this.store.getState().names?.firstOperationOn === null;
      if (wasEmpty !== (names.firstOperationOn === null)) await this.applyNames(names, this.openToken);
      else this.store.set({ names });
    } catch {
      /* الأسماء القديمة تبقى صالحة حتى الفتح القادم. */
    }
  }

  /** الأسماء تحدد البداية: المشروع الفارغ بنصّه المعتمد بلا أي رقم؛ وإلا
   * يُطلب السطر المهم من الخادم بنداء واحد، وإن تعذّرت أرقامه فبلا سطر. */
  private async applyNames(names: AskNamesResponse, token: number): Promise<void> {
    const today = this.deps.today();
    this.store.set({ phase: "ready", names, start: startView(names, [], today) });
    if (names.firstOperationOn === null) return;
    try {
      const { answers } = await this.deps.api.postFigures(startRequests(today));
      if (token === this.openToken) this.store.set({ start: startView(names, answers, today) });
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
        void this.conversation.retryMessage();
        return;
      case "composer-change":
        this.store.set({ composer: event.value });
        this.voice.dismiss();
        return;
      case "send":
        this.voice.dismiss();
        void this.conversation.submit();
        return;
      case "choose":
        void this.conversation.choose(event.index);
        return;
      case "toggle-operations":
        this.conversation.toggleOperations(event.turnId);
        return;
      case "button":
        void this.conversation.press(event.label, event.turnId);
        return;
      case "open-operation":
        this.deps.navigate?.(`/manage/activity/${encodeURIComponent(event.operationId)}`);
        return;
      case "toggle-all-questions":
        this.store.set({ allQuestionsOpen: !this.store.getState().allQuestionsOpen });
        return;
      case "search-change":
        this.store.set({ search: event.value, questions: groupQuestions(event.value) });
        return;
      case "example":
        void this.conversation.sendText(EXAMPLES[event.key]);
        return;
      case "ask-question":
        void this.conversation.sendQuestion(event.questionId);
        return;
      case "important": {
        const start = this.store.getState().start;
        if (start?.kind === "start" && start.important) this.deps.navigate?.(start.important.page);
        return;
      }
      case "start-action": {
        const start = this.store.getState().start;
        const page = start?.kind === "empty" ? pageForButton(start.button, undefined) : undefined;
        if (page) this.deps.navigate?.(page);
        return;
      }
      /* ---------- بطاقة التسجيل (ح4) ---------- */
      case "card-answer":
        this.recording.answer(event.turnId, event.label);
        return;
      case "card-review":
        this.recording.review(event.turnId, event.answer);
        return;
      case "card-notice":
        this.recording.notice(event.turnId, event.index, event.label);
        return;
      case "card-edit":
        this.recording.edit(event.turnId, event.operation, event.field, event.value);
        return;
      case "card-confirm":
        void this.recording.confirm(event.turnId);
        return;
      case "card-retry":
        void this.recording.retry(event.turnId);
        return;
      case "card-recheck":
        void this.recording.recheck(event.turnId);
        return;
      case "card-cancel":
        this.recording.cancel(event.turnId);
        return;
      /* ---------- المساعد الذكي (ح5) ---------- */
      case "assistant-consent":
        void this.assistant.consentAnswer(event.turnId, event.label);
        return;
      case "assistant-ask":
        void this.assistant.followUp(event.turnId, event.option);
        return;
      case "assistant-remember":
        void this.assistant.rememberAnswer(event.turnId, event.label);
        return;
      /* ---------- الصوت (ح6) ---------- */
      case "voice-toggle":
        this.voice.toggle();
        return;
      case "voice-cancel":
        this.voice.cancel();
        return;
      /* ---------- المحادثات (ح7) ---------- */
      case "history-toggle":
        void this.history.toggle();
        return;
      case "history-open":
        this.history.open(event.id);
        return;
      case "history-delete":
        void this.history.remove(event.id);
        return;
      case "history-delete-all":
        this.history.askDeleteAll();
        return;
      case "history-confirm-all":
        void this.history.confirmDeleteAll();
        return;
      case "history-cancel-all":
        this.history.cancelDeleteAll();
        return;
      case "back":
      case "create-project":
      /* التنقل ملك الصفحة (تعرف وجهة الرجوع والمسارات)؛ لا شيء هنا. */
    }
  }
}
