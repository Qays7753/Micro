/** @vitest-environment jsdom */
/**
 * ش4/ش5 — جرس إشعارات المالك في الترويسة (أمر مركز إشعارات واحد
 * 29/12/2026): للجرس مسار counts وحده (ش1) بدل القائمتين المنفصلتين —
 * للمسجّل حصراً؛ شارة عدد غير المقروء وشارة «يتطلب إجراءك» منفصلتان؛
 * النقر يفتح المركز الواحد؛ فشل counts يُسكت الجرس بلا رقم مخترع.
 * (الاختبار عدّله ش4 عمداً: كان يقرأ نداءَي السوق والتوصيل ويجمعهما
 * محلياً عبر ownerBellCounts — والأمر نقل العدّين إلى الخادم.)
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppHeader } from "@/components/layout/AppHeader";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";

/* مزوّد الثيم يقرأ خدمات النموذج — نحاكيها كإعداد القشرة نفسه (nav001). */
vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(() => ({
    ownerProfile: { read: async () => ({ ok: true, value: null }) },
    profiles: { load: async () => ({ ok: true, value: null }) },
    preferences: {
      load: async () => ({ ok: true, preference: { theme: "light" } }),
      save: async () => ({ ok: true }),
      readInstallBannerDismissal: async () => ({ ok: true, value: true }),
      saveInstallBannerDismissal: async () => ({ ok: true }),
    },
    dataVersion: 0,
  })),
}));
vi.mocked(usePrototypeServices);

const wouterMocks = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock("wouter", () => ({
  useLocation: () => ["/settings", wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const ownerMocks = vi.hoisted(() => ({ fetchCounts: vi.fn() }));

/* الجرس يقرأ مسار counts وحده عبر باب بيت المالك — البقية وحدات حقيقية. */
vi.mock("@/application/owner", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/owner")>();
  return { ...actual, fetchNotificationCenterCounts: ownerMocks.fetchCounts };
});

function renderHeader(authenticated: boolean) {
  return render(
    <ThemeProvider>
      <AppHeader
        contextLabel={null}
        accountComplete={true}
        authenticated={authenticated}
        storageNote="حسابك والسوق والتوصيل سحابية — ومشروعك المالي محلي على جهازك."
        onNavigate={() => undefined}
      />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  ownerMocks.fetchCounts.mockResolvedValue({ unreadCount: 0, needsActionCount: 0 });
});

afterEach(cleanup);

describe("6.3 — جرس إشعارات المالك في الترويسة (ش4: counts وحده)", () => {
  it("المسجّل يرى الجرس؛ الزائر المحلي لا يراه إطلاقاً", async () => {
    renderHeader(true);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-bell")).toBeTruthy());
    expect(ownerMocks.fetchCounts).toHaveBeenCalledTimes(1);

    cleanup();
    renderHeader(false);
    expect(screen.queryByTestId("owner-notifications-bell")).toBeNull();
    expect(ownerMocks.fetchCounts).toHaveBeenCalledTimes(1);
  });

  it("شارة العدد من مسار counts وحده ومنفصلة عن شارة «يتطلب إجراءً» — كلتاهما لا تظهران عند الصفر", async () => {
    ownerMocks.fetchCounts.mockResolvedValue({ unreadCount: 4, needsActionCount: 2 });
    renderHeader(true);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-count").textContent).toBe("4"));
    expect(screen.getByTestId("owner-notifications-action").textContent).toBe("يتطلب إجراءً");
    /* الشارتان عنصران منفصلان — الإجراء ليس رقم العدد. */
    expect(screen.getByTestId("owner-notifications-action")).not.toBe(
      screen.getByTestId("owner-notifications-count"),
    );

    cleanup();
    ownerMocks.fetchCounts.mockResolvedValue({ unreadCount: 0, needsActionCount: 0 });
    renderHeader(true);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-bell")).toBeTruthy());
    expect(screen.queryByTestId("owner-notifications-count")).toBeNull();
    expect(screen.queryByTestId("owner-notifications-action")).toBeNull();
  });

  it("النقر يفتح المركز الموحّد /notifications — لا الإشعارات الإدارية ولا مركز مصدر واحد", async () => {
    ownerMocks.fetchCounts.mockResolvedValue({ unreadCount: 1, needsActionCount: 0 });
    const onNavigate = vi.fn();
    render(
      <ThemeProvider>
        <AppHeader
          contextLabel={null}
          accountComplete={true}
          authenticated={true}
          storageNote="حسابك والسوق والتوصيل سحابية — ومشروعك المالي محلي على جهازك."
          onNavigate={onNavigate}
        />
      </ThemeProvider>,
    );
    const bell = await screen.findByTestId("owner-notifications-bell");
    fireEvent.click(bell);
    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    expect(onNavigate.mock.calls[0]?.[0]).toContain("/notifications");
    /* الرجوع محفوظ لأصل الفتح (jsdom pathname "/") — عقد EXE-016. */
    expect(onNavigate.mock.calls[0]?.[0]).toContain("returnTo=%2F");
  });

  it("فشل counts يُسكت الجرس — لا رقم جزئي ولا رقم مخترع", async () => {
    ownerMocks.fetchCounts.mockRejectedValue(new Error("network"));
    renderHeader(true);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-bell")).toBeTruthy());
    /* لا شارة عدد ولا شارة إجراء — قراءة صادقة لا رقم مخترع. */
    expect(screen.queryByTestId("owner-notifications-count")).toBeNull();
    expect(screen.queryByTestId("owner-notifications-action")).toBeNull();
  });
});
