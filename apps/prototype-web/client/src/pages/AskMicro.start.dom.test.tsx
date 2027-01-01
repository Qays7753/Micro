/** @vitest-environment jsdom */
/*
 * ح3 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): البداية وكل الأسئلة.
 *
 * القبول من الأمر: القسم 8 من النصوص — عنوان «كيف أساعدك اليوم؟»، وسطر مهم
 * واحد على الأكثر يُضغط، وثلاثة أمثلة — و«كل الأسئلة»: الـ92 بأقسامها مع بحث.
 * ومشروع فارغ لا يعرض رقماً ولا سطراً مهماً، بل «سجّل أول عملية». وسؤال ناقصه
 * اسم أو منتج يسأل عنه بأزرار.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import AskMicro from "@/pages/AskMicro";
import {
  ASK_QUESTIONS,
  type AskFigureAnswer,
  type AskFigureRequest,
  type AskNamesResponse,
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

/** جواب تقرير الأولويات: مفاتيح صفوفه بالترتيب. */
function priorities(keys: string[]): AskFigureAnswer {
  return answer(0, {
    value: { unit: "count", amount: keys.length },
    rows: keys.map(key => ({ key, label: null, value: { unit: "count", amount: 1 } })),
    rowsTotal: keys.length,
  });
}

type FiguresHandler = (requests: AskFigureRequest[]) => AskFigureAnswer[];

/** أجوبة نداء البداية بترتيب طلباته: الأولويات، وصف تفصيل لكل مقياس بالاسم. */
function startAnswers(
  requests: AskFigureRequest[],
  prioritiesKeys: string[],
  rows: Partial<Record<string, AskFigureAnswer["rows"][number]>> = {},
): AskFigureAnswer[] {
  return requests.map((request, index) => {
    if (index === 0) return priorities(prioritiesKeys);
    const measure = request.type === "measure" ? request.measure : "";
    const row = rows[measure];
    return answer(row ? row.value.amount : 0, row ? { rows: [row] } : {});
  });
}

const detailRow = (
  key: string,
  label: string,
  on: string,
  fils: number,
): AskFigureAnswer["rows"][number] => ({
  key,
  label,
  on,
  value: { unit: "fils", amount: fils },
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const fetchMock = vi.fn();
let names: AskNamesResponse = NAMES;
let figuresCalls: AskFigureRequest[][] = [];
let figuresHandler: FiguresHandler = () => [];

beforeEach(() => {
  navigate.mockReset();
  fetchMock.mockReset();
  figuresCalls = [];
  names = NAMES;
  hiddenNow.value = false;
  vi.stubGlobal("fetch", fetchMock);
  locationState.location = "/ask";
  locationState.search = "";
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/ask/names") return jsonResponse(names);
    if (path === "/api/ask/figures") {
      const requests = (JSON.parse(String(init?.body)) as { requests: AskFigureRequest[] }).requests;
      figuresCalls.push(requests);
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
}

/** ينتظر نداء البداية (السطر المهم) حتى تُقرأ الشاشة بعده. */
async function startLoaded() {
  await waitFor(() => expect(figuresCalls).toHaveLength(1));
}

const questionOf = (id: number) => {
  const question = ASK_QUESTIONS.find(item => item.id === id);
  if (!question) throw new Error(`no question ${id}`);
  return question;
};

describe("ح3 — البداية", () => {
  it("عند الفتح: نداء واحد لطلبات السطر المهم الستة (الأولويات، وتفاصيلها، والرصيد)", async () => {
    figuresHandler = () => [];
    await ready();
    expect(figuresCalls).toHaveLength(1);
    const [requests] = figuresCalls;
    expect(requests).toHaveLength(6);
    expect(requests![0]).toEqual({
      type: "report",
      report: "priorities",
      period: { kind: "day", from: "2027-01-15", to: "2027-01-15" },
    });
    expect(
      requests!.slice(1, 5).map(request => (request.type === "measure" ? request.measure : request.type)),
    ).toEqual(["overdue_payments", "due_payments", "orders_value", "receivables"]);
    expect(requests!.at(-1)).toEqual({ type: "measure", measure: "balance" });
  });

  it("البداية: العنوان وثلاثة الأمثلة حرفياً من القسم 8، وزر «كل الأسئلة»؛ وبلا أولوية لا سطر مهم", async () => {
    figuresHandler = () => [priorities([]), answer(0), answer(0), answer(0), answer(0), answer(150_000)];
    await ready();
    await startLoaded();
    const start = screen.getByTestId("ask-start");
    expect(within(start).getByRole("heading", { level: 2 }).textContent).toBe("كيف أساعدك اليوم؟");
    expect(screen.getAllByTestId("ask-example").map(button => button.textContent)).toEqual([
      "كم صافي الربح هذا الشهر؟",
      "سجّل مصروفاً",
      "كيف أزيد ربحي؟",
    ]);
    expect(screen.getByRole("button", { name: "كل الأسئلة" })).toBeTruthy();
    expect(screen.queryByTestId("ask-important")).toBeNull();
  });

  it("السطر المهم: أول أولوية لها نص معتمد، بتسمية الموعد ومبلغه من صفوف الخادم، وضغطه يفتح صفحة المواعيد", async () => {
    figuresHandler = requests =>
      startAnswers(requests, ["payment_overdue"], {
        overdue_payments: detailRow("s1", "اشتراك إنترنت", "2027-01-10", 100_000),
      });
    await ready();
    const line = await screen.findByTestId("ask-important");
    /* نص القسم 8 «سطر مهم: دفعة متأخرة» حرفياً بقالبه: {وصف} متأخرة منذ {مدة}: {مبلغ}. */
    expect(line.textContent).toBe("اشتراك إنترنت متأخرة منذ 5 أيام: 100.000.");
    fireEvent.click(line);
    expect(navigate).toHaveBeenCalledWith("/manage/payment-dates");
  });

  it("أولوية بلا نص معتمد (طلب اليوم) تُتجاوز إلى التي بعدها: دين قديم يفتح صفحة «لك»", async () => {
    figuresHandler = requests =>
      startAnswers(requests, ["order_today", "receivable_old"], {
        receivables: detailRow("رنا", "رنا", "2026-11-11", 2_000_000),
      });
    await ready();
    const line = await screen.findByTestId("ask-important");
    /* {مدة} بصيغة المحرّك: ما يكتمل شهوراً يُكتب شهوراً (65 يوماً = شهران). */
    /* المال بصيغة المحرّك نفسها (فواصل الآلاف بفاصلة) — لا صياغة مال في الشاشة. */
    expect(line.textContent).toBe("على رنا 2,000.000 منذ شهران.");
    fireEvent.click(line);
    expect(navigate).toHaveBeenCalledWith("/manage/balances?tab=to_me");
  });

  it("أولوية حاضرة بلا صف تفصيل: لا سطر مهم (لا يُختلق له وصف)", async () => {
    figuresHandler = requests => {
      if (requests[0]?.type === "report") return [priorities(["payment_overdue"])];
      return [answer(0)];
    };
    await ready();
    await waitFor(() => expect(figuresCalls).toHaveLength(1));
    expect(screen.queryByTestId("ask-important")).toBeNull();
  });

  it("مثال الرقم يُرسل نصه المعتمد كما لو كُتب، فيُجاب عنه", async () => {
    figuresHandler = requests =>
      requests.map(request =>
        request.type === "measure" && request.measure === "net_profit" ? answer(235_000) : answer(0),
      );
    await ready();
    fireEvent.click(screen.getAllByTestId("ask-example")[0]!);
    expect((await screen.findByTestId("ask-answer-text")).textContent).toBe("صافي ربحك هذا الشهر 235.000.");
    expect(screen.getAllByTestId("ask-turn-user").map(turn => turn.textContent)).toEqual([
      "كم صافي الربح هذا الشهر؟",
    ]);
  });

  it("مثال التسجيل يُرسل نصه المعتمد رسالة من المستخدم", async () => {
    figuresHandler = () => [priorities([]), answer(0), answer(0), answer(0), answer(0), answer(0)];
    await ready();
    fireEvent.click(screen.getAllByTestId("ask-example")[1]!);
    await waitFor(() =>
      expect(screen.getAllByTestId("ask-turn-user").map(turn => turn.textContent)).toEqual(["سجّل مصروفاً"]),
    );
  });

  it("بعد أول رسالة تبقى البداية بخلفها: يختفي العنوان والأمثلة، ويبقى «كل الأسئلة»", async () => {
    figuresHandler = () => [priorities([]), answer(0), answer(0), answer(0), answer(0), answer(0)];
    await ready();
    await startLoaded();
    expect(screen.getByTestId("ask-start")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "كم صافي الربح هذا الشهر؟" } });
    fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
    await screen.findByTestId("ask-answer-text");
    expect(screen.queryByTestId("ask-start")).toBeNull();
    expect(screen.getByRole("button", { name: "كل الأسئلة" })).toBeTruthy();
  });

  it("المبالغ المخفية: السطر المهم بلا مبلغ ظاهر", async () => {
    hiddenNow.value = true;
    figuresHandler = requests =>
      startAnswers(requests, ["payment_overdue"], {
        overdue_payments: detailRow("s1", "اشتراك إنترنت", "2027-01-10", 100_000),
      });
    await ready();
    const line = await screen.findByTestId("ask-important");
    expect(line.textContent).toBe("اشتراك إنترنت متأخرة منذ 5 أيام: •••.");
  });

  it("مشروع فارغ: لا نداء أرقام ولا رقم في البداية، ونص «لا بيانات أبداً» وزر «سجّل أول عملية» يفتح صفحة البيع", async () => {
    names = { ...NAMES, firstOperationOn: null };
    figuresHandler = () => [];
    await ready();
    expect(figuresCalls).toHaveLength(0);
    const start = screen.getByTestId("ask-start");
    expect(screen.queryByTestId("ask-important")).toBeNull();
    expect(start.textContent).toContain("لم تُسجَّل عمليات بعد. ابدأ بأول عملية، وستظهر الأجوبة من بياناتك.");
    /* لا رقم ولا مبلغ في البداية كلها. */
    expect(start.textContent ?? "").not.toMatch(/[0-9٠-٩]/u);
    fireEvent.click(screen.getByRole("button", { name: "سجّل أول عملية" }));
    expect(navigate).toHaveBeenCalledWith("/manage/op/sale");
  });
});

describe("ح3 — كل الأسئلة", () => {
  it("يفتح الأسئلة الـ92 بأقسامها، والبحث في العنوان يضيّقها، وبلا نتيجة نص «لا توجد نتائج»", async () => {
    figuresHandler = () => [priorities([]), answer(0), answer(0), answer(0), answer(0), answer(0)];
    await ready();
    await startLoaded();
    fireEvent.click(screen.getByRole("button", { name: "كل الأسئلة" }));
    const panel = screen.getByTestId("ask-all-questions");
    expect(within(panel).getAllByTestId("ask-question")).toHaveLength(92);
    expect(within(panel).getAllByRole("group", { name: "الرصيد" })).toHaveLength(1);
    expect(within(panel).getByRole("group", { name: "نظرة عامة" })).toBeTruthy();

    fireEvent.change(screen.getByTestId("ask-search"), { target: { value: "المنتجات" } });
    expect(screen.getAllByTestId("ask-question").map(button => button.textContent)).toEqual([
      "ما المنتجات الأكثر مبيعاً؟",
      "ما المنتجات الأكثر ربحاً؟",
      "ما المنتجات الأكثر مبيعاً والأقل ربحاً؟",
      "ما المنتجات التي لم تُبع منذ شهر؟",
      "ما المنتجات التي لم تُحدَّد تكلفتها؟",
      "ما المنتجات التي تستخدم [مكوّن]؟",
    ]);
    /* التطبيع: البحث بلا تشكيل يجد العنوان المشكَّل («مكوّن»). */
    fireEvent.change(screen.getByTestId("ask-search"), { target: { value: "مكون" } });
    expect(screen.getAllByTestId("ask-question").map(button => button.textContent)).toEqual([
      "ما أعلى مكوّن تكلفة في هذا المنتج؟",
      "كم يصبح الربح إذا ارتفع سعر مكوّن؟",
      "ما المنتجات التي تستخدم [مكوّن]؟",
    ]);

    fireEvent.change(screen.getByTestId("ask-search"), { target: { value: "كلمة ليست في عنوان" } });
    expect(screen.queryByTestId("ask-question")).toBeNull();
    expect(screen.getByText("لا توجد نتائج")).toBeTruthy();

    /* الإغلاق بالزر نفسه. */
    fireEvent.click(screen.getByRole("button", { name: "كل الأسئلة" }));
    expect(screen.queryByTestId("ask-all-questions")).toBeNull();
  });

  it("ضغط عنوان يجيب عن سؤاله برقمه لا بنصّه المكتوب (س26 «كم طلباً سُلّم هذا الشهر؟»)", async () => {
    figuresHandler = requests =>
      requests.map(request =>
        request.type === "measure" && request.measure === "orders_count"
          ? answer(4, { value: { unit: "count", amount: 4 } })
          : answer(0),
      );
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "كل الأسئلة" }));
    fireEvent.click(screen.getByRole("button", { name: "كم طلباً سُلّم هذا الشهر؟" }));
    await screen.findByTestId("ask-answer-text");
    const sent = figuresCalls.at(-1)!;
    const catalog = questionOf(26).requests;
    expect(sent).toHaveLength(catalog.length);
    expect(sent.map(request => (request.type === "measure" ? request.measure : request.type))).toEqual(
      catalog.map(request => (request.type === "measure" ? request.measure : request.type)),
    );
    expect(screen.getAllByTestId("ask-turn-user").map(turn => turn.textContent)).toEqual([
      "كم طلباً سُلّم هذا الشهر؟",
    ]);
  });

  it("سؤال ناقصه اسم يسأل «ممن؟» بأزرار الأسماء، والضغط يجيب عن الاسم نفسه", async () => {
    figuresHandler = () => [answer(500_000)];
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "كل الأسئلة" }));
    fireEvent.click(screen.getByRole("button", { name: "كم المتبقي على [اسم]؟" }));
    const ask = await screen.findByTestId("ask-ask");
    expect(ask.textContent).toContain("ممن؟");
    expect(
      within(screen.getByTestId("ask-ask-buttons"))
        .getAllByRole("button")
        .map(button => button.textContent),
    ).toEqual(["رنا", "سارة"]);
    fireEvent.click(screen.getByRole("button", { name: "سارة" }));
    await screen.findByTestId("ask-answer-text");
    const request = figuresCalls.at(-1)!.at(-1);
    expect(request?.type === "measure" && request.filter?.personName).toBe("سارة");
  });

  it("سؤال ناقصه منتج يسأل «أي منتج؟» بأزرار المنتجات، والضغط يجاب بمعرّف المنتج", async () => {
    figuresHandler = () => [answer(750)];
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "كل الأسئلة" }));
    fireEvent.click(screen.getByRole("button", { name: "كم ربح الوحدة من [منتج]؟" }));
    const ask = await screen.findByTestId("ask-ask");
    expect(ask.textContent).toContain("أي منتج؟");
    fireEvent.click(
      within(screen.getByTestId("ask-ask-buttons")).getByRole("button", { name: "كيك فانيليا" }),
    );
    await screen.findByTestId("ask-answer-text");
    const request = figuresCalls.at(-1)!.at(-1);
    expect(request?.type === "measure" && request.filter?.productId).toBe("p2");
  });
});
