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
  composeSpecial,
  sentencePattern,
  type AskAssistantStatus,
  type AskTopic,
  type AskUnavailableReason,
  type AskUnderstanding,
} from "@micro-domain/ask/index.js";
import { isOfflineError } from "./askApi";
import { hiddenAmountsLine, unavailableLine, type ConsentCard } from "./askAssistantRules";
import { CONSENT, MEMORY, memoryQuestion } from "./askAssistantTexts";
import { insertTurns, nextTurnId, type AskTurn } from "./askTurns";
import type { AskDependencies, AskStore } from "./askState";

/** طلب يحتاج المساعد: ما يُستأنف بعد الإذن أو «أعد المحاولة». */
export interface AssistantRequest {
  mode: "understand" | "explain" | "consult";
  text: string;
  understanding: AskUnderstanding;
  afterTurnId: string | undefined;
}

/** نتيجة عرض المساعد لجوابه. */
export interface AssistantTurn {
  id: string;
  who: "micro";
  kind: "assistant";
  answer: string;
  /** يُعرض فوق الجواب في الاستشارة: «رأي المساعد الذكي… قد يخطئ.» */
  opinion: boolean;
  ask: { text: string; options: string[] } | null;
  /** المعلومة التي يقترح المساعد تذكّرها (نصها في سؤال الحفظ). */
  remember: string | null;
  /** «بقي لك اليوم 3 أسئلة…» حين يبقى ثلاثة بالضبط — النص المعتمد بلا موضع عدد. */
  limit: string | null;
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
  /** تعذّر بالشبكة: يأخذ طريق الشاشة الموحّد. */
  | { kind: "failed"; error: unknown }
  /** المساعد مطفأ: طريق مايكرو الاعتيادي. */
  | null;

export class AskAssistant {
  /** الجمل التي فهمها المساعد بنمطها: تُفهم بعدها بلا طلب. */
  private readonly patterns = new Map<string, AskUnderstanding>();
  /** أجوبة الشرح المحفوظة على الهاتف ببصمة أرقامها: `same` يعرضها بلا طلب. */
  private readonly answers = new Map<string, string>();
  /** كم سؤالاً أجاب المستخدم في هذه الاستشارة (الحد سؤالان على الخادم). */
  private asksUsed = 0;
  /** الطلب الذي تعذّر آخر مرة، لـ[أعد المحاولة] و[شغّله]. */
  private pending: AssistantRequest | null = null;
  /** يوجّه فهماً جاء من المساعد كرسالة مايكرو (تضبطه المحادثة). */
  route: ((understanding: AskUnderstanding, spoken: string, afterTurnId: string | undefined) => Promise<void>) | null = null;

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

  /** آخر رسلتين من المستخدم، الأقدم أولاً — كما يطلب عقد `understand` و`explain`. */
  private recent(): string[] {
    return this.state.turns.flatMap(turn => (turn.who === "user" ? [turn.text] : [])).slice(-2);
  }

  private insert(afterTurnId: string | undefined, turn: AskTurn): void {
    this.store.set({ turns: insertTurns(this.state.turns, afterTurnId, [turn]) });
  }

  private line(text: string, buttons: readonly string[], afterTurnId: string | undefined): void {
    this.insert(afterTurnId, { id: nextTurnId(), who: "micro", kind: "line", line: { text, buttons: [...buttons] } });
  }

  private remove(turnId: string): void {
    this.store.set({ turns: this.state.turns.filter(turn => turn.id !== turnId) });
  }

  /* ---------- الإذن (القسم 6) ---------- */

  /** الإذن غير معطىً: بطاقة الإذن لمن لم يوافق أو وافق على نسخة أقدم؛ ونص
   * «رُفض الإذن» لمن أوقفه، وزرّه [شغّله] يعيد البطاقة. */
  private askConsent(request: AssistantRequest, force = false): void {
    const consent = this.status?.consent;
    if (consent === "revoked" && !force) {
      this.pending = request;
      const line = unavailableLine("consent_needed");
      this.line(line.text, line.buttons, request.afterTurnId);
      return;
    }
    this.insert(request.afterTurnId, {
      id: nextTurnId(),
      who: "micro",
      kind: "consent",
      card: consentCardOf(this.status),
      request,
    });
  }

  /** [أسمح] يسجّل الموافقة ويستأنف الطلب؛ [ليس الآن] يعرض نص التعذّر ولا يطلب شيئاً. */
  async consentAnswer(turnId: string, label: string): Promise<void> {
    const turn = this.state.turns.find(item => item.id === turnId);
    if (turn?.who !== "micro" || turn.kind !== "consent") return;
    const { request } = turn;
    if (label === CONSENT.later) {
      this.remove(turnId);
      this.line(unavailableLine("off").text, [], request.afterTurnId);
      return;
    }
    if (label !== CONSENT.allow) return;
    try {
      await this.deps.api.grantConsent(ASK_CONSENT_VERSION);
    } catch (error) {
      this.remove(turnId);
      this.line(
        isOfflineError(error) ? composeFailure("لا إنترنت").text : unavailableLine("failed").text,
        unavailableLine("failed").buttons,
        request.afterTurnId,
      );
      return;
    }
    this.store.set({ assistant: this.status ? { ...this.status, consent: "granted" } : null });
    this.remove(turnId);
    await this.resume(request);
  }

  /** [شغّله] بعد «رُفض الإذن»: بطاقة الإذن للطلب نفسه. */
  switchOn(): void {
    if (this.pending) this.askConsent(this.pending, true);
  }

  /* ---------- الفهم ---------- */

  /** ما لم يفهمه مايكرو: المساعد يفهمه إن كان يعمل؛ وإلا طريق مايكرو الاعتيادي. */
  async understandFor(understanding: AskUnderstanding, spoken: string, afterTurnId: string | undefined): Promise<Assisted> {
    if (!this.status?.enabled) return null;
    const request: AssistantRequest = { mode: "understand", text: spoken, understanding, afterTurnId };
    if (!this.granted()) {
      this.askConsent(request);
      return { kind: "shown" };
    }
    const names = this.state.names;
    if (!names) return null;
    const pattern = sentencePattern(spoken, names, this.deps.today());
    const learned = this.patterns.get(pattern);
    if (learned) return { kind: "understanding", understanding: learned };
    let response;
    try {
      response = await this.deps.api.understand({ text: spoken, recent: this.recent() });
    } catch (error) {
      return { kind: "failed", error };
    }
    if (response.status === "ok") {
      this.patterns.set(pattern, response.understanding);
      return { kind: "understanding", understanding: response.understanding };
    }
    this.unavailable(response.reason, request);
    return { kind: "shown" };
  }

  /* ---------- الشرح والاستشارة ---------- */

  /** سؤال رأي أو استشارة: جواب المساعد تحت ما ظهر من أرقام، أو نص تعذّره. */
  async consult(understanding: AskUnderstanding, spoken: string, afterTurnId: string | undefined): Promise<void> {
    this.asksUsed = 0;
    await this.explainRequest({ mode: "consult", text: spoken, understanding, afterTurnId });
  }

  /** شرح تحت رقم ظاهر (الرقم عُرض قبله). */
  async explain(understanding: AskUnderstanding, spoken: string, afterTurnId: string | undefined): Promise<void> {
    await this.explainRequest({ mode: "explain", text: spoken, understanding, afterTurnId });
  }

  /** خيار من خيارات سؤال المساعد: جواب المستخدم يُرسل رسالةً، ويُحسب في هذه الاستشارة. */
  countAsk(): void {
    this.asksUsed += 1;
  }

  /** [نعم] على «هل أتذكّر هذا؟»: يُحفظ السطر على الخادم ثم «سأتذكّر ذلك.»؛ [لا] لا شيء. */
  async rememberAnswer(turnId: string, label: string): Promise<void> {
    const turn = this.state.turns.find(item => item.id === turnId);
    if (turn?.who !== "micro" || turn.kind !== "assistant" || !turn.remember || label !== MEMORY.yes) return;
    try {
      await this.deps.api.addMemory({ id: `mem-${globalThis.crypto?.randomUUID() ?? Math.random()}`, text: turn.remember });
      this.line(MEMORY.afterYes, [], turn.id);
    } catch {
      /* تعذّر الحفظ: لا وعد بالتذكّر. */
    }
  }

  /** [أعد المحاولة] بعد تعذّر الشرح أو الفهم. */
  async retry(): Promise<void> {
    const request = this.pending;
    this.pending = null;
    if (!request) return;
    await this.resume(request);
  }

  /** يستأنف طلباً بعد الإذن أو المحاولة: الفهم يعود إلى المحادثة لتوجيهه كرسالة مايكرو. */
  private async resume(request: AssistantRequest): Promise<void> {
    if (request.mode !== "understand") {
      await this.explainRequest(request);
      return;
    }
    const names = this.state.names;
    if (!names) return;
    try {
      const response = await this.deps.api.understand({ text: request.text, recent: this.recent() });
      if (response.status !== "ok") {
        this.unavailable(response.reason, request);
        return;
      }
      this.patterns.set(sentencePattern(request.text, names, this.deps.today()), response.understanding);
      await this.route?.(response.understanding, request.text, request.afterTurnId);
    } catch (error) {
      if (isOfflineError(error)) this.line(composeFailure("لا إنترنت").text, [], request.afterTurnId);
      else this.failed(request);
    }
  }

  private async explainRequest(request: AssistantRequest): Promise<void> {
    const status = this.status;
    if (!status?.enabled) {
      this.line(unavailableLine("off").text, [], request.afterTurnId);
      return;
    }
    if (!this.granted()) {
      this.askConsent(request);
      return;
    }
    if (this.deps.amountsHidden?.()) {
      const line = hiddenAmountsLine();
      this.line(line.text, line.buttons, request.afterTurnId);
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
      asksUsed: this.asksUsed,
    };
    this.store.set({ busy: true });
    try {
      const response = await this.deps.api.explain(body);
      if (response.status === "ok") {
        this.answers.set(response.packHash, response.answer);
        this.store.set({ assistant: { ...status, adviceUsed: response.adviceUsed, adviceLimit: response.adviceLimit } });
        this.answerTurn(
          response.answer,
          request.mode === "consult",
          response.ask ? { text: response.ask, options: response.askOptions } : null,
          response.remember,
          response.adviceLimit - response.adviceUsed,
          request.afterTurnId,
        );
        return;
      }
      if (response.status === "same") {
        const stored = this.answers.get(response.packHash);
        if (stored === undefined) {
          this.failed(request);
          return;
        }
        this.answerTurn(stored, request.mode === "consult", null, null, null, request.afterTurnId);
        return;
      }
      if (response.status === "outside") {
        const line = composeSpecial("خارج الموضوع");
        this.line(line?.text ?? "", line?.buttons ?? [], request.afterTurnId);
        return;
      }
      this.unavailable(response.reason, request);
    } catch (error) {
      if (isOfflineError(error)) {
        this.line(composeFailure("لا إنترنت").text, [], request.afterTurnId);
      } else {
        this.failed(request);
      }
    } finally {
      this.store.set({ busy: false });
    }
  }

  /** «تعذّر الشرح الآن.» مع [أعد المحاولة]، والطلب محفوظ لإعادته. */
  private failed(request: AssistantRequest): void {
    this.pending = request;
    const line = unavailableLine("failed");
    this.line(line.text, line.buttons, request.afterTurnId);
  }

  private answerTurn(
    answer: string,
    opinion: boolean,
    ask: { text: string; options: string[] } | null,
    remember: string | null,
    remaining: number,
    afterTurnId: string | undefined,
  ): void {
    const turn: AssistantTurn = {
      id: nextTurnId(),
      who: "micro",
      kind: "assistant",
      answer,
      opinion,
      ask,
      remember,
      limit: remaining === 3 ? composeFailure("بقيت 3").text : null,
    };
    this.insert(afterTurnId, turn);
  }

  /** نص التعذّر المعتمد لكل سبب؛ ونقص الإذن بطاقة الإذن. */
  private unavailable(reason: AskUnavailableReason, request: AssistantRequest): void {
    if (reason === "consent_needed") {
      this.askConsent(request);
      return;
    }
    const line = unavailableLine(reason);
    this.line(line.text, line.buttons, request.afterTurnId);
    if (reason === "timeout" || reason === "failed") this.pending = request;
  }
}

/** بطاقة الإذن (القسم 6) بحسب الحالة: سطر الصوت مع الصوت المفعّل، وسطر التجديد لمن وافق سابقاً. */
function consentCardOf(status: AskAssistantStatus | null): ConsentCard {
  return {
    title: CONSENT.title,
    explanation: CONSENT.explanation,
    sent: CONSENT.sent,
    notSent: CONSENT.notSent,
    note: CONSENT.note,
    voice: status?.voiceEnabled ? CONSENT.voice : null,
    buttons: [CONSENT.allow, CONSENT.later],
    footer: CONSENT.footer,
    renewed: status?.consent === "outdated" ? CONSENT.renewed : null,
  };
}
