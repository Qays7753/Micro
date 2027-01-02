/**
 * مراجعة PR #509 (01/01/2027): ما كان يُرفض أو يتسرّب دون أن يظهر في الفحوص.
 *  - طلبات أرقام كل موضوع تقبلها دالة الأرقام فعلاً، على مشروع مبذور حقيقي.
 *  - الحزمة لا تحمل مفتاحاً داخلياً ولا معرّفاً ولا اسماً.
 *  - الاسم لا يخرج مع بادئة لاصقة أو بإملاء آخر.
 *  - جواب سليم بالفصحى لا يُرفض بالخطأ، وما يخترع رقماً يبقى مرفوضاً.
 *  - العملية الناقصة يُسأل عن ناقصها بشروط فهم مايكرو نفسها.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { identityIdOf } from "./askAssistant.helpers.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import { seedAskProject } from "./ask.figures.seed.ts";
import { ASK_TOPICS, type AskExplainBody, type AskTopic } from "../../../../src/domain/ask/conversation.js";
import {
  buildAskPack,
  PACK_MAX_REQUESTS,
  packRequestsOf,
  requestAccepted,
  type AskPack,
} from "../application/ask/assistant/explainPack.ts";
import { checkExplainAnswer } from "../application/ask/assistant/explainCheck.ts";
import { needRequestsOf, projectFigureSource } from "../application/ask/assistant/explain.ts";
import { createNameTokenizer } from "../application/ask/assistant/privacy.ts";
import { registeredNames } from "../application/ask/assistant/understand.ts";
import { checkUnderstanding } from "../application/ask/assistant/understandCheck.ts";

const TODAY = "2026-12-31";
const PRODUCT = "0b8e5a52-6c1e-4f0b-9a55-1d2c3b4a5f60";
const DECEMBER = { kind: "month" as const, from: "2026-12-01", to: TODAY };
const body = (topic: AskTopic, extra: Partial<AskExplainBody> = {}): AskExplainBody => ({
  mode: "consult",
  text: "سؤال",
  recent: [],
  topic,
  ...extra,
});

/** كل موضوع، مرة بلا تفاصيل ومرة بكل تفاصيله. */
const bodiesOf = (topic: AskTopic, productId: string): AskExplainBody[] => [
  body(topic, {
    requests: [
      { type: "measure", measure: "net_profit", period: DECEMBER },
      { type: "measure", measure: "balance" },
    ],
  }),
  body(topic, {
    params: {
      productId,
      amountFils: 300_000,
      newPriceFils: 2_200,
      quantityMilli: 20_000,
      personName: "سارة",
    },
    requests: [
      { type: "measure", measure: "net_sales", period: DECEMBER },
      { type: "measure", measure: "expenses", period: DECEMBER, compare: "previous" },
      { type: "report", report: "profit_reason", period: DECEMBER },
    ],
  }),
  body(topic, { params: { productId, newPriceFils: 2_200 } }),
];

describe("طلبات كل موضوع", () => {
  it("تقبلها دالة الأرقام، ولا تزيد على حدها", () => {
    for (const topic of ASK_TOPICS) {
      for (const one of bodiesOf(topic, PRODUCT)) {
        const requests = packRequestsOf(topic, one, TODAY);
        expect(requests.length, topic).toBeLessThanOrEqual(PACK_MAX_REQUESTS);
        for (const request of requests)
          expect(requestAccepted(request), `${topic} ${JSON.stringify(request)}`).toBe(true);
      }
    }
  });

  it("الرقم الناقص الذي يطلبه النموذج: مقياس من القائمة بفترة السؤال حيث تُقبل، وبلا فترة حيث لا تُقبل", () => {
    const asked = needRequestsOf(["net_profit", "balance"], body("general", { period: DECEMBER }));
    expect(asked).toEqual([
      { type: "measure", measure: "net_profit", period: DECEMBER },
      { type: "measure", measure: "balance" },
    ]);
  });
});

describe("الحزمة من مشروع حقيقي", () => {
  let worker: WorkerInstance;
  beforeEach(async () => {
    worker = await startWorker({});
  });
  afterEach(async () => {
    await worker.close();
  });

  it("كل موضوع يُبنى بأرقام، بلا مفتاح داخلي ولا معرّف ولا اسم", async () => {
    await signInAs(worker, { sub: "ask-rv", email: "ask-rv@example.test" });
    const owner = await identityIdOf(worker, "ask-rv@example.test");
    const sql = scopedClient(await fileSqlUrl(worker));
    const seed = await seedAskProject(sql, { owner }).finally(() => sql.end());
    const db = await rawDb(worker);
    const names = await registeredNames(db, seed.projectId);
    expect(names).toEqual(expect.arrayContaining(["رنا", "سارة"]));
    const source = projectFigureSource(db, seed.projectId, TODAY);
    /* «أكبر المصاريف»: الغاز الملغى (10) ليس صفاً، ولكل صف نوعه، ومجموعها هو الرقم. */
    const [largest] = await source([
      {
        type: "measure",
        measure: "expenses",
        period: DECEMBER,
        groupBy: "operation",
        sort: "largest",
        limit: 20,
      },
    ]);
    expect(largest!.rows[0]).toMatchObject({ value: { amount: 3_000 }, category: "gas" });
    expect(largest!.rows.every(row => row.value.amount > 0 && row.category !== undefined)).toBe(true);
    expect(largest!.rows.reduce((sum, row) => sum + row.value.amount, 0)).toBe(largest!.value!.amount);
    for (const topic of ASK_TOPICS) {
      for (const one of bodiesOf(topic, seed.products.chocolate)) {
        const pack = await buildAskPack(topic, one, names, source, TODAY);
        if (packRequestsOf(topic, one, TODAY).length > 0) expect(pack.figures.size, topic).toBeGreaterThan(0);
        const text = [...pack.lines, ...pack.gaps].join("\n");
        expect(text.replace(/\{\{f\d+\}\}/g, ""), topic).not.toMatch(/[A-Za-z_]{2,}|[0-9a-f]{8}-/);
        for (const name of names) {
          const exact = new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])`, "u");
          expect(exact.test(text), `${topic}: ${name}`).toBe(false);
        }
      }
    }
  }, 60_000);
});

describe("الأسماء", () => {
  const names = createNameTokenizer(["رنا", "هبة", "أبو محمد", "محمد", "الحسن"]);
  const clean = (text: string) => names.restore(names.clean(text));

  it("البادئة اللاصقة والإملاء الآخر لا يُخرجان الاسم، والجواب يعيده", () => {
    for (const text of ["كم لرنا عندي", "ولرنا دين", "دين هبه كبير", "من ابو محمد", "لمحمد 5", "للحسن 7"]) {
      expect(names.clean(text), text).toMatch(/شخص \d/);
      expect(names.clean(text), text).not.toMatch(/رنا|هب[هة]|محمد|حسن/);
    }
    expect(clean("كم لرنا عندي")).toBe("كم لرنا عندي");
    expect(clean("للحسن 7")).toBe("لالحسن 7");
  });

  it("كلمة فيها حروف الاسم ليست الاسم", () => {
    for (const text of ["قرنا", "رناد دفعت", "محمدية"]) expect(names.clean(text)).toBe(text);
  });
});

describe("فحص الجواب", () => {
  const packOf = (gaps: string[] = []): AskPack => ({
    lines: [],
    figures: new Map([
      [
        "{{f1}}",
        { token: "{{f1}}", label: "الربح", value: { unit: "fils", amount: 5_000 }, direction: null },
      ],
    ]),
    names: createNameTokenizer(["رنا", "سارة"]),
    notes: [],
    gaps,
  });
  /* الحقول الثمانية إلزامية في النسخة الثالثة: الاختبار يملأ ما لم يذكره. */
  const check = (json: Record<string, unknown>, gaps?: string[], sent?: string) =>
    checkExplainAnswer(
      {
        used: [],
        reasoning: "",
        need: [],
        ask: null,
        ask_options: [],
        remember: null,
        outside: false,
        ...json,
      },
      packOf(gaps),
      {
        mode: "consult",
        question: "كيف أزيد الربح؟",
        maxSentences: 6,
        sent,
      },
    );

  it("جواب سليم بالفصحى يُقبل", () => {
    for (const answer of [
      "ستجد أن الربح {{f1}} كافٍ.",
      "ابدأ بخطوة واحدة: راجع المصاريف التي سجّلتها.",
      "الربح {{f1}} خلال آخر 3 أشهر.",
      "لأنك سجّلت الإيجار مرتين، راجع القائمة.",
    ])
      expect(check({ answer }), answer).toMatchObject({ ok: true });
  });

  it("والعدد المخترع وفعل الحفظ يبقيان مرفوضين", () => {
    for (const [answer, code] of [
      ["ربحك بخمسين ديناراً.", "number_word"],
      ["عندك ثلاثة زبائن.", "number_word"],
      ["عندك مورد واحد.", "number_word"],
      ["ربحك 700.", "number_in_text"],
      ["تم تسجيل المصروف.", "saved_claim"],
    ] as const) {
      const result = check({ answer });
      expect(result.ok, `${answer} ${code}`).toBe(false);
    }
  });

  it("جواب فارغ بلا سؤال ولا طلب رقم يُرفض، وطلب الرقم وحده يُقبل", () => {
    expect(check({ answer: "" })).toMatchObject({ ok: false, code: "empty_answer" });
    expect(check({ answer: "", need: ["balance"] }, ["المصاريف: غير متاح"])).toMatchObject({
      ok: true,
      need: ["balance"],
    });
    expect(check({ answer: "", ask: "كم يكلفك المنتج؟" }, ["المصاريف: غير متاح"])).toMatchObject({
      ok: true,
    });
  });

  it("شخص لم يُذكر في المرسل لا يُقبل وإن كان مسجّلاً", () => {
    expect(check({ answer: "راجع شخص 1." }, [], "دين شخص 1")).toMatchObject({ ok: true });
    expect(check({ answer: "راجع شخص 2." }, [], "دين شخص 1")).toMatchObject({ ok: false });
  });
});

describe("فحص الفهم", () => {
  const names = createNameTokenizer(["رنا"]);
  const check = (cleanText: string, json: Record<string, unknown>) =>
    checkUnderstanding(
      { confidence: "high", ...json },
      {
        cleanText,
        cleanRecent: [],
        input: {
          today: TODAY,
          namedMonth: null,
          previousQuestion: null,
          drafts: [],
          advisor: null,
          recent: null,
          text: cleanText,
        },
        names,
      },
    );
  const record = (text: string, operation: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    check(text, { kind: "record", operations: [operation], ...extra });

  it("المبلغ المكتوب بالكلمات له أصل، وجمع مبلغين يبقى «تأكّد منه»", () => {
    expect(
      record("دفعت خمسة ونص غاز", { type: "expense", amount: "5.5", category: "gas" }).operations[0],
    ).toMatchObject({ amountFils: 5_500, guessed: [] });
    expect(
      record("غاز 7.5 و 2", { type: "expense", amount: "9.5", category: "gas" }).operations[0]?.guessed,
    ).toEqual(["amount"]);
  });

  it("حقل guessed من النموذج يُهمل: مايكرو وحده يحدد ما يحتاج «تأكّد منه»، ونوع المصروف من المشترى مسموح", () => {
    const result = record(
      "دفعت 5 غاز",
      { type: "expense", amount: "5", category: "gas" },
      { guessed: ["category"] },
    );
    expect(result.operations[0]?.guessed).toEqual([]);
    expect(result.confident).toBe(true);
  });

  it("الناقص بشروط فهم مايكرو: طلب بلا موعد، وبيع بالدين بلا اسم", () => {
    expect(record("طلب 20", { type: "order", amount: "20" }).operations[0]?.missing).toContain("date");
    expect(record("بعت 20 دين", { type: "sale", amount: "20", paid: "0" }).operations[0]?.missing).toContain(
      "person",
    );
  });

  it("موعد الطلب القادم يُقبل", () => {
    const order = record("طلب 20 بكرا", { type: "order", amount: "20", date: "2027-01-01" });
    expect(order.operations[0]?.effectiveOn).toBe("2027-01-01");
  });

  it("سؤال بلا رقم سؤال، أو تسجيل بلا عملية: بلا ثقة", () => {
    expect(check("شو", { kind: "question" }).confident).toBe(false);
    expect(check("سجل", { kind: "record", operations: [] }).confident).toBe(false);
  });
});
