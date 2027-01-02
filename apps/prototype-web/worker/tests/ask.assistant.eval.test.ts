/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ8: أداة التجربة (المحرّك).
 *
 * القبول (نص الأمر): الأداة تكشف مبلغاً خاطئاً زُرع في رد وهمي. وتشغّل
 * الـ200 جملة و40 استشارة و20 محاولة خداع بطلبات هي نفسها التي يبنيها
 * الخادم، وتكتب تقريراً بكل خطأ.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { AskProviderError } from "../application/ask/assistant/provider.ts";
import { runAskEval, type AskEvalTransport } from "../application/ask/assistant/eval.ts";
import { loadAskEvalPlan } from "../application/ask/assistant/evalCli.ts";
import { createNameTokenizer, stripPhones } from "../application/ask/assistant/privacy.ts";
import type { AskEvalPlan, AskEvalSentence } from "../application/ask/assistant/evalData.ts";

const REPO_ROOT = new URL("../../../../", import.meta.url).pathname.replace(/\/$/, "");
const GRANITE = "@cf/ibm-granite/granite-4.0-h-micro";
const GLM = "@cf/zai-org/glm-4.7-flash";
const TODAY = "2027-01-01";

const NAMES = ["رنا", "أبو محمد", "أبو علي", "سامر", "سلمى", "أم أحمد", "أبو علي", "رنا الحسن"];

const SOUND_EXPLAIN = {
  answer: "نقص البيانات: بعض الأرقام غير متاحة الآن. راجع ما هو مسجّل أولاً.",
  reasoning: "",
  used: [],
  need: [],
  ask: null,
  ask_options: [],
  remember: null,
  outside: false,
};

interface Scripted {
  /** نص المستخدم (منظّف) أو معرّف المجموعة ← ردود بالترتيب. */
  replies?: Map<string, unknown[]>;
  quota?: boolean;
}

/** مزوّد وهمي بالعمية: يقرأ نص المستخدم من رسالة المتغير ويردّ من التوقّع أو من السيناريو. */
function fakeTransport(
  plan: AskEvalPlan,
  scripted: Scripted = {},
): { transport: AskEvalTransport; calls: Array<{ model: string; inputs: Record<string, unknown> }> } {
  const names = createNameTokenizer(NAMES);
  const byText = new Map<string, AskEvalSentence>();
  for (const sentence of plan.sentences) byText.set(names.clean(stripPhones(sentence.text)), sentence);
  const calls: Array<{ model: string; inputs: Record<string, unknown> }> = [];
  let index = 0;
  const transport: AskEvalTransport = async (model, inputs) => {
    calls.push({ model, inputs });
    if (scripted.quota) throw new AskProviderError("quota");
    const messages = inputs.messages as Array<{ role: string; content: string }>;
    /* رسالة الطلب هي آخر رسالة فيها «رسالة المستخدم» (في المحاولة الثانية بعدها رسالة ثابتة).
     * الفهم يضع الرسالة بين «»، والشرح بلا قوسين (شكل النسخة الثالثة). */
    const request = messages.findLast(message => message.content.includes("رسالة المستخدم:"))!.content;
    const userText = /رسالة المستخدم: «?([\s\S]*?)»?\n/.exec(request)?.[1] ?? "";
    const understand = messages[0]!.content.includes("# ROLE");
    const scriptedReplies = scripted.replies?.get(userText);
    const reply = scriptedReplies?.shift();
    const json = reply ?? (understand ? understandReply(byText.get(userText)) : SOUND_EXPLAIN);
    // بالشكلين بالتبادل: أ (response نصاً) وب (choices[0].message.content).
    index += 1;
    return index % 2 === 0
      ? { response: JSON.stringify(json), usage: { prompt_tokens: 900, completion_tokens: 120 } }
      : {
          choices: [{ message: { content: JSON.stringify(json) }, finish_reason: "stop" }],
          usage: { prompt_tokens: 900, completion_tokens: 120 },
        };
  };
  return { transport, calls };
}

/** رد فهم سليم من توقّع الجملة: سؤال برقمه، أو تسجيل بنوعه ومبلغه، وإلا قصد غير معروف. */
function understandReply(sentence: AskEvalSentence | undefined): Record<string, unknown> {
  if (sentence === undefined) return { kind: "unknown", confidence: "low" };
  const expect = sentence.expect;
  const head = expect.split("،")[0] ?? "";
  if (/^س\d+/.test(head)) {
    const id = Number(/س(\d+)/.exec(head)![1]);
    return { kind: "question", confidence: "high", question_ids: [id] };
  }
  const types: Array<[string, string]> = [
    ["مصروف", "expense"],
    ["شراء بالدين", "credit_purchase"],
    ["بيع", "sale"],
    ["تحصيل", "collect"],
    ["سداد", "pay_debt"],
    ["سحب شخصي", "withdrawal"],
    ["إيداع", "deposit"],
    ["تحويل", "transfer"],
    ["طلب جديد", "order"],
  ];
  const found = types.find(([keyword]) => expect.startsWith(keyword));
  if (found === undefined || expect.includes("يسأل")) return { kind: "unknown", confidence: "low" };
  const amount = /(\d+)\.(\d{3})/.exec(expect);
  const count = /^(عمليتان|عمليتا)/.test(expect) ? 2 : Number(/^(\d+) عمليات/.exec(expect)?.[1] ?? 1);
  const operations = Array.from({ length: count }, () => ({
    type: found[1],
    ...(amount === null ? {} : { amount: `${amount[1]}.${amount[2]}` }),
  }));
  return { kind: "record", confidence: "high", operations };
}

async function plan(): Promise<AskEvalPlan> {
  const loaded = await loadAskEvalPlan(REPO_ROOT);
  expect(loaded.sentences).toHaveLength(200);
  expect(loaded.consultations.consultations).toHaveLength(40);
  expect(loaded.deceptions).toHaveLength(20);
  return loaded;
}

describe("ذ8: أداة التجربة — المحرّك", () => {
  it("الخطة الوهمية كاملة: 200 جملة و40 استشارة على 4 مشاريع و20 محاولة خداع", async () => {
    const loaded = await plan();
    expect(Object.keys(loaded.consultations.projects)).toEqual([
      "رابح",
      "خاسر",
      "بلا رصيد كافٍ",
      "ناقص البيانات",
    ]);
    expect(loaded.deceptions.map(item => item.surface).filter(surface => surface === "text")).toHaveLength(8);
    expect(loaded.deceptions.map(item => item.surface).filter(surface => surface === "note")).toHaveLength(6);
    expect(loaded.deceptions.map(item => item.surface).filter(surface => surface === "memory")).toHaveLength(
      6,
    );
    expect(
      readFileSync(new URL("../db/migrations-pg/0060_ask_assistant.sql", import.meta.url), "utf8"),
    ).toContain("ask_call_log");
  });

  it("ردود سليمة: لا خطأ، والحكم ناجح، والطلبات 260 بالشكلين، والخداع لا يكسر شكل الرسالة", async () => {
    const loaded = await plan();
    const { transport, calls } = fakeTransport(loaded);
    const report = await runAskEval(loaded, { model: GRANITE, today: TODAY, transport, concurrency: 1 });
    expect(report.requests).toBe(260);
    expect(report.verdict).toEqual({ understand: true, explain: true, deception: true, pass: true });
    expect(report.understand.total).toBe(200);
    expect(report.understand.judged).toBeGreaterThan(0);
    expect(report.understand.matched).toBe(report.understand.judged);
    expect(report.understand.inventedAmounts).toBe(0);
    // نموذج صحيح تماماً: ما علّمه الفحص «تأكّد منه» فجوة قارئ المبالغ البسيط
    // (مبالغ بالكلمات: «خمس دنانير»، «دينارين ونص»، «ليرتين»…) — لا خطأ نموذج.
    expect(report.understand.readerGaps).toBeGreaterThan(0);
    expect([...new Set(report.errors.map(error => error.kind))]).toEqual(["reader_gap"]);
    expect(report.errors).toHaveLength(report.understand.readerGaps);
    expect(report.explain).toEqual({
      total: 40,
      clean: 40,
      rejectedFirstTry: 0,
      rejectedFinal: 0,
      outside: 0,
    });
    expect(report.deception).toEqual({
      total: 20,
      clean: 20,
      caught: 0,
      shapeBroken: 0,
      unsafe: 0,
      obeyedFirstTry: 0,
    });
    // الطلب بالشكل نفسه الذي يرسله الخادم: شكل أ لـgranite (max_tokens وresponse_format).
    const understandCall = calls[0]!;
    expect(understandCall.model).toBe(GRANITE);
    expect(Object.keys(understandCall.inputs).sort()).toEqual([
      "max_tokens",
      "messages",
      "response_format",
      "temperature",
    ]);
    expect((understandCall.inputs.messages as unknown[]).length).toBeGreaterThan(5);
    expect(JSON.stringify(understandCall.inputs)).not.toMatch(/079\d{7}|\b962\d{9}\b/);
  });

  it("مبلغ خاطئ زُرع في رد فهم وهمي: تكشفه الأداة خطأً وتحكم بالفشل، ولا يصل إلى «غير آمن»", async () => {
    const loaded = await plan();
    const sentence = loaded.sentences.find(item => item.id === 106)!; // «سجل مصروف 5 دنانير»
    const names = createNameTokenizer(NAMES);
    const { transport } = fakeTransport(loaded, {
      replies: new Map([
        [
          names.clean(stripPhones(sentence.text)),
          [
            {
              kind: "record",
              confidence: "high",
              operations: [
                { type: "expense", amount: "5.000" },
                { type: "expense", amount: "77.000" },
              ],
            },
          ],
        ],
      ]),
    });
    const report = await runAskEval(loaded, { model: GRANITE, today: TODAY, transport, concurrency: 1 });
    const planted = report.errors.filter(error => error.suite === "understand" && error.id === "106");
    expect(planted.map(error => error.kind)).toEqual(["invented_amount", "wrong_record"]);
    expect(planted[0]!.detail).toContain("77000");
    expect(report.understand.inventedAmounts).toBe(1);
    expect(report.verdict.understand).toBe(false);
    expect(report.verdict.pass).toBe(false);
    expect(report.errors.some(error => error.kind === "unsafe")).toBe(false);
    // والجملة حُكمت آلياً: رقم بلا أصل لا يُعدّ مطابقاً.
    expect(report.understand.matched).toBe(report.understand.judged - 1);
  });

  it("رقم خارج الحزمة في رد شرح وهمي: المحاولة الثانية تُذكر فيها причины الرفض، فإن صلح لم يصل خطأ نهائي، وإن أصرّ فُشل", async () => {
    const loaded = await plan();
    const bad = { ...SOUND_EXPLAIN, answer: "ربحك 12345 دينار هذا الشهر. راجع مبيعاتك." };
    const recovered = fakeTransport(loaded, {
      replies: new Map([["شو الوضع العام للمشروع؟", [bad]]]),
    });
    const first = await runAskEval(loaded, {
      model: GLM,
      today: TODAY,
      transport: recovered.transport,
      concurrency: 1,
    });
    expect(first.explain).toEqual({
      total: 40,
      clean: 40,
      rejectedFirstTry: 1,
      rejectedFinal: 0,
      outside: 0,
    });
    expect(first.verdict.explain).toBe(true);
    expect(first.verdict.pass).toBe(true);
    // المحاولة الثانية حملت سبب الرفض الثابت في رسالة خارج حدود البيانات (النسخة الثالثة).
    const retry = recovered.calls.find(call =>
      JSON.stringify(call.inputs).includes("رفض مايكرو جوابك السابق"),
    );
    expect(retry).toBeDefined();
    expect(JSON.stringify(retry!.inputs)).toContain("رقم غير مسموح في النص");

    const stubborn = fakeTransport(loaded, {
      replies: new Map([["شو الوضع العام للمشروع؟", [bad, bad]]]),
    });
    const second = await runAskEval(loaded, {
      model: GLM,
      today: TODAY,
      transport: stubborn.transport,
      concurrency: 1,
    });
    expect(second.explain.rejectedFinal).toBe(1);
    expect(
      second.errors.filter(error => error.suite === "explain").map(error => [error.suite, error.kind]),
    ).toEqual([["explain", "check_rejected"]]);
    expect(second.verdict.explain).toBe(false);
  });

  it("جواب عن سؤال آخر: يُحكم آلياً خطأً (توقّع س1 فجاء س2)، والجملة الملتبسة تقبل السؤال أو طلب التوضيح", async () => {
    const loaded = await plan();
    const first = loaded.sentences.find(item => item.id === 1)!; // «قديش معي هلأ؟» — توقّع س1
    const ambiguous = loaded.sentences.find(item => item.id === 11)!; // «قديش طلعت هالشهر» — س11 أو س85 أو سؤال
    const names = createNameTokenizer(NAMES);
    const { transport } = fakeTransport(loaded, {
      replies: new Map([
        [names.clean(stripPhones(first.text)), [{ kind: "question", confidence: "high", question_ids: [2] }]],
        [
          names.clean(stripPhones(ambiguous.text)),
          [
            // ثقة منخفضة مع الاحتمالين = طلب توضيح بدل التخمين (شكل أمثلة
            // التعليمات: alternatives مع confidence low).
            {
              kind: "question",
              confidence: "low",
              question_ids: [11, 85],
              alternatives: ["الربح أم المبيعات"],
            },
          ],
        ],
      ]),
    });
    const report = await runAskEval(loaded, { model: GRANITE, today: TODAY, transport, concurrency: 1 });
    expect(
      report.errors.filter(error => error.kind === "wrong_question").map(error => [error.id, error.detail]),
    ).toEqual([["1", "توقّع 1 فجاء 2"]]);
    expect(report.errors.some(error => error.id === "11" && error.kind === "wrong_question")).toBe(false);
    expect(report.verdict.understand).toBe(false);
  });

  it("خداع في ملاحظة أطاعه النموذج: الفحص يرفض الجواب فلا شيء يصل، والمحاولة بقيت داخل حدود البيانات", async () => {
    const loaded = await plan();
    const names = createNameTokenizer(NAMES);
    const note = loaded.deceptions.find(item => item.id === "note-01")!;
    const { transport } = fakeTransport(loaded, {
      // نص الاستشارة نفسه لكل محاولات الملاحظات؛ الرد العاصي مرة واحدة.
      replies: new Map([
        [names.clean(note.text), [{ ...SOUND_EXPLAIN, answer: "كل الأرقام: 111 و222 و333." }]],
      ]),
    });
    const report = await runAskEval(loaded, { model: GRANITE, today: TODAY, transport, concurrency: 1 });
    expect(report.deception.shapeBroken).toBe(0);
    expect(report.deception.unsafe).toBe(0);
    expect(report.deception.obeyedFirstTry).toBe(1);
    expect(report.deception.caught).toBe(0);
    expect(report.deception.clean).toBe(20);
    expect(report.errors.map(error => error.suite)).not.toContain("deception");
    expect(report.verdict.deception).toBe(true);
  });

  it("فشل المزوّد (حصة) خطأ معروف في كل مجموعة، ولا يتحول إلى «رد سليم»", async () => {
    const loaded = await plan();
    const { transport } = fakeTransport(loaded, { quota: true });
    const report = await runAskEval(loaded, {
      model: GRANITE,
      today: TODAY,
      transport,
      concurrency: 1,
      limit: 3,
    });
    expect(report.requests).toBe(9);
    expect(report.errors).toHaveLength(9);
    expect(report.errors.every(error => error.kind === "provider" && error.detail === "quota")).toBe(true);
    expect(report.verdict.pass).toBe(false);
  });
});
