/**
 * أمر «خادم المساعد الذكي وقاعدة بياناته» (31/12/2026) — ذ4: المزوّد والتعليمات.
 *
 * القبول (نص الأمر): اختبار لقطة لكل رسالة مرسلة. وطلب صحيح وقراءة صحيحة
 * لكل نموذج من الثلاثة، والتبديل بينها من الإعدادات بلا كود. ورد بشكلين
 * (نص JSON أو كائن)، ونص JSON داخل ```json، وخطأ «JSON Mode couldn't be met»
 * (يُعامل كفشل فحص)، ورد فارغ، ورد مقطوع، ومهلة، وخطأ حصة: كلها تعيد السبب
 * الصحيح. والنموذج الاحتياطي عند خطأ المزوّد فقط.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASK_MODEL_IDS,
  ASK_VOICE_MODEL,
  ASK_VOICE_NEURONS_PER_MINUTE,
  askModelSpec,
} from "../application/ask/assistant/models.ts";
import {
  estimateTokens,
  neuronsOfTokens,
  neuronsOfUsage,
  reserveNeuronsFor,
} from "../application/ask/assistant/pricing.ts";
import {
  EXPLAIN_CLOSING,
  EXPLAIN_PROMPT_VERSION,
  EXPLAIN_RETRY_PREFIX,
  EXPLAIN_RETRY_SUFFIX,
  EXPLAIN_SYSTEM_TEXT,
} from "../application/ask/assistant/prompts/explain.ts";
import { EXPLAIN_EXAMPLES } from "../application/ask/assistant/prompts/explainExamples.ts";
import {
  UNDERSTAND_CLOSING,
  UNDERSTAND_PROMPT_VERSION,
  UNDERSTAND_SYSTEM_HEAD,
  UNDERSTAND_SYSTEM_TAIL,
} from "../application/ask/assistant/prompts/understand.ts";
import { UNDERSTAND_EXAMPLES } from "../application/ask/assistant/prompts/understandExamples.ts";
import {
  ASK_DATA_CLOSE,
  ASK_DATA_OPEN,
  explainMessages,
  understandMessages,
  understandQuestionsList,
  type AskMessage,
} from "../application/ask/assistant/messages.ts";
import {
  ASK_TEMPERATURES,
  EXPLAIN_MAX_OUTPUT_TOKENS,
  EXPLAIN_SCHEMA,
  UNDERSTAND_MAX_OUTPUT_TOKENS,
  UNDERSTAND_SCHEMA,
} from "../application/ask/assistant/schemas.ts";
import {
  ASK_TIMEOUTS_MS,
  AskProviderError,
  buildModelRequest,
  classifyProviderError,
  readModelResponse,
  ASK_FALLBACK_KINDS,
  readVoiceResponse,
  runModel,
  stripJsonFence,
} from "../application/ask/assistant/provider.ts";
import { normalizeDigits } from "../application/ask/assistant/privacy.ts";
import { ASK_QUESTIONS } from "../../../../src/domain/ask/questions.js";

/** أمر النسخة الثالثة (2/1/2027): النصان المعتمدان. */
const SPEC = readFileSync(
  path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "docs",
    "system",
    "orders",
    "ask-ai-v3-2027-01-02.md",
  ),
  "utf8",
);

/** كتلة الكود رقم n في الأمر (```text أو ```
). */
function specCodeBlock(index: number): string {
  const blocks = [...SPEC.matchAll(/```(?:text)?\n([\s\S]*?)```/g)].map(match => match[1]!);
  return blocks[index]!;
}

/** نص نظام الفهم في الأمر، وقائمة `# QUESTIONS` فيه مبنية من كود مايكرو (الأمر: القائمة تُولَّد من الكود).
 *  بعد دمج main غيّر أمر flow-base عنوانين (س2 «النقد»، س36 «مالي الشخصي»)؛ فالقائمة تتبع الكود والباقي حرفي. */
function specSystemWithCodeQuestions(): string {
  const systemInSpec = specCodeBlock(0).split("\n# EXAMPLES")[0]!;
  const lines = systemInSpec.split("\n");
  const start = lines.findIndex(line => line === "# QUESTIONS");
  const end = lines.findIndex((line, index) => index > start && line.trim() === "");
  if (start < 0 || end < 0) throw new Error("# QUESTIONS block not found in the order");
  const withCode = [
    ...lines.slice(0, start + 1),
    ...understandQuestionsList().trimEnd().split("\n"),
    ...lines.slice(end),
  ];
  return `${withCode.join("\n").trimEnd()}\n`;
}

const GRANITE = "@cf/ibm-granite/granite-4.0-h-micro";
const GLM = "@cf/zai-org/glm-4.7-flash";
const GEMMA = "@cf/google/gemma-4-26b-a4b-it";
const LIMITS = { maxOutputTokens: 300, timeoutMs: 8_000 };
const MESSAGES: AskMessage[] = [
  { role: "system", content: "نظام" },
  { role: "user", content: "رسالة" },
];

describe("النسخة الثالثة: النصوص حرفياً من الأمر", () => {
  it("نصّا التعليمات والخاتمتان ورسالة المحاولة الثانية تطابق الأمر حرفياً، ولكل نص رقم نسخته", () => {
    /* نص الأمر حتى «# EXAMPLES» هو النظام؛ والأمثلة تُرسل رسائل (اختبار لاحق). القائمة من الكود. */
    expect(`${UNDERSTAND_SYSTEM_HEAD}${understandQuestionsList()}\n\n${UNDERSTAND_SYSTEM_TAIL}`).toBe(
      specSystemWithCodeQuestions(),
    );
    expect(EXPLAIN_SYSTEM_TEXT).toBe(`${specCodeBlock(3).split("\n# أمثلة")[0]!.trimEnd()}\n`);
    expect(EXPLAIN_CLOSING).toBe(specCodeBlock(4).trim());
    expect(`${EXPLAIN_RETRY_PREFIX}{سبب ثابت}${EXPLAIN_RETRY_SUFFIX}`).toBe(specCodeBlock(5).trim());
    const requestShape = specCodeBlock(1);
    expect(UNDERSTAND_CLOSING).toBe(requestShape.trim().split("\n").at(-1));
    expect(UNDERSTAND_PROMPT_VERSION).toBe("understand-3");
    expect(EXPLAIN_PROMPT_VERSION).toBe("explain-3");
  });

  it("الإعدادات: الحرارة 0 للفهم و0.3 للشرح، وحدّا الطول 600 و800", () => {
    expect(ASK_TEMPERATURES).toEqual({ understand: 0, explain: 0.3, consult: 0.3 });
    expect(UNDERSTAND_MAX_OUTPUT_TOKENS).toBe(600);
    expect(EXPLAIN_MAX_OUTPUT_TOKENS).toBe(800);
  });
});

const specLines = specCodeBlock(0).trim().split("\n");

describe("النسخة الثالثة: لقطة كل رسالة مرسلة", () => {
  it("الفهم: النظام (النص حول قائمة الأسئلة المولَّدة)، ثم 27 مثالاً بالشكل الحقيقي، ثم الطلب", () => {
    const messages = understandMessages({
      today: "2027-01-15",
      namedMonth: null,
      previousQuestion: null,
      drafts: [],
      advisor: null,
      recent: null,
      text: "شو الوضع",
    });
    expect(messages).toHaveLength(1 + UNDERSTAND_EXAMPLES.length * 2 + 1);
    expect(UNDERSTAND_EXAMPLES).toHaveLength(27);
    expect(messages[0]!.content).toBe(specSystemWithCodeQuestions());
    // قائمة الأسئلة كاملة: 92 سؤالاً برقمها وعنوانها، أولها وأخرها كما في العقد.
    expect(ASK_QUESTIONS).toHaveLength(92);
    expect(messages[0]!.content).toContain(`\n1. ${ASK_QUESTIONS[0]!.title}\n`);
    expect(messages[0]!.content).toContain(`\n${ASK_QUESTIONS[91]!.id}. ${ASK_QUESTIONS[91]!.title}\n`);
    // الأمثلة: مستخدم ثم مساعد، بهذا الترتيب حرفياً، ورسالة كل مثال بالشكل الحقيقي نفسه.
    const examplePairs = messages.slice(1, -1);
    expect(examplePairs.map(message => message.role)).toEqual(
      UNDERSTAND_EXAMPLES.flatMap(() => ["user", "assistant"]),
    );
    expect(examplePairs[0]!.content).toContain(
      "【بيانات】\nرسالة المستخدم: «قديش راح علي كهربا بتشرين ثاني»\n【نهاية البيانات】\nClassify the last user message. Return JSON only.",
    );
    expect(examplePairs[0]!.content).toContain("تشرين ثاني 2026-11-01..2026-11-30");
    expect(examplePairs[1]).toEqual({ role: "assistant", content: UNDERSTAND_EXAMPLES[0]!.json });
    // المتغير آخراً: سطور CONTEXT ثم الرسالة داخل الحدود.
    const last = messages.at(-1)!.content;
    expect(
      last.startsWith("CONTEXT\ntoday 2027-01-15 (Fri); yesterday 2027-01-14; tomorrow 2027-01-16\n"),
    ).toBe(true);
    expect(
      last.endsWith(
        `${ASK_DATA_OPEN}\nرسالة المستخدم: «شو الوضع»\n${ASK_DATA_CLOSE}\nClassify the last user message. Return JSON only.`,
      ),
    ).toBe(true);
  });

  it("الشرح: النظام كما هو، ثم 7 أمثلة بالشكل الحقيقي، ثم الطلب؛ والمحاولة الثانية خارج كتلة البيانات", () => {
    const messages = explainMessages({
      task: "شرح، حتى 4 جمل",
      noMoreFigures: false,
      previousAsk: null,
      figures: ["{{f1}} ربح صافي هذه الفترة: 1250.000 د (ارتفع)"],
      notes: [],
      memory: ["لا أعمل يوم الجمعة"],
      gaps: ["آخر تسجيل 2026-12-20"],
      text: "لماذا؟",
    });
    expect(messages).toHaveLength(1 + EXPLAIN_EXAMPLES.length * 2 + 1);
    expect(EXPLAIN_EXAMPLES).toHaveLength(7);
    expect(messages[0]).toEqual({ role: "system", content: EXPLAIN_SYSTEM_TEXT });
    expect(messages[1]).toEqual({
      role: "user",
      content:
        "المطلوب: شرح، حتى 4 جمل\n" +
        `${ASK_DATA_OPEN}\nالأرقام:\n{{f1}} صافي الربح من 2026-12-01 إلى 2026-12-31: 190.000 د (انخفض)\n{{f2}} صافي الربح في الفترة السابقة من 2026-11-01 إلى 2026-11-30: 275.000 د\n{{f3}} صافي المبيعات من 2026-12-01 إلى 2026-12-31: 610.000 د (لم يتغير)\n{{f4}} مقدار التغيّر — مواد وتغليف: 85.000 د (ارتفع)\nنقص البيانات: لا شيء\nملاحظات العمليات: لا شيء\nالذاكرة: لا شيء\nرسالة المستخدم: ليش نزل الربح؟\n${ASK_DATA_CLOSE}\n${EXPLAIN_CLOSING}`,
    });
    expect(messages.at(-1)).toEqual({
      role: "user",
      content:
        "المطلوب: شرح، حتى 4 جمل\n" +
        `${ASK_DATA_OPEN}\nالأرقام:\n{{f1}} ربح صافي هذه الفترة: 1250.000 د (ارتفع)\nنقص البيانات: آخر تسجيل 2026-12-20\nملاحظات العمليات: لا شيء\nالذاكرة: لا أعمل يوم الجمعة\nرسالة المستخدم: لماذا؟\n${ASK_DATA_CLOSE}\n${EXPLAIN_CLOSING}`,
    });
    // المحاولة الثانية: الطلب نفسه، ثم الجواب المرفوض، ثم رسالة ثابتة خارج الحدود.
    const second = explainMessages(
      {
        task: "استشارة، حتى 6 جمل",
        noMoreFigures: true,
        previousAsk: "كم القسط؟",
        figures: [],
        notes: [],
        memory: [],
        gaps: [],
        text: "آخذ محلاً؟",
      },
      { refusedAnswer: '{"answer":"خذ {{f9}}"}', reason: "رمز غير موجود في الحزمة" },
    );
    expect(second).toHaveLength(1 + EXPLAIN_EXAMPLES.length * 2 + 3);
    expect(second.slice(0, -2)).toEqual(
      explainMessages({
        task: "استشارة، حتى 6 جمل",
        noMoreFigures: true,
        previousAsk: "كم القسط؟",
        figures: [],
        notes: [],
        memory: [],
        gaps: [],
        text: "آخذ محلاً؟",
      }),
    );
    expect(second.at(-2)).toEqual({ role: "assistant", content: '{"answer":"خذ {{f9}}"}' });
    expect(second.at(-1)).toEqual({
      role: "user",
      content: "رفض مايكرو جوابك السابق. السبب: رمز غير موجود في الحزمة. أعد JSON كاملاً، وصحّح هذا السبب.",
    });
    expect(second.at(-1)!.content).not.toContain(ASK_DATA_OPEN);
    expect(second.at(-3)!.content).toContain("لا توجد أرقام أخرى\nسؤالك السابق: كم القسط؟\n");
  });
});

describe("ذ4: شكل الطلب لكل نموذج", () => {
  it("القائمة تضم النماذج الثلاثة بشكليها المختلفين وأسعارها", () => {
    expect(ASK_MODEL_IDS).toEqual([GRANITE, GLM, GEMMA]);
    expect(askModelSpec(GRANITE)).toEqual({
      id: GRANITE,
      shape: "a",
      inputNeuronsPerMillion: 1542,
      outputNeuronsPerMillion: 10158,
    });
    expect(askModelSpec(GLM)).toEqual({
      id: GLM,
      shape: "b",
      inputNeuronsPerMillion: 5500,
      outputNeuronsPerMillion: 36400,
    });
    expect(askModelSpec(GEMMA)).toEqual({
      id: GEMMA,
      shape: "b",
      inputNeuronsPerMillion: 9091,
      outputNeuronsPerMillion: 27273,
    });
    expect(askModelSpec("@cf/unknown/model")).toBeNull();
    expect(ASK_VOICE_MODEL).toBe("@cf/openai/whisper-large-v3-turbo");
    expect(ASK_VOICE_NEURONS_PER_MINUTE).toBe(46.6);
  });

  it("الشكل أ (granite): max_tokens والمخطط نفسه، بلا chat_template_kwargs", () => {
    const request = buildModelRequest("a", MESSAGES, UNDERSTAND_SCHEMA, LIMITS);
    expect(request).toEqual({
      messages: MESSAGES,
      max_tokens: 300,
      response_format: { type: "json_schema", json_schema: UNDERSTAND_SCHEMA },
      temperature: 0,
    });
    expect("max_completion_tokens" in request).toBe(false);
    expect("chat_template_kwargs" in request).toBe(false);
  });

  it("الشكل ب (glm وgemma): max_completion_tokens و{ name, schema, strict } والتفكير الطويل مطفأ", () => {
    for (const shape of ["b"] as const) {
      const request = buildModelRequest(shape, MESSAGES, UNDERSTAND_SCHEMA, LIMITS);
      expect(request).toEqual({
        messages: MESSAGES,
        max_completion_tokens: 300,
        response_format: {
          type: "json_schema",
          json_schema: { name: "ask_micro_answer", schema: UNDERSTAND_SCHEMA, strict: true },
        },
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0,
      });
      expect("max_tokens" in request).toBe(false);
    }
  });

  it("المهل: 8 ثوانٍ للفهم و20 للشرح والاستشارة والصوت", () => {
    expect(ASK_TIMEOUTS_MS).toEqual({ understand: 8_000, explain: 20_000, consult: 20_000, voice: 20_000 });
  });
});

describe("ذ4: قراءة الجواب بالشكلين", () => {
  const answer = { kind: "question", question_ids: [85] };

  it("نص JSON، ونص JSON داخل ```json، وكائن محلَّل", () => {
    expect(readModelResponse(JSON.stringify(answer), LIMITS).json).toEqual(answer);
    expect(readModelResponse("```json\n" + JSON.stringify(answer) + "\n```", LIMITS).json).toEqual(answer);
    expect(readModelResponse(answer, LIMITS)).toEqual({
      json: answer,
      text: JSON.stringify(answer),
      usage: null,
      finishReason: null,
    });
    expect(stripJsonFence('```\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripJsonFence('{"a":1}')).toBe('{"a":1}');
  });

  it("مراجعة الإغلاق: غلاف REST { result, success } يُنزع للنموذج والصوت، وfailure يُصنّف، والأرقام بأي خط تُقرأ", () => {
    expect(
      readModelResponse(
        { result: { response: JSON.stringify(answer) }, success: true, errors: [], messages: [] },
        LIMITS,
      ).json,
    ).toEqual(answer);
    expect(() =>
      readModelResponse({ result: null, success: false, errors: [{ message: "rate limit 429" }] }, LIMITS),
    ).toThrowError(expect.objectContaining({ kind: "quota" }));
    expect(
      readVoiceResponse({
        result: { text: " مرحبا ", transcription_info: { duration: 12.5 } },
        success: true,
        errors: [],
        messages: [],
      }),
    ).toEqual({ text: "مرحبا", duration: 12.5 });
    // عربية وفارسية (موجودة)، كاملة العرض بقيمتها، وخط آخر (ديوناغارية) رقم لا يمرّ.
    expect(normalizeDigits("١٢ ۱۲ １２ ३")).toBe("12 12 12 0");
  });

  it("الشكل أ: response نصاً وusage.prompt_tokens/completion_tokens", () => {
    const outcome = readModelResponse(
      { response: JSON.stringify(answer), usage: { prompt_tokens: 2500, completion_tokens: 350 } },
      LIMITS,
    );
    expect(outcome.json).toEqual(answer);
    expect(outcome.usage).toEqual({ tokensIn: 2500, tokensOut: 350 });
    expect(outcome.finishReason).toBeNull();
  });

  it("الشكل ب: choices[0].message.content مع finish_reason", () => {
    const outcome = readModelResponse(
      {
        choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      },
      LIMITS,
    );
    expect(outcome.json).toEqual(answer);
    expect(outcome.usage).toEqual({ tokensIn: 10, tokensOut: 5 });
    expect(outcome.finishReason).toBe("stop");
  });

  it("رد فارغ، ومقطوع،وليس JSON، و«JSON Mode couldn't be met» = فشل فحص", () => {
    expect(() => readModelResponse("", LIMITS)).toThrow(AskProviderError);
    expect(() => readModelResponse("   ", LIMITS)).toThrowError(expect.objectContaining({ kind: "empty" }));
    expect(() => readModelResponse({ response: "" }, LIMITS)).toThrowError(
      expect.objectContaining({ kind: "empty" }),
    );
    expect(() =>
      readModelResponse(
        { choices: [{ message: { content: '{"kind":"que' }, finish_reason: "length" }] },
        LIMITS,
      ),
    ).toThrowError(expect.objectContaining({ kind: "truncated" }));
    expect(() =>
      readModelResponse({ response: '{"a":', usage: { prompt_tokens: 1, completion_tokens: 300 } }, LIMITS),
    ).toThrowError(expect.objectContaining({ kind: "truncated" }));
    expect(() => readModelResponse("ليس جواباً", LIMITS)).toThrowError(
      expect.objectContaining({ kind: "invalid" }),
    );
    expect(() => readModelResponse({ error: "JSON Mode couldn't be met" }, LIMITS)).toThrowError(
      expect.objectContaining({ kind: "json_mode" }),
    );
    expect(() =>
      readModelResponse("JSON Mode couldn't be met. Please adjust the prompt.", LIMITS),
    ).toThrowError(expect.objectContaining({ kind: "json_mode" }));
  });

  it("تصنيف أخطاء المزوّد: الحصة حصة، وما عداها failed، والمهلة مهلة", () => {
    expect(classifyProviderError(new Error("InferenceUpstreamError: upstream request failed")).kind).toBe(
      "failed",
    );
    expect(classifyProviderError({ code: 32683, message: "Daily free allocation exceeded" }).kind).toBe(
      "quota",
    );
    expect(classifyProviderError("rate limit exceeded").kind).toBe("quota");
    expect(classifyProviderError(new Error("JSON Mode couldn't be met")).kind).toBe("json_mode");
    expect(new AskProviderError("timeout").kind).toBe("timeout");
  });
});

/** ربط وهمي: كل نداء يأخذ رد فعل من القائمة بالترتيب (يرمي أو يعيد). */
function runBinding(reactions: Array<{ result: unknown } | { throws: unknown }>): {
  run: (model: string, inputs: unknown) => Promise<unknown>;
  calls: Array<{ model: string; inputs: unknown }>;
} {
  const calls: Array<{ model: string; inputs: unknown }> = [];
  return {
    calls,
    run: async (model, inputs) => {
      calls.push({ model, inputs });
      const next = reactions.shift();
      if (next === undefined) throw new Error("no reaction");
      if ("throws" in next) throw next.throws;
      return next.result;
    },
  };
}

describe("ذ4: النداء والمهلة والحصة والاحتياطي", () => {
  it("نداء لكل نموذج من الثلاثة بجسمه، والقراءة صحيحة — والتبديل من الإعدادات بلا كود", async () => {
    const a = runBinding([
      {
        result: {
          response: '{"kind":"outside","confidence":"high"}',
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        },
      },
    ]);
    const outA = await runModel(a, {
      task: "understand",
      model: GRANITE,
      messages: MESSAGES,
      schema: UNDERSTAND_SCHEMA,
      limits: LIMITS,
    });
    expect((a.calls[0]!.inputs as Record<string, unknown>).max_tokens).toBe(300);
    expect(outA.json).toEqual({ kind: "outside", confidence: "high" });
    const b = runBinding([
      {
        result: {
          choices: [{ message: { content: '{"answer":"{{f1}}"}' }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 2 },
        },
      },
    ]);
    const outB = await runModel(b, {
      task: "explain",
      model: GLM,
      messages: MESSAGES,
      schema: EXPLAIN_SCHEMA,
      limits: LIMITS,
    });
    expect((b.calls[0]!.inputs as Record<string, unknown>).max_completion_tokens).toBe(300);
    expect(outB.json).toEqual({ answer: "{{f1}}" });
    const c = runBinding([{ result: { response: '{"answer":"{{f1}}"}' } }]);
    const outC = await runModel(c, {
      task: "explain",
      model: GEMMA,
      messages: MESSAGES,
      schema: EXPLAIN_SCHEMA,
      limits: LIMITS,
    });
    expect(outC.json).toEqual({ answer: "{{f1}}" });
    expect((c.calls[0]!.inputs as Record<string, unknown>).chat_template_kwargs).toEqual({
      enable_thinking: false,
    });
  });

  it("مهلة: نداء لا يعيد شيئاً يرمي timeout بعد المهلة", async () => {
    const stuck = { run: () => new Promise<never>(() => {}) };
    await expect(
      runModel(stuck, {
        task: "understand",
        model: GRANITE,
        messages: MESSAGES,
        schema: UNDERSTAND_SCHEMA,
        limits: { timeoutMs: 30 },
      }),
    ).rejects.toMatchObject({ kind: "timeout" });
  });

  it("خطأ حصة يعيد quota، وخطأ الشبكة failed، ونموذج خارج القائمة failed", async () => {
    const quota = runBinding([{ throws: new Error("Daily free allocation exceeded") }]);
    await expect(
      runModel(quota, { task: "understand", model: GRANITE, messages: MESSAGES, schema: UNDERSTAND_SCHEMA }),
    ).rejects.toMatchObject({
      kind: "quota",
    });
    const network = runBinding([{ throws: new TypeError("fetch failed") }]);
    await expect(
      runModel(network, {
        task: "understand",
        model: GRANITE,
        messages: MESSAGES,
        schema: UNDERSTAND_SCHEMA,
      }),
    ).rejects.toMatchObject({
      kind: "failed",
    });
    await expect(
      runModel(runBinding([]), {
        task: "understand",
        model: "@cf/unknown",
        messages: MESSAGES,
        schema: UNDERSTAND_SCHEMA,
      }),
    ).rejects.toMatchObject({
      kind: "failed",
    });
  });

  it("الاحتياطي عند خطأ المزوّد فقط: الحصة وفشل الفحص ليسا منها", () => {
    expect([...ASK_FALLBACK_KINDS].sort()).toEqual(["empty", "failed", "invalid", "timeout", "truncated"]);
    expect(ASK_FALLBACK_KINDS.has("quota")).toBe(false);
    expect(ASK_FALLBACK_KINDS.has("json_mode")).toBe(false);
  });
});

describe("ذ4: الاستهلاك", () => {
  it("من عدد الرموز بجدول الأسعار، وبلا عدد رموز تقدير بالأحرف بالزيادة", () => {
    // الحساب اليدوي (granite): 2500/1e6 × 1542 = 3.855 و350/1e6 × 10158 = 3.5553 → 7.4103 → بالزيادة 8.
    expect(neuronsOfTokens(GRANITE, 2500, 350)).toBe(8);
    // glm: 2500/1e6 × 5500 = 13.75 و350/1e6 × 36400 = 12.74 → 26.49 → 27.
    expect(neuronsOfTokens(GLM, 2500, 350)).toBe(27);
    expect(neuronsOfTokens("@cf/unknown", 2500, 350)).toBe(0);
    // بلا رموز: 1000 حرف دخول = 1000 رمز (حرف لكل رمز، بالزيادة) → 1000/1e6 × 1542 = 1.542 → 2.
    expect(estimateTokens("أ".repeat(1000))).toBe(1000);
    expect(neuronsOfUsage(GRANITE, null, 1000, 0)).toBe(2);
    // مع الرموز يُستعمل الرقم الفعلي.
    expect(neuronsOfUsage(GRANITE, { tokensIn: 2500, tokensOut: 350 }, 100_000, 100_000)).toBe(8);
    // الحجز قبل الطلب: 1000 حرف دخول + 300 رمز خروج → 1.542 + 3.0474 = 4.5894 → 5.
    expect(reserveNeuronsFor(GRANITE, 1000, 300)).toBe(5);
  });
});
