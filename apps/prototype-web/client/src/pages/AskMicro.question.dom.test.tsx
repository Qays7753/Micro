/** @vitest-environment jsdom */
/*
 * ح2 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): السؤال والجواب.
 *
 * القبول من الأمر: الرسالة تُفهم على الهاتف ثم تُرسل إلى POST /api/ask/figures
 * ثم تُصاغ من النصوص المعتمدة؛ والجواب يعرض الجملة والتنبيهات والأزرار
 * و«كيف حُسب؟» الذي يفتح العمليات التي كوّنت الرقم وكل عملية تفتح صفحتها؛
 * وسؤالان في رسالة جوابان بالترتيب؛ ورسالة جديدة أثناء الانتظار لا تخلط
 * الأجوبة؛ وchoice أزرار تكمل بلا إعادة كتابة؛ ولا إنترنت: النص يبقى في
 * الخانة؛ والفشل: «أعد المحاولة» بلا رسالة مكررة؛ والمبالغ المخفية: لا مبلغ
 * في الجملة ولا العمليات مع زر «أظهر المبالغ».
 * (20 سؤالاً يساوي شاشاته بالفلس: اختبار الخادم worker/tests/ask.screen.twenty.test.ts.)
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import AskMicro from "@/pages/AskMicro";
import type { AskFigureAnswer, AskFigureRequest, AskNamesResponse } from "@micro-domain/ask/index.js";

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
    { name: "سارة", owesMe: true, iOwe: false },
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

function answer(value: number, extra: Partial<AskFigureAnswer> = {}): AskFigureAnswer {
  return {
    status: "ok",
    period: { kind: "month", from: "2027-01-01", to: "2027-01-15" },
    value: { unit: "fils", amount: value },
    rows: [],
    rowsTotal: 0,
    operations: [],
    operationsTotal: 0,
    facts: {},
    gaps: [],
    ...extra,
  };
}

/** رسالة الفهم→الأرقام: لكل طلب جواب؛ الدالة تُدعى بالطلبات الفعلية. */
type FiguresHandler = (requests: AskFigureRequest[]) => AskFigureAnswer[];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const hiddenNow = { value: false };
const fetchMock = vi.fn();
let names: AskNamesResponse = NAMES;
let figuresCalls: AskFigureRequest[][] = [];
let figuresHandler: FiguresHandler = () => [];
let figuresFail: Error | null = null;
let releaseFigures: (() => void) | null = null;

beforeEach(() => {
  navigate.mockReset();
  fetchMock.mockReset();
  figuresCalls = [];
  names = NAMES;
  figuresFail = null;
  releaseFigures = null;
  hiddenNow.value = false;
  vi.stubGlobal("fetch", fetchMock);
  locationState.location = "/ask";
  locationState.search = "";
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/ask/names") return jsonResponse(names);
    if (path === "/api/ask/figures") {
      const requests = (JSON.parse(String(init?.body)) as { requests: AskFigureRequest[] }).requests;
      figuresCalls.push(requests);
      if (figuresFail) throw figuresFail;
      if (releaseFigures) await new Promise<void>(resolve => (releaseFigures = resolve));
      return jsonResponse({ today: "2027-01-15", answers: figuresHandler(requests) });
    }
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
  /* عند الفتح نداء البداية للسطر المهم (ح3)؛ ما يُفحص هنا نداءات الرسائل بعده. */
  await waitFor(() => expect(figuresCalls).toHaveLength(1));
  figuresCalls = [];
}

async function send(text: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
}

describe("ح2 — السؤال والجواب", () => {
  it("سؤال واحد: يُفهم على الهاتف، ويُرسل طلبه إلى /api/ask/figures، ويُعرض نصّه المعتمد ورقم الخادم", async () => {
    figuresHandler = () => [answer(235_000)];
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    const text = await screen.findByTestId("ask-answer-text");
    /* نص السؤال 11 حالة «ربح» من 1-TEXTS.md حرفياً، والمال بثلاث منازل كما في المحرّك. */
    expect(text.textContent).toBe("صافي ربحك هذا الشهر 235.000.");
    expect(figuresCalls).toHaveLength(1);
    expect(figuresCalls[0]).toEqual([
      {
        type: "measure",
        measure: "net_profit",
        period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
      },
    ]);
    // رسالة المستخدم ظاهرة مرة واحدة قبل الجواب.
    const users = screen.getAllByTestId("ask-turn-user");
    expect(users).toHaveLength(1);
    expect(users[0]!.textContent).toBe("كم صافي الربح هذا الشهر؟");
  });

  it("التنبيهات المرافقة والأزرار تُعرض؛ و«كيف حُسب؟» يفتح العمليات التي كوّنت الرقم، وكل عملية تفتح صفحتها", async () => {
    figuresHandler = () => [
      answer(235_000, {
        operations: [
          {
            operationId: "op-1",
            kind: "sale",
            effectiveOn: "2027-01-15",
            title: "كيك شوكولاتة",
            personName: "سارة",
            signedFils: 2_500_000,
          },
          {
            operationId: "op-2",
            kind: "expense",
            effectiveOn: "2027-01-05",
            title: null,
            personName: null,
            signedFils: -2_000_000,
          },
        ],
        operationsTotal: 7,
        gaps: [{ kind: "products_without_cost", count: 1 }],
      }),
    ];
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByTestId("ask-answer-text");
    // جملة القسم 2 المعتمدة (منتجات بلا تكلفة).
    const notes = await screen.findByTestId("ask-answer-notes");
    expect(notes.textContent).toContain("لم يدخل في الحساب منتج واحد بلا تكلفة.");
    expect(screen.getByRole("button", { name: "أكملها" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "كيف حُسب؟" }));
    const operations = await screen.findByTestId("ask-operations");
    // عنوان العملية وتاريخها ومبلغها؛ وعملية بلا عنوان تُعرض باسم نوعها لا بمفتاحه الداخلي.
    expect(operations.textContent).toContain("كيك شوكولاتة");
    expect(operations.textContent).toContain("15/01/2027");
    expect(operations.textContent).toContain("2,500.000");
    expect(operations.textContent).not.toContain("op-1");
    expect(operations.textContent).not.toContain("rent");
    // العملية زر يفتح صفحتها في السجل.
    fireEvent.click(screen.getByRole("button", { name: /كيك شوكولاتة/ }));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-1");
  });

  it("سؤالان في رسالة: جوابان بالترتيب من نداء واحد للأرقام", async () => {
    figuresHandler = requests =>
      requests.map(request =>
        answer(request.type === "measure" && request.measure === "sales" ? 230_000 : 235_000),
      );
    await ready();
    await send("كم المبيعات وكم صافي الربح هذا الشهر؟");
    const texts = await screen.findAllByTestId("ask-answer-text");
    expect(texts).toHaveLength(2);
    expect(figuresCalls).toHaveLength(1);
    /* بترتيب الفهم (أرقام الأسئلة): 11 ثم 85؛ ونداء واحد للأرقام لطلبات السؤالين. */
    expect(texts.map(node => node.textContent)).toEqual([
      "صافي ربحك هذا الشهر 235.000.",
      "وصلت مبيعاتك هذا الشهر إلى 230.000.",
    ]);
    expect(figuresCalls[0]).toHaveLength(2);
  });

  it("رسالة جديدة أثناء الانتظار لا تخلط الأجوبة: كل جواب تحت سؤاله", async () => {
    let call = 0;
    figuresHandler = requests => {
      /* نداء البداية (تقرير الأولويات أولاً) ليس رسالة. */
      if (requests[0]?.type === "report") return requests.map(() => answer(0));
      call += 1;
      return [answer(call === 1 ? 111_000 : 222_000)];
    };
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await send("كم المبيعات هذا الشهر؟");
    await waitFor(() => expect(screen.getAllByTestId("ask-answer-text")).toHaveLength(2));
    const texts = screen.getAllByTestId("ask-answer-text");
    const users = screen.getAllByTestId("ask-turn-user");
    // الترتيب في الخيط: سؤال، جواب، سؤال، جواب.
    expect(users[0]!.textContent).toBe("كم صافي الربح هذا الشهر؟");
    expect(users[1]!.textContent).toBe("كم المبيعات هذا الشهر؟");
    expect(texts.map(node => node.textContent)).toEqual([
      "صافي ربحك هذا الشهر 111.000.",
      "وصلت مبيعاتك هذا الشهر إلى 222.000.",
    ]);
  });

  it("المتابعة («والشهر الماضي؟») تُجاب من آخر جواب بالفترة السابقة", async () => {
    figuresHandler = () => [answer(9_800_000)];
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByTestId("ask-answer-text");
    await send("والشهر الماضي؟");
    await waitFor(() => expect(figuresCalls).toHaveLength(2));
    expect(await screen.findAllByTestId("ask-answer-text")).toHaveLength(2);
    expect(figuresCalls[1]).toEqual([
      {
        type: "measure",
        measure: "net_profit",
        period: { kind: "month", from: "2026-12-01", to: "2026-12-31" },
      },
    ]);
  });

  it("سؤال لم يفهمه مايكرو: النص المعتمد مع [كل الأسئلة]، ولا رقم ولا نداء للأرقام", async () => {
    await ready();
    await send("كم المتبقي عليها؟");
    const line = await screen.findByTestId("ask-line");
    expect(line.textContent).toContain("لم أفهم السؤال. اكتبه بطريقة أخرى، أو اختر من الأسئلة.");
    /* [كل الأسئلة] في السطر يفتح قائمة الأسئلة (ح3). */
    expect(within(line).getByRole("button", { name: "كل الأسئلة" })).toBeTruthy();
    expect(figuresCalls).toHaveLength(0);
    fireEvent.click(within(line).getByRole("button", { name: "كل الأسئلة" }));
    expect(screen.getByTestId("ask-all-questions")).toBeTruthy();
  });

  it("سؤال وضع اليوم ذُكر معه فترة: يُجاب عن اليوم فقط ولا يُرسل بفترة", async () => {
    figuresHandler = () => [answer(226_000)];
    await ready();
    await send("كم رصيدي هالشهر؟");
    await screen.findByTestId("ask-answer-text");
    expect(figuresCalls[0]).toEqual([{ type: "measure", measure: "balance", groupBy: "box" }]);
    expect(screen.getByTestId("ask-answer").textContent).toContain("عن اليوم فقط.");
  });

  it("لا إنترنت: النص يبقى في الخانة مع النص المعتمد، ولا جواب مزيف", async () => {
    figuresFail = new TypeError("Failed to fetch");
    await ready();
    await send("كم المبيعات هذا الشهر؟");
    const notice = await screen.findByTestId("ask-offline");
    expect(notice.textContent).toContain("لا يوجد اتصال. نصّك محفوظ، وترسله عند عودة الاتصال.");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("كم المبيعات هذا الشهر؟");
    expect(screen.queryByTestId("ask-answer-text")).toBeNull();
    // النص أعيد إلى الخانة، فلا رسالة معلّقة في الخيط ولا زر «أعد المحاولة».
    expect(screen.queryByTestId("ask-turn-user")).toBeNull();
    expect(screen.queryByTestId("ask-retry")).toBeNull();
  });

  it("فشل الخادم: «أعد المحاولة» مرة واحدة بلا رسالة مكررة، وإعادة المحاولة ترسل مرة أخرى", async () => {
    figuresFail = new Error("boom");
    await ready();
    await send("كم المبيعات هذا الشهر؟");
    const retry = await screen.findByTestId("ask-retry");
    expect(screen.getAllByTestId("ask-retry")).toHaveLength(1);
    expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(1);
    figuresFail = null;
    figuresHandler = () => [answer(230_000)];
    fireEvent.click(retry);
    await screen.findByTestId("ask-answer-text");
    expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(1);
    expect(figuresCalls).toHaveLength(2);
  });

  it("المبالغ المخفية: لا مبلغ في الجملة ولا العمليات، مع زر «أظهر المبالغ»", async () => {
    hiddenNow.value = true;
    figuresHandler = () => [
      answer(235_000, {
        operations: [
          {
            operationId: "op-1",
            kind: "sale",
            effectiveOn: "2027-01-15",
            title: "كيك",
            personName: null,
            signedFils: 2_500_000,
          },
        ],
        operationsTotal: 1,
      }),
    ];
    try {
      await ready();
      await send("كم صافي الربح هذا الشهر؟");
      const text = await screen.findByTestId("ask-answer-text");
      expect(text.textContent).toContain("•••");
      expect(text.textContent).not.toMatch(/\d/);
      const show = await screen.findByRole("button", { name: "أظهر المبالغ" });
      expect(screen.getByTestId("ask-hidden-amounts").textContent).toContain("المبالغ مخفية.");
      fireEvent.click(screen.getByRole("button", { name: "كيف حُسب؟" }));
      const operations = await screen.findByTestId("ask-operations");
      expect(operations.textContent).toContain("•••");
      expect(operations.textContent).not.toContain("2,500.000");
      fireEvent.click(show);
      await waitFor(() => expect(screen.getByTestId("ask-answer-text").textContent).toContain("235.000"));
    } finally {
      hiddenNow.value = false;
    }
  });
});
