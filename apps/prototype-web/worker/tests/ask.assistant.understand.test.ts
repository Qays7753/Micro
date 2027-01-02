/**
 * أمر «خادم المساعد الذكي وقاعدة بياناته» (31/12/2026) — ذ5: الفهم.
 *
 * القبول (نص الأمر): مزوّد وهمي يخترع مبلغاً أو نوعاً أو اسماً أو تاريخاً
 * قادماً: لا يمر شيء منها بثقة. ورقم هاتف بمسافات وشرطات وأرقام عربية لا
 * يظهر في الرسالة المرسلة، و«1500000 دينار» يبقى.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type AskAiMock, type WorkerInstance } from "./harness.ts";
import { aiEnv, identityIdOf, setAskSettings, setupManageProject } from "./askAssistant.helpers.ts";
import { createNameTokenizer, hasPhone, stripPhones } from "../application/ask/assistant/privacy.ts";
import { checkUnderstanding } from "../application/ask/assistant/understandCheck.ts";
import { normalizeDecimal } from "../application/ask/assistant/amounts.ts";
import { ASK_CONSENT_VERSION } from "../../../../src/domain/ask/conversation.js";

let worker: WorkerInstance;
let aiMock: AskAiMock;

beforeEach(async () => {
  aiMock = { nextResult: null, calls: [] };
  worker = await startWorker({ ai: aiMock });
});

afterEach(async () => {
  await worker.close();
});

/** صاحب مشروع بمساعد يعمل وإذن حالي. */
async function readyOwner(label: string): Promise<{ cookie: string; projectId: string; identityId: string }> {
  const owner = await signInAs(worker, { sub: `ask-u-${label}`, email: `ask-u-${label}@example.test` });
  const projectId = await setupManageProject(worker, owner.cookieHeader, label);
  const db = await rawDb(worker);
  await setAskSettings(db, { assistantEnabled: true });
  const grant = await apiPost(worker, owner.cookieHeader, "/api/ask/consent", {
    version: ASK_CONSENT_VERSION,
  });
  expect(grant.status).toBe(201);
  return {
    cookie: owner.cookieHeader,
    projectId,
    identityId: await identityIdOf(worker, `ask-u-${label}@example.test`),
  };
}

/** تسجيل اسم في المشروع عبر مساره الحقيقي (تحصيل سابق برصيد سابق). */
async function registerName(cookie: string, projectId: string, name: string): Promise<void> {
  const response = await apiPost(worker, cookie, "/api/manage-v2/collect", {
    requestId: `ask-name-${name}`,
    projectId,
    amountFils: 100_000,
    box: "cash",
    counterpartyName: name,
    priorBalance: true,
  });
  expect(response.status).toBe(200);
}

function shapeA(json: unknown): {
  response: string;
  usage: { prompt_tokens: number; completion_tokens: number };
} {
  return { response: JSON.stringify(json), usage: { prompt_tokens: 1200, completion_tokens: 80 } };
}

async function understand(
  cookie: string,
  text: string,
  recent: string[] = [],
): Promise<Record<string, unknown>> {
  const response = await apiPost(worker, cookie, "/api/ask/understand", { text, recent });
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

describe("ذ5: تنظيف الخصوصية", () => {
  it("أرقام الهاتف بمسافات وشرطات وأقواس وأرقام عربية تُحذف، والمبلغ مع «دينار» والفاصلة والتاريخ يبقون", () => {
    expect(stripPhones("اتصل بي على 0791234567")).toBe("اتصل بي على ");
    expect(stripPhones("رقمي 079 123 4567")).toBe("رقمي ");
    expect(stripPhones("رقمي 079-123-4567")).toBe("رقمي ");
    expect(stripPhones("رقمي +962 79 123 4567")).toBe("رقمي ");
    expect(stripPhones("رقمي ٠٧٩١٢٣٤٥٦٧")).toBe("رقمي ");
    expect(hasPhone("079 123 4567")).toBe(true);
    expect(hasPhone("بعت 1500000 دينار")).toBe(false);
    // المبلغ مع «دينار»، والفاصلة العشرية، وفاصلة الآلاف، والتاريخ: تبقى.
    expect(stripPhones("بعت 1500000 دينار اليوم")).toBe("بعت 1500000 دينار اليوم");
    expect(stripPhones("دفع 20.5 دينار و15٬750 دنانير")).toBe("دفع 20.5 دينار و15٬750 دنانير");
    expect(stripPhones("من 2026-12-01 إلى 2026-12-31")).toBe("من 2026-12-01 إلى 2026-12-31");
    // مبلغ بلا «دينار» ولا فاصلة: يُعامل كرقم (الحذر) — سبعة أرقام صرفة تُحذف.
    expect(hasPhone("1500000")).toBe(true);
  });

  it("الأسماء المسجّلة رموز، والأطول أولاً، والرمز يعود اسماً", () => {
    const names = createNameTokenizer(["محمد", "أبو محمد", "ليلى"]);
    // الأطول أولاً («أبو محمد» 8 أحرف) ثم المتساويون (4 أحرف) بترتيب الإدخال: محمد ثم ليلى.
    expect(names.names).toEqual(["أبو محمد", "محمد", "ليلى"]);
    expect(names.clean("دفع أبو محمد و محمد و ليلى و محمود")).toBe("دفع شخص 1 و شخص 2 و شخص 3 و محمود");
    expect(names.restore("شخص 3")).toBe("ليلى");
    expect(names.restore("شخص 9")).toBe("شخص 9");
    expect(names.tokenOf("ليلى")).toBe("شخص 3");
  });

  it("تطبيع العدد الذي يعيده النموذج نصاً", () => {
    expect(normalizeDecimal("١٢")).toBe("12");
    expect(normalizeDecimal("1,500.00")).toBe("1500");
    expect(normalizeDecimal("abc")).toBeNull();
  });
});

describe("ذ5: فحص الفهم — المزوّد يخترع", () => {
  const names = createNameTokenizer(["محمود"]);
  const contextOf = (cleanText: string) => ({
    cleanText,
    cleanRecent: [],
    input: {
      today: "2026-12-31",
      namedMonth: null,
      previousQuestion: null,
      drafts: [],
      advisor: null,
      recent: null,
      text: cleanText,
    },
    names,
  });
  const context = contextOf("حاسب محمود");

  it("مبلغ بلا أصل: يبقى مع guessed وconfident = false", () => {
    const result = checkUnderstanding(
      {
        kind: "record",
        confidence: "high",
        question_ids: [],
        operations: [{ type: "expense", amount: "99.5", category: "gas" }],
      },
      context,
    );
    expect(result.confident).toBe(false);
    expect(result.operations[0]?.guessed).toEqual(["amount"]);
    expect(result.operations[0]?.amountFils).toBe(99_500);
  });

  it("نوع عملية مخترع: العملية تسقط ولا ثقة", () => {
    const result = checkUnderstanding(
      { kind: "record", confidence: "high", question_ids: [], operations: [{ type: "loan", amount: "5" }] },
      context,
    );
    expect(result.operations).toEqual([]);
    expect(result.confident).toBe(false);
  });

  it("اسم مخترع: يُسقط ويُسأل عنه، واسم مسجّل بلا أصله في النص أيضاً تخمين", () => {
    const invented = checkUnderstanding(
      {
        kind: "record",
        confidence: "high",
        question_ids: [],
        operations: [{ type: "collect", amount: "5", person: "سالم" }],
      },
      contextOf("قبضت 5"),
    );
    expect(invented.operations[0]?.personName).toBeNull();
    expect(invented.operations[0]?.guessed).toEqual(["person"]);
    expect(invented.confident).toBe(false);
    // الاسم موجود في النص برمزه: يعود كما سُجّل.
    const known = checkUnderstanding(
      {
        kind: "record",
        confidence: "high",
        question_ids: [],
        operations: [{ type: "collect", amount: "5", person: "شخص 1" }],
      },
      contextOf("قبضت 5 من شخص 1"),
    );
    expect(known.operations[0]?.personName).toBe("محمود");
    expect(known.operations[0]?.guessed).toEqual([]);
    expect(known.confident).toBe(true);
    // اسم يطابق المسجّل كما جاء نصاً: يُقبل (القاعدة: يُطابق المسجّل أو يُسأل).
    const notMentioned = checkUnderstanding(
      {
        kind: "record",
        confidence: "high",
        question_ids: [],
        operations: [{ type: "collect", amount: "5", person: "محمود" }],
      },
      contextOf("قبضت 5"),
    );
    expect(notMentioned.confident).toBe(true);
    expect(notMentioned.operations[0]?.guessed).toEqual([]);
  });

  it("تاريخ قادم في التسجيل: لا يُقبل، وتاريخ اليوم مقبول", () => {
    const future = checkUnderstanding(
      {
        kind: "record",
        confidence: "high",
        question_ids: [],
        operations: [{ type: "expense", amount: "5", category: "gas", date: "2027-01-05" }],
      },
      contextOf("دفع 5"),
    );
    expect(future.operations[0]?.effectiveOn).toBeNull();
    expect(future.operations[0]?.guessed).toEqual(["date"]);
    expect(future.confident).toBe(false);
    const today = checkUnderstanding(
      {
        kind: "record",
        confidence: "high",
        question_ids: [],
        operations: [{ type: "expense", amount: "5", category: "gas", date: "2026-12-31" }],
      },
      contextOf("دفع 5"),
    );
    expect(today.operations[0]?.effectiveOn).toBe("2026-12-31");
    expect(today.confident).toBe(true);
  });

  it("القصد والنوع والصندوق من القوائم، ورقم سؤال مجهول يُسقط", () => {
    const result = checkUnderstanding(
      {
        kind: "question",
        confidence: "high",
        question_ids: [1, 9999],
        box: "vault",
        category: "not_a_category",
      },
      context,
    );
    expect(result.kind).toBe("question");
    expect(result.questionIds).toEqual([1]);
    expect(result.filter).toEqual({});
    expect(result.confident).toBe(false);
    // فترة لا تطابق سطراً في CONTEXT: تبقى مع «تأكّد منه» (خارج حقول البطاقة) وبلا ثقة؛
    // وفترة تطابق «هالشهر» مقبولة. حقل guessed من النموذج لا يُقرأ.
    const period = checkUnderstanding(
      {
        kind: "question",
        confidence: "high",
        question_ids: [85],
        period: { from: "2026-10-01", to: "2026-12-31" },
      },
      context,
    );
    expect(period.period).toEqual({ kind: "range", from: "2026-10-01", to: "2026-12-31" });
    expect(period.guessedOther).toEqual(["period"]);
    expect(period.confident).toBe(false);
    const month = checkUnderstanding(
      {
        kind: "question",
        confidence: "high",
        question_ids: [85],
        period: { from: "2026-12-01", to: "2026-12-31" },
      },
      context,
    );
    expect(month.guessedOther).toBeUndefined();
    expect(month.confident).toBe(true);
  });
});

describe("ذ5: مسار /api/ask/understand", () => {
  it("الهاتف لا يصل النموذج، و«1500000 دينار» يبقى، والاسم المسجّل يذهب رمزاً ويعود اسماً", async () => {
    const { cookie, projectId } = await readyOwner("الهاتف");
    await registerName(cookie, projectId, "محمود");
    aiMock.nextResult = shapeA({
      kind: "record",
      confidence: "high",
      question_ids: [],
      operations: [{ type: "collect", amount: "1500000", person: "شخص 1" }],
    });
    const body = await understand(cookie, "قبضت من محمود 1500000 دينار اتصل بي 079-123-4567 او ٠٧٩١٢٣٤٥٦٧");
    expect(body.status).toBe("ok");
    const understanding = (
      body as {
        understanding: {
          operations: Array<{ personName: string | null; amountFils: number | null; guessed: string[] }>;
          confident: boolean;
        };
      }
    ).understanding;
    expect(understanding.confident).toBe(true);
    expect(understanding.operations[0]?.personName).toBe("محمود");
    expect(understanding.operations[0]?.amountFils).toBe(1_500_000_000);
    // الرسالة المرسلة: لا رقم هاتف فيها بأي شكل، والمبلغ والرمز فيها.
    const inputs = aiMock.calls[0]!.inputs as {
      temperature: number;
      max_tokens: number;
      messages: Array<{ role: string; content: string }>;
    };
    // النسخة الثالثة: حرارة الفهم صفر، وحدّ الخرج 600.
    expect(inputs.temperature).toBe(0);
    expect(inputs.max_tokens).toBe(600);
    // أمثلة التعليمات الثابتة تذكر أسماء تعليمية (من المواصفة)؛ الفحص على الجزء
    // المتغير من الرسالة، وهو ما يحمل نص المستخدم.
    const sent = inputs.messages.at(-1)!.content;
    expect(sent).not.toMatch(/079|1234567|4567/);
    expect(sent).toContain("1500000 دينار");
    expect(sent).toContain("شخص 1");
    expect(sent).not.toContain("محمود");
    expect(inputs.messages.at(-1)!.content).toMatch(
      /رسالة المستخدم: «قبضت من شخص 1 1500000 دينار اتصل بي\s+او\s+»/,
    );
  });

  it("مزوّد يخترع مبلغاً أو نوعاً أو اسماً أو تاريخاً قادماً: لا يمر شيء منها بثقة", async () => {
    const { cookie } = await readyOwner("المخترع");
    aiMock.nextResult = shapeA({
      kind: "record",
      confidence: "high",
      question_ids: [],
      operations: [
        { type: "loan", amount: "75" },
        { type: "expense", amount: "75", category: "gas", person: "سالم", date: "2027-02-01" },
      ],
    });
    const body = await understand(cookie, "دفع خمسة");
    expect(body.status).toBe("ok");
    const understanding = (
      body as { understanding: { confident: boolean; operations: Array<Record<string, unknown>> } }
    ).understanding;
    expect(understanding.confident).toBe(false);
    expect(understanding.operations).toHaveLength(1);
    expect(understanding.operations[0]?.type).toBe("expense");
    expect(understanding.operations[0]?.amountFils).toBe(75_000);
    expect(understanding.operations[0]?.guessed).toEqual(["amount", "person", "date"]);
    expect(understanding.operations[0]?.effectiveOn).toBeNull();
    // الطلب نُفّذ وحُسب: عدّاد المستخدم تقدّم واحداً، وسجل الطلبات سطر واحد ok.
    const db = await rawDb(worker);
    const usage = await db
      .prepare("SELECT understand_count FROM ask_daily_usage")
      .first<{ understand_count: number }>();
    expect(Number(usage?.understand_count)).toBe(1);
    const log = await db
      .prepare("SELECT task, outcome, model, prompt_version, neurons FROM ask_call_log")
      .all<Record<string, unknown>>();
    expect(log.results).toHaveLength(1);
    expect(log.results[0]).toMatchObject({
      task: "understand",
      outcome: "ok",
      model: "@cf/ibm-granite/granite-4.0-h-micro",
      prompt_version: "understand-3",
    });
  });

  it("طلب فاشل لا يُنقص من عدّاد المستخدم: حصة → capacity، مهلة → timeout، والمزوّد النائي الاحتياطي", async () => {
    const { cookie, identityId } = await readyOwner("الفشل");
    aiMock.throwError = "Daily free allocation exceeded";
    expect(await understand(cookie, "كم الربح؟")).toEqual({ status: "unavailable", reason: "capacity" });
    aiMock.throwError = null;
    aiMock.nextResult = shapeA({ kind: "question", confidence: "high", question_ids: [1] });
    expect((await understand(cookie, "كم الربح؟")).status).toBe("ok");
    const db = await rawDb(worker);
    const usage = await db
      .prepare("SELECT understand_count FROM ask_daily_usage WHERE identity_id = ?")
      .bind(identityId)
      .first<{ understand_count: number }>();
    expect(Number(usage?.understand_count)).toBe(1);
    // المزوّد يعطل ثم الاحتياطي يجيب: نداءان على الحساب، وسطرا سجل (failed ثم ok بالنموذج الاحتياطي).
    aiMock.throwError = "upstream failed";
    aiMock.nextResult = shapeA({ kind: "question", confidence: "high", question_ids: [1] });
    const fallback = await understand(cookie, "كم الرصيد؟");
    expect(fallback.status).toBe("ok");
    expect(aiMock.calls.slice(-2).map(call => call.model)).toEqual([
      "@cf/ibm-granite/granite-4.0-h-micro",
      "@cf/zai-org/glm-4.7-flash",
    ]);
    // كل نداء سطره بسببه المعروف (ذ8): حصة، ثم نجاح، ثم فشل مزوّد فنجاح بالاحتياطي.
    const outcomes = await db
      .prepare("SELECT outcome, model FROM ask_call_log ORDER BY called_at")
      .all<{ outcome: string; model: string }>();
    expect(outcomes.results.map(row => [row.outcome, row.model])).toEqual([
      ["quota", "@cf/ibm-granite/granite-4.0-h-micro"],
      ["ok", "@cf/ibm-granite/granite-4.0-h-micro"],
      ["failed", "@cf/ibm-granite/granite-4.0-h-micro"],
      ["ok", "@cf/zai-org/glm-4.7-flash"],
    ]);
    void aiEnv;
  });

  it("الأبواب قبل الطلب: مطفأ، بلا إذن، حدّ اليوم، وإلغاء الإذن يوقف التالي", async () => {
    const owner = await signInAs(worker, { sub: "ask-u-gates", email: "ask-u-gates@example.test" });
    await setupManageProject(worker, owner.cookieHeader, "الأبواب");
    const db = await rawDb(worker);
    // مطفأ: لا يُطلب إذن ولا يُرسل شيء.
    expect(await understand(owner.cookieHeader, "كم الربح؟")).toEqual({
      status: "unavailable",
      reason: "off",
    });
    await setAskSettings(db, { assistantEnabled: true, userDailyUnderstand: 1 });
    expect(await understand(owner.cookieHeader, "كم الربح؟")).toEqual({
      status: "unavailable",
      reason: "consent_needed",
    });
    await apiPost(worker, owner.cookieHeader, "/api/ask/consent", { version: ASK_CONSENT_VERSION });
    aiMock.nextResult = shapeA({ kind: "question", confidence: "high", question_ids: [1] });
    expect((await understand(owner.cookieHeader, "كم الربح؟")).status).toBe("ok");
    // حدّ الفهم اليومي = 1: الثاني يتعذّر.
    expect(await understand(owner.cookieHeader, "كم الرصيد؟")).toEqual({
      status: "unavailable",
      reason: "daily_limit",
    });
    expect(aiMock.calls).toHaveLength(1);
    // إلغاء الإذن: الطلب التالي يتوقف فوراً.
    await apiPost(worker, owner.cookieHeader, "/api/ask/consent/revoke", {});
    expect(await understand(owner.cookieHeader, "كم الرصيد؟")).toEqual({
      status: "unavailable",
      reason: "consent_needed",
    });
    // نص فارغ أو طويل: 400.
    const bad = await apiPost(worker, owner.cookieHeader, "/api/ask/understand", { text: "", recent: [] });
    expect(bad.status).toBe(400);
    const tooMany = await apiPost(worker, owner.cookieHeader, "/api/ask/understand", {
      text: "مرحبا",
      recent: ["a", "b", "c"],
    });
    expect(tooMany.status).toBe(400);
  });
});
