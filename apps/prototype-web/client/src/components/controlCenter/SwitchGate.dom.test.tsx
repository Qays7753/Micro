/** @vitest-environment jsdom */
/**
 * مركز التحكم (أمر 2/1/2027 — الوكيل 2، البند 3): رسائل الأقسام المغلقة
 * على الشاشة. القرار من الخادم (رد الجلسة `switches`)، والشاشة تعرض:
 *  - السوق مغلق: رسالة المالك بدل صفحات السوق.
 *  - اسأل مايكرو متوقف: رسالة المالك بدل صفحته، وزره يختفي من الترويسة.
 *  - التوصيل مغلق: رسالة المالك في بوابة التوصيل.
 *  - الحسابات الجديدة مغلقة: صفحة الدخول التي يرسلها الخادم تحمل الرسالة
 *    (اختبار الخادم controlCenter.switches يثبت نصها).
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SwitchGate } from "@/components/controlCenter/SwitchGate";
import { MicroAppShell } from "@/components/layout/MicroAppShell";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { DeliveryV2Gate } from "@/pages/delivery/DeliveryV2Gate";

const wouterState = vi.hoisted(() => ({ location: "/manage/finance" }));
vi.mock("wouter", () => ({
  useLocation: (): [string, (to: string) => void] => [wouterState.location, vi.fn()],
  useParams: () => ({}),
  useSearch: () => "",
  Link: () => null,
}));

const sessionState = vi.hoisted(() => ({
  session: { authenticated: true } as Record<string, unknown>,
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    session: sessionState.session,
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  }),
}));

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: () => ({
    ownerProfile: { read: () => Promise.resolve({ ok: true, value: null }) },
    askHistory: { loadHistory: () => Promise.resolve([]), recordExchange: () => Promise.resolve(null) },
    profiles: {
      load: () =>
        Promise.resolve({ ok: true, value: { id: "local", activityName: "مشروع المالك", currency: "JOD" } }),
    },
    preferences: {
      readInstallBannerDismissal: () => Promise.resolve({ ok: true, dismissedAt: null }),
      load: () => Promise.resolve({ ok: true, value: "light" }),
      save: () => Promise.resolve({ ok: true }),
    },
    dataVersion: 0,
  }),
}));

const deliveryMocks = vi.hoisted(() => ({ fetchState: vi.fn() }));
vi.mock("@/application/delivery", () => ({
  fetchDeliveryV2State: deliveryMocks.fetchState,
}));

const OPEN_SWITCHES = {
  market: { enabled: true, message: "رسالة السوق" },
  delivery: { mode: "testers", enabled: false, message: "رسالة التوصيل" },
  ask: { enabled: true, message: "رسالة اسأل" },
  signup: { enabled: true, message: "رسالة التسجيل" },
  maintenance: { enabled: false, message: "رسالة الصيانة" },
  announcement: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.session = { authenticated: true };
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
});

afterEach(() => cleanup());

describe("البند 3 — رسائل الأقسام المغلقة على الشاشة", () => {
  it("السوق مفتوح (الافتراضي): المحتوى يظهر كما هو", () => {
    sessionState.session = { authenticated: true, switches: OPEN_SWITCHES };
    render(
      <SwitchGate module="market">
        <p data-testid="content">محتوى السوق</p>
      </SwitchGate>,
    );
    expect(screen.getByTestId("content")).toBeTruthy();
    expect(screen.queryByTestId("switch-closed-market")).toBeNull();
  });

  it("السوق مغلق: رسالة المالك تظهر بدل المحتوى", () => {
    sessionState.session = {
      authenticated: true,
      switches: { ...OPEN_SWITCHES, market: { enabled: false, message: "السوق مغلق اليوم للتحديث." } },
    };
    render(
      <SwitchGate module="market">
        <p data-testid="content">محتوى السوق</p>
      </SwitchGate>,
    );
    const closed = screen.getByTestId("switch-closed-market");
    expect(closed.textContent).toContain("السوق متوقف مؤقتاً");
    expect(closed.textContent).toContain("السوق مغلق اليوم للتحديث.");
    expect(screen.queryByTestId("content")).toBeNull();
  });

  it("اسأل مايكرو متوقف: رسالة المالك بدل الصفحة، وزره يختفي من الترويسة", async () => {
    sessionState.session = {
      authenticated: true,
      switches: { ...OPEN_SWITCHES, ask: { enabled: false, message: "اسأل مايكرو يعود غداً." } },
    };
    render(
      <SwitchGate module="ask">
        <p data-testid="content">صفحة اسأل</p>
      </SwitchGate>,
    );
    expect(screen.getByTestId("switch-closed-ask").textContent).toContain("اسأل مايكرو يعود غداً.");
    expect(screen.queryByTestId("content")).toBeNull();
    cleanup();

    /* الزر في القشرة: يظهر حين يعمل القسم ويختفي حين يتوقف. */
    render(
      <ThemeProvider>
        <MicroAppShell>
          <p>المحتوى</p>
        </MicroAppShell>
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.queryByTestId("ask-entry")).toBeNull());
    cleanup();
    sessionState.session = { authenticated: true, switches: OPEN_SWITCHES };
    render(
      <ThemeProvider>
        <MicroAppShell>
          <p>المحتوى</p>
        </MicroAppShell>
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("ask-entry")).toBeTruthy());
  });

  it("التوصيل مغلق: رسالة المالك في البوابة بدل الجملة الافتراضية", async () => {
    deliveryMocks.fetchState.mockResolvedValue({
      enabled: false,
      settings: {},
      message: "التوصيل متوقف حتى إشعار آخر.",
    });
    render(
      <DeliveryV2Gate>
        <p data-testid="content">محتوى التوصيل</p>
      </DeliveryV2Gate>,
    );
    await waitFor(() => expect(screen.getByText("التوصيل متوقف حتى إشعار آخر.")).toBeTruthy());
    expect(screen.queryByTestId("content")).toBeNull();
  });
});
