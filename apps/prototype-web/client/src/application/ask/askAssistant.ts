/**
 * المساعد الذكي في «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح5).
 *
 * ينسّق ما يحتاج الذكاء على المخزن: فهم ما لم يفهمه مايكرو (`understand`)،
 * والشرح تحت رقم ظاهر والاستشارة (`explain`) بأسئله وأزراره وسطر الرأي
 * و«هل أتذكّر هذا؟»، وبطاقة الإذن (القسم 6) عند أول سؤال يحتاجه فقط، ونص كل
 * `AskUnavailableReason` من النصوص المعتمدة. مطفأً: لا طلب إذن ولا وعد، ولا طلب
 * واحد إلى الخدمة. والجملة التي فهمها المساعد يُحفظ نمطها في ذاكرة الجلسة،
 * فتفهم بعدها بلا طلب جديد. بلا React ولا DOM.
 */
import {
  ASK_CONSENT_VERSION,
  composeFailure,
  sentencePattern,
  type AskAssistantStatus,
  type AskTopic,
  type AskUnavailableReason,
  type AskUnderstanding,
} from "@micro-domain/ask/index.js";
import { isOfflineError } from "./askApi";
import { hiddenAmountsLine, learnable, unavailableLine, type ApprovedLine } from "./askAssistantRules";
import { MEMORY } from "./askAssistantTexts";
import { outsideLine } from "./askGuidance";
import type { AskLine } from "./askQuestion";
import { insertTurns, lastUserTurnId, lineTurn, nextTurnId, userTurn, type AskTurn } from "./askTurns";
import type { AskDependencies, AskStore } from "./askState";
import {
  assistantTurn,
  consentCardOf,
  emptyUnderstanding,
  explainBody,
  offLine,
  type StoredAnswer,
} from "./askAssistantRules";
import type {
  AssistantRequest,
  Assisted,
  ConsentTurn,
  MemoryQuestion,
  ConsentCard,
  UnderstandContext,
} from "./askAssistantTurns";

export class AskAssistant {
  /** الجمل التي فهمها المساعد بنمطها: تُفهم بعدها بلا طلب. */
  private readonly patterns = new Map<string, AskUnderstanding>();
  /** أجوبة الشرح المحفوظة على الهاتف ببصمة أرقامها: `same` يعرضها بلا طلب. */
  private readonly answers = new Map<string, StoredAnswer>();
  /** بصمة آخر جواب شرح عُرض، تُرسل مع الطلب التالي ليعرف الخادم أن الأرقام لم تتغير. */
  private lastPackHash: string | null = null;
  /** كم سؤالاً أجاب المستخدم في هذه الاستشارة (الحد سؤالان على الخادم). */
  private asksUsed = 0;
  /** الطلب الذي تعذّر آخر مرة، لـ[أعد المحاولة] و[شغّله]، والسطر الذي يحمل زرّه. */
  private pending: AssistantRequest | null = null;
  private pendingLineId: string | null = null;
  /** يوجّه فهماً جاء من المساعد كرسالة مايكرو (تضبطه المحادثة). */
  route: ((understanding: AskUnderstanding, afterTurnId: string | undefined) => Promise<void>) | null = null;
  /** انقطع الاتصال في طلب المساعد: طريق الشاشة الموحّد (تضبطه المحادثة). */
  offline: ((afterTurnId: string | undefined) => void) | null = null;

  constructor(
    private readonly store: AskStore,
    private readonly deps: AskDependencies,
  ) {}

  /** حالة المساعد عند الفتح؛ تعذّرها = مطفأ (لا وعد ولا طلب إذن). */
  async load(): Promise<void> {
    try {
      this.store.set({ assistant: await this.deps.api.getAssistant() });
    } catch {
      this.store.set({ assistant: null });
    }
  }

  private get state() {
    return this.store.getState();
  }

  private get status(): AskAssistantStatus | null {
    return this.state.assistant;
  }

  private granted(): boolean {
    return this.status?.consent === "granted";
  }

  /** الإذن الحالي معطىً (القسم 6). */
  hasConsent(): boolean {
    return this.granted();
  }

  /** الصوت (ح6) يحتاج الإذن قبل فتح الميكروفون: بطاقة الإذن، أو نص «رُفض الإذن»
   * وزرّه؛ وبعد «أسمح» لا يُستأنف شيء — يضغط المستخدم الميكروفون ثانية. */
  requestConsent(): void {
    if (this.granted()) return;
    this.askConsent({
      mode: "voice",
      text: "",
      understanding: emptyUnderstanding(),
      afterTurnId: lastUserTurnId(this.state.turns),
      fallback: null,
    });
  }

  /** طلب معلّق لـ[أعد المحاولة] بعد تعذّر الشرح أو الفهم. */
  hasPending(): boolean {
    return this.pending !== null;
  }

  /** آخر رسلتين من المستخدم، الأقدم أولاً — كما يطلب عقد `understand` و`explain`. */
  private recent(): string[] {
    return this.state.turns.flatMap(turn => (turn.who === "user" ? [turn.text] : [])).slice(-2);
  }

  private insert(afterTurnId: string | undefined, turn: AskTurn): void {
    this.store.set({ turns: insertTurns(this.state.turns, afterTurnId, [turn]) });
  }

  private line(line: ApprovedLine, afterTurnId: string | undefined): string {
    const turn = lineTurn({ text: line.text, buttons: line.buttons });
    this.insert(afterTurnId, turn);
    return turn.id;
  }

  private remove(turnId: string): void {
    this.store.set({ turns: this.state.turns.filter(turn => turn.id !== turnId) });
  }

  /* ---------- الإذن (القسم 6) ---------- */

  /** الإذن غير معطىً: بطاقة الإذن لمن لم يوافق أو وافق على نسخة أقدم؛ ونص
   * «رُفض الإذن» لمن أوقفه، وزرّه [شغّله] يعيد البطاقة. */
  private askConsent(request: AssistantRequest, force = false): void {
    if (this.status?.consent === "revoked" && !force) {
      this.pending = request;
      this.pendingLineId = this.line(unavailableLine("consent_needed"), request.afterTurnId);
      return;
    }
    this.pending = null;
    this.pendingLineId = null;
    const turn: ConsentTurn = {
      id: nextTurnId(),
      who: "micro",
      kind: "consent",
      card: consentCardOf(this.status),
      request,
    };
    this.insert(request.afterTurnId, turn);
  }

  /** [أسمح] يسجّل الموافقة ويستأنف الطلب؛ [ليس الآن] يعرض طريق مايكرو الاعتيادي ولا يطلب شيئاً. */
  async consentAnswer(turnId: string, label: string): Promise<void> {
    const turn = this.state.turns.find(item => item.id === turnId);
    if (turn?.who !== "micro" || turn.kind !== "consent") return;
    const { request } = turn;
    this.remove(turnId);
    if (label === turn.card.later) {
      if (request.fallback) this.insert(request.afterTurnId, lineTurn(request.fallback));
      return;
    }
    if (label !== turn.card.allow) return;
    try {
      await this.deps.api.grantConsent(ASK_CONSENT_VERSION);
    } catch (error) {
      this.offlineOrFailed(error, request);
      return;
    }
    this.store.set({ assistant: this.status ? { ...this.status, consent: "granted" } : null });
    await this.resume(request);
  }

  /** [شغّله] بعد «رُفض الإذن»: يزول سطر التعطيل وتظهر بطاقة الإذن للطلب نفسه. */
  switchOn(): void {
    if (!this.pending) return;
    this.takePendingLine();
    this.askConsent(this.pending, true);
  }

  /* ---------- الفهم ---------- */

  /** ما لم يفهمه مايكرو: المساعد يفهمه إن كان يعمل؛ وإلا طريق مايكرو الاعتيادي
   * (`fallback`). الإذن غير معطىً: بطاقة الإذن لهذا السؤال فقط. */
  async understandFor(
    spoken: string,
    fallback: AskLine,
    afterTurnId: string | undefined,
    context: UnderstandContext = {},
  ): Promise<Assisted> {
    if (!this.status?.enabled) return null;
    const request: AssistantRequest = {
      mode: "understand",
      text: spoken,
      understanding: emptyUnderstanding(),
      afterTurnId,
      fallback,
      context,
      advisorQuestion: context.advisor?.question ?? null,
    };
    if (!this.granted()) {
      this.askConsent(request);
      return { kind: "shown" };
    }
    const result = await this.understandCall(request);
    if (result.kind === "understanding")
      return { kind: "understanding", understanding: result.understanding };
    return { kind: result.kind };
  }

  /* ---------- الشرح والاستشارة ---------- */

  /** سؤال رأي أو استشارة: جواب المساعد تحت ما ظهر من أرقام، أو نص تعذّره. */
  async consult(
    understanding: AskUnderstanding,
    spoken: string,
    afterTurnId: string | undefined,
    advisorQuestion: string | null = null,
  ): Promise<void> {
    this.asksUsed = 0;
    await this.explainRequest({
      mode: "consult",
      text: spoken,
      understanding,
      afterTurnId,
      fallback: offLine(),
      advisorQuestion,
    });
  }

  /** شرح تحت رقم ظاهر (الرقم عُرض قبله). */
  async explain(
    understanding: AskUnderstanding,
    spoken: string,
    afterTurnId: string | undefined,
  ): Promise<void> {
    await this.explainRequest({
      mode: "explain",
      text: spoken,
      understanding,
      afterTurnId,
      fallback: offLine(),
    });
  }

  /** زر من أزرار سؤال المساعد: الخيار رسالة من المستخدم، ويُحسب في هذه الاستشارة. */
  async followUp(turnId: string, option: string): Promise<void> {
    const turn = this.state.turns.find(item => item.id === turnId);
    if (turn?.who !== "micro" || turn.kind !== "assistant" || !turn.request || !turn.ask) return;
    if (!turn.ask.options.includes(option)) return;
    this.asksUsed += 1;
    const user = userTurn(option);
    this.store.set({ turns: [...this.state.turns, user], trouble: null });
    // النسخة الثالثة (ج11): الخيار جواب سؤال المساعد، فيُرسل السؤال معه.
    await this.explainRequest({
      ...turn.request,
      text: option,
      afterTurnId: user.id,
      advisorQuestion: turn.ask.text,
    });
  }

  /** [نعم] على «هل أتذكّر هذا؟»: يُحفظ السطر على الخادم ثم «سأتذكّر ذلك.»؛ [لا] لا شيء. */
  async rememberAnswer(turnId: string, label: string): Promise<void> {
    const turn = this.state.turns.find(item => item.id === turnId);
    if (turn?.who !== "micro" || turn.kind !== "assistant" || !turn.memory) return;
    const { info } = turn.memory;
    const withMemory = (memory: MemoryQuestion | null): void => {
      this.store.set({
        turns: this.state.turns.map(item => (item.id === turnId ? { ...item, memory } : item)),
      });
    };
    withMemory(null);
    if (label !== MEMORY.yes) return;
    try {
      await this.deps.api.addMemory(info);
      this.line({ text: MEMORY.afterYes, buttons: [] }, turnId);
    } catch {
      /* تعذّر الحفظ: لا وعد بالتذكّر، ويعود السؤال ليحاول المستخدم ثانية. */
      withMemory(turn.memory);
    }
  }

  /** [أعد المحاولة] بعد تعذّر الشرح أو الفهم. */
  async retry(): Promise<void> {
    const request = this.pending;
    this.pending = null;
    this.takePendingLine();
    if (request) await this.resume(request);
  }

  /** سطر التعذّر الذي كان ينتظر إعادة المحاولة يزول بضغط زرّه. */
  private takePendingLine(): void {
    if (this.pendingLineId) this.remove(this.pendingLineId);
    this.pendingLineId = null;
  }

  /** يستأنف طلباً بعد الإذن أو المحاولة: الفهم يعود إلى المحادثة ليوجَّه كرسالة مايكرو. */
  private async resume(request: AssistantRequest): Promise<void> {
    this.store.set({ busy: true });
    try {
      /* الصوت لا يُستأنف بعد الإذن (الملف لا يُحفظ): يضغط المستخدم ثانية. */
      if (request.mode === "voice") return;
      if (request.mode !== "understand") {
        await this.explainRequest(request);
        return;
      }
      const result = await this.understandCall(request);
      if (result.kind === "understanding") await this.route?.(result.understanding, request.afterTurnId);
    } finally {
      this.store.set({ busy: false });
    }
  }

  /** طلب الفهم، والنمط المحفوظ قبله؛ يضيف ما يلزم بنفسه عند التعذّر. */
  private async understandCall(
    request: AssistantRequest,
  ): Promise<
    { kind: "understanding"; understanding: AskUnderstanding } | { kind: "shown" } | { kind: "offline" }
  > {
    const names = this.state.names;
    if (!names) return { kind: "shown" };
    const pattern = sentencePattern(request.text, names, this.deps.today());
    const learned = this.patterns.get(pattern);
    if (learned) return { kind: "understanding", understanding: learned };
    let response;
    try {
      const { drafts, advisor, previousQuestion } = request.context ?? {};
      response = await this.deps.api.understand({
        text: request.text,
        recent: this.recent(),
        ...(drafts === undefined ? {} : { drafts }),
        ...(advisor === undefined ? {} : { advisor }),
        ...(previousQuestion === undefined ? {} : { previousQuestion }),
      });
    } catch (error) {
      return { kind: this.offlineOrFailed(error, request) };
    }
    if (response.status !== "ok") {
      this.unavailable(response.reason, request);
      return { kind: "shown" };
    }
    if (learnable(response.understanding)) this.patterns.set(pattern, response.understanding);
    return { kind: "understanding", understanding: response.understanding };
  }

  private async explainRequest(request: AssistantRequest): Promise<void> {
    if (request.mode === "voice") return;
    const status = this.status;
    if (!status?.enabled) {
      this.line(unavailableLine("off"), request.afterTurnId);
      return;
    }
    if (!this.granted()) {
      this.askConsent(request);
      return;
    }
    if (this.deps.amountsHidden?.()) {
      this.line(hiddenAmountsLine(), request.afterTurnId);
      return;
    }
    const body = explainBody(request, {
      recent: this.recent(),
      lastAnswer: this.state.lastAnswer,
      lastRequests: this.state.lastRequests,
      lastPackHash: this.lastPackHash,
      asksUsed: this.asksUsed,
    });
    this.store.set({ busy: true });
    try {
      const response = await this.deps.api.explain(body);
      if (response.status === "ok") {
        this.lastPackHash = response.packHash;
        this.store.set({
          assistant: { ...status, adviceUsed: response.adviceUsed, adviceLimit: response.adviceLimit },
        });
        this.answers.set(response.packHash, {
          answer: response.answer,
          ask: response.ask ? { text: response.ask, options: response.askOptions } : null,
        });
        this.showAnswer(
          response.packHash,
          request,
          response.remember,
          response.adviceLimit - response.adviceUsed,
        );
        return;
      }
      if (response.status === "same") {
        this.showAnswer(response.packHash, request, null, null);
        return;
      }
      if (response.status === "outside") {
        this.line(outsideLine(), request.afterTurnId);
        return;
      }
      this.unavailable(response.reason, request);
    } catch (error) {
      this.offlineOrFailed(error, request);
    } finally {
      this.store.set({ busy: false });
    }
  }

  /** يعرض جواب الشرح المحفوظ ببصمته تحت رقمه، وسؤال الحفظ إن اقترح المساعد ذكرى، وسطر الحد إن بقي ثلاثة. */
  private showAnswer(
    packHash: string,
    request: AssistantRequest,
    remember: string | null,
    remaining: number | null,
  ): void {
    const stored = this.answers.get(packHash);
    if (!stored) {
      this.failed(request);
      return;
    }
    this.insert(
      request.afterTurnId,
      assistantTurn(nextTurnId(), stored, {
        request,
        first: this.asksUsed === 0,
        remember,
        remaining,
      }),
    );
  }

  /** «تعذّر الشرح الآن.» مع [أعد المحاولة]، والطلب محفوظ لإعادته. */
  private failed(request: AssistantRequest): void {
    this.pending = request;
    this.pendingLineId = this.line(unavailableLine("failed"), request.afterTurnId);
  }

  /** انقطاع الاتصال: طريق الشاشة الموحّد؛ وغيره «تعذّر الشرح الآن.» مع [أعد المحاولة]. */
  private offlineOrFailed(error: unknown, request: AssistantRequest): "offline" | "shown" {
    const offline = isOfflineError(error);
    if (offline) this.offline?.(request.afterTurnId);
    else this.failed(request);
    return offline ? "offline" : "shown";
  }

  /** نص التعذّر المعتمد لكل سبب؛ ونقص الإذن بطاقة الإذن. */
  private unavailable(reason: AskUnavailableReason, request: AssistantRequest): void {
    if (reason === "consent_needed") {
      this.askConsent(request);
      return;
    }
    const lineId = this.line(unavailableLine(reason), request.afterTurnId);
    if (reason === "timeout" || reason === "failed") {
      this.pending = request;
      this.pendingLineId = lineId;
    }
  }
}
