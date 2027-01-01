/** @vitest-environment jsdom */
/*
 * ح7 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): المحادثات.
 *
 * القبول من الأمر: المحادثات على الهاتف في مخزن «اسأل» بقاعدته نفسها؛
 * القائمة تفتح وتحذف محادثة و«احذف كل المحادثات» بتأكيد؛ وجواب قديم يظهر
 * معه وقته؛ وإخفاء المبالغ يعمل في القائمة؛ و«حدّث الجواب» يسأل ثانية.
 * وحساب ثانٍ على الهاتف نفسه لا يرى محادثات الأول.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import AskMicro from "@/pages/AskMicro";
import type { AskFigureAnswer, AskNamesResponse } from "@micro-domain/ask/index.js";
import type { AskHistoryEntry } from "@/application/ask";
import type { AskHistoryPort, AskHistoryRecord } from "@/application/ask/askHistoryService";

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
  session: { authenticated: true, identity: { email: "first@example.com", displayName: "أول" } },
  refresh: vi.fn().mockResolvedValue(undefined),
  signIn: vi.fn(),
  signOutAndRefresh: vi.fn(),
};
vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: () => sessionState }));
vi.mock("@/application/time", () => ({ todayInAmman: () => "2027-01-15" }));

/** مخزن محادثات وهمي على الهاتف، مقسّماً بالحساب كما في المهايئ الحقيقي. */
function fakeHistory(): AskHistoryPort & { store: Map<string, AskHistoryEntry[]>; clock: number } {
  const fake = {
    store: new Map<string, AskHistoryEntry[]>(),
    clock: Date.UTC(2027, 0, 15, 7, 30),
    async loadHistory(account: string) {
      return [...(fake.store.get(account) ?? [])];
    },
    async recordExchange(record: AskHistoryRecord, account: string) {
      const entry: AskHistoryEntry = {
        id: `ask-${fake.store.size}-${Math.random().toString(36).slice(2)}`,
        askedAt: fake.clock,
        account,
        question: record.question,
        answer: record.answer,
        answers: record.answers,
        requests: record.requests,
      };
      fake.store.set(account, [entry, ...(fake.store.get(account) ?? [])]);
      return entry;
    },
    async deleteEntry(id: string, account: string) {
      const own = fake.store.get(account) ?? [];
      if (!own.some(entry => entry.id === id)) return false;
      fake.store.set(
        account,
        own.filter(entry => entry.id !== id),
      );
      return true;
    },
    async clearAll(account: string) {
      fake.store.delete(account);
      return true;
    },
  };
  return fake;
}
const history = fakeHistory();
const servicesStub = {
  preferences: {
    load: async () => ({ ok: true, preference: { theme: "light" } }),
    save: async () => ({ ok: true }),
    readAmountsHidden: async () => ({ ok: true, hidden: hiddenNow.value }),
    saveAmountsHidden: async () => ({ ok: true }),
  },
  askHistory: history,
};
vi.mock("@/app/PrototypeServicesContext", () => ({ usePrototypeServices: () => servicesStub }));

const NAMES: AskNamesResponse = {
  people: [{ name: "رنا", owesMe: true, iOwe: false }],
  products: [{ id: "p1", name: "كيك شوكولاتة" }],
  components: ["طحين"],
  schedules: [{ id: "s1", name: "اشتراك إنترنت" }],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const hiddenNow = { value: false };
const fetchMock = vi.fn();
let figuresCalls: unknown[][] = [];
let profit = 235_000;

beforeEach(() => {
  navigate.mockReset();
  fetchMock.mockReset();
  figuresCalls = [];
  profit = 235_000;
  hiddenNow.value = false;
  history.store.clear();
  history.clock = Date.UTC(2027, 0, 15, 7, 30);
  sessionState.session.identity.email = "first@example.com";
  vi.stubGlobal("fetch", fetchMock);
  locationState.location = "/ask";
  locationState.search = "";
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/ask/names") return jsonResponse(NAMES);
    if (path === "/api/ask/assistant")
      return jsonResponse({
        enabled: false,
        voiceEnabled: false,
        consent: "never",
        adviceUsed: 0,
        adviceLimit: 5,
      });
    if (path === "/api/ask/figures") {
      const requests = (JSON.parse(String(init?.body)) as { requests: unknown[] }).requests;
      figuresCalls.push(requests);
      return jsonResponse({
        today: "2027-01-15",
        answers: requests.map((): AskFigureAnswer => ({
          status: "ok",
          period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
          value: { unit: "fils", amount: requests.length === 1 ? profit : 0 },
          rows: [],
          rowsTotal: 0,
          operations: [],
          operationsTotal: 0,
          facts: {},
          gaps: [],
        })),
      });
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
  await waitFor(() => expect(figuresCalls).toHaveLength(1));
  figuresCalls = [];
}

async function send(text: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
}

const toggle = () => screen.getByTestId("ask-history-toggle");

describe("ح7 — المحادثات", () => {
  it("كل جواب أرقام محادثة بأجزائها وطلبات أرقامها؛ والقائمة تظهرها مع وقتها", async () => {
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    await waitFor(() => expect(history.store.get("first@example.com")).toHaveLength(1));
    const [entry] = history.store.get("first@example.com")!;
    expect(entry!.question).toBe("كم صافي الربح هذا الشهر؟");
    expect(entry!.answers![0]!.text).toBe("صافي ربحك هذا الشهر 235.000.");
    expect(entry!.requests![0]).toMatchObject({ measure: "net_profit" });
    fireEvent.click(toggle());
    const item = await screen.findByTestId("ask-history-item");
    expect(item.textContent).toContain("كم صافي الربح هذا الشهر؟");
    /* وقت السؤال بتوقيت عمّان (اللحظة 07:30 UTC = 10:30 عمّان). */
    expect(within(item).getByTestId("ask-history-time").textContent).toBe("15/01/2027 10:30");
  });

  it("فتح محادثة قديمة: سؤالها وجوابها في الخيط مع وقتهما، و«حدّث الجواب» يسأل ثانية فيُجاب من أرقام اليوم", async () => {
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    fireEvent.click(toggle());
    fireEvent.click(
      within(await screen.findByTestId("ask-history-item")).getByRole("button", { name: "افتح" }),
    );
    expect(screen.queryByTestId("ask-history")).toBeNull();
    expect(screen.getAllByTestId("ask-turn-user")).toHaveLength(1);
    expect(screen.getAllByTestId("ask-answer-text")).toHaveLength(1);
    expect(screen.getAllByText("15/01/2027 10:30")).toHaveLength(2);
    profit = 300_000;
    figuresCalls = [];
    fireEvent.click(screen.getByTestId("ask-refresh-answer"));
    await screen.findByText("صافي ربحك هذا الشهر 300.000.");
    expect(figuresCalls).toHaveLength(1);
  });

  it("حذف محادثة: تزول من القائمة ومن المخزن", async () => {
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    fireEvent.click(toggle());
    fireEvent.click(within(await screen.findByTestId("ask-history-item")).getByTestId("ask-history-delete"));
    await screen.findByText("لا توجد محادثات بعد.");
    expect(history.store.get("first@example.com")).toEqual([]);
  });

  it("«احذف كل المحادثات» بتأكيد: [إلغاء] يبقيها، و[تأكيد] يحذفها كلها", async () => {
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByText("صافي ربحك هذا الشهر 235.000.");
    await send("كم مبيعات هذا الشهر؟");
    await screen.findByText("كم مبيعات هذا الشهر؟");
    await waitFor(() => expect(history.store.get("first@example.com")!.length).toBe(2));
    fireEvent.click(toggle());
    fireEvent.click(await screen.findByTestId("ask-history-delete-all"));
    const confirm = await screen.findByTestId("ask-history-confirm");
    fireEvent.click(within(confirm).getByRole("button", { name: "إلغاء" }));
    expect(screen.getAllByTestId("ask-history-item")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("ask-history-delete-all"));
    fireEvent.click(
      within(await screen.findByTestId("ask-history-confirm")).getByRole("button", { name: "تأكيد" }),
    );
    await screen.findByText("لا توجد محادثات بعد.");
    expect(history.store.get("first@example.com")).toBeUndefined();
  });

  it("حساب ثانٍ على الهاتف نفسه لا يرى محادثات الأول، ولا المحادثات القديمة بلا حساب", async () => {
    history.store.set("first@example.com", [
      {
        id: "legacy",
        askedAt: Date.UTC(2027, 0, 14, 7, 0),
        question: "سؤال قديم",
        answer: "جواب قديم",
      },
      {
        id: "f1",
        askedAt: Date.UTC(2027, 0, 15, 7, 0),
        account: "first@example.com",
        question: "سؤال الأول",
        answer: "جواب",
      },
    ]);
    sessionState.session.identity.email = "second@example.com";
    await ready();
    fireEvent.click(toggle());
    await screen.findByText("لا توجد محادثات بعد.");
    expect(screen.queryByText("سؤال الأول")).toBeNull();
    expect(screen.queryByText("سؤال قديم")).toBeNull();
  });

  it("المبالغ المخفية: محجوبة في القائمة وفي المحادثة المفتوحة", async () => {
    hiddenNow.value = true;
    await ready();
    await send("كم صافي الربح هذا الشهر؟");
    await screen.findByTestId("ask-answer");
    fireEvent.click(toggle());
    const item = await screen.findByTestId("ask-history-item");
    expect(item.textContent).not.toContain("235.000");
    fireEvent.click(within(item).getByRole("button", { name: "افتح" }));
    expect(screen.queryByText("صافي ربحك هذا الشهر 235.000.")).toBeNull();
  });
});
