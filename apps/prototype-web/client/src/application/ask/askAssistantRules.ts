/**
 * قواعد المساعد الذكي النقية (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح5): نص
 * التعذّر المعتمد لكل `AskUnavailableReason` من النصوص المعتمدة، والتمييز
 * التقريبي لطلب شرح تحت رقم ظاهر، وشكل بطاقة الإذن. بلا شبكة ولا حالة.
 */
import {
  composeFailure,
  type AskAssistantStatus,
  type FailureKey,
  type AskFigureRequest,
  type AskLastAnswer,
  type AskTopic,
  type AskUnavailableReason,
  type AskUnderstanding,
} from "@micro-domain/ask/index.js";
import type { AskLine } from "./askOutcome";
import type {
  AssistantAsk,
  AssistantRequest,
  AssistantTurn,
  ConsentCard,
  MemoryQuestion,
} from "./askAssistantTurns";
import { CONSENT, MEMORY, memoryQuestion } from "./askAssistantTexts";

/** سطر معتمد مع أزراره. */
export interface ApprovedLine {
  text: string;
  buttons: string[];
}

/** نص التعذّر المعتمد لكل سبب (القسم 5). */
export function unavailableLine(reason: AskUnavailableReason): ApprovedLine {
  const key = failureKey(reason);
  const line = composeFailure(key);
  return { text: line.text, buttons: line.buttons };
}

/** مفتاح نص القسم 5 لكل سبب من أسباب العقد. */
export function failureKey(reason: AskUnavailableReason): FailureKey {
  return reason === "daily_limit"
    ? "انتهى الحد"
    : reason === "timeout" || reason === "failed"
      ? "لم يصل الشرح"
      : reason === "consent_needed"
        ? "رُفض الإذن"
        : "توقف الذكاء عند الجميع";
}

/** «المبالغ مخفية والسؤال استشارة». */
export function hiddenAmountsLine(): ApprovedLine {
  const line = composeFailure("المبالغ مخفية والسؤال استشارة");
  return { text: line.text, buttons: line.buttons };
}

/** زر «رُفض الإذن» الذي يعيد بطاقة الإذن؛ نصّه من المحرّك ويُثبت في الاختبار. */
export const SWITCH_ON = "شغّله";

/** طلب شرح تحت رقم ظاهر: يبدأ بكلام يطلب السبب أو الشرح («لماذا؟»، «اشرح»، «ما السبب؟»). */
const EXPLANATION_OPENINGS = [
  "لماذا",
  "اشرح",
  "وضح",
  "وضّح",
  "فسر",
  "فسّر",
  "ما سبب",
  "ما السبب",
  "كيف حسب",
  "كيف حُسب",
  "علل",
  "علّل",
];

export function isExplanationRequest(text: string): boolean {
  const trimmed = text.trim();
  return EXPLANATION_OPENINGS.some(opening => trimmed.startsWith(opening));
}

/** «الشرح والاستشارة غير متاحين الآن…» سطراً: طريق مايكرو حين يرفض المستخدم الإذن. */
export function offLine(): AskLine {
  return { text: unavailableLine("off").text, buttons: [] };
}

/** فهم فارغ: مفتاح الطلب حتى يأتي فهم المساعد. */
export function emptyUnderstanding(): AskUnderstanding {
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

/**
 * هل يُحفظ نمط الجملة؟ النمط بلا أسماء ولا مبالغ ولا تواريخ، فلا يُحفظ فهم يحمل شيئاً
 * منها: «مصروف 5 بنزين» لا تعيد مبلغها لجملة «مصروف 10 بنزين».
 */
export function learnable(understanding: AskUnderstanding): boolean {
  const { kind, operations, period, periods, compare, choice, filter, params } = understanding;
  return (
    (kind === "question" || kind === "howto" || kind === "term") &&
    operations.length === 0 &&
    [period, compare, choice].every(value => value === null) &&
    (periods ?? []).length === 0 &&
    Object.keys(filter).length + Object.keys(params).length === 0
  );
}

/** ما يحتاجه جسم الشرح من حالة الشاشة. */
export interface ExplainContext {
  /** آخر رسلتين من المستخدم، الأقدم أولاً — كما يطلب عقد الفهم والشرح. */
  recent: string[];
  lastAnswer: AskLastAnswer | null;
  lastRequests: readonly AskFigureRequest[];
  /** بصمة آخر جواب شرح عُرض على الهاتف. */
  lastPackHash: string | null;
  asksUsed: number;
}

/** جسم POST /api/ask/explain كما في العقد: الوضع والنص وآخر رسلتين، والموضوع والفترة
 * والتصفية من فهم السؤال أو آخر جواب، وطلبات الأرقام الظاهرة، وبصمة الجواب السابق. */
export function explainBody(request: AssistantRequest, context: ExplainContext) {
  const { understanding } = request;
  return {
    mode: request.mode as "explain" | "consult",
    text: request.text,
    recent: context.recent,
    topic: (understanding.topic ?? context.lastAnswer?.topic ?? "general") as AskTopic,
    period: understanding.period ?? context.lastAnswer?.period ?? undefined,
    filter: understanding.filter,
    params: understanding.params,
    requests: context.lastRequests.length > 0 ? [...context.lastRequests] : undefined,
    previousPackHash: context.lastPackHash ?? undefined,
    asksUsed: context.asksUsed,
    // النسخة الثالثة (ج11): سؤال المساعد الذي يجيب عنه نص المستخدم يُرسل معه («سؤالك السابق»).
    ...(request.advisorQuestion ? { advisorQuestion: request.advisorQuestion } : {}),
  };
}

/** ما يُحفظ من جواب الشرح على الهاتف ببصمة أرقامه، ليعرضه `same`. */
export interface StoredAnswer {
  answer: string;
  ask: AssistantAsk | null;
}

/** سؤال الحفظ (القسم 7) كما يُعرض: «هل أتذكّر هذا؟ «…»» بأزرار «نعم» و«لا». */
export function memoryQuestionOf(info: string): MemoryQuestion {
  return { question: memoryQuestion(info), buttons: [MEMORY.yes, MEMORY.no], info };
}

/** رسالة جواب المساعد. سطر الرأي في أول جواب من الاستشارة فقط (تكراره مع كل
 * جواب ضجيج)، وسؤال الحفظ إن اقترح المساعد ذكرى، وسطر الحد إن بقي ثلاثة بالضبط
 * (النص المعتمد بلا موضع عدد). */
export function assistantTurn(
  id: string,
  stored: StoredAnswer,
  input: { request: AssistantRequest; first: boolean; remember: string | null; remaining: number | null },
): AssistantTurn {
  const consult = input.request.mode === "consult";
  return {
    id,
    who: "micro",
    kind: "assistant",
    answer: stored.answer,
    opinion: consult && input.first ? composeFailure("سطر الرأي").text : null,
    ask: stored.ask,
    memory: input.remember === null ? null : memoryQuestionOf(input.remember),
    limit: input.remaining === 3 ? composeFailure("بقيت 3").text : null,
    request: consult ? input.request : null,
  };
}
