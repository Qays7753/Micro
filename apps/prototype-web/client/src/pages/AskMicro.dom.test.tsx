/** @vitest-environment jsdom */
/**
 * EX-D21 (Phase B — 2026-11-14): DOM coverage for the Ask Micro entry surface.
 * تحديث موثّق (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): الصفحة
 * أُعيدت كتابتها فوق المحرّكات المدموجة، فاختبارات المسار القديم (حالة
 * «غير مهيأة» والسياق وجواب 501 والمصادر) تحوّلت إلى القاعدة الجديدة: لا
 * نداء إلى المسار القديم POST /api/ask ولا إلى /api/ask/status، ولا كتلة
 * سياق ولا مصادر، ولا لغة توصيل لصاحب المشروع (القرار 4 في D-044). وتبقى
 * بوابة الضيف، ومدخل بوابة السائق في الترويسة (EX-D19)، وإعفاء المسار
 * المتصل من بوابة الإقلاع.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppHeader } from "@/components/layout/AppHeader";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import AskMicro from "@/pages/AskMicro";
import { StartupGate, isConnectedRoute, isPublicLocalRecoveryRoute } from "@/app/StartupGate";

/* Services mock: ThemeProvider reads theme preferences through the services
 * context — stub it the same way Nav001.dom.test.tsx does. */
vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
}));

/* wouter mock (same hoisted pattern as MarketDeliverySurfaces.dom.test.tsx). */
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

const GUEST_SESSION = { authenticated: false };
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
const DRIVER_SESSION = {
  authenticated: true,
  identity: { email: "driver@example.test", displayName: "السائق" },
  isAdmin: false,
  workspaces: [],
  vendor: null,
  driver: {
    status: "approved",
    eligibleForNewWork: true,
    acceptingNew: true,
    evidenceValid: true,
    vehicleApproved: true,
  },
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

describe("ask micro page (EX-D21)", () => {
  it("a guest sees an honest sign-in gate — the entry exists, use requires an account", async () => {
    fetchMock.mockImplementation(async (path: string) => jsonResponse(GUEST_SESSION));
    render(<AskMicro />);
    const gate = await screen.findByTestId("ask-gate");
    expect(gate.textContent).toContain("يحتاج حسابك");
  });

  it("a signed-in owner with a project sees the composer; no «unconfigured» block, no context block, no consent promise (the assistant is off today)", async () => {
    fetchMock.mockImplementation(async (path: string) => {
      if (path.startsWith("/api/auth/session")) return jsonResponse(OWNER_SESSION);
      if (path.startsWith("/api/ask/names")) return jsonResponse(NAMES);
      return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
    });
    render(<AskMicro />);
    await screen.findByTestId("ask-composer");
    expect(screen.queryByTestId("ask-unconfigured")).toBeNull();
    expect(screen.queryByTestId("ask-context")).toBeNull();
    expect(screen.queryByTestId("ask-consent")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("اسأل مايكرو");
  });

  it("a signed-in owner without a manage project sees the no-project text and no composer (order 31/12/2026 ح1)", async () => {
    fetchMock.mockImplementation(async (path: string) => {
      if (path.startsWith("/api/auth/session")) return jsonResponse(OWNER_SESSION);
      if (path.startsWith("/api/ask/names")) return jsonResponse(NO_PROJECT, 404);
      return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
    });
    render(<AskMicro />);
    const empty = await screen.findByTestId("ask-no-project");
    expect(empty.textContent).toContain("أنشئ مشروعك");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("the page never sends a question to the old POST /api/ask route — the old route stays in the server, the screen rides the merged engines (order 31/12/2026)", async () => {
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/auth/session")) return jsonResponse(OWNER_SESSION);
      if (path.startsWith("/api/ask/names")) return jsonResponse(NAMES);
      if (init?.method && init.method !== "GET") posted.push({ path, init });
      return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
    });
    render(<AskMicro />);
    await screen.findByTestId("ask-composer");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "كم المبيعات هذا الشهر؟" } });
    fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
    await waitFor(() => expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(""));
    expect(posted.map(call => call.path)).not.toContain("/api/ask");
  });

  it("no «sources» block and no delivery/market lookups: «اسأل مايكرو» is for the owner's manage project alone (D-044 decision 4)", async () => {
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/auth/session")) return jsonResponse(OWNER_SESSION);
      if (path.startsWith("/api/ask/names")) return jsonResponse(NAMES);
      if (init?.method && init.method !== "GET") posted.push({ path, init });
      return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
    });
    render(<AskMicro />);
    await screen.findByTestId("ask-composer");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "سجّل لي حجز توصيلة للزبون غدًا" } });
    fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
    await waitFor(() => expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(""));
    expect(screen.queryByTestId("ask-sources")).toBeNull();
    expect(screen.queryByTestId("ask-context")).toBeNull();
    const paths = fetchMock.mock.calls.map(([path]) => String(path));
    expect(
      paths.filter(
        path =>
          path.startsWith("/api/delivery/") ||
          path.startsWith("/api/market/") ||
          path.startsWith("/api/delivery/requests"),
      ),
    ).toHaveLength(0);
  });
});

describe("app header driver context entry (EX-D19)", () => {
  it("a driver-role account sees the explicit بوابة السائق entry; others do not", () => {
    const navigate = vi.fn();
    const { unmount } = render(
      <ThemeProvider>
        <AppHeader
          contextLabel={null}
          accountComplete={null}
          /* تحديث موثّق (M-11، أمر 26/12/2026): الدعامة صارت driverPortalHref
           * (الوجهة بالحالة الصادقة من القشرة) بدل hasDriverRole العمياء —
           * الحالة نفسها: حساب سائق يرى البوابة وغير السائق لا يراها. */
          driverPortalHref="/v2/driver/requests"
          storageNote="بيانات مشروعك المالي محفوظة محليًا على هذا الجهاز."
          onNavigate={navigate}
        />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByTestId("micro-logo-menu-button"));
    expect(screen.getByRole("menuitem", { name: "بوابة السائق" })).toBeTruthy();
    unmount();

    render(
      <ThemeProvider>
        <AppHeader
          contextLabel={null}
          accountComplete={null}
          storageNote="بيانات مشروعك المالي محفوظة محليًا على هذا الجهاز."
          onNavigate={navigate}
        />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByTestId("micro-logo-menu-button"));
    expect(screen.queryByRole("menuitem", { name: "بوابة السائق" })).toBeNull();
  });
});

describe("startup gate connected-route exemption (EX-D19)", () => {
  it("connected routes are exempt from local Manage setup; Manage surfaces are not", () => {
    expect(isPublicLocalRecoveryRoute("/setup")).toBe(true);
    expect(isPublicLocalRecoveryRoute("/settings")).toBe(true);
    expect(isConnectedRoute("/market")).toBe(true);
    expect(isConnectedRoute("/market/listing/x")).toBe(true);
    expect(isConnectedRoute("/delivery")).toBe(true);
    expect(isConnectedRoute("/driver")).toBe(true);
    expect(isConnectedRoute("/ask")).toBe(true);
    /* أسطح Manage المحلية تبقى خلف إعداد المشروع المحلي. */
    expect(isConnectedRoute("/")).toBe(false);
    expect(isConnectedRoute("/finance")).toBe(false);
    expect(isConnectedRoute("/orders")).toBe(false);
    expect(isConnectedRoute("/tools/calculator")).toBe(false);
    expect(isConnectedRoute("/profile")).toBe(false);
  });
});
