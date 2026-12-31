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
  EXPLAIN_EXAMPLES,
  EXPLAIN_PROMPT_VERSION,
  EXPLAIN_SYSTEM_TEXT,
} from "../application/ask/assistant/prompts/explain.ts";
import {
  UNDERSTAND_EXAMPLES,
  UNDERSTAND_PROMPT_VERSION,
  UNDERSTAND_SYSTEM_TEXT,
} from "../application/ask/assistant/prompts/understand.ts";
import {
  ASK_DATA_CLOSE,
  ASK_DATA_OPEN,
  explainMessages,
  understandMessages,
  understandQuestionsList,
  type AskMessage,
} from "../application/ask/assistant/messages.ts";
import { EXPLAIN_SCHEMA, UNDERSTAND_SCHEMA } from "../application/ask/assistant/schemas.ts";
import {
  ASK_TIMEOUTS_MS,
  AskProviderError,
  buildModelRequest,
  classifyProviderError,
  readModelResponse,
  runModel,
  runModelWithFallback,
  stripJsonFence,
} from "../application/ask/assistant/provider.ts";
import { ASK_QUESTIONS } from "../../../../src/domain/ask/questions.js";

const SPEC = readFileSync(
  path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "docs",
    "ask",
    "spec-2026-12-31",
    "4-AI-INSTRUCTIONS.md",
  ),
  "utf8",
);

/** كتلة الكود رقم n في المواصفة. */
function specCodeBlock(index: number): string {
  const blocks = [...SPEC.matchAll(/```\n([\s\S]*?)```/g)].map(match => match[1]!);
  return blocks[index]!;
}

/** صفوف جدول يبدأ بعنوانه. */
function specTable(headerStart: string): string[][] {
  const lines = SPEC.slice(SPEC.indexOf(headerStart)).split("\n");
  const rows: string[][] = [];
  for (const line of lines.slice(2)) {
    if (!line.startsWith("|")) break;
    rows.push(
      line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map(cell => cell.trim()),
    );
  }
  return rows;
}

const GRANITE = "@cf/ibm-granite/granite-4.0-h-micro";
const GLM = "@cf/zai-org/glm-4.7-flash";
const GEMMA = "@cf/google/gemma-4-26b-a4b-it";
const LIMITS = { maxOutputTokens: 300, timeoutMs: 8_000 };
const MESSAGES: AskMessage[] = [
  { role: "system", content: "نظام" },
  { role: "user", content: "رسالة" },
];

describe("ذ4: النصوص حرفياً من المواصفة", () => {
  it("نصا التعليمات والأمثلة تطابق المواصفة حرفياً، ولكل نص رقم نسخة", () => {
    expect(UNDERSTAND_SYSTEM_TEXT).toBe(specCodeBlock(0));
    expect(EXPLAIN_SYSTEM_TEXT).toBe(specCodeBlock(1));
    const understandRows = specTable("| المستخدم | JSON المختصر |");
    expect(UNDERSTAND_EXAMPLES.map(example => [example.user, example.json])).toEqual(
      understandRows.map(row => [row[0], row[1]!.replace(/^`|`$/g, "")]),
    );
    const explainRows = specTable("| الحزمة | الجواب |");
    expect(EXPLAIN_EXAMPLES.map(example => [example.pack, example.json])).toEqual(
      explainRows.map(row => [row[0], row[1]!.replace(/^`|`$/g, "")]),
    );
    expect(UNDERSTAND_PROMPT_VERSION).toBe("understand-1");
    expect(EXPLAIN_PROMPT_VERSION).toBe("explain-1");
  });
});

describe("ذ4: لقطة كل رسالة مرسلة", () => {
  it("الفهم: النظام (النص + قائمة الأسئلة + المخطط)، ثم 7 أمثلة بترتيبها، ثم المتغير آخراً داخل حدود", () => {
    const schema = JSON.stringify(UNDERSTAND_SCHEMA);
    const messages = understandMessages(schema, {
      today: "2026-12-31",
      recent: ["كم الربح؟", "وهل المصاريف كثيرة؟"],
      text: "شو الوضع",
    });
    expect(messages).toHaveLength(1 + UNDERSTAND_EXAMPLES.length * 2 + 1);
    expect(messages[0]).toEqual({
      role: "system",
      content: `${UNDERSTAND_SYSTEM_TEXT}\nالأسئلة المعروفة (الرقم والعنوان):\n${understandQuestionsList()}\nالمخطط:\n${schema}`,
    });
    // قائمة الأسئلة كاملة: 92 سؤالاً برقمها وعنوانها، أولها وأخرها كما في العقد.
    expect(ASK_QUESTIONS).toHaveLength(92);
    expect(messages[0]!.content).toContain(`\n1. ${ASK_QUESTIONS[0]!.title}\n`);
    expect(messages[0]!.content).toContain(`\n${ASK_QUESTIONS[91]!.id}. ${ASK_QUESTIONS[91]!.title}\n`);
    // الأمثلة: مستخدم ثم مساعد، بهذا الترتيب حرفياً.
    const examplePairs = messages.slice(1, -1);
    expect(examplePairs.map(message => message.role)).toEqual(
      UNDERSTAND_EXAMPLES.flatMap(() => ["user", "assistant"]),
    );
    expect(examplePairs[0]).toEqual({ role: "user", content: "شو الوضع بالبيع من أول تشرين لليوم" });
    expect(examplePairs[1]).toEqual({
      role: "assistant",
      content:
        '{"kind":"question","question_ids":[85],"period":{"from":"2026-10-01","to":"2026-12-31"},"guessed":["period"],"confidence":"high"}',
    });
    // المتغير آخراً، داخل الحدود، اليوم أولاً ثم السابقتان ثم الرسالة.
    expect(messages.at(-1)).toEqual({
      role: "user",
      content:
        `${ASK_DATA_OPEN}\n` +
        "تاريخ اليوم: «2026-12-31»\n" +
        "الرسالة السابقة 1: «كم الربح؟»\n" +
        "الرسالة السابقة 2: «وهل المصاريف كثيرة؟»\n" +
        "رسالة المستخدم: «شو الوضع»\n" +
        ASK_DATA_CLOSE,
    });
  });

  it("الشرح: النظام (النص + المخطط)، ثم 3 أمثلة، ثم الحزمة والذاكرة ونقص البيانات والسؤال آخراً", () => {
    const schema = JSON.stringify(EXPLAIN_SCHEMA);
    const messages = explainMessages(schema, {
      today: "2026-12-31",
      pack: ["{{f1}} ربح صافي هذه الفترة: 1250.000 د (اتجاه: ارتفع 12%)"],
      memory: ["لا أعمل يوم الجمعة"],
      gaps: ["آخر تسجيل 2026-12-20"],
      mode: "explain",
      text: "لماذا؟",
      recent: [],
      rejectionReason: null,
    });
    expect(messages).toHaveLength(1 + EXPLAIN_EXAMPLES.length * 2 + 1);
    expect(messages[0]).toEqual({ role: "system", content: `${EXPLAIN_SYSTEM_TEXT}\nالمخطط:\n${schema}` });
    expect(messages[1]).toEqual({
      role: "user",
      content:
        "السؤال: «لماذا؟». الربح {{f1}} انخفض {{f2}}. المبيعات {{f3}} ثابتة. مواد وتغليف {{f4}} ارتفعت {{f5}}",
    });
    expect(messages.at(-1)).toEqual({
      role: "user",
      content:
        `${ASK_DATA_OPEN}\n` +
        "تاريخ اليوم: «2026-12-31»\n" +
        "الوضع: «explain»\n" +
        "حزمة الأرقام: «{{f1}} ربح صافي هذه الفترة: 1250.000 د (اتجاه: ارتفع 12%)»\n" +
        "الذاكرة: «لا أعمل يوم الجمعة»\n" +
        "نقص البيانات: «آخر تسجيل 2026-12-20»\n" +
        "رسالة المستخدم: «لماذا؟»\n" +
        ASK_DATA_CLOSE,
    });
    // المحاولة الثانية: سبب الرفض آخر سطر في البيانات.
    const second = explainMessages(schema, {
      today: "2026-12-31",
      pack: [],
      memory: [],
      gaps: [],
      mode: "consult",
      text: "آخذ محلاً؟",
      recent: [],
      rejectionReason: "رقم خارج الحزمة: 1500",
    });
    expect(
      second.at(-1)!.content.endsWith("سبب رفض الجواب السابق: «رقم خارج الحزمة: 1500»\n" + ASK_DATA_CLOSE),
    ).toBe(true);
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

  it("النموذج الاحتياطي عند خطأ المزوّد فقط: لا يُستدعى عند النجاح ولا عند الحصة ولا عند فشل الفحص", async () => {
    const ok = runBinding([
      { result: { response: '{"kind":"outside"}' } },
      { result: { response: '{"kind":"outside"}' } },
    ]);
    const first = await runModelWithFallback(ok, {
      task: "understand",
      model: GRANITE,
      fallbackModel: GLM,
      messages: MESSAGES,
      schema: UNDERSTAND_SCHEMA,
    });
    expect(first.usedFallback).toBe(false);
    expect(ok.calls.map(call => call.model)).toEqual([GRANITE]);

    const down = runBinding([
      { throws: new Error("upstream failed") },
      { result: { response: '{"kind":"outside"}' } },
    ]);
    const second = await runModelWithFallback(down, {
      task: "understand",
      model: GRANITE,
      fallbackModel: GLM,
      messages: MESSAGES,
      schema: UNDERSTAND_SCHEMA,
    });
    expect(second.usedFallback).toBe(true);
    expect(second.model).toBe(GLM);
    expect(down.calls.map(call => call.model)).toEqual([GRANITE, GLM]);

    const quota = runBinding([{ throws: new Error("Daily free allocation exceeded") }]);
    await expect(
      runModelWithFallback(quota, {
        task: "understand",
        model: GRANITE,
        fallbackModel: GLM,
        messages: MESSAGES,
        schema: UNDERSTAND_SCHEMA,
      }),
    ).rejects.toMatchObject({ kind: "quota" });
    expect(quota.calls).toHaveLength(1);

    const jsonMode = runBinding([{ throws: new Error("JSON Mode couldn't be met") }]);
    await expect(
      runModelWithFallback(jsonMode, {
        task: "understand",
        model: GRANITE,
        fallbackModel: GLM,
        messages: MESSAGES,
        schema: UNDERSTAND_SCHEMA,
      }),
    ).rejects.toMatchObject({ kind: "json_mode" });
    expect(jsonMode.calls).toHaveLength(1);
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
