/**
 * محادثات «اسأل مايكرو» على الهاتف (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح7).
 *
 * قائمة محادثات الحساب من مخزن «اسأل» المحلي (21 يوماً، لا تدخل التصدير ولا
 * تُرسل)، بفتح محادثة وحذفها و«احذف كل المحادثات» بتأكيد. وكل جواب أرقام
 * يُسجَّل محادثة بأجزائه وطلبات أرقامه. فتح محادثة قديمة يعرضها في الخيط مع
 * وقتها وزر «حدّث الجواب». التخزين خلف باب مُحقن (`AskHistoryPort`) والحساب
 * من التبعيات، فلا يُلمس مخزن ولا حساب هنا. بلا React ولا DOM.
 */
import type { AskFigureRequest } from "@micro-domain/ask/index.js";
import type { AskHistoryAnswerPart, AskHistoryEntry } from "@/storage/local/types";
import { answerTurn, userTurn, type AskTurn } from "./askTurns";
import type { AskDependencies, AskStore } from "./askState";

import type { AskHistoryItem, AskHistoryState } from "./askHistoryTexts";

const TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Amman",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** وقت السؤال بتوقيت عمّان «DD/MM/YYYY HH:MM» (اللحظة مدخل صريح). */
export function historyTime(askedAt: number): string {
  const parts = TIME_FORMAT.formatToParts(askedAt);
  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find(part => part.type === type)?.value ?? "";
  return `${pick("day")}/${pick("month")}/${pick("year")} ${pick("hour")}:${pick("minute")}`;
}

function itemOf(entry: AskHistoryEntry): AskHistoryItem {
  return { id: entry.id, question: entry.question, answer: entry.answer, time: historyTime(entry.askedAt) };
}

/** جزء جواب محفوظ بصيغة جواب الشاشة (بلا عمليات ولا فترة محفوظتين). */
function answerItem(part: { questionId: number; text: string; notes: string[]; buttons: string[] }) {
  return {
    questionId: part.questionId,
    period: null,
    periodText: null,
    previousText: null,
    text: part.text,
    state: null,
    notes: part.notes.map(text => ({ text, buttons: [] as string[] })),
    buttons: part.buttons,
    operations: [],
    operationsTotal: 0,
    todayOnly: false,
  };
}

/** محادثة قديمة في الخيط: سؤال المستخدم مع وقته، ثم أجزاء جوابه معه وزر تحديثه.
 * بلا أجزاء محفوظة (محادثة قبل ح7) فالجواب نصاً واحداً. */
export function restoredTurns(
  entry: Pick<AskHistoryEntry, "question" | "answer" | "answers">,
  time: string,
): AskTurn[] {
  const parts = entry.answers ?? [];
  const answers: AskTurn[] =
    parts.length > 0
      ? parts.map(part => answerTurn(answerItem(part)))
      : [answerTurn(answerItem({ questionId: 0, text: entry.answer, notes: [], buttons: [] }))];
  return [
    { ...userTurn(entry.question), at: time },
    ...answers.map(turn => ({ ...turn, at: time, refresh: entry.question })),
  ] as AskTurn[];
}

export class AskHistory {
  /** المحادثات المحملة بأجزائها، لفتح واحدة منها؛ في الذاكرة فقط. */
  private entries = new Map<string, AskHistoryEntry>();

  constructor(
    private readonly store: AskStore,
    private readonly deps: AskDependencies,
  ) {}

  private get state() {
    return this.store.getState();
  }

  /** الحساب الحالي؛ بلا حساب (دخول لم يكتمل) لا قائمة ولا تسجيل. */
  private account(): string | null {
    return this.deps.account?.() ?? null;
  }

  private set(patch: Partial<AskHistoryState>): void {
    this.store.set({ history: { ...this.state.history, ...patch } });
  }

  /** فتح القائمة يحملها؛ وإغلاقها يلغي تأكيد الحذف. */
  async toggle(): Promise<void> {
    if (this.state.history.open) {
      this.set({ open: false, confirming: false });
      return;
    }
    this.set({ open: true, confirming: false });
    await this.load();
  }

  async load(): Promise<void> {
    const account = this.account();
    const port = this.deps.history;
    if (!account || !port) return;
    /* تعذّر التحميل: تبقى القائمة كما هي (لا نص معتمد لعطل المخزن). */
    const entries = await port.loadHistory(account).catch(() => null);
    if (!entries) return;
    this.entries = new Map(entries.map(entry => [entry.id, entry]));
    this.set({ items: entries.map(itemOf) });
  }

  /** تسجيل جواب أرقام بعد عرضه؛ تعذّره لا يوقف الشاشة. */
  record(
    question: string,
    answer: string,
    answers: AskHistoryAnswerPart[],
    requests: AskFigureRequest[],
  ): void {
    const account = this.account();
    const port = this.deps.history;
    if (!account || !port) return;
    void port
      .recordExchange({ question, answer, answers, requests }, account)
      .then(() => undefined)
      .catch(() => undefined);
  }

  /** حذف محادثة واحدة من الحساب؛ تعذّره يبقيها في القائمة. */
  async remove(id: string): Promise<void> {
    const account = this.account();
    const port = this.deps.history;
    if (!account || !port) return;
    const removed = await port.deleteEntry(id, account).catch(() => false);
    if (!removed) return;
    this.entries.delete(id);
    this.set({ items: this.state.history.items.filter(item => item.id !== id) });
  }

  askDeleteAll(): void {
    if (this.state.history.items.length > 0) this.set({ confirming: true });
  }

  cancelDeleteAll(): void {
    this.set({ confirming: false });
  }

  async confirmDeleteAll(): Promise<void> {
    const account = this.account();
    const port = this.deps.history;
    this.set({ confirming: false });
    if (!account || !port) return;
    const cleared = await port.clearAll(account).catch(() => false);
    if (!cleared) return;
    this.entries.clear();
    this.set({ items: [] });
  }

  /** فتح محادثة قديمة في الخيط مع وقتها؛ وتُغلق القائمة. */
  open(id: string): void {
    const entry = this.entries.get(id);
    const item = this.state.history.items.find(candidate => candidate.id === id);
    if (!entry || !item) return;
    this.store.set({
      turns: restoredTurns(entry, item.time),
      trouble: null,
      lastAnswer: null,
      lastRequests: [],
      history: { ...this.state.history, open: false, confirming: false },
    });
  }
}
