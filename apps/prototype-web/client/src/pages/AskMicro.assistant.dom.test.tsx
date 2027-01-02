/** @vitest-environment jsdom */
/*
 * ح5 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): المساعد الذكي.
 *
 * القبول من الأمر: بخادم وهمي كل حالة من حالات العقد لها اختبار DOM here،
 * وبالمساعد مطفأً صفر طلب إلى `understand` و`explain` و`transcribe`. مطفأً:
 * لا بطاقة إذن ولا وعد؛ «لم أفهم السؤال…» مع الأسئلة القريبة؛ والشرح
 * والاستشارة بنص تعذّرهما بعد الرقم إن وُجد. يعمل: بطاقة الإذن (القسم 6)
 * عند أول سؤال يحتاجه فقط، ثم الفهم لما لم يُفهم، والشرح تحت الرقم الظاهر،
 * والاستشارة بأسئلتها وأزرارها وسطر الرأي و«بقي لك اليوم 3»؛ وكل
 * `AskUnavailableReason` بنصّه؛ والرقم يبقى ظاهراً ولو فشل الشرح؛ و`same`
 * يعرض الجواب المحفوظ؛ و«هل أتذكّر هذا؟» كما في القسم 7؛ والجملة التي
 * فهمها المساعد تُفهم بعدها بلا طلب جديد.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import AskMicro from "@/pages/AskMicro";
import type {
  AskAssistantStatus,
  AskExplainBody,
  AskExplainResponse,
  AskFigureAnswer,
  AskFigureRequest,
  AskNamesResponse,
  AskUnderstanding,
  AskUnderstandBody,
  AskUnderstandResponse,
  AskUnavailableReason,
} from "@micro-domain/ask/index.js";

const navigate = vi.fn();
const locationState = { location: "/ask" as string, search: "" as string };
vi.mock("wouter", () => ({
  useLocation: () => [locationState.location, navigate],
  useSearch: () => locationState.search,
  Link: () => null,
}));

const sessionState = {
  loading: false,
  failed: false,
  session: { authenticated: true },
  refresh: vi.fn().mockResolvedValue(undefined),
  signIn: vi.fn(),
  signOutAndRefresh: vi.fn(),
};
vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: () => sessionState }));
vi.mock("@/application/time", () => ({ todayInAmman: () => "2027-01-15" }));

const hiddenNow = { value: false };
const servicesStub = {
  preferences: {
    load: async () => ({ ok: true, preference: { theme: "light" } }),
    save: async () => ({ ok: true }),
    readAmountsHidden: async () => ({ ok: true, hidden: hiddenNow.value }),
    saveAmountsHidden: async (hidden: boolean) => {
      hiddenNow.value = hidden;
      return { ok: true };
    },
  },
  askHistory: { loadHistory: async () => [], recordExchange: async () => null },
};
vi.mock("@/app/PrototypeServicesContext", () => ({ usePrototypeServices: () => servicesStub }));

const NAMES: AskNamesResponse = {
  people: [
    { name: "رنا", owesMe: true, iOwe: false },
    { name: "سارة", owesMe: false, iOwe: true },
  ],
  products: [
    { id: "p1", name: "كيك شوكولاتة" },
    { id: "p2", name: "كيك فانيليا" },
  ],
  components: ["طحين"],
  schedules: [{ id: "s1", name: "اشتراك إنترنت" }],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const OFF: AskAssistantStatus = {
  enabled: false,
  voiceEnabled: false,
  consent: "never",
  adviceUsed: 0,
  adviceLimit: 5,
};
const ON: AskAssistantStatus = { ...OFF, enabled: true };

const PERIOD = { kind: "month", from: "2027-01-01", to: "2027-01-31" } as const;

/** فهم من المساعد بالشكل المعتمد؛ السؤال 11 (صافي الربح هذا الشهر) افتراضاً. */
function understood(patch: Partial<AskUnderstanding> = {}): AskUnderstanding {
  return {
    kind: "question",
    source: "assistant",
    confident: true,
    questionIds: [11],
    period: PERIOD,
    compare: null,
    filter: {},
    params: {},
    operations: [],
    topic: null,
    choice: null,
    unread: [],
    ...patch,
  };
}

const SALE: AskUnderstanding["operations"][number] = {
  type: "sale",
  amountFils: 1000,
  unitPriceFils: null,
  quantityMilli: null,
  paidFils: null,
  category: null,
  personName: null,
  itemName: null,
  box: "cash",
  toBox: null,
  effectiveOn: "2027-01-15",
  timeMinutes: null,
  missing: [],
  guessed: [],
};

function okExplain(patch: Partial<Extract<AskExplainResponse, { status: "ok" }>> = {}): AskExplainResponse {
  return {
    status: "ok",
    answer: "انخفض الربح لأن المصاريف زادت 20.000.",
    packHash: "a".repeat(64),
    ask: null,
    askOptions: [],
    remember: null,
    adviceUsed: 1,
    adviceLimit: 5,
    ...patch,
  };
}

interface Call {
  path: string;
  body: Record<string, unknown>;
}

const fetchMock = vi.fn();
let calls: Call[] = [];
let figuresCalls: AskFigureRequest[][] = [];
let status: AskAssistantStatus;
let understandReply: AskUnderstandResponse;
let explainReplies: AskExplainResponse[];
let explainFail: Error | null = null;
let consentFail: Error | null = null;
let memoryFail: Error | null = null;

const callsTo = (path: string) => calls.filter(call => call.path === path);
const bodiesOf = <T,>(path: string) => callsTo(path).map(call => call.body as T);

beforeEach(() => {
  navigate.mockReset();
  fetchMock.mockReset();
  calls = [];
  figuresCalls = [];
  status = OFF;
  understandReply = { status: "ok", understanding: understood() };
  explainReplies = [];
  explainFail = null;
  consentFail = null;
  memoryFail = null;
  hiddenNow.value = false;
  vi.stubGlobal("fetch", fetchMock);
  locationState.location = "/ask";
  locationState.search = "";
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>;
    calls.push({ path, body });
    if (path === "/api/ask/names") return jsonResponse(NAMES);
    if (path === "/api/ask/assistant") return jsonResponse(status);
    if (path === "/api/ask/consent") {
      if (consentFail) throw consentFail;
      status = { ...status, consent: "granted" };
      return jsonResponse({ ok: true, consent: "granted" }, 201);
    }
    if (path === "/api/ask/figures") {
      const requests = body.requests as AskFigureRequest[];
      figuresCalls.push(requests);
      return jsonResponse({
        today: "2027-01-15",
        answers: requests.map((): AskFigureAnswer => ({
          status: "ok",
          period: PERIOD,
          value: { unit: "fils", amount: 235_000 },
          rows: [],
          rowsTotal: 0,
          operations: [],
          operationsTotal: 0,
          facts: {},
          gaps: [],
        })),
      });
    }
    if (path === "/api/ask/draft-check") {
      return jsonResponse({
        today: "2027-01-15",
        checks: (body.operations as unknown[]).map(() => ({
          duplicateOf: null,
          boxAfterFils: null,
          outstandingFils: null,
          personKnown: null,
          dueSchedule: null,
        })),
      });
    }
    if (path === "/api/ask/understand") return jsonResponse(understandReply);
    if (path === "/api/ask/explain") {
      if (explainFail) throw explainFail;
      const reply = explainReplies.shift();
      if (!reply) throw new Error("explain: no reply queued");
      return jsonResponse(reply);
    }
    if (path === "/api/ask/memory") {
      if (memoryFail) throw memoryFail;
      return jsonResponse({ ok: true, duplicate: false }, 201);
    }
    /* ج12: حفظ البطاقة (قناة مانج) — يُقبل ويُعاد معرّف العملية. */
    if (path === "/api/manage-v2/expense-occurrence-suggestion") return jsonResponse({ occurrence: null });
    if (path.startsWith("/api/manage"))
      return jsonResponse({
        outcome: "applied",
        result: { operationId: "op-1", data: { saleId: "sale-1" } },
      });
    return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

async function ready() {
  render(
    <ThemeProvider>
      <MoneyVisibilityProvider>
        <AskMicro />
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
  await screen.findByTestId("ask-composer");
  await waitFor(() => expect(callsTo("/api/ask/assistant")).toHaveLength(1));
  await waitFor(() => expect(figuresCalls).toHaveLength(1));
  figuresCalls = [];
}

async function send(text: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
}

const consent = () => screen.getByTestId("ask-consent");
const assistantTurn = () => screen.getByTestId("ask-assistant");

/** مساعد يعمل بإذن معطى: بطاقة الإذن لا تظهر. */
function granted() {
  status = { ...ON, consent: "granted" };
}

describe("ح5 — المساعد الذكي مطفأً (الحال اليوم)", () => {
  it("لا بطاقة إذن ولا وعد؛ سؤال لم يُفهم: «لم أفهم السؤال…» مع الأسئلة القريبة؛ وصفر طلب إلى understand وexplain وtranscribe", async () => {
    await ready();
    await send("كم المتبقي عليها؟");
    const line = await screen.findByTestId("ask-line");
    expect(line.textContent).toContain("لم أفهم السؤال. اكتبه بطريقة أخرى، أو اختر من الأسئلة.");
    expect(within(line).getByRole("button", { name: "كل الأسئلة" })).toBeTruthy();
    expect(screen.queryByTestId("ask-consent")).toBeNull();
    expect(screen.queryByTestId("ask-assistant")).toBeNull();
    expect(callsTo("/api/ask/understand")).toHaveLength(0);
    expect(callsTo("/api/ask/explain")).toHaveLength(0);
    expect(callsTo("/api/ask/transcribe")).toHaveLength(0);
  });

  it("سؤال رأي: نص التعذّر المعتمد بلا رقم ولا طلب", async () => {
    await ready();
    await send("كيف أزيد ربحي؟");
    await screen.findByText("الشرح والاستشارة غير متاحين الآن. أسئلة الأرقام والتسجيل تعمل كالمعتاد.");
    expect(screen.queryByTestId("ask-answer")).toBeNull();
    expect(callsTo("/api/ask/understand")).toHaveLength(0);
    expect(callsTo("/api/ask/explain")).toHaveLength(0);
  });

  it("سؤال شرح بعد رقم: الرقم يُعرض ثم نص التعذّر تحته", async () => {
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    await send("لماذا؟");
    await screen.findByText("الشرح والاستشارة غير متاحين الآن. أسئلة الأرقام والتسجيل تعمل كالمعتاد.");
    expect(screen.getAllByTestId("ask-answer-text")).toHaveLength(2);
    expect(callsTo("/api/ask/explain")).toHaveLength(0);
  });
});

describe("ح5 — المساعد الذكي يعمل", () => {
  it("الإذن لم يُعطَ: بطاقة الإذن (القسم 6) كاملة عند أول سؤال يحتاجه، بلا طلب فهم قبلها", async () => {
    status = { ...ON, voiceEnabled: true };
    await ready();
    await send("كم المتبقي عليها؟");
    const card = await screen.findByTestId("ask-consent");
    /* نصوص القسم 6 حرفياً؛ سطر الصوت مع الصوت المفعّل. */
    for (const text of [
      "هل تسمح للمساعد الذكي بقراءة بيانات مشروعك؟",
      "يحتاجها ليفهم أسئلتك ويشرح أرقامك ويقترح عليك.",
      "ما تكتبه أو تقوله، وما يحتاجه السؤال من أرقام مشروعك وعملياته وملاحظاته، وما طلبت من المساعد أن يتذكّره.",
      "أرقام الهواتف، واسم مشروعك، وأسماء زبائنك المسجّلة. تُرسل رموزاً، وترى أنت الأسماء كما هي.",
      "اسم كتبته في ملاحظة، ولم يكن مسجّلاً عند مايكرو، قد يُرسل كما هو.",
      "يُحوَّل الصوت إلى نص ولا يُحفظ.",
      "يمكنك إيقافه في أي وقت من الإعدادات.",
    ])
      expect(within(card).getByText(text)).toBeTruthy();
    expect(within(card).queryByText(/نطلب موافقتك من جديد/u)).toBeNull();
    expect(
      within(screen.getByTestId("ask-consent-buttons"))
        .getAllByRole("button")
        .map(button => button.textContent),
    ).toEqual(["أسمح", "ليس الآن"]);
    expect(screen.queryByTestId("ask-line")).toBeNull();
    expect(callsTo("/api/ask/understand")).toHaveLength(0);
    expect(callsTo("/api/ask/consent")).toHaveLength(0);
  });

  it("الصوت مطفأ: لا سطر صوت في البطاقة", async () => {
    status = ON;
    await ready();
    await send("كم المتبقي عليها؟");
    const card = await screen.findByTestId("ask-consent");
    expect(within(card).queryByText("يُحوَّل الصوت إلى نص ولا يُحفظ.")).toBeNull();
  });

  it("«أسمح»: تُرسل الموافقة بالنسخة الحالية، ثم يُفهم السؤال ويُجاب عنه تحت رسالته", async () => {
    status = ON;
    await ready();
    await send("كم المتبقي عليها؟");
    await screen.findByTestId("ask-consent");
    fireEvent.click(within(consent()).getByRole("button", { name: "أسمح" }));
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    expect(callsTo("/api/ask/consent").map(call => call.body)).toEqual([{ version: 1 }]);
    /* جسم الفهم كما في العقد: النص وآخر رسلتين. */
    /* النسخة الثالثة (ج11): مع الطلب المسودات المفتوحة (لا مسودات) والسؤال السابق الذي أجاب عنه مايكرو. */
    expect(bodiesOf<AskUnderstandBody>("/api/ask/understand")).toEqual([
      {
        text: "كم المتبقي عليها؟",
        recent: ["كم المتبقي عليها؟"],
        drafts: [],
        previousQuestion: null,
      },
    ]);
    expect(screen.queryByTestId("ask-consent")).toBeNull();
    /* الجواب تحت رسالة المستخدم، والبطاقة زالت. */
    expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(1);
  });

  it("«ليس الآن»: تُزال البطاقة ويُعرض نص «لم أفهم السؤال…»، ولا طلب فهم", async () => {
    status = ON;
    await ready();
    await send("كم المتبقي عليها؟");
    await screen.findByTestId("ask-consent");
    fireEvent.click(within(consent()).getByRole("button", { name: "ليس الآن" }));
    await screen.findByText("لم أفهم السؤال. اكتبه بطريقة أخرى، أو اختر من الأسئلة.");
    expect(screen.queryByTestId("ask-consent")).toBeNull();
    expect(callsTo("/api/ask/consent")).toHaveLength(0);
    expect(callsTo("/api/ask/understand")).toHaveLength(0);
  });

  it("من وافق على نسخة أقدم: سطر التجديد في بطاقة الإذن", async () => {
    status = { ...ON, consent: "outdated" };
    await ready();
    await send("كم المتبقي عليها؟");
    const card = await screen.findByTestId("ask-consent");
    expect(within(card).getByText("تغيّر ما يقرؤه المساعد الذكي، لذلك نطلب موافقتك من جديد.")).toBeTruthy();
  });

  it("من أوقف الإذن: «رُفض الإذن» مع [شغّله]، والزر يعيد بطاقة الإذن", async () => {
    status = { ...ON, consent: "revoked" };
    await ready();
    await send("كم المتبقي عليها؟");
    await screen.findByText("هذا السؤال يحتاج إلى المساعد الذكي، وهو متوقف.");
    expect(screen.queryByTestId("ask-consent")).toBeNull();
    expect(callsTo("/api/ask/understand")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "شغّله" }));
    await screen.findByTestId("ask-consent");
  });

  it("بطاقة الإذن عند أول سؤال يحتاجه فقط: بعد «أسمح» لا تتكرر", async () => {
    status = ON;
    await ready();
    await send("كم المتبقي عليها؟");
    await screen.findByTestId("ask-consent");
    fireEvent.click(within(consent()).getByRole("button", { name: "أسمح" }));
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    /* بعد جواب، كل رسالة من خمس كلمات أو أقل متابعة له (قاعدة المحرّك)؛ فالسؤال المجهول أطول. */
    await send("طق طق طق طق طق طق طق");
    await waitFor(() => expect(callsTo("/api/ask/understand")).toHaveLength(2));
    expect(screen.queryByTestId("ask-consent")).toBeNull();
  });

  it("شرح تحت رقم ظاهر: الرقم يبقى ظاهراً والشرح تحته، بجسم العقد وبلا سطر رأي", async () => {
    granted();
    explainReplies = [okExplain()];
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    await send("لماذا؟");
    const turn = await screen.findByTestId("ask-assistant");
    expect(within(turn).getByTestId("ask-assistant-answer").textContent).toBe(
      "انخفض الربح لأن المصاريف زادت 20.000.",
    );
    expect(within(turn).queryByTestId("ask-assistant-opinion")).toBeNull();
    /* الرقم ظاهر مرتين: قبل السؤال وبعده (المتابعة)، والشرح تحته. */
    expect(screen.getAllByTestId("ask-answer-text")).toHaveLength(2);
    expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(2);
    const [body] = bodiesOf<AskExplainBody>("/api/ask/explain");
    expect(body).toMatchObject({
      mode: "explain",
      text: "لماذا؟",
      topic: "general",
      period: PERIOD,
      recent: ["كم صافي الربح هذا الشهر؟", "لماذا؟"],
      asksUsed: 0,
    });
    expect(body.requests).toHaveLength(1);
    expect(body.requests![0]).toEqual({ type: "measure", measure: "net_profit", period: PERIOD });
  });

  it("استشارة: سطر الرأي ثم الجواب، وسؤال المساعد بأزراره يُرسل الخيار رسالة ويُحسب في الطلب التالي", async () => {
    granted();
    explainReplies = [
      okExplain({ ask: "هل تراجع منتج معين؟", askOptions: ["كيك شوكولاتة", "لا أعرف"] }),
      okExplain({ answer: "ابدأ بمراجعة سعره.", packHash: "b".repeat(64), adviceUsed: 2 }),
    ];
    await ready();
    await send("كيف أزيد ربحي؟");
    const turn = await screen.findByTestId("ask-assistant");
    expect(within(turn).getByTestId("ask-assistant-opinion").textContent).toBe(
      "رأي المساعد الذكي، مبني على أرقام مشروعك. قد يخطئ.",
    );
    expect(within(turn).getByTestId("ask-assistant-answer").textContent).toBe(
      "انخفض الربح لأن المصاريف زادت 20.000.",
    );
    const first = bodiesOf<AskExplainBody>("/api/ask/explain")[0]!;
    expect(first).toMatchObject({ mode: "consult", text: "كيف أزيد ربحي؟", topic: "grow_profit" });
    fireEvent.click(within(turn).getByRole("button", { name: "كيك شوكولاتة" }));
    await screen.findByText("ابدأ بمراجعة سعره.");
    expect(screen.getAllByTestId("ask-turn-user").map(item => item.textContent)).toEqual([
      "كيف أزيد ربحي؟",
      "كيك شوكولاتة",
    ]);
    const second = bodiesOf<AskExplainBody>("/api/ask/explain")[1]!;
    expect(second).toMatchObject({ mode: "consult", text: "كيك شوكولاتة", asksUsed: 1 });
    expect(second.recent).toEqual(["كيف أزيد ربحي؟", "كيك شوكولاتة"]);
    /* جواب الاستشارة الثاني تحت رسالة الخيار، ولا يتكرر سطر الرأي. */
    expect(screen.getAllByTestId("ask-assistant-opinion")).toHaveLength(1);
  });

  it("«بقي لك اليوم 3…» حين يبقى ثلاثة بالضبط، ولا سطر لغيره", async () => {
    granted();
    explainReplies = [
      okExplain({ adviceUsed: 2, adviceLimit: 5 }),
      okExplain({ adviceUsed: 3, adviceLimit: 5, packHash: "c".repeat(64) }),
    ];
    await ready();
    await send("كيف أزيد ربحي؟");
    await screen.findByText("بقي لك اليوم 3 أسئلة للشرح والاستشارة.");
    await send("هل أوقف المنتج؟");
    await waitFor(() => expect(screen.getAllByTestId("ask-assistant")).toHaveLength(2));
    expect(screen.getAllByText("بقي لك اليوم 3 أسئلة للشرح والاستشارة.")).toHaveLength(1);
  });

  it("«هل أتذكّر هذا؟»: «نعم» تحفظ السطر على الخادم ثم «سأتذكّر ذلك.»، و«لا» لا تحفظ شيئاً", async () => {
    granted();
    explainReplies = [
      okExplain({ remember: "أفضّل مراجعة السعر آخر كل شهر" }),
      okExplain({ remember: "يشتري الطحين من مخبز الحكيم", packHash: "d".repeat(64) }),
    ];
    await ready();
    await send("كيف أزيد ربحي؟");
    const first = await screen.findByTestId("ask-assistant-memory");
    expect(first.textContent).toContain("هل أتذكّر هذا؟ «أفضّل مراجعة السعر آخر كل شهر»");
    fireEvent.click(within(first).getByRole("button", { name: "نعم" }));
    await screen.findByText("سأتذكّر ذلك.");
    expect(callsTo("/api/ask/memory")).toHaveLength(1);
    expect(callsTo("/api/ask/memory")[0]!.body.text).toBe("أفضّل مراجعة السعر آخر كل شهر");
    expect(String(callsTo("/api/ask/memory")[0]!.body.id)).toMatch(/^[0-9a-f-]{36}$/u);
    await send("هل أوقف المنتج؟");
    await screen.findByText("هل أتذكّر هذا؟ «يشتري الطحين من مخبز الحكيم»");
    /* سؤال الحفظ الأول زال بجوابه؛ فالباقي هو الثاني. */
    const second = screen.getByTestId("ask-assistant-memory");
    fireEvent.click(within(second).getByRole("button", { name: "لا" }));
    /* لا سطر بعد «لا» (سطر «سأتذكّر ذلك.» واحد من «نعم» الأولى)، ولا طلب حفظ ثانٍ. */
    await waitFor(() => expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(2));
    expect(screen.getAllByText("سأتذكّر ذلك.")).toHaveLength(1);
    expect(callsTo("/api/ask/memory")).toHaveLength(1);
  });

  it("same: الجواب المحفوظ على الهاتف يُعرض بلا جواب جديد، مع بصمة الجواب السابق في الطلب", async () => {
    granted();
    explainReplies = [okExplain(), { status: "same", packHash: "a".repeat(64) }];
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    await send("لماذا؟");
    await screen.findByTestId("ask-assistant");
    await send("لماذا؟");
    await waitFor(() => expect(screen.getAllByTestId("ask-assistant")).toHaveLength(2));
    expect(screen.getAllByTestId("ask-assistant-answer").map(item => item.textContent)).toEqual([
      "انخفض الربح لأن المصاريف زادت 20.000.",
      "انخفض الربح لأن المصاريف زادت 20.000.",
    ]);
    const bodies = bodiesOf<AskExplainBody>("/api/ask/explain");
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.previousPackHash).toBe("a".repeat(64));
    expect(bodies[0]!.previousPackHash).toBeUndefined();
  });

  it("جملة فهمها المساعد: تُفهم بعدها بلا طلب ثانٍ", async () => {
    granted();
    await ready();
    await send("كم المتبقي عليها؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    await send("كم المتبقي عليها؟");
    await waitFor(() => expect(screen.getAllByTestId("ask-answer-text")).toHaveLength(2));
    expect(callsTo("/api/ask/understand")).toHaveLength(1);
  });

  it("المبالغ مخفية والسؤال استشارة: النص المعتمد مع [أظهر المبالغ]، بلا طلب", async () => {
    granted();
    hiddenNow.value = true;
    explainReplies = [okExplain()];
    await ready();
    await send("كيف أزيد ربحي؟");
    await screen.findByText("أظهر المبالغ أولاً، حتى أشرح لك بالأرقام.");
    expect(callsTo("/api/ask/explain")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "أظهر المبالغ" })).toBeTruthy();
  });

  it("كل سبب تعذّر بنصّه: daily_limit وtimeout وfailed وcapacity وoff", async () => {
    granted();
    const cases: Array<[AskUnavailableReason, string, string[]]> = [
      [
        "daily_limit",
        "انتهت أسئلة الشرح والاستشارة لهذا اليوم، وتعود غداً. أسئلة الأرقام والتسجيل تعمل كالمعتاد.",
        [],
      ],
      ["timeout", "تعذّر الشرح الآن.", ["أعد المحاولة"]],
      ["failed", "تعذّر الشرح الآن.", ["أعد المحاولة"]],
      ["capacity", "الشرح والاستشارة غير متاحين الآن. أسئلة الأرقام والتسجيل تعمل كالمعتاد.", []],
      ["off", "الشرح والاستشارة غير متاحين الآن. أسئلة الأرقام والتسجيل تعمل كالمعتاد.", []],
    ];
    explainReplies = cases.map(([reason]) => ({ status: "unavailable", reason }) as AskExplainResponse);
    await ready();
    for (const [reason, text, buttons] of cases) {
      await send("كيف أزيد ربحي؟");
      const line = await screen.findByText(text);
      expect(
        within(line.closest("[data-testid='ask-line']") as HTMLElement)
          .queryAllByRole("button")
          .map(button => button.textContent),
        reason,
      ).toEqual(buttons);
      expect(screen.queryByTestId("ask-assistant")).toBeNull();
    }
    expect(callsTo("/api/ask/explain")).toHaveLength(cases.length);
  });

  it("تعذّر الشرح من الخادم: الرقم يبقى ظاهراً، و«تعذّر الشرح الآن.» مع [أعد المحاولة] يعيد الطلب فيظهر الجواب ويزول سطر التعذّر", async () => {
    granted();
    explainReplies = [{ status: "unavailable", reason: "timeout" } as AskExplainResponse, okExplain()];
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    await send("لماذا؟");
    await screen.findByText("تعذّر الشرح الآن.");
    expect(screen.getAllByTestId("ask-answer-text")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "أعد المحاولة" }));
    await screen.findByTestId("ask-assistant");
    expect(callsTo("/api/ask/explain")).toHaveLength(2);
    expect(screen.queryByText("تعذّر الشرح الآن.")).toBeNull();
  });

  it("انتهى الحد بالفهم: النص المعتمد بلا فهم ولا جواب", async () => {
    granted();
    understandReply = { status: "unavailable", reason: "daily_limit" };
    await ready();
    await send("كم المتبقي عليها؟");
    await screen.findByText(
      "انتهت أسئلة الشرح والاستشارة لهذا اليوم، وتعود غداً. أسئلة الأرقام والتسجيل تعمل كالمعتاد.",
    );
    expect(screen.queryByTestId("ask-answer")).toBeNull();
  });

  it("انقطاع الاتصال في الشرح: نص الانقطاع المعتمد، ونصّ السؤال يعود إلى الخانة بلا جواب ناقص", async () => {
    granted();
    explainFail = new TypeError("Failed to fetch");
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    await send("لماذا؟");
    await screen.findByText("لا يوجد اتصال. نصّك محفوظ، وترسله عند عودة الاتصال.");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("لماذا؟");
    expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(1);
    expect(screen.queryByTestId("ask-assistant")).toBeNull();
    expect(callsTo("/api/ask/explain")).toHaveLength(1);
  });

  it("فهم تعذّر: «تعذّر الشرح الآن.» مع [أعد المحاولة] يعيد الفهم ثم يجيب", async () => {
    granted();
    understandReply = { status: "unavailable", reason: "failed" };
    await ready();
    await send("كم المتبقي عليها؟");
    await screen.findByText("تعذّر الشرح الآن.");
    expect(screen.getByRole("button", { name: "أعد المحاولة" })).toBeTruthy();
    understandReply = { status: "ok", understanding: understood() };
    fireEvent.click(screen.getByRole("button", { name: "أعد المحاولة" }));
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    expect(callsTo("/api/ask/understand")).toHaveLength(2);
  });

  it("إيقاف الإذن (من الإعدادات) يوقف الطلب التالي فوراً: لا شرح ولا استشارة ولا فهم، ونص «رُفض الإذن»", async () => {
    status = { ...ON, consent: "revoked" };
    await ready();
    await send("كيف أزيد ربحي؟");
    await screen.findByText("هذا السؤال يحتاج إلى المساعد الذكي، وهو متوقف.");
    expect(screen.queryByTestId("ask-assistant")).toBeNull();
    /* وما لم يفهمه مايكرو بعده لا يُفهم بالمساعد: نص «رُفض الإذن» نفسه، لا بطاقة ولا فهم. */
    await send("طق طق طق طق طق طق طق");
    await waitFor(() =>
      expect(screen.getAllByText("هذا السؤال يحتاج إلى المساعد الذكي، وهو متوقف.")).toHaveLength(2),
    );
    expect(screen.queryByTestId("ask-consent")).toBeNull();
    expect(callsTo("/api/ask/explain")).toHaveLength(0);
    expect(callsTo("/api/ask/understand")).toHaveLength(0);
  });

  it("خارج الموضوع من المساعد: النص المعتمد بمثاله", async () => {
    granted();
    explainReplies = [{ status: "outside" }];
    await ready();
    await send("كيف أزيد ربحي؟");
    await screen.findByText("أساعدك في مال مشروعك وإدارته فقط. جرّب مثلاً: «كم مبيعات هذا الشهر؟».");
  });

  it("ما استنتجه المساعد خارج البطاقة (guessedOther): يظهر بجانبه «تأكّد منه» على البطاقة", async () => {
    granted();
    understandReply = {
      status: "ok",
      understanding: understood({
        kind: "record",
        questionIds: [],
        period: null,
        operations: [{ ...SALE, guessed: ["amount"] }],
        guessedOther: ["period"],
      }),
    };
    await ready();
    await send("كم المتبقي عليها؟");
    await screen.findByTestId("ask-card");
    const guessed = screen.getByTestId("ask-card-guessed-other");
    expect(guessed.textContent).toContain("period");
    expect(within(guessed).getByText("تأكّد منه")).toBeTruthy();
    expect(screen.queryByTestId("ask-card-review")).toBeNull();
  });
});

/*
 * ج11 (أمر النسخة الثالثة 2/1/2027): جواب سؤال المساعد — المكتوب والمختار — يُرسل مع سؤاله،
 * ولا يُسجَّل عملية ولا يُفهم بقارئ مايكرو («بالكاش» سؤال عند القارئ، جواب هنا).
 */
describe("ج11: جواب سؤال المساعد مكتوباً ومختاراً", () => {
  it("الجواب المكتوب يذهب للمساعد مع سؤاله ومسوداته المفتوحة، ثم يُرسل السؤال مع الاستشارة، ولا بطاقة ولا سؤال أرقام", async () => {
    granted();
    explainReplies = [
      okExplain({ ask: "كم القسط الشهري؟", askOptions: ["حوالي ستين", "تسعين"] }),
      okExplain({ answer: "القسط معقول مقارنة بمصاريفك.", packHash: "b".repeat(64), adviceUsed: 2 }),
    ];
    understandReply = {
      status: "ok",
      understanding: understood({ kind: "advice", topic: "big_purchase", questionIds: [], period: null }),
    };
    await ready();
    await send("شو رأيك أستأجر مخزن بتسعين بالشهر؟");
    await screen.findByText("كم القسط الشهري؟");
    figuresCalls = [];
    await send("بالكاش");
    await screen.findByText("القسط معقول مقارنة بمصاريفك.");
    /* طلب الفهم حمل سؤال المساعد والمسودات المفتوحة (لا مسودات) والسؤال السابق إن وُجد. */
    const [understoodBody] = bodiesOf<AskUnderstandBody>("/api/ask/understand");
    expect(understoodBody).toMatchObject({
      text: "بالكاش",
      advisor: { topic: "general", question: "كم القسط الشهري؟" },
      drafts: [],
    });
    /* القارئ لوحده يجعل «بالكاش» سؤال الرصيد؛ هنا لا طلب أرقام ولا بطاقة. */
    expect(figuresCalls).toEqual([]);
    expect(screen.queryByTestId("ask-card")).toBeNull();
    const second = bodiesOf<AskExplainBody>("/api/ask/explain")[1]!;
    expect(second).toMatchObject({
      mode: "consult",
      text: "بالكاش",
      advisorQuestion: "كم القسط الشهري؟",
      topic: "big_purchase",
    });
  });

  it("الجواب المختار زرّاً يُرسل مع سؤاله أيضاً", async () => {
    granted();
    explainReplies = [
      okExplain({ ask: "كم القسط الشهري؟", askOptions: ["حوالي ستين", "تسعين"] }),
      okExplain({ answer: "القسط معقول مقارنة بمصاريفك.", packHash: "c".repeat(64), adviceUsed: 2 }),
    ];
    await ready();
    await send("كيف أزيد ربحي؟");
    const turn = await screen.findByTestId("ask-assistant");
    fireEvent.click(within(turn).getByRole("button", { name: "حوالي ستين" }));
    await screen.findByText("القسط معقول مقارنة بمصاريفك.");
    const second = bodiesOf<AskExplainBody>("/api/ask/explain")[1]!;
    expect(second).toMatchObject({ text: "حوالي ستين", advisorQuestion: "كم القسط الشهري؟" });
  });
});

/*
 * ج12 (أمر النسخة الثالثة 2/1/2027): رسالة فيها عملية وسؤال — البطاقة أولاً، ثم الجواب بعد التأكيد أو الإلغاء.
 */
describe("ج12: عملية مع سؤال", () => {
  const recordAndQuestion = () =>
    understood({
      kind: "record",
      questionIds: [1],
      period: null,
      operations: [SALE],
    });

  it("البطاقة أولاً بلا جواب، وبعد «إلغاء» يُجاب السؤال تحت رسالة المستخدم", async () => {
    granted();
    understandReply = { status: "ok", understanding: recordAndQuestion() };
    await ready();
    figuresCalls = [];
    await send("بعت كيكة ب 20 وقديش رصيدي؟");
    const card = await screen.findByTestId("ask-card");
    expect(figuresCalls).toEqual([]);
    expect(screen.queryByTestId("ask-answer-text")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "إلغاء" }));
    await screen.findByTestId("ask-answer-text");
    expect(screen.queryByTestId("ask-card")).toBeNull();
    expect(figuresCalls.flat().map(request => request.type)).toEqual(["measure"]);
    /* الجواب بعد رسالة المستخدم مباشرة. */
    expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(1);
  });

  it("وبعد «تأكيد» وحفظ البطاقة يُجاب السؤال تحتها", async () => {
    granted();
    understandReply = { status: "ok", understanding: recordAndQuestion() };
    await ready();
    figuresCalls = [];
    await send("بعت كيكة ب 20 وقديش رصيدي؟");
    const card = await screen.findByTestId("ask-card");
    expect(figuresCalls).toEqual([]);
    const confirm = within(card).getByRole("button", { name: "تأكيد" });
    await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));
    fireEvent.click(confirm);
    await screen.findByTestId("ask-answer-text");
    expect(screen.getAllByTestId("ask-answer-text")).toHaveLength(1);
    expect(callsTo("/api/manage-v2/sale-deliver").length + callsTo("/api/manage-v2/sale").length).toBe(1);
  });
});

/*
 * ف30 (مرجع الرحلات 2/1/2027): سؤال أثناء تسجيل مفتوح يُجاب، والتسجيل المفتوح يبقى كما هو.
 */
describe("ف30: سؤال أثناء تسجيل مفتوح", () => {
  it("«مصروف 10 كهربا» يفتح بطاقة في المراجعة، ثم «قديش رصيدي؟» يُجاب تحتها والبطاقة باقية كما هي", async () => {
    await ready();
    await send("دفعت 10 كهربا");
    const card = await screen.findByTestId("ask-card");
    expect(within(card).getByText("راجعها قبل الحفظ:")).toBeTruthy();
    figuresCalls = [];
    await send("قديش رصيدي؟");
    await screen.findByTestId("ask-answer-text");
    /* البطاقة لم تُغلق ولم تُعدّل: ما زالت في المراجعة بمبلغها. */
    expect(screen.getByTestId("ask-card")).toBe(card);
    expect(within(card).getByText("راجعها قبل الحفظ:")).toBeTruthy();
    expect(within(card).getByText("10.000")).toBeTruthy();
    expect(figuresCalls.flat().map(request => request.type)).toEqual(["measure"]);
    expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(2);
  });
});
