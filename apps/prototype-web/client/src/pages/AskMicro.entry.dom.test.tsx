/** @vitest-environment jsdom */
/*
 * ح1 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): المدخل والصفحة.
 *
 * القبول من الأمر: زر بشعار مايكرو أعلى صفحات المالية على اليسار، واسمه
 * للقارئ الصوتي «اسأل مايكرو»، 44×44 على الأقل، ولا يغطي شيئاً على عرض 320؛
 * لا يظهر في السوق ولا التوصيل ولا الإدارة؛ ويُزال بند «اسأل Micro» من قائمة
 * الشعار؛ والاسم في كل مكان «اسأل مايكرو»؛ والرجوع يعيد إلى الصفحة التي جاء
 * منها؛ ومن ليس له مشروع في المالية يرى نصّه المعتمد مع [أنشئ مشروعك].
 *
 * «يغطي شيئاً على عرض 320» لا يُقاس في jsdom (بلا تخطيط): يُثبت هنا أن الزر في
 * سطر الترويسة نفسه (لا position ثابت ولا مطلق) وبأقل 44×44 في CSS، ويُقاس
 * فعلياً بصناديق العناصر على 320 في سكربت التجربة الكاملة (ح9).
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { AppHeader } from "@/components/layout/AppHeader";
import { ThemeProvider } from "@/contexts/ThemeContext";
import AskMicro from "@/pages/AskMicro";
import { getNavigationLabel, showsAskEntry } from "@/app/navigation";

const navigate = vi.fn();
const locationState = { location: "/manage/finance" as string, search: "" as string };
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

const servicesStub = {
  askHistory: {
    loadHistory: async () => [],
    recordExchange: async () => null,
  },
};
vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: () => servicesStub,
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** 404 «لا مشروع مالي» بالشكل نفسه الذي يعيده requireProject في الخادم. */
const NO_PROJECT = { error: { code: "not_found", message: "غير موجود", details: { surface: "manage_v2_project" } } };

const NAMES = {
  people: [],
  products: [],
  components: [],
  schedules: [],
  boxes: ["cash"],
  firstOperationOn: null,
};

const fetchMock = vi.fn();
function mockFetch(handlers: Record<string, (init?: RequestInit) => Response>) {
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    const route = Object.keys(handlers).find(key => path === key || path.startsWith(key));
    return route ? handlers[route]!(init) : jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
  });
}

beforeEach(() => {
  navigate.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  locationState.location = "/manage/finance";
  locationState.search = "";
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("ح1 — المدخل أعلى صفحات المالية", () => {
  it("صفحات المالية وحدها تحمل المدخل: لا سوق ولا توصيل ولا إدارة", () => {
    expect(showsAskEntry("/")).toBe(true);
    expect(showsAskEntry("/manage/finance")).toBe(true);
    expect(showsAskEntry("/manage/op/expense")).toBe(true);
    expect(showsAskEntry("/finance/more")).toBe(true);
    expect(showsAskEntry("/orders")).toBe(true);
    // السوق والتوصيل والإدارة وغيرها من الأسطح: لا زر.
    expect(showsAskEntry("/market")).toBe(false);
    expect(showsAskEntry("/market/listing/1")).toBe(false);
    expect(showsAskEntry("/v2/bookings")).toBe(false);
    expect(showsAskEntry("/v2/driver/requests")).toBe(false);
    expect(showsAskEntry("/v2/admin/delivery")).toBe(false);
    expect(showsAskEntry("/admin/ask")).toBe(false);
    expect(showsAskEntry("/settings")).toBe(false);
    expect(showsAskEntry("/ask")).toBe(false);
  });

  it("الاسم في كل مكان «اسأل مايكرو»، لا «اسأل Micro»", () => {
    expect(getNavigationLabel("/ask")).toBe("اسأل مايكرو");
    expect(getNavigationLabel("/ask")).not.toContain("Micro");
  });

  it("الزر في الترويسة: اسمه للقارئ الصوتي «اسأل مايكرو»، وفيه شعار مايكرو، ويفتح /ask راجعاً إلى صفحته", () => {
    const onNavigate = vi.fn();
    render(
      <ThemeProvider>
        <AppHeader
          contextLabel={null}
          accountComplete={null}
          askEntry={{ onOpen: () => onNavigate("/ask?returnTo=%2Fmanage%2Ffinance") }}
          storageNote="ملاحظة"
          onNavigate={onNavigate}
        />
      </ThemeProvider>,
    );
    const entry = screen.getByRole("button", { name: "اسأل مايكرو" });
    expect(entry.getAttribute("data-testid")).toBe("ask-entry");
    expect(entry.querySelector("[data-brand-mark]")).not.toBeNull();
    // الزر آخر عناصر سطر الترويسة: في الاتجاه من اليمين إلى اليسار هو على اليسار.
    const inner = entry.closest(".micro-header-inner");
    expect(inner).not.toBeNull();
    const row = Array.from(inner!.children);
    expect(row[row.length - 1]!.contains(entry)).toBe(true);
    fireEvent.click(entry);
    expect(onNavigate).toHaveBeenCalledWith("/ask?returnTo=%2Fmanage%2Ffinance");
  });

  it("بلا مدخل (سوق أو توصيل أو إدارة) لا زر في الترويسة", () => {
    render(
      <ThemeProvider>
        <AppHeader contextLabel={null} accountComplete={null} storageNote="ملاحظة" onNavigate={vi.fn()} />
      </ThemeProvider>,
    );
    expect(screen.queryByRole("button", { name: "اسأل مايكرو" })).toBeNull();
  });

  it("قائمة الشعار اليمنى تبقى، وبلا بند «اسأل» (له زر الآن)", () => {
    render(
      <ThemeProvider>
        <AppHeader
          contextLabel={null}
          accountComplete={null}
          askEntry={{ onOpen: vi.fn() }}
          storageNote="ملاحظة"
          onNavigate={vi.fn()}
        />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByTestId("micro-logo-menu-button"));
    const menu = screen.getByTestId("micro-logo-menu");
    expect(menu.textContent).toContain("الإعدادات");
    expect(menu.textContent).toContain("الحساب");
    expect(menu.textContent).not.toMatch(/اسأل/);
  });

  it("CSS: الزر في سطر الترويسة (بلا تثبيت يغطي ما تحته) وبأقل 44×44", () => {
    const css = readFileSync(fileURLToPath(new URL("../styles/ask.css", import.meta.url)), "utf8");
    const rule = css.match(/\.micro-ask-entry\s*\{[^}]*\}/u)?.[0] ?? "";
    expect(rule).toBeTruthy();
    expect(rule).toMatch(/min-width:\s*44px/);
    expect(rule).toMatch(/min-height:\s*44px/);
    expect(rule).toMatch(/flex:\s*0 0 auto/);
    expect(rule).not.toMatch(/position:\s*(fixed|absolute)/);
  });
});

describe("ح1 — الصفحة بلا مشروع", () => {
  it("من ليس له مشروع في المالية يرى النص المعتمد مع [أنشئ مشروعك] التي تفتح /manage/start", async () => {
    mockFetch({ "/api/ask/names": () => jsonResponse(NO_PROJECT, 404) });
    locationState.location = "/ask";
    render(<AskMicro />);
    const empty = await screen.findByTestId("ask-no-project");
    expect(empty.textContent).toContain("اسأل مايكرو لأصحاب المشاريع في المالية. أنشئ مشروعك لتبدأ.");
    fireEvent.click(screen.getByRole("button", { name: "أنشئ مشروعك" }));
    expect(navigate).toHaveBeenCalledWith("/manage/start");
    // ولا خانة سؤال قبل أن يكون له مشروع.
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("الرجوع يعيد إلى الصفحة التي جاء منها", async () => {
    mockFetch({ "/api/ask/names": () => jsonResponse(NAMES) });
    locationState.location = "/ask";
    locationState.search = "?returnTo=%2Fmanage%2Ffinance%2Fposition";
    render(<AskMicro />);
    await screen.findByTestId("ask-composer");
    fireEvent.click(screen.getByRole("button", { name: "رجوع" }));
    expect(navigate).toHaveBeenCalledWith("/manage/finance/position");
  });

  it("من له مشروع يرى خانة السؤال بلا نص «أنشئ مشروعك»", async () => {
    mockFetch({ "/api/ask/names": () => jsonResponse(NAMES) });
    locationState.location = "/ask";
    render(<AskMicro />);
    await screen.findByTestId("ask-composer");
    expect(screen.queryByTestId("ask-no-project")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("اسأل مايكرو");
    await waitFor(() => expect(screen.getByRole("textbox")).toBeTruthy());
  });

  it("ضيف غير مسجّل يرى بوابة الدخول الصادقة، لا الشاشة", async () => {
    sessionState.session = { authenticated: false };
    try {
      mockFetch({ "/api/ask/names": () => jsonResponse(NAMES) });
      locationState.location = "/ask";
      render(<AskMicro />);
      const gate = await screen.findByTestId("ask-gate");
      expect(gate.textContent).toContain("الدخول");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      sessionState.session = { authenticated: true };
    }
  });
});
