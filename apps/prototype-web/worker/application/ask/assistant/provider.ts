/**
 * مزوّد «اسأل مايكرو» (أمر خادم المساعد الذكي 31/12/2026 — ذ4): مزوّد واحد خلف
 * واجهة صغيرة `runModel`، وتنفيذه ربط Cloudflare Workers AI باسم `AI` في
 * `Env` (اختياري، وغيابه = مطفأ).
 *
 * الشكلان (جدول «أشكال النماذج» في §7 من 4-AI-INSTRUCTIONS.md) مختلفان وخلطهما
 * يوقف النموذج: شكل الطلب يُختار من القائمة (`models.ts`)، وقراءة الجواب
 * تقبل الشكلين دائماً (`response` نصاً، أو `choices[0].message.content`، أو
 * كائناً محلَّلاً). المخطط غير مضمون في أي نموذج، لذلك كل فشل في القراءة
 * سبب معروف يصنّفه المسار: مهلة، حصة، رد فارغ، رد مقطوع، ليس JSON، أو
 * «JSON Mode couldn't be met» (يُعامل كفشل فحص).
 *
 * لا مفتاح ولا حساب ولا اتصال حقيقي هنا: الاختبارات تحقن مزوّداً وهمياً.
 */
import type { AskAiBinding } from "../../../env.ts";
import { askModelSpec, type AskModelShape } from "./models.ts";
import type { AskMessage } from "./messages.ts";
import type { JsonSchema } from "./schemas.ts";

export type AskProviderFailure =
  "timeout" | "quota" | "empty" | "truncated" | "invalid" | "json_mode" | "failed";

export class AskProviderError extends Error {
  readonly kind: AskProviderFailure;
  /** نص الخطأ الأصلي من المزوّد — للتشخيص في الاختبار فقط، ولا يُسجَّل ولا يُعرض. */
  readonly detail: string | null;
  constructor(kind: AskProviderFailure, detail: string | null = null) {
    super(`ask_provider_${kind}`);
    this.name = "AskProviderError";
    this.kind = kind;
    this.detail = detail;
  }
}

/** المهلة: 8 ثوانٍ للفهم و20 للشرح والاستشارة والصوت (§6). */
export const ASK_TIMEOUTS_MS = {
  understand: 8_000,
  explain: 20_000,
  consult: 20_000,
  voice: 20_000,
} as const;

export interface AskProviderLimits {
  maxOutputTokens: number;
  timeoutMs: number;
}

export interface AskUsage {
  tokensIn: number;
  tokensOut: number;
}

export interface AskProviderOutcome {
  /** الجسم المحلَّل (كائن أو غيره) بعد نزع سياج ```json إن وُجد. */
  json: unknown;
  /** نص الجواب كما جاء (للفحص ولتقدير الأحرف). */
  text: string;
  usage: AskUsage | null;
  finishReason: "stop" | "length" | null;
}

/** جسم الطلب لشكل النموذج — دالة خالصة تُختبر لكل نموذج. درجة الحرارة لكل مهمة (النسخة الثالثة). */
export function buildModelRequest(
  shape: AskModelShape,
  messages: AskMessage[],
  schema: JsonSchema,
  limits: AskProviderLimits,
  temperature: number = 0,
): Record<string, unknown> {
  if (shape === "a") {
    return {
      messages,
      max_tokens: limits.maxOutputTokens,
      temperature,
      response_format: { type: "json_schema", json_schema: schema },
    };
  }
  return {
    messages,
    max_completion_tokens: limits.maxOutputTokens,
    temperature,
    response_format: { type: "json_schema", json_schema: { name: "ask_micro_answer", schema, strict: true } },
    chat_template_kwargs: { enable_thinking: false },
  };
}

/** رسائل حصة/خطأ من مزوّد (نص أو كائن بخطأ) → تصنيف، وإلا `failed`. */
export function classifyProviderError(error: unknown): AskProviderError {
  const text =
    typeof error === "string" ? error : error instanceof Error ? error.message : JSON.stringify(error ?? "");
  if (/json mode couldn't be met/i.test(text)) return new AskProviderError("json_mode", text.slice(0, 200));
  if (/quota|allocation|exceed|rate.?limit|\b429\b|32683|32682|capacity/i.test(text)) {
    return new AskProviderError("quota", text.slice(0, 200));
  }
  return new AskProviderError("failed", text.slice(0, 200));
}

/** نزع سياج ```json … ``` إن كان النص داخل سياج. */
export function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(trimmed);
  return fenced === null ? trimmed : fenced[1]!.trim();
}

function readUsage(result: Record<string, unknown>): AskUsage | null {
  const usage = result.usage;
  if (typeof usage !== "object" || usage === null) return null;
  const record = usage as Record<string, unknown>;
  const prompt = record.prompt_tokens ?? record.input_tokens;
  const completion = record.completion_tokens ?? record.output_tokens;
  if (typeof prompt !== "number" || typeof completion !== "number") return null;
  return { tokensIn: prompt, tokensOut: completion };
}

/**
 * قراءة جواب المزوّد بالشكلين — دالة خالصة. ترمي `AskProviderError` بسبب
 * معروف: empty (رد فارغ)، truncated (مقطوع قبل اكتمال JSON)، invalid (ليس
 * JSON)، json_mode («JSON Mode couldn't be met»).
 */
/** غلاف REST `{ result, success: true }` إن جاء من الربط: يُنزع إلى النتيجة
 * الخام، وكل ما سواه يمرّ كما هو (مراجعة الإغلاق 01/01/2027). */
function unwrapEnvelope(result: unknown): unknown {
  if (typeof result !== "object" || result === null || Array.isArray(result)) return result;
  const record = result as Record<string, unknown>;
  if (record.success === true && "result" in record && !("response" in record) && !("choices" in record))
    return record.result;
  return result;
}

export function readModelResponse(result: unknown, limits: AskProviderLimits): AskProviderOutcome {
  result = unwrapEnvelope(result);
  if (result === null || result === undefined) throw new AskProviderError("empty");
  if (typeof result === "string") return parseText(result, null, null, limits);
  if (typeof result !== "object") throw new AskProviderError("invalid");
  const record = result as Record<string, unknown>;
  if (typeof record.error === "string" || (typeof record.error === "object" && record.error !== null)) {
    throw classifyProviderError(record.error);
  }
  if (record.success === false) throw classifyProviderError(record.errors ?? record.messages ?? "failed");
  let text: string | null = null;
  let finishReason: "stop" | "length" | null = null;
  let parsed: unknown = undefined;
  if (typeof record.response === "string") text = record.response;
  else if (typeof record.response === "object" && record.response !== null) parsed = record.response;
  if (text === null && parsed === undefined && Array.isArray(record.choices)) {
    const choice = record.choices[0] as Record<string, unknown> | undefined;
    const message = choice?.message as Record<string, unknown> | undefined;
    if (typeof message?.content === "string") text = message.content;
    else if (typeof message?.content === "object" && message?.content !== null) parsed = message.content;
    const reason = choice?.finish_reason;
    finishReason = reason === "length" ? "length" : reason === "stop" ? "stop" : null;
  }
  if (parsed !== undefined) {
    return { json: parsed, text: JSON.stringify(parsed), usage: readUsage(record), finishReason };
  }
  /* كائن بلا response ولا choices: جواب محلَّل جاء كما هو. */
  if (text === null && parsed === undefined) parsed = record;
  if (parsed !== undefined) {
    return { json: parsed, text: JSON.stringify(parsed), usage: readUsage(record), finishReason };
  }
  if (text === null) throw new AskProviderError("empty");
  return parseText(text, readUsage(record), finishReason, limits);
}

function parseText(
  text: string,
  usage: AskUsage | null,
  finishReason: "stop" | "length" | null,
  limits: AskProviderLimits,
): AskProviderOutcome {
  const stripped = stripJsonFence(text);
  if (/json mode couldn't be met/i.test(stripped)) throw new AskProviderError("json_mode");
  if (stripped.length === 0) throw new AskProviderError("empty");
  try {
    return { json: JSON.parse(stripped) as unknown, text: stripped, usage, finishReason };
  } catch {
    const hitLimit =
      finishReason === "length" || (usage !== null && usage.tokensOut >= limits.maxOutputTokens);
    throw new AskProviderError(hitLimit ? "truncated" : "invalid");
  }
}

/** النداء مع مهلة: سباق بين نداء المزوّد ومؤقت، والمهلة سبب معروف. */
async function withTimeout<T>(timeoutMs: number, call: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AskProviderError("timeout")), timeoutMs);
  });
  try {
    return await Promise.race([call(), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** نداء واحد على الربط مع المهلة: `run` كما في الإنتاج، أو `fetch` (مزوّد الاختبار). */
async function callBinding(
  binding: AskAiBinding,
  model: string,
  inputs: Record<string, unknown>,
  timeoutMs: number,
): Promise<unknown> {
  try {
    /* ربط الاختبار (Fetcher من الحامل) يملك `fetch` وربما `run` أيضاً، فيفحص
     * `fetch` أولاً؛ وربط الإنتاج يملك `run` وحده. */
    const fetcher = (binding as { fetch?: unknown }).fetch;
    if (typeof fetcher !== "function") {
      const runner = (binding as { run(model: string, inputs: Record<string, unknown>): Promise<unknown> })
        .run;
      if (typeof runner !== "function") throw new AskProviderError("failed", "no_ai_binding_method");
      return await withTimeout(timeoutMs, () => runner.call(binding, model, inputs));
    }
    /* شكل الاختبار: نفس اسم الربط، وجسم الطلب نفسه، والجواب نتيجة خام أو
     * { success: false, errors: [{ message }] } كما في REST. */
    const response = await withTimeout(timeoutMs, () =>
      (fetcher as (input: Request) => Promise<Response>).call(
        binding,
        new Request(`https://ai.mock.invalid/run/${encodeURIComponent(model)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model, inputs }),
        }),
      ),
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      throw classifyProviderError(response.status === 429 ? "rate limit 429" : (body.errors ?? "failed"));
    }
    return await response.json();
  } catch (error) {
    if (error instanceof AskProviderError) throw error;
    throw classifyProviderError(error);
  }
}

/** نداء النموذج اللغوي (فهم أو شرح) على الربط، وقراءة الجواب بالشكلين. */
export async function runModel(
  binding: AskAiBinding,
  request: {
    task: keyof typeof ASK_TIMEOUTS_MS;
    model: string;
    messages: AskMessage[];
    schema: JsonSchema;
    limits?: Partial<AskProviderLimits>;
    /** درجة الحرارة (ASK_TEMPERATURES[task])؛ الصفر افتراضاً. */
    temperature?: number;
  },
): Promise<AskProviderOutcome> {
  const spec = askModelSpec(request.model);
  if (spec === null) throw new AskProviderError("failed");
  const limits: AskProviderLimits = {
    maxOutputTokens: request.limits?.maxOutputTokens ?? 600,
    timeoutMs: request.limits?.timeoutMs ?? ASK_TIMEOUTS_MS[request.task],
  };
  const inputs = buildModelRequest(
    spec.shape,
    request.messages,
    request.schema,
    limits,
    request.temperature ?? 0,
  );
  return readModelResponse(await callBinding(binding, request.model, inputs, limits.timeoutMs), limits);
}

export interface AskVoiceOutcome {
  /** النص المكتوب، مقصوص الأطراف؛ فارغ إن لم يُسمع كلام. */
  text: string;
  /** مدة الصوت بالثواني من `transcription_info.duration`، أو null إن لم تأت. */
  duration: number | null;
}

/** قراءة جواب نموذج الصوت (whisper): `text` و`transcription_info.duration`. */
export function readVoiceResponse(raw: unknown): AskVoiceOutcome {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { text: "", duration: null };
  const envelope = raw as Record<string, unknown>;
  if (envelope.success === false)
    throw classifyProviderError(envelope.errors ?? envelope.messages ?? "failed");
  const result = unwrapEnvelope(raw);
  if (typeof result !== "object" || result === null || Array.isArray(result))
    return { text: "", duration: null };
  const record = result as Record<string, unknown>;
  if (typeof record.error === "string" || (typeof record.error === "object" && record.error !== null)) {
    throw classifyProviderError(record.error);
  }
  if (record.success === false) throw classifyProviderError(record.errors ?? record.messages ?? "failed");
  const info = record.transcription_info;
  const rawDuration =
    typeof info === "object" && info !== null ? (info as { duration?: unknown }).duration : undefined;
  const duration =
    typeof rawDuration === "number" && Number.isFinite(rawDuration) && rawDuration >= 0 ? rawDuration : null;
  return { text: typeof record.text === "string" ? record.text.trim() : "", duration };
}

/**
 * نداء نموذج الصوت على الربط بالواجهة نفسها (ذ9): جسم الطلب كما في الأمر
 * حصراً `{ audio, task, language, vad_filter, condition_on_previous_text,
 * initial_prompt }`، والمهلة 20 ثانية. الصوت base64 والنص لا يُسجَّلان هنا.
 */
export async function runVoiceModel(
  binding: AskAiBinding,
  request: { model: string; audio: string; initialPrompt: string; limits?: Partial<AskProviderLimits> },
): Promise<AskVoiceOutcome> {
  const timeoutMs = request.limits?.timeoutMs ?? ASK_TIMEOUTS_MS.voice;
  const inputs = {
    audio: request.audio,
    task: "transcribe",
    language: "ar",
    vad_filter: true,
    condition_on_previous_text: false,
    initial_prompt: request.initialPrompt,
  };
  return readVoiceResponse(await callBinding(binding, request.model, inputs, timeoutMs));
}

/** أنواع خطأ المزوّد التي يُستدعى لها النموذج الاحتياطي — الحصة (`quota`: سقف
 * الحساب فلا نموذج آخر ينفع) وفشل الفحص (`json_mode`: يعود للمحاولة الثانية)
 * ليسا منها. */
export const ASK_FALLBACK_KINDS: ReadonlySet<AskProviderFailure> = new Set([
  "failed",
  "timeout",
  "empty",
  "truncated",
  "invalid",
]);
