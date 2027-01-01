/** @vitest-environment jsdom */
/**
 * «اسأل مايكرو» — حوكمة العميل. أُسِّس (§10.2-7، 2026-11-22 — WS-251/DOC-041)
 * لبطاقة الموافقة القابلة للسحب وسطر الحدود اليومية على المسار القديم
 * /api/ask/status؛ وحُوّل بأمر «شاشة اسأل مايكرو» 31/12/2026 (DOC-079/WS-277،
 * القرار D-044) إلى القاعدة الجديدة:
 *  - المساعد الذكي مطفأ اليوم: لا بطاقة إذن ولا وعد في الصفحة، ولا نداء إلى
 *    مسارات الموافقة القديمة (بطاقة الإذن الجديدة وقواعدها في ح5).
 *  - لا سطر حدود بالنيورونات (الحد الجديد أسئلة الشرح والاستشارة فقط — ح5).
 *  - لا كتابة مالية إلا من زر «تأكيد» (AskMicro.noFinancialDraft.*).
 * السجل المحلي النصي (21 يوماً، بلا صوت خام) يُختبر في ح7.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import AskMicro from "@/pages/AskMicro";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
}));

const locationState = { location: "/ask" as string };
vi.mock("wouter", () => ({
  useLocation: () => [locationState.location, vi.fn()],
  useSearch: () => "",
  Link: () => null,
}));

interface FetchCall {
  path: string;
  init?: RequestInit;
}

let posted: FetchCall[] = [];
const fetchMock = vi.fn();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const OWNER_SESSION = {
  authenticated: true,
  identity: { email: "owner@example.test", displayName: "المالك" },
  isAdmin: false,
  workspaces: [
    {
      id: "ws_1",
      displayName: "مشروع المالك",
      role: "owner",
      capabilities: { market: true, delivery: true },
    },
  ],
  vendor: null,
  driver: null,
};

const NO_PROJECT = {
  error: { code: "not_found", message: "غير موجود", details: { surface: "manage_v2_project" } },
};
const NAMES = {
  people: [],
  products: [],
  components: [],
  schedules: [],
  boxes: ["cash"],
  firstOperationOn: null,
};

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);

beforeEach(() => {
  posted = [];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  /* الملحق §10.2-7-2: خدمة السجل المحلي عند منفذ التخزين — الكعب
   * مرجع ثابت لكل الاختبار (كما المفسر الحي الذي يميزن الخدمات ميد للوطاء لا يعيد التأثير مع كل رسم). */
  const askHistoryStub = {
    loadHistory: async () => [{ id: "ask-1", askedAt: 1, question: "سؤال سابق", answer: "جواب سابق" }],
    recordExchange: async (question: string, answer: string) => ({
      id: "ask-2",
      askedAt: 2,
      question,
      answer,
    }),
  };
  const servicesStub = {
    preferences: {
      load: async () => ({ ok: true, preference: { theme: "light" } }),
      save: async () => ({ ok: true }),
    },
    dataVersion: 0,
    askHistory: askHistoryStub,
  } as unknown as ReturnType<typeof usePrototypeServices>;
  mockedUsePrototypeServices.mockImplementation(() => servicesStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("«اسأل مايكرو» بالمساعد مطفأً (ح1 — القاعدة الجديدة)", () => {
  it("لا بطاقة إذن ولا وعد، ولا نداء إلى مسارات الموافقة القديمة ولا إلى /api/ask/status", async () => {
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/auth/session")) return jsonResponse(OWNER_SESSION);
      if (path.startsWith("/api/ask/names")) return jsonResponse(NAMES);
      if (init?.method && init.method !== "GET") posted.push({ path, init });
      return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
    });
    render(
      <ThemeProvider>
        <AskMicro />
      </ThemeProvider>,
    );
    await screen.findByTestId("ask-composer");
    expect(screen.queryByTestId("ask-consent")).toBeNull();
    expect(screen.queryByTestId("ask-unconfigured")).toBeNull();
    expect(screen.queryByTestId("ask-context")).toBeNull();
    expect(screen.queryByText(/موافق/)).toBeNull();
    expect(screen.queryByText(/نيورون/)).toBeNull();
    const paths = fetchMock.mock.calls.map(([path]) => String(path));
    expect(paths).not.toContain("/api/ask/status");
    expect(paths.some(path => path.startsWith("/api/ask/consent"))).toBe(false);
    expect(posted).toHaveLength(0);
  });

  it("لا سطر حدود بالنيورونات ولا «حصة مجانية»: الحد الجديد لأسئلة الشرح والاستشارة فقط (ح5)", async () => {
    fetchMock.mockImplementation(async (path: string) => {
      if (path.startsWith("/api/auth/session")) return jsonResponse(OWNER_SESSION);
      if (path.startsWith("/api/ask/names")) return jsonResponse(NAMES);
      return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
    });
    render(
      <ThemeProvider>
        <AskMicro />
      </ThemeProvider>,
    );
    await screen.findByTestId("ask-composer");
    const surface = screen.getByTestId("ask-surface");
    expect(surface.textContent).not.toMatch(/نيورون|حصة|أسئلتك اليوم/);
  });
});
