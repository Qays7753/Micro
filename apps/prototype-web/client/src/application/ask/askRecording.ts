/**
 * تسجيل العمليات من بطاقة «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح4).
 *
 * ينسّق بطاقة التسجيل على المخزن: يفتحها لفهم تسجيل، ويأخذ أجوبة أسئلتها
 * (أزراراً أو كتابة أو تعديلاً بالكلام عبر المحرّك)، ويفحصها قبل الحفظ
 * (`draft-check`)، ثم يحفظها بعد «تأكيد» فقط: `planDraftWrites` ثم
 * `saveDraftWrites` بدالة الحفظ التي تحقنها الصفحة (`saveManageRecord`)، وبمفاتيح
 * طلب ثابتة من مفتاح البطاقة، فضغطتان أو انقطاع ثم إعادة محاولة لا يكرران
 * عملية. وبعد الحفظ يعلن «تم الحفظ» مع «تراجع» بالآلية الموجودة.
 *
 * بلا React ولا DOM؛ النصوص كلها من دوال البطاقة النقية (`askCard`) ومن المحرّك.
 */
import { composeFailure, understandMessage, type AskOperationDraft } from "@micro-domain/ask/index.js";
import { isOfflineError } from "./askApi";
import {
  answerQuestion,
  markReviewed,
  newCard,
  nextQuestion,
  setField,
  type AskCard,
  type CardQuestion,
} from "./askCard";
import { typedAnswer } from "./askCardAnswers";
import { canConfirm, cardView, checkNotices, noticeAction, OCCURRENCE_BUTTONS } from "./askCardChecks";
import type { AskQuestionContext } from "./askQuestion";
import { FIGURES_FAILED } from "./askTexts";
import { insertTurns, nextTurnId, type AskTurn } from "./askTurns";
import {
  planDraftWrites,
  saveDraftWrites,
  type DraftBlock,
  type DraftWrite,
  type DoneWrite,
} from "./recording/draftWrites";
import type { AskDependencies, AskSaveUndo, AskStore } from "./askState";

const OFFLINE_TEXT = composeFailure("لا إنترنت").text;
const SALE_KINDS: ReadonlySet<string> = new Set(["sale_delivered", "order", "prepayment"]);

/** الحقول التي تُعدّل من البطاقة بأسمائها كما تصل الأحداث. */
const FIELD_NAMES: readonly AskOperationDraft["missing"][number][] = [
  "amount",
  "paid",
  "quantity",
  "time",
  "item",
  "person",
  "category",
  "box",
  "to_box",
  "date",
];

/** معرّف بطاقة جديد عشوائي: منه مفاتيح الطلبات، فلا يتكرر مفتاح عملية بعد إعادة تحميل. */
const newCardId = (): string => globalThis.crypto?.randomUUID() ?? `ask-card-${Math.random()}`;

/** ما يمنعه التخطيط إلى حقل سؤاله؛ `schedule` و`date` تُعالجان بملاحظات الفحص. */
const BLOCK_FIELD: Partial<Record<DraftBlock, AskOperationDraft["missing"][number]>> = {
  missing: "amount",
  amount: "amount",
  box: "box",
  person: "person",
};

export class AskRecording {
  /** بعد نجاح الحفظ: أسماء المشروع قد تغيّرت (اسم جديد) — يحدّثها المتحكّم. */
  onSaved: (() => void) | null = null;
  /** أُغلق مصير البطاقة (النسخة الثالثة، ج12): حفظاً ناجحاً أو إلغاءً — فيُجاب بعده عن سؤال رافقها. */
  onSettled: ((turnId: string, saved: boolean) => void) | null = null;

  constructor(
    private readonly store: AskStore,
    private readonly deps: AskDependencies,
  ) {}

  private get state() {
    return this.store.getState();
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

  private cardOf(turnId: string): AskCard | null {
    const turn = this.state.turns.find(item => item.id === turnId);
    return turn?.who === "micro" && turn.kind === "card" ? turn.card : null;
  }

  /** يعدّل بطاقة في الخيط ويحسب شكلها للعرض من جديد. */
  private update(turnId: string, change: (card: AskCard) => AskCard): void {
    this.store.set({
      turns: this.state.turns.map(turn => {
        if (turn.id !== turnId || turn.who !== "micro" || turn.kind !== "card") return turn;
        const card = change(turn.card);
        return { ...turn, card, view: cardView(card, this.context()) };
      }),
    });
  }

  /** آخر بطاقة تنتظر جواب سؤالها: عملها المعنية للفهم (تعديل بالكلام) والكتابة. */
  pending(): { turnId: string; operation: number; question: CardQuestion } | null {
    const turns = this.state.turns;
    for (let index = turns.length - 1; index >= 0; index -= 1) {
      const turn = turns[index];
      if (turn?.who !== "micro" || turn.kind !== "card" || turn.card.phase !== "asking") continue;
      const question = nextQuestion(turn.card, this.context());
      return question ? { turnId: turn.id, operation: question.operation, question } : null;
    }
    return null;
  }

  /** المسودة المفتوحة للفهم: عملية السؤال الحالي، أو عملية البطاقة التي في المراجعة —
   * فتُفهم «خليها 7» و«كاش» تعديلاً عليها، و«نعم» طلب تأكيد. */
  openDraft(): AskOperationDraft | null {
    const pending = this.pending();
    if (pending) return this.cardOf(pending.turnId)?.operations[pending.operation] ?? null;
    const open = this.openCardId();
    return open ? (this.cardOf(open)?.operations[0] ?? null) : null;
  }

  /** آخر بطاقة مفتوحة للتعديل (سؤال أو مراجعة) ولم تُحفظ. */
  private openCardId(): string | null {
    const turns = this.state.turns;
    for (let index = turns.length - 1; index >= 0; index -= 1) {
      const turn = turns[index];
      if (
        turn?.who === "micro" &&
        turn.kind === "card" &&
        (turn.card.phase === "asking" || turn.card.phase === "review")
      ) {
        return turn.id;
      }
    }
    return null;
  }

  /** يفتح بطاقة لفهم تسجيل ويضعها في الخيط بعد رسالته، ثم يبدأ أسئلتها؛ ويعيد معرّف رسالتها. */
  openCard(
    operations: readonly AskOperationDraft[],
    unread: readonly string[],
    confident: boolean,
    afterTurnId: string | undefined,
    guessedOther: readonly string[],
  ): string {
    const card = newCard(newCardId(), operations, unread, confident, guessedOther);
    const turn: AskTurn = {
      id: nextTurnId(),
      who: "micro",
      kind: "card",
      card,
      view: cardView(card, this.context()),
    };
    this.store.set({ turns: insertTurns(this.state.turns, afterTurnId, [turn]) });
    void this.check(turn.id);
    return turn.id;
  }

  /** تعديل بالكلام على العملية المفتوحة (من المحرّك): يبدّلها في بطاقتها. */
  applyEdit(draft: AskOperationDraft): void {
    const pending = this.pending();
    const turnId = pending ? pending.turnId : this.openCardId();
    const card = turnId ? this.cardOf(turnId) : null;
    if (!turnId || !card) return;
    this.apply(turnId, replaceOperation(card, pending?.operation ?? 0, draft));
  }

  /** زر من أزرار سؤال البطاقة. */
  answer(turnId: string, label: string): void {
    const card = this.cardOf(turnId);
    const question = card ? nextQuestion(card, this.context()) : null;
    if (!card || !question || !question.buttons.includes(label)) return;
    this.apply(turnId, answerQuestion(card, question, label, this.context()));
  }

  /** نص مكتوب بعد سؤال البطاقة: تعديل يفهمه المحرّك، أو قيمة حقل السؤال؛ false إن لم يصلح جواباً. */
  answerTyped(turnId: string, text: string): boolean {
    const card = this.cardOf(turnId);
    const question = card ? nextQuestion(card, this.context()) : null;
    if (!card || !question) return false;
    const draft = card.operations[question.operation];
    if (!draft) return false;
    const names = this.state.names;
    if (!names) return false;
    const understood = understandMessage({
      text,
      today: this.deps.today(),
      names,
      openDraft: draft,
      lastAnswer: null,
    });
    if (understood.kind === "edit" && understood.special !== "press_confirm") {
      const edited = understood.operations[0];
      if (edited && !sameDraft(edited, draft)) {
        this.apply(turnId, replaceOperation(card, question.operation, edited));
        return true;
      }
    }
    const value = typedAnswer(question, text, this.context());
    if (value === null) return false;
    this.apply(turnId, setField(card, question.operation, question.field, value, this.context()));
    return true;
  }

  /** موعد دفع مفتوح بنوع المصروف: اقتراح في البطاقة، غير محدد، ولا يحفظ شيئاً وحده (البند 5). */
  private async suggestOccurrence(turnId: string): Promise<void> {
    const card = this.cardOf(turnId);
    const fetchOccurrence = this.deps.fetchOccurrence;
    if (!card || !fetchOccurrence) return;
    const draft = card.operations.find(
      operation => operation.type === "expense" && operation.category !== null,
    );
    const category = draft?.category;
    if (!draft || !category) return;
    try {
      const response = await fetchOccurrence(category);
      this.update(turnId, current =>
        sameOperations(current.operations, card.operations)
          ? { ...current, occurrence: response.occurrence }
          : current,
      );
    } catch {
      /* تعذّر الاقتراح لا يمنع الحفظ: لا اقتراح. */
    }
  }

  /** «نعم» على «هل تسجّل هذه العملية؟» تُتم المراجعة؛ و«لا» تلغي البطاقة. */
  review(turnId: string, answer: string): void {
    const card = this.cardOf(turnId);
    if (!card) return;
    if (
      card.occurrence !== null &&
      !card.occurrenceAnswered &&
      (OCCURRENCE_BUTTONS as readonly string[]).includes(answer)
    ) {
      this.update(turnId, current => ({
        ...current,
        occurrenceAnswered: true,
        linkOccurrence: answer === OCCURRENCE_BUTTONS[0],
      }));
      return;
    }
    if (card.reviewed || !(card.unread.length > 0 || card.notConfident)) return;
    if (answer === "لا") {
      this.cancel(turnId);
      return;
    }
    if (answer === "نعم") this.apply(turnId, markReviewed(card));
  }

  /** زر في ملاحظة فحص: قبول أو إلغاء أو جدولة اليوم أو فتح صفحة. */
  notice(turnId: string, index: number, label: string): void {
    const card = this.cardOf(turnId);
    if (!card) return;
    const notice = checkNotices(card, this.context())[index];
    if (!notice || !notice.buttons.includes(label)) return;
    const result = noticeAction(card, notice, label, this.context());
    if (result.cancel) {
      this.cancel(turnId);
      return;
    }
    if (result.page) {
      this.deps.navigate?.(result.page);
      return;
    }
    this.apply(turnId, result.card);
  }

  /** تعديل حقل من حقول البطاقة. */
  edit(turnId: string, operation: number, field: string, value: string): void {
    const card = this.cardOf(turnId);
    if (!card || card.phase === "saving" || card.phase === "saved") return;
    const typed = FIELD_NAMES.find(name => name === field);
    if (!typed) return;
    this.apply(turnId, setField(card, operation, typed, value, this.context()));
  }

  cancel(turnId: string): void {
    const card = this.cardOf(turnId);
    if (!card || card.phase === "saving" || card.phase === "saved") return;
    this.store.set({ turns: this.state.turns.filter(turn => turn.id !== turnId) });
    this.onSettled?.(turnId, false);
  }

  /** يعتمد البطاقة بعد إجابتها: إن بقي سؤال فمرحلة السؤال، وإلا فحص الخادم ثم المراجعة. */
  private apply(turnId: string, card: AskCard): void {
    const question = nextQuestion(card, this.context());
    this.update(turnId, () => ({
      ...card,
      phase: question ? "asking" : card.phase === "review" ? "review" : "asking",
      failure: null,
    }));
    if (!question) void this.check(turnId);
  }

  /** فحص ما قبل الحفظ من الخادم لكل عمليات البطاقة؛ إن تعذّر بقي «تأكيد» معطلاً حتى ينجح. */
  async check(turnId: string): Promise<void> {
    const card = this.cardOf(turnId);
    if (!card || card.phase === "saving" || card.phase === "saved" || nextQuestion(card, this.context()))
      return;
    this.update(turnId, current => ({ ...current, phase: "review", failure: null }));
    try {
      const { checks } = await this.deps.api.checkDrafts(card.operations);
      this.update(turnId, current =>
        sameOperations(current.operations, card.operations) ? { ...current, checks } : current,
      );
      await this.suggestOccurrence(turnId);
    } catch (error) {
      this.update(turnId, current => ({
        ...current,
        failure: isOfflineError(error) ? OFFLINE_TEXT : FIGURES_FAILED,
      }));
    }
  }

  /** «تأكيد»: يخطط كتابات العمليات كلها وينفذها واحدة بعد واحدة؛ لا شيء قبله. */
  async confirm(turnId: string): Promise<void> {
    const card = this.cardOf(turnId);
    if (!card || !canConfirm(card, this.context())) return;
    await this.save(turnId);
  }

  /** «أعد المحاولة» بعد فشل أو حفظ جزء: نفس المفاتيح، فما حُفظ لا يتكرر. */
  async retry(turnId: string): Promise<void> {
    const card = this.cardOf(turnId);
    if (!card || (card.phase !== "failed" && card.phase !== "partial")) return;
    await this.save(turnId);
  }

  /** إعادة فحص الخادم بعد تعذّره. */
  async recheck(turnId: string): Promise<void> {
    const card = this.cardOf(turnId);
    if (card?.phase === "review") await this.check(turnId);
  }

  private async save(turnId: string): Promise<void> {
    const card = this.cardOf(turnId);
    const names = this.state.names;
    if (!card || !names) return;
    const catalog = { ...names, today: this.deps.today() };
    const planned: Array<{ operation: number; writes: DraftWrite[] }> = [];
    for (const [index, draft] of card.operations.entries()) {
      const plan = planDraftWrites(
        draft,
        `${card.id}-${index}`,
        catalog,
        card.checks[index]?.dueSchedule ?? null,
        /* المصروف المربوط بالموعد المقترح باختيار الصاحب فقط. */
        card.linkOccurrence && draft.type === "expense" && card.occurrence !== null
          ? { scheduleId: card.occurrence.scheduleId, dueOn: card.occurrence.dueOn }
          : null,
      );
      if ("writes" in plan) {
        planned.push({ operation: index, writes: plan.writes });
        continue;
      }
      /* ما يمنعه التخطيط من نقص يعود سؤالاً؛ والموعد وتاريخه ملاحظتا الفحص. */
      const field = BLOCK_FIELD[plan.blocked];
      this.update(turnId, current => ({
        ...current,
        phase: field ? "asking" : "review",
        operations: field
          ? replaceOperation(current, index, { ...current.operations[index]!, missing: [field] }).operations
          : current.operations,
      }));
      return;
    }
    this.update(turnId, current => ({ ...current, phase: "saving", failure: null, partial: null }));
    if (!this.deps.saveRecord) {
      this.update(turnId, current => ({ ...current, phase: "review", failure: FIGURES_FAILED }));
      return;
    }
    const writes = planned.flatMap(entry => entry.writes);
    const operationOf = planned.flatMap(entry => entry.writes.map(() => entry.operation));
    const result = await saveDraftWrites(writes, this.deps.saveRecord);
    if (result.failed === null) {
      this.update(turnId, current => ({ ...current, phase: "saved", failure: null }));
      /* «تم الحفظ» مع «تراجع» بالآلية الموجودة؛ بلا تراجع ممكن لا وعد به. */
      const undo = undoOf(
        result.done,
        card.operations.map(draft => draft.type),
      );
      if (undo) this.deps.announceSave?.({ text: "saved", undo });
      this.onSaved?.();
      this.onSettled?.(turnId, true);
      return;
    }
    /* ما حُفظ باقٍ؛ والعملية التي توقفت عندها الكتابة تبقى مع التي بعدها. */
    const stopped = operationOf[result.failed.index];
    const saved = new Set(
      result.done.map((_, index) => operationOf[index]).filter(operation => operation !== stopped),
    ).size;
    const remaining = Math.max(card.operations.length - saved, 1);
    this.update(turnId, current => ({
      ...current,
      phase: result.done.length === 0 ? "failed" : "partial",
      failure: result.done.length === 0 && result.failed ? failureText(result.failed.error, this.deps) : null,
      partial: result.done.length === 0 ? null : { saved, remaining },
    }));
  }
}

function failureText(error: unknown, deps: AskDependencies): string {
  if (isOfflineError(error)) return OFFLINE_TEXT;
  return deps.writeErrorText?.(error) ?? FIGURES_FAILED;
}

/** أسماء عمليات البطاقة في «تم التراجع عن …» — بالعربية الفصحى المختصرة. */
const UNDO_LABELS: Readonly<Record<string, string>> = {
  sale: "البيع",
  order: "الطلب",
  collect: "التحصيل",
  pay_debt: "السداد",
  expense: "المصروف",
  deposit: "الإيداع",
  withdrawal: "السحب",
  transfer: "التحويل",
  pay_schedule: "دفع الموعد",
  credit_purchase: "الشراء",
};

/** «تم التراجع عن البيع والتحصيل»: عمليات البطاقة كلها بالترتيب، إن كانت أكثر من واحدة. */
function undoneTextOf(types: readonly string[]): string | undefined {
  const labels = types.map(type => UNDO_LABELS[type] ?? "العملية");
  return labels.length > 1 ? `تم التراجع عن ${labels.join(" و")}` : undefined;
}

/** «تراجع»: البيع كله بمعرّفات حفظه إن كان في البطاقة بيع، وإلا العمليات المفردة.
 *  بطاقة ببيع وتحصيل: التحصيل عملية مفردة من الحفظ نفسه، فينقل مع البيع ليُعكسا معاً
 *  في معاملة واحدة — الكل أو لا شيء (أمر 1/1/2027، البند 4). */
function undoOf(done: readonly DoneWrite[], types: readonly string[]): AskSaveUndo | null {
  const saleId = done.find(write => write.outcome.result.data?.saleId)?.outcome.result.data?.saleId;
  if (typeof saleId === "string") {
    const saleRequestIds = new Set(
      done.filter(write => SALE_KINDS.has(write.kind)).map(write => write.requestId),
    );
    const operationIds = done.flatMap(write =>
      !SALE_KINDS.has(write.kind) && write.outcome.result.operationId
        ? [write.outcome.result.operationId]
        : [],
    );
    const undoneText = undoneTextOf(types);
    return {
      type: "sale",
      saleId,
      requestIds: [
        ...saleRequestIds,
        ...done.filter(write => !SALE_KINDS.has(write.kind)).map(write => write.requestId),
      ],
      ...(operationIds.length === 0 ? {} : { operationIds }),
      ...(undoneText === undefined ? {} : { undoneText }),
    };
  }
  const operationIds = done.flatMap(write =>
    write.outcome.result.operationId ? [write.outcome.result.operationId] : [],
  );
  return operationIds.length > 0 ? { type: "operations", operationIds } : null;
}

function replaceOperation(card: AskCard, operation: number, draft: AskOperationDraft): AskCard {
  return {
    ...card,
    operations: card.operations.map((item, index) => (index === operation ? draft : item)),
    checks: card.checks.map((check, index) => (index === operation ? null : check)),
  };
}

function sameDraft(a: AskOperationDraft, b: AskOperationDraft): boolean {
  /* كل قيمة تُحفظ أو تُفحص، لا بعضها؛ وعلامة «تأكّد منه» ليست قيمة. */
  const values = (draft: AskOperationDraft): string =>
    JSON.stringify({ ...draft, guessed: [] }, Object.keys(draft).sort());
  return values(a) === values(b);
}

function sameOperations(a: readonly AskOperationDraft[], b: readonly AskOperationDraft[]): boolean {
  return a.length === b.length && a.every((draft, index) => sameDraft(draft, b[index]!));
}
