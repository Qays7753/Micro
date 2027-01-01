/** @vitest-environment jsdom */

/* M1.3 (حدود النطاق / IMPACT S3 — 2026-11-26) ثم أمر «شاشة اسأل مايكرو»
 * 31/12/2026 (DOC-079/WS-277 — القرار D-044): القاعدة الجديدة بدل القديمة.
 * كانت القاعدة: لا بطاقة تسجيل في «اسأل». وصارت: بطاقة التسجيل موجودة (ح4)،
 * ولا كتابة مالية إلا من زر «تأكيد» يضغطه المستخدم؛ و«نعم» مكتوبة لا تحفظ.
 * مسح المصدر المقابل في AskMicro.noFinancialDraft.scan.test.ts. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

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

const sessionState = {
  loading: false,
  failed: false,
  session: { authenticated: true },
  refresh: vi.fn().mockResolvedValue(undefined),
  signIn: vi.fn(),
  signOutAndRefresh: vi.fn(),
};
vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: () => sessionState }));

interface FetchCall {
  path: string;
  init?: RequestInit;
}

let posted: FetchCall[] = [];
const fetchMock = vi.fn();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const NAMES = {
  people: [],
  products: [],
  components: [],
  schedules: [],
  boxes: ["cash"],
  firstOperationOn: null,
};

const NO_CHECK = {
  duplicateOf: null,
  boxAfterFils: null,
  outstandingFils: null,
  personKnown: null,
  dueSchedule: null,
};

const MANAGE_WRITE = /^\/api\/manage(?:-v2)?\/.*|^\/api\/ask\/draft-check/;

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);

/** شبكة الاختبار: الأسماء، وفحص ما قبل الحفظ سليم، وكتابات مانج تُحسب ثم تنجح. */
function stubApi(): void {
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/ask/names")) return jsonResponse(NAMES);
    if (init?.method && init.method !== "GET") posted.push({ path, init });
    if (path === "/api/ask/draft-check") {
      return jsonResponse({
        today: "2027-01-15",
        checks: (JSON.parse(String(init?.body)) as { operations: unknown[] }).operations.map(() => NO_CHECK),
      });
    }
    /* كتابة مانج: تُحسب ثم تُجاب بنجاح. */
    if (path.startsWith("/api/manage")) {
      return jsonResponse({ outcome: "applied", result: { operationId: `op-${posted.length}` } });
    }
    return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
  });
}

beforeEach(() => {
  posted = [];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  stubApi();
  const servicesStub = {
    preferences: {
      load: async () => ({ ok: true, preference: { theme: "light" } }),
      save: async () => ({ ok: true }),
    },
    dataVersion: 0,
    askHistory: {
      loadHistory: async () => [],
      recordExchange: async () => null,
    },
  } as unknown as ReturnType<typeof usePrototypeServices>;
  mockedUsePrototypeServices.mockImplementation(() => servicesStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("لا كتابة مالية بلا ضغط «تأكيد» (القرار D-044)", () => {
  it("جملة تسجيل بلا «تأكيد»: لا كتابة إلى عائلة السجلات المالية", async () => {
    render(
      <ThemeProvider>
        <AskMicro />
      </ThemeProvider>,
    );
    await screen.findByTestId("ask-composer");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "سجّل مصروف تشغيل نقدي" } });
    fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
    await waitFor(() => expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(""));
    expect(screen.queryByTestId("ask-draft-saved")).toBeNull();
    /* القاعدة الجديدة (ح4): بطاقة التسجيل ظاهرة وتنتظر، ولم تُكتب كتابة. */
    expect(screen.getByTestId("ask-card")).toBeTruthy();
    expect(
      posted.filter(call => MANAGE_WRITE.test(call.path) && !call.path.endsWith("/draft-check")),
    ).toHaveLength(0);
  });

  it("إغلاق الصفحة قبل «تأكيد»: لا شيء محفوظ", async () => {
    const { unmount } = render(
      <ThemeProvider>
        <AskMicro />
      </ThemeProvider>,
    );
    await screen.findByTestId("ask-composer");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "سحبت 10 من الكاش" } });
    fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
    const confirm = await within(await screen.findByTestId("ask-card")).findByRole("button", {
      name: "تأكيد",
    });
    expect(confirm.hasAttribute("disabled")).toBe(false);
    unmount();
    expect(posted.filter(call => call.path.startsWith("/api/manage"))).toHaveLength(0);
  });

  it("بعد «تأكيد»: كتابة واحدة لكل عملية، ولا كتابة قبلها", async () => {
    render(
      <ThemeProvider>
        <AskMicro />
      </ThemeProvider>,
    );
    await screen.findByTestId("ask-composer");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "سحبت 10 من الكاش" } });
    fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
    const confirm = await within(await screen.findByTestId("ask-card")).findByRole("button", {
      name: "تأكيد",
    });
    await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));
    expect(posted.filter(call => call.path.startsWith("/api/manage"))).toHaveLength(0);
    fireEvent.click(confirm);
    await waitFor(() => expect(posted.filter(call => call.path.startsWith("/api/manage"))).toHaveLength(1));
  });
});
