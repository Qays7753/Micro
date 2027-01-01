/**
 * حالة «اسأل مايكرو» ومخزنها وتبعياتها (أمر الشاشة 31/12/2026 — DOC-079/WS-277).
 *
 * المتحكّم (`askController`) يوزّع الأحداث على أجزاء الشاشة (المحادثة، البداية،
 * والتسجيل والمساعد والصوت لاحقاً)، وكل جزء يعمل على هذا المخزن الواحد بحقن
 * التبعيات نفسها — فتبقى الشاشة حالة واحدة يشترك فيها الصفحة (subscribe/getState).
 * بلا React ولا DOM.
 */
import type { ExpenseOccurrenceSuggestion } from "@/application/manage/api/shapes";
import type {
  AskAssistantStatus,
  AskFigureRequest,
  AskLastAnswer,
  AskNamesResponse,
} from "@micro-domain/ask/index.js";
import type { AskApi } from "./askApi";
import { groupQuestions, type QuestionGroupView, type StartView } from "./askStart";
import type { DraftWriteKind, WriteOutcome } from "./recording/draftWrites";
import type { AskTurn } from "./askTurns";
import type { AskVoicePort, AskVoiceState } from "./askVoicePort";
import type { AskHistoryPort } from "./askHistoryService";
import { HISTORY_IDLE, type AskHistoryState } from "./askHistoryTexts";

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
  /* ---------- التسجيل (ح4): دوال مانج يمرّرها الفتح من بابه، فلا يستورد بيت «اسأل» من بيت مانج (R9). ---------- */
  /** حفظ كتابة واحدة من البطاقة (`saveManageRecord`): نوعها ومفتاحها الثابت ومدخلها. */
  saveRecord?: (
    kind: DraftWriteKind,
    requestId: string,
    input: Record<string, unknown>,
  ) => Promise<WriteOutcome>;
  /** إعلان «تم الحفظ» مع «تراجع» بالآلية الموجودة في مايكرو (`announceSave`). */
  announceSave?: (input: { text: "saved"; undo: AskSaveUndo }) => void;
  /** موعد دفع مفتوح بنوع المصروف (اقتراح في البطاقة، لا يحفظ وحده) — `fetchExpenseOccurrenceSuggestion`. */
  fetchOccurrence?: (category: string) => Promise<ExpenseOccurrenceSuggestion>;
  /** نص خطأ كتابة من خادم مانج بخريطة أخطائه (`manageErrorText`). */
  writeErrorText?: (error: unknown) => string;
  /** المبالغ مخفية الآن (الاستشارة تحتاجها ظاهرة). */
  amountsHidden?: () => boolean;
  /** تسجيل الصوت في المتصفح (ح6): غيابه = لا زر ميكروفون. */
  voice?: AskVoicePort;
  /* ---------- المحادثات (ح7): مخزن «اسأل» المحلي من بابه، والحساب صاحب المحادثات. ---------- */
  history?: AskHistoryPort;
  /** الحساب الداخل الآن (بريده كما في علامة آخر حساب)؛ null = لا قائمة ولا تسجيل. */
  account?: () => string | null;
}

/** ما يعكسه «تراجع» في رسالة «تم الحفظ»: بيع كامل بمعرّفات حفظه، أو عمليات مفردة. */
export type AskSaveUndo =
  | { type: "operations"; operationIds: string[]; undoneText?: string }
  | {
      type: "sale";
      saleId: string;
      requestIds: string[];
      operationIds?: string[];
      undoneText?: string;
    };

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
  /** حالة المساعد الذكي من الخادم عند الفتح (ح5)؛ null = مطفأ أو تعذّر. */
  assistant: AskAssistantStatus | null;
  /** طلبات أرقام آخر جواب ظاهر، يسأل عنها «لماذا؟» (الشرح تحت الرقم). */
  lastRequests: AskFigureRequest[];
  /** الصوت (ح6): ساكن، أو تسجيل بنصّ وقته، أو تحويل، أو ملاحظة معتمدة. */
  voice: AskVoiceState;
  /** المحادثات (ح7): القائمة مفتوحة؟ ومحادثات الحساب، وتأكيد حذف الكل. */
  history: AskHistoryState;
}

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
  assistant: null,
  lastRequests: [],
  voice: { phase: "idle" },
  history: HISTORY_IDLE,
};

/** مخزن الحالة: قراءة واشتراك وكتابة بدمج جزئي؛ كل كتابة تخبر المشتركين. */
export class AskStore {
  private state: AskViewState = initial;
  private readonly listeners = new Set<() => void>();

  getState = (): AskViewState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set = (patch: Partial<AskViewState>): void => {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  };
}
