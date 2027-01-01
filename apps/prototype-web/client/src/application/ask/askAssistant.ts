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
import { hiddenAmountsLine, unavailableLine, type ApprovedLine, type ConsentCard } from "./askAssistantRules";
import { CONSENT, MEMORY, memoryQuestion } from "./askAssistantTexts";
import { outsideLine } from "./askGuidance";
import type { AskLine } from "./askQuestion";
import { insertTurns, lineTurn, nextTurnId, userTurn, type AskTurn } from "./askTurns";
import type { AskDependencies, AskStore } from "./askState";

/** طلب يحتاج المساعد: ما يُستأنف بعد الإذن أو «أعد المحاولة». */
export interface AssistantRequest {
  mode: "understand" | "explain" | "consult";
  text: string;
  understanding: AskUnderstanding;
  afterTurnId: string | undefined;
  /** ما يُعرض بدلاً منه إن رفض المستخدم الإذن الآن: طريق مايكرو الاعتيادي. */
  fallback: AskLine;
}

/** سؤال المساعد للمستخدم وأزرار إجاباته (الاستشارة). */
export interface AssistantAsk {
  text: string;
  options: string[];
}

/** سؤال الحفظ (القسم 7) كما يُعرض. */
export interface MemoryQuestion {
  question: string;
  buttons: string[];
  /** المعلومة التي تُحفظ إن قال المستخدم «نعم». */
  info: string;
}

/** نتيجة عرض المساعد لجوابه. */
export interface AssistantTurn {
  id: string;
  who: "micro";
  kind: "assistant";
  answer: string;
  /** «رأي المساعد الذكي… قد يخطئ.» فوق جواب الاستشارة؛ null في الشرح. */
  opinion: string | null;
  ask: AssistantAsk | null;
  /** «هل أتذكّر هذا؟ «…»» بأزرارها؛ null إن لم يقترح المساعد شيئاً. */
  memory: MemoryQuestion | null;
  /** «بقي لك اليوم 3 أسئلة…» حين يبقى ثلاثة بالضبط — النص المعتمد بلا موضع عدد. */
  limit: string | null;
  /** طلب الاستشارة الذي جاء منه، ليرسل خيار سؤاله في سياقه؛ null في الشرح. */
  request: AssistantRequest | null;
}

/** بطاقة الإذن في الخيط، والطلب الذي أنشأها ليُستأنف بعدها. */
export interface ConsentTurn {
  id: string;
  who: "micro";
  kind: "consent";
  card: ConsentCard;
  request: AssistantRequest;
}

/** ما يعيده المساعد لرسالة لم يفهمها مايكرو. */
export type Assisted =
  | { kind: "understanding"; understanding: AskUnderstanding }
  /** أضاف المساعد ما يلزم بنفسه (بطاقة إذن أو نص تعذّر). */
  | { kind: "shown" }
  /** انقطع الاتصال: يأخذ طريق الشاشة الموحّد (النص يعود إلى الخانة). */
  | { kind: "offline" }
  /** المساعد مطفأ: طريق مايكرو الاعتيادي. */
  | null;

/** ما يُحفظ من جواب الشرح على الهاتف ببصمة أرقامه، ليعرضه `same`. */
interface StoredAnswer {
  answer: string;
  ask: AssistantAsk | null;
}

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
      this.insert(request.afterTurnId, lineTurn(request.fallback));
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
  async understandFor(spoken: string, fallback: AskLine, afterTurnId: string | undefined): Promise<Assisted> {
    if (!this.status?.enabled) return null;
    const request: AssistantRequest = {
      mode: "understand",
      text: spoken,
      understanding: emptyUnderstanding(),
      afterTurnId,
      fallback,
    };
    if (!this.granted()) {
      this.askConsent(request);
      return { kind: "shown" };
    }
    const result = await this.understandCall(request);
    if (result.kind === "understanding") return { kind: "understanding", understanding: result.understanding };
    return { kind: result.kind };
  }

  /* ---------- الشرح والاستشارة ---------- */

  /** سؤال رأي أو استشارة: جواب المساعد تحت ما ظهر من أرقام، أو نص تعذّره. */
  async consult(understanding: AskUnderstanding, spoken: string, afterTurnId: string | undefined): Promise<void> {
    this.asksUsed = 0;
    await this.explainRequest({
      mode: "consult",
      text: spoken,
      understanding,
      afterTurnId,
      fallback: offLine(),
    });
  }

  /** شرح تحت رقم ظاهر (الرقم عُرض قبله). */
  async explain(understanding: AskUnderstanding, spoken: string, afterTurnId: string | undefined): Promise<void> {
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
    await this.explainRequest({ ...turn.request, text: option, afterTurnId: user.id });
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
  private async understandCall(request: AssistantRequest): Promise<
    { kind: "understanding"; understanding: AskUnderstanding } | { kind: "shown" } | { kind: "offline" }
  > {
    const names = this.state.names;
    if (!names) return { kind: "shown" };
    const pattern = sentencePattern(request.text, names, this.deps.today());
    const learned = this.patterns.get(pattern);
    if (learned) return { kind: "understanding", understanding: learned };
    let response;
    try {
      response = await this.deps.api.understand({ text: request.text, recent: this.recent() });
    } catch (error) {
      return this.offlineOrFailed(error, request);
    }
    if (response.status !== "ok") {
      this.unavailable(response.reason, request);
      return { kind: "shown" };
    }
    this.patterns.set(pattern, response.understanding);
    return { kind: "understanding", understanding: response.understanding };
  }

  private async explainRequest(request: AssistantRequest): Promise<void> {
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
    const state = this.state;
    const { understanding } = request;
    const body = {
      mode: request.mode,
      text: request.text,
      recent: this.recent(),
      topic: (understanding.topic ?? state.lastAnswer?.topic ?? "general") as AskTopic,
      period: understanding.period ?? state.lastAnswer?.period ?? undefined,
      filter: understanding.filter,
      params: understanding.params,
      requests: state.lastRequests.length > 0 ? [...state.lastRequests] : undefined,
      previousPackHash: this.lastPackHash ?? undefined,
      asksUsed: this.asksUsed,
    };
    this.store.set({ busy: true });
    try {
      const response = await this.deps.api.explain(body);
      if (response.status === "ok") {
        this.lastPackHash = response.packHash;
        this.store.set({ assistant: { ...status, adviceUsed: response.adviceUsed, adviceLimit: response.adviceLimit } });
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
    /* سطر الرأي في أول جواب من الاستشارة فقط: تكراره مع كل جواب ضجيج. */
    const consult = request.mode === "consult" && this.asksUsed === 0;
    const turn: AssistantTurn = {
      id: nextTurnId(),
      who: "micro",
      kind: "assistant",
      answer: stored.answer,
      opinion: consult ? composeFailure("سطر الرأي").text : null,
      ask: stored.ask,
      memory:
        remember === null
          ? null
          : { question: memoryQuestion(remember), buttons: [MEMORY.yes, MEMORY.no], info: remember },
      limit: remaining === 3 ? composeFailure("بقيت 3").text : null,
      request: request.mode === "consult" ? request : null,
    };
    this.insert(request.afterTurnId, turn);
  }

  /** «تعذّر الشرح الآن.» مع [أعد المحاولة]، والطلب محفوظ لإعادته. */
  private failed(request: AssistantRequest): void {
    this.pending = request;
    this.pendingLineId = this.line(unavailableLine("failed"), request.afterTurnId);
  }

  /** انقطاع الاتصال: طريق الشاشة الموحّد؛ وغيره «تعذّر الشرح الآن.» مع [أعد المحاولة]. */
  private offlineOrFailed(
    error: unknown,
    request: AssistantRequest,
  ): { kind: "shown" } | { kind: "offline" } {
    if (isOfflineError(error)) {
      this.offline?.(request.afterTurnId);
      return { kind: "offline" };
    }
    this.failed(request);
    return { kind: "shown" };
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

/** «الشرح والاستشارة غير متاحين الآن…» سطراً: طريق مايكرو حين يرفض المستخدم الإذن. */
function offLine(): AskLine {
  return { text: unavailableLine("off").text, buttons: [] };
}

/** فهم فارغ: مفتاح الطلب حتى يأتي فهم المساعد. */
function emptyUnderstanding(): AskUnderstanding {
  return {
    kind: "unknown",
    source: "micro",
    confident: false,
    questionIds: [],
    period: null,
    compare: null,
    filter: {},
    params: {},
    operations: [],
    topic: null,
    choice: null,
    unread: [],
  };
}

/** بطاقة الإذن (القسم 6) بحسب الحالة: سطر الصوت مع الصوت المفعّل، وسطر التجديد لمن وافق سابقاً. */
export function consentCardOf(status: AskAssistantStatus | null): ConsentCard {
  return {
    title: CONSENT.title,
    explanation: CONSENT.explanation,
    sent: CONSENT.sent,
    notSent: CONSENT.notSent,
    note: CONSENT.note,
    voice: status?.voiceEnabled ? CONSENT.voice : null,
    allow: CONSENT.allow,
    later: CONSENT.later,
    footer: CONSENT.footer,
    renewed: status?.consent === "outdated" ? CONSENT.renewed : null,
  };
}
