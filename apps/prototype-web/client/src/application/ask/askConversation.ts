/**
 * السؤال والجواب في «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح2):
 * رسالة المستخدم من الفهم إلى الجواب موضوعاً في الخيط تحت رسالتها، وأسئلة
 * الناقص والخيار بأزرارها، وأزرار الجواب، والانتظار والفشل. بلا React ولا DOM:
 * يعمل على المخزن (`AskStore`) بالتبعيات المحقونة، والمتحكّم يوزّع الأحداث عليه.
 */
import {
  composeFailure,
  planQuestion,
  understandMessage,
  type AskAdvisorQuestion,
  type AskLastAnswer,
  type AskNamesResponse,
  type AskOperationDraft,
  type AskPreviousQuestion,
  type AskUnderstanding,
} from "@micro-domain/ask/index.js";
import {
  answerUnderstanding,
  choiceUnderstanding,
  fillNeed,
  readNeedValue,
  routeUnderstanding,
  type AskAnswerItem,
  type AskOutcome,
  type AskPending,
  type AskQuestionContext,
} from "./askQuestion";
import { ALL_QUESTIONS, questionTitle, questionUnderstanding } from "./askStart";
import { emptyUnderstanding, isExplanationRequest, SWITCH_ON } from "./askAssistantRules";
import { notUnderstood } from "./askGuidance";
import type { AskLine } from "./askOutcome";
import { REFRESH_ANSWER } from "./askHistoryTexts";
import type { AskAssistant } from "./askAssistant";
import type { AskHistory } from "./askHistory";
import { FIGURES_FAILED, HOW_COMPUTED } from "./askTexts";
import { ACTION_LABELS, BUTTON_QUESTIONS, pageForButton } from "./askButtons";
import {
  answerTurn,
  askTurn,
  insertTurns,
  lastUserText,
  lastUserTurnId,
  lineTurn,
  userTurn,
  type AskTurn,
} from "./askTurns";
import type { AskRecording } from "./askRecording";
import type { AskDependencies, AskStore } from "./askState";

const OFFLINE_TEXT = composeFailure("لا إنترنت").text;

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

/** سطر «لم يُفهم» بديلاً حين يتعذّر فهم المساعد لجواب سؤاله. */
function notUnderstoodLine(): AskLine {
  const outcome = notUnderstood(emptyUnderstanding());
  return outcome.kind === "line" ? outcome.line : { text: "", buttons: [] };
}

export class AskConversation {
  /** رسالة تنتظر جوابها (سؤال ناقص أو خيار) أو null. */
  private waiting: Waiting | null = null;
  /** الرسالة الأخيرة التي تعذرت، لإعادة محاولتها بالنص نفسه. */
  private failedText = "";
  /** سؤال المساعد الذي يجيب عنه الفهم الجاري (ج11): يُرسل مع الاستشارة ثم يُنسى. */
  private answerTo: string | null = null;
  /** سؤال رافق عملية (ج12): تُعرض البطاقة أولاً، ثم يُجاب عنه بعد تأكيد البطاقة أو إلغائها. */
  private questionAfterCard: {
    turnId: string | null;
    understanding: AskUnderstanding;
    afterTurnId: string | undefined;
  } | null = null;

  /** محادثات الهاتف (ح7) يسجل عليها جواب الأرقام؛ تضبطه المحادثة بعد إنشائها. */
  history: AskHistory | null = null;

  constructor(
    private readonly store: AskStore,
    private readonly deps: AskDependencies,
    private readonly recorder: AskRecording,
    private readonly assistant: AskAssistant,
  ) {}

  private get state() {
    return this.store.getState();
  }

  /** زر الإرسال: نص الخانة رسالة، أو قيمة لسؤال ينتظر مبلغاً أو نسبة. */
  async submit(): Promise<void> {
    const text = this.state.composer.trim();
    if (text.length === 0 || this.state.phase !== "ready") return;
    /* بطاقة تسجيل تنتظر جواب سؤالها (ح4): النص جوابها ما صلح جواباً. */
    const pending = this.recorder.pending();
    if (pending && this.recorder.answerTyped(pending.turnId, text)) {
      this.store.set({ composer: "" });
      return;
    }
    this.store.set({ composer: "" });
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
  async sendText(text: string): Promise<void> {
    if (this.state.phase !== "ready") return;
    this.waiting = null;
    const user = userTurn(text);
    this.store.set({ turns: [...this.state.turns, user], trouble: null });
    await this.run(text, user.id);
  }

  /** عنوان مختار من «كل الأسئلة» (ح3): رسالة المستخدم عنوانه، والفهم سؤاله
   * برقمه — فلا يعتمد على فهم نصّه (بعض العناوين لا تُفهم منه كنص). */
  async sendQuestion(questionId: number): Promise<void> {
    if (this.state.phase !== "ready") return;
    const title = questionTitle(questionId);
    if (!title) return;
    this.waiting = null;
    const user = userTurn(title);
    this.store.set({ turns: [...this.state.turns, user], trouble: null });
    await this.run(questionUnderstanding(questionId), user.id);
  }

  /** ضغط زر في سؤال ناقص أو خيار: يملأ الخانة في الفهم ويكمل بلا إعادة كتابة. */
  async choose(index: number): Promise<void> {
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

  async retryMessage(): Promise<void> {
    const text = this.failedText;
    if (text.length === 0) return;
    this.store.set({ trouble: null });
    await this.run(text, lastUserTurnId(this.state.turns));
  }

  /** «كيف حُسب؟»: يفتح عمليات الجواب أو يغلقها. */
  toggleOperations(turnId: string): void {
    this.store.set({
      turns: this.state.turns.map(turn =>
        turn.id === turnId && turn.who === "micro" && turn.kind === "answer"
          ? { ...turn, operationsOpen: !turn.operationsOpen }
          : turn,
      ),
    });
  }

  private async resolveMissing(
    pending: Extract<AskPending, { kind: "missing" }>,
    value: string,
  ): Promise<void> {
    await this.run(fillNeed(pending.understanding, pending.need, value), lastUserTurnId(this.state.turns));
  }

  /** سؤال المساعد المفتوح الذي يجيب عنه النص: آخر رسالة قبل رسالة المستخدم جوابُ مساعد
   *  فيه سؤال. (النسخة الثالثة، ج11.) */
  private openAdvisor(afterTurnId: string | undefined): AskAdvisorQuestion | null {
    const turns = this.state.turns;
    const at = turns.findIndex(turn => turn.id === afterTurnId);
    const before = at > 0 ? turns[at - 1] : undefined;
    if (before?.who !== "micro" || before.kind !== "assistant" || !before.ask || !before.request) return null;
    return {
      topic: before.request.understanding.topic ?? "general",
      question: before.ask.text,
    };
  }

  /** السؤال السابق الذي أجاب عنه مايكرو، لسياق طلب الفهم (ج11). */
  private previousQuestion(): AskPreviousQuestion | null {
    const last = this.state.lastAnswer;
    const id = last?.questionIds[0];
    return id === undefined ? null : { id, period: last?.period ?? null };
  }

  /** ينفّذ الطريق على نص أو فهم جاهز، ويضع نتيجته بعد رسالتها (بلا خلط عند التأخر). */
  private async run(input: string | AskUnderstanding, afterTurnId: string | undefined): Promise<void> {
    const names = this.state.names;
    if (!names || this.state.phase !== "ready") return;
    /* فهم جاهز (من المساعد): نصّه هو نص الرسالة التي جاء بعدها. */
    const spoken = typeof input === "string" ? input : (this.userTextOf(afterTurnId) ?? "");
    this.store.set({ busy: true });
    try {
      /* جواب مكتوب لسؤال المساعد (ج11): لا يُفهم بقارئ مايكرو (فقد يقرأ «بالكاش» سؤالاً
       * ولا يُسجّل عملية)، بل يُرسل للمساعد مع سؤاله؛ والمساعد المطفأ يعيد الطريق الاعتيادي. */
      const advisor = typeof input === "string" ? this.openAdvisor(afterTurnId) : null;
      if (advisor) {
        const assisted = await this.assistant.understandFor(spoken, notUnderstoodLine(), afterTurnId, {
          drafts: this.openDrafts(),
          advisor,
          previousQuestion: this.previousQuestion(),
        });
        if (assisted?.kind === "understanding") {
          this.answerTo = advisor.question;
          await this.run(assisted.understanding, afterTurnId);
          return;
        }
        if (assisted !== null) return;
      }
      const understanding =
        typeof input === "string"
          ? understandMessage({
              text: input,
              today: this.deps.today(),
              names,
              /* عملية بطاقة مفتوحة (ح4): «خليها 7» و«كاش» تعديل عليها. */
              openDraft: this.recorder.openDraft(),
              lastAnswer: this.state.lastAnswer,
            })
          : input;
      await this.settle(understanding, spoken, afterTurnId);
    } finally {
      this.store.set({ busy: false });
    }
  }

  /** مصير البطاقة حُسم (ج12): السؤال الذي رافقها يُجاب بعدها، حفظت أو أُلغيت. */
  async cardSettled(turnId: string, _saved: boolean): Promise<void> {
    const waiting = this.questionAfterCard;
    if (!waiting || waiting.turnId !== turnId) return;
    this.questionAfterCard = null;
    await this.run(waiting.understanding, waiting.afterTurnId);
  }

  /** المسودات المفتوحة على الهاتف لسياق طلب الفهم (ج11). */
  private openDrafts(): AskOperationDraft[] {
    const draft = this.recorder.openDraft();
    return draft ? [draft] : [];
  }

  /** فهم من المساعد الذكي (ح5) يُوجَّه كرسالة مايكرو: رقم أو بطاقة أو استشارة. */
  runUnderstanding(understanding: AskUnderstanding, afterTurnId: string | undefined): Promise<void> {
    return this.run(understanding, afterTurnId);
  }

  /** انقطاع الاتصال في طلب المساعد بعد رسالتها: طريق الشاشة الموحّد نفسه. */
  presentOffline(afterTurnId: string | undefined): void {
    this.present({ kind: "offline" }, afterTurnId);
  }

  /** يوجّه الفهم إلى نتيجته ويعرضها، ومعها ما يحتاج المساعد الذكي (ح5):
   * الرقم أولاً ثم جوابه تحته، والفهم لما لم يُفهم، والشرح تحت رقم ظاهر. */
  private async settle(
    understanding: AskUnderstanding,
    spoken: string,
    afterTurnId: string | undefined,
  ): Promise<void> {
    const ctx = this.context();
    const outcome = await routeUnderstanding(understanding, spoken, ctx, this.deps.api);
    /* عملية مع سؤال (ج12): البطاقة أولاً، والسؤال بعدها بعد التأكيد أو الإلغاء. */
    this.questionAfterCard =
      outcome.kind === "record" && understanding.questionIds.length > 0
        ? {
            turnId: null,
            understanding: { ...understanding, kind: "question", operations: [] },
            afterTurnId,
          }
        : null;
    if (outcome.kind === "advice") {
      /* سؤال رأي أو استشارة: الرقم إن وُجد يبقى ظاهراً، ثم جواب المساعد تحته أو نص تعذّره. */
      if (understanding.questionIds.length > 0)
        this.present(await answerUnderstanding(understanding, ctx, this.deps.api), afterTurnId);
      /* جواب سؤال المساعد (ج11): يُرسل السؤال مع الاستشارة («سؤالك السابق»). */
      const answerTo = this.answerTo;
      this.answerTo = null;
      await this.assistant.consult(understanding, spoken, afterTurnId, answerTo);
      return;
    }
    if (outcome.kind === "line" && outcome.line.notUnderstood) {
      const assisted = await this.assistant.understandFor(spoken, outcome.line, afterTurnId, {
        drafts: this.openDrafts(),
        previousQuestion: this.previousQuestion(),
      });
      /* مطفأً: طريق مايكرو. والإذن أو التعذّر أو الانقطاع: أضاف المساعد ما يلزم بنفسه. */
      if (assisted === null) this.present(outcome, afterTurnId);
      else if (assisted.kind === "understanding") await this.run(assisted.understanding, afterTurnId);
      return;
    }
    this.present(outcome, afterTurnId);
    /* شرح تحت رقم ظاهر: «لماذا؟» بعد جواب؛ والرقم يبقى ظاهراً ولو تعذّر الشرح. */
    if (outcome.kind === "answers" && isExplanationRequest(spoken))
      await this.assistant.explain(understanding, spoken, afterTurnId);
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
        const requests = planQuestion(outcome.understanding, this.deps.today()).requests;
        this.store.set({
          turns: insert(answers),
          trouble: null,
          lastAnswer: last ? this.lastAnswerOf(outcome.items, outcome.understanding) : this.state.lastAnswer,
          /* طلبات الأرقام الظاهرة: يسأل عنها «لماذا؟» من المساعد (ح5). */
          lastRequests: requests,
        });
        /* المحادثات (ح7): كل جواب أرقام يُسجَّل محادثة بأجزائه وطلبات أرقامه. */
        this.history?.record(
          this.userTextOf(afterTurnId) ?? "",
          outcome.items.map(item => item.text).join(" "),
          outcome.items.map(item => ({
            questionId: item.questionId,
            text: item.text,
            notes: item.notes.map(note => note.text),
            buttons: item.buttons,
          })),
          requests,
        );
        return;
      }
      case "ask": {
        const turn = askTurn(outcome.ask.text, outcome.ask.buttons);
        this.waiting = {
          pending: outcome.ask.pending,
          values: outcome.ask.values,
          afterTurnId: afterTurnId ?? turn.id,
        };
        this.store.set({ turns: insert([turn]) });
        return;
      }
      case "line":
        this.store.set({ turns: insert([lineTurn(outcome.line)]) });
        return;
      /* التسجيل (ح4): بطاقة بعد رسالتها، أو تعديل على البطاقة المفتوحة. */
      case "record": {
        this.store.set({ turns: turns, trouble: null });
        const cardTurnId = this.recorder.openCard(
          outcome.operations,
          outcome.unread,
          outcome.confident,
          afterTurnId,
          outcome.guessedOther,
        );
        /* ج12: السؤال الذي رافق العملية ينتظر مصير البطاقة. */
        if (this.questionAfterCard) this.questionAfterCard.turnId = cardTurnId;
        return;
      }
      case "edit":
        this.recorder.applyEdit(outcome.draft);
        return;
      case "offline": {
        /* لا إنترنت: النص يبقى في الخانة (نص الأمر ح2) — يُعاد إلى الكتابة وتُمسح رسالته
         * وما أُدرج بعدها من جوابها (ح5: رقم ظهر ثم تعذّر شرحه بالانقطاع). */
        const text = this.userTextOf(afterTurnId) ?? this.failedText;
        this.failedText = text;
        const from = turns.findIndex(turn => turn.id === afterTurnId);
        let end = from + 1;
        while (end < turns.length && turns[end]?.who === "micro") end += 1;
        this.store.set({
          trouble: { kind: "offline", text: OFFLINE_TEXT },
          turns: from < 0 ? turns : [...turns.slice(0, from), ...turns.slice(end)],
          composer: this.state.composer.length === 0 ? text : this.state.composer,
        });
        return;
      }
      case "failed": {
        this.failedText = this.userTextOf(afterTurnId) ?? this.failedText;
        this.store.set({ trouble: { kind: "failed", text: FIGURES_FAILED } });
        return;
      }
      case "signed-out":
        this.deps.onSignedOut?.();
    }
  }

  private lastAnswerOf(items: readonly AskAnswerItem[], understanding: AskUnderstanding): AskLastAnswer {
    const last = items[items.length - 1];
    return {
      questionIds: items.map(item => item.questionId),
      period: last?.period ?? null,
      filter: understanding.filter,
      params: understanding.params,
      topic: understanding.topic,
    };
  }

  private userTextOf(turnId: string | undefined): string | undefined {
    const turn = this.state.turns.find(item => item.id === turnId);
    return turn?.who === "user" ? turn.text : undefined;
  }

  /* ---------- أزرار الجواب ---------- */

  /** زر معتمد إلى فعله: صفحة في مايكرو، أو سؤال يُجاب، أو إظهار المبالغ، أو «كيف حُسب؟». */
  async press(label: string, turnId: string): Promise<void> {
    const turn = this.state.turns.find(item => item.id === turnId);
    if (!turn || turn.who !== "micro" || (turn.kind !== "answer" && turn.kind !== "line")) return;
    if (label === HOW_COMPUTED) {
      this.toggleOperations(turnId);
      return;
    }
    if (label === ACTION_LABELS.showAmounts) {
      this.deps.showAmounts?.();
      return;
    }
    /* [كل الأسئلة] في سطر «لم يُفهم»: يفتح قائمة الأسئلة (ح3). */
    if (label === ALL_QUESTIONS) {
      this.store.set({ allQuestionsOpen: true });
      return;
    }
    if (label === "أعد المحاولة") {
      /* في سطر تعذّر المساعد (ح5): يعيد طلب المساعد؛ وإلا رسالة الأرقام التي تعذّرت. */
      if (this.assistant.hasPending()) await this.assistant.retry();
      else await this.retryMessage();
      return;
    }
    if (label === SWITCH_ON) {
      this.assistant.switchOn();
      return;
    }
    /* «حدّث الجواب» على محادثة قديمة (ح7): السؤال يُسأل ثانيةً فيُجاب من أرقام اليوم. */
    if (label === REFRESH_ANSWER && turn.kind === "answer" && turn.refresh) {
      await this.sendText(turn.refresh);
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
