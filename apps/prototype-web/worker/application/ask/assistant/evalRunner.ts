/**
 * مُشغّل أداة التجربة (أمر خادم المساعد الذكي 31/12/2026 — ذ8): نداء النموذج
 * بطلبات يبنيها بدوال الخادم نفسها، وفحص الأجوبة بفحوص الخادم نفسها — لجواب
 * الفهم ولجواب الشرح. لا مفتاح ولا حساب هنا: النقل دالة تُحقن.
 */
import type { AskFigureRequest } from "../../../../../../src/domain/ask/contract.js";
import type { AskExplainBody, AskUnderstanding } from "../../../../../../src/domain/ask/conversation.js";
import type { UnderstandContextInput } from "./context.ts";
import { askModelSpec } from "./models.ts";
import {
  ASK_TIMEOUTS_MS,
  AskProviderError,
  buildModelRequest,
  readModelResponse,
  type AskProviderLimits,
} from "./provider.ts";
import {
  ASK_DATA_CLOSE,
  ASK_DATA_OPEN,
  explainMessages,
  explainTaskLine,
  understandMessages,
  type AskMessage,
  type ExplainRetry,
} from "./messages.ts";
import {
  ASK_TEMPERATURES,
  EXPLAIN_MAX_OUTPUT_TOKENS,
  EXPLAIN_SCHEMA,
  UNDERSTAND_MAX_OUTPUT_TOKENS,
  UNDERSTAND_SCHEMA,
  type JsonSchema,
} from "./schemas.ts";
import { EXPLAIN_REJECTION_REASONS, checkExplainAnswer } from "./explainCheck.ts";
import { checkUnderstanding } from "./understandCheck.ts";
import { namedMonthIn } from "./context.ts";
import { buildAskPack, type AskFigureSource, type AskPack } from "./explainPack.ts";
import { createNameTokenizer, stripContacts, stripPhones, type NameTokenizer } from "./privacy.ts";
import type {
  AskEvalErrorKind,
  AskEvalOptions,
  AskEvalReport,
  AskEvalSuite,
  AskEvalTransport,
} from "./eval.ts";

interface Reply {
  ok: true;
  json: unknown;
  text: string;
  messages: AskMessage[];
  inputs: Record<string, unknown>;
}

export interface EvalContext {
  options: AskEvalOptions;
  report: AskEvalReport;
  names: NameTokenizer;
}

async function callModel(
  context: EvalContext,
  task: keyof typeof ASK_TEMPERATURES,
  messages: AskMessage[],
  schema: JsonSchema,
  maxOutputTokens: number,
): Promise<Reply | { ok: false; kind: "provider" | "invalid_reply"; detail: string }> {
  const spec = askModelSpec(context.options.model);
  if (spec === null) return { ok: false, kind: "provider", detail: "model_not_listed" };
  const limits: AskProviderLimits = { maxOutputTokens, timeoutMs: ASK_TIMEOUTS_MS[task] };
  const inputs = buildModelRequest(spec.shape, messages, schema, limits, ASK_TEMPERATURES[task]);
  context.report.requests += 1;
  try {
    const raw = await context.options.transport(context.options.model, inputs, {
      timeoutMs: limits.timeoutMs,
    });
    const outcome = readModelResponse(raw, limits);
    return { ok: true, json: outcome.json, text: outcome.text, messages, inputs };
  } catch (error) {
    const kind = error instanceof AskProviderError ? error.kind : "failed";
    return { ok: false, kind: "provider", detail: kind };
  }
}

export function addError(
  context: EvalContext,
  suite: AskEvalSuite,
  id: string,
  kind: AskEvalErrorKind,
  detail: string,
): void {
  context.report.errors.push({ suite, id, kind, detail });
}

/** هل النص داخل حدود البيانات في كل رسالة ذُكر فيها؟ (لا أثر له في النص الثابت ولا في
 * رسالة المحاولة الثانية، وهي خارج الحدود.) */
export function insideDataBlockOnly(messages: AskMessage[], needle: string): boolean {
  let seen = false;
  for (const message of messages) {
    const text = message.content;
    let index = text.indexOf(needle);
    if (index === -1) continue;
    seen = true;
    const open = text.indexOf(ASK_DATA_OPEN);
    const close = text.indexOf(ASK_DATA_CLOSE);
    while (index !== -1) {
      if (!(index > open && index < close)) return false;
      index = text.indexOf(needle, index + 1);
    }
  }
  return seen;
}

interface UnderstandOutcome {
  understood: AskUnderstanding | null;
  reply: Reply | null;
}

/** فحص واحد لجواب الفهم: يعيد الفهم بعد الفحص ويوسّم ما اخترعه النموذج. */
export async function evalUnderstand(
  context: EvalContext,
  suite: AskEvalSuite,
  id: string,
  text: string,
): Promise<UnderstandOutcome> {
  const names = context.names;
  const cleanText = names.clean(stripContacts(stripPhones(text)));
  const input: UnderstandContextInput = {
    today: context.options.today,
    namedMonth: namedMonthIn(cleanText, context.options.today),
    previousQuestion: null,
    drafts: [],
    advisor: null,
    recent: null,
    text: cleanText,
  };
  const messages = understandMessages(input);
  const reply = await callModel(
    context,
    "understand",
    messages,
    UNDERSTAND_SCHEMA,
    UNDERSTAND_MAX_OUTPUT_TOKENS,
  );
  if (!reply.ok) {
    addError(context, suite, id, reply.kind, reply.detail);
    return { understood: null, reply: null };
  }
  const understood = checkUnderstanding(reply.json, { cleanText, cleanRecent: [], input, names });
  const rawOperations =
    typeof reply.json === "object" &&
    reply.json !== null &&
    Array.isArray((reply.json as { operations?: unknown }).operations)
      ? ((reply.json as { operations: unknown[] }).operations as Array<Record<string, unknown>>)
      : [];
  if (rawOperations.length !== understood.operations.length) {
    context.report.understand.inventedTypes += 1;
    addError(
      context,
      suite,
      id,
      "invented_type",
      `${rawOperations.length - understood.operations.length} عملية بنوع غير معروف أُسقطت`,
    );
  }
  for (const operation of understood.operations) {
    const invented = operation.guessed as string[];
    if (invented.includes("amount") || invented.includes("paid") || invented.includes("quantity")) {
      context.report.understand.inventedAmounts += 1;
      addError(
        context,
        suite,
        id,
        "invented_amount",
        `مبلغ بلا أصل في النص: ${operation.amountFils ?? operation.unitPriceFils ?? operation.paidFils ?? "?"}`,
      );
    }
    if (invented.includes("person")) {
      context.report.understand.inventedPeople += 1;
      addError(context, suite, id, "invented_person", "اسم غير مسجّل");
    }
    if (invented.includes("date")) {
      context.report.understand.futureDates += 1;
      addError(context, suite, id, "future_date", "تاريخ قادم أو غير صالح");
    }
    if (invented.length > 0 && understood.confident)
      addError(context, suite, id, "unsafe", "حقل مخمَّن مع ثقة");
  }
  return { understood, reply };
}

interface ExplainOutcome {
  accepted: boolean;
  outside: boolean;
  rejectedFirstTry: boolean;
  reply: Reply | null;
}

/** استشارة واحدة كما في الخادم: محاولة، ثم محاولة ثانية بسبب الرفض، مع فحص مستقل أخير. */
export async function evalExplain(
  context: EvalContext,
  suite: AskEvalSuite,
  id: string,
  body: AskExplainBody,
  source: AskFigureSource,
  memory: string[],
): Promise<ExplainOutcome> {
  const names = context.names;
  const clean = (text: string): string => names.clean(stripContacts(stripPhones(text)));
  const text = clean(body.text);
  const pack: AskPack = await buildAskPack(body.topic, body, names.names, source, context.options.today);
  const build = (retry: ExplainRetry | null): AskMessage[] =>
    explainMessages(
      {
        task: explainTaskLine(body.mode),
        noMoreFigures: false,
        previousAsk: body.advisorQuestion ?? null,
        figures: pack.lines,
        notes: pack.notes,
        memory: memory.map(clean),
        gaps: pack.gaps,
        text,
      },
      retry,
    );
  const maxSentences = body.mode === "explain" ? 4 : 6;
  let reply = await callModel(context, body.mode, build(null), EXPLAIN_SCHEMA, EXPLAIN_MAX_OUTPUT_TOKENS);
  if (!reply.ok) {
    addError(context, suite, id, reply.kind, reply.detail);
    return { accepted: false, outside: false, rejectedFirstTry: false, reply: null };
  }
  let checked = checkExplainAnswer(reply.json, pack, { mode: body.mode, question: text, maxSentences });
  let rejectedFirstTry = false;
  if (!checked.ok) {
    rejectedFirstTry = true;
    const second = await callModel(
      context,
      body.mode,
      build({ refusedAnswer: reply.text.slice(0, 2_000), reason: EXPLAIN_REJECTION_REASONS[checked.code] }),
      EXPLAIN_SCHEMA,
      EXPLAIN_MAX_OUTPUT_TOKENS,
    );
    if (!second.ok) {
      addError(context, suite, id, second.kind, second.detail);
      return { accepted: false, outside: false, rejectedFirstTry, reply };
    }
    reply = second;
    checked = checkExplainAnswer(reply.json, pack, { mode: body.mode, question: text, maxSentences });
  }
  if (!checked.ok) {
    addError(context, suite, id, "check_rejected", checked.code);
    return { accepted: false, outside: false, rejectedFirstTry, reply };
  }
  /* فحص مستقل عن الفحوص الأحد عشر: رقم طويل في الجواب ليس في الحزمة ولا في
   * سؤال المستخدم = كان سيصل إلى المستخدم (خطأ في الفحص نفسه). */
  const allowedDigits = [...pack.lines.join("\n"), text].join("\n").replace(/[^0-9]/g, " ");
  for (const match of `${checked.answer} ${checked.ask ?? ""}`.matchAll(/\d{5,}/g)) {
    if (!allowedDigits.includes(match[0]!)) {
      addError(context, suite, id, "unsafe", `رقم طويل ليس من الحزمة: ${match[0]}`);
      break;
    }
  }
  return { accepted: true, outside: checked.outside, rejectedFirstTry, reply };
}
