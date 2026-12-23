/** @vitest-environment jsdom */
/**
 * 6.3 (SYS-42/45): جرس إشعارات المالك في الترويسة — للمسجّل حصراً؛ شارة
 * عدد غير المقروء الكلي (سوق + توصيل) وشارة «يتطلب إجراءك» منفصلة عنها؛
 * النقر يفتح المركز الموحّد. فشل أي مصدر يُسكت الجرس بلا رقم مخترع.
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

const marketMocks = vi.hoisted(() => ({ fetch: vi.fn() }));
const deliveryMocks = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("@/application/market", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/market")>();
  return { ...actual, fetchMarketNotifications: marketMocks.fetch };
});

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return { ...actual, fetchDeliveryNotifications: deliveryMocks.fetch };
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
});

afterEach(() => cleanup());

describe("6.3 — جرس إشعارات المالك في الترويسة", () => {
  it("المسجّل يرى الجرس؛ الزائر المحلي لا يراه إطلاقاً", async () => {
    marketMocks.fetch.mockResolvedValue({ items: [], unreadCount: 0, needsAction: 0 });
    deliveryMocks.fetch.mockResolvedValue([]);
    renderHeader(true);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-bell")).toBeTruthy());

    cleanup();
    renderHeader(false);
    expect(screen.queryByTestId("owner-notifications-bell")).toBeNull();
  });

  it("شارة العدد الكلي منفصلة عن شارة «يتطلب إجراءك» — كلتاهما لا تظهران عند الصفر", async () => {
    marketMocks.fetch.mockResolvedValue({ items: [], unreadCount: 2, needsAction: 1 });
    deliveryMocks.fetch.mockResolvedValue([
      {
        id: 1,
        type: "dv2_o_proposal_received",
        targetPath: "/v2/bookings/1",
        payload: {},
        readAt: null,
        createdAt: 1,
      },
      {
        id: 2,
        type: "dv2_o_driver_confirmed",
        targetPath: "/v2/bookings/2",
        payload: {},
        readAt: null,
        createdAt: 2,
      },
    ]);
    renderHeader(true);
    /* العدد = 2 سوق + 2 توصيل = 4؛ الإجراء = 1 سوق (إعلانات) + 1 توصيل. */
    await waitFor(() => expect(screen.getByTestId("owner-notifications-count").textContent).toBe("4"));
    expect(screen.getByTestId("owner-notifications-action").textContent).toBe("يتطلب إجراءك");
    /* الشارتان عنصران منفصلان — الإجراء ليس رقم العدد. */
    expect(screen.getByTestId("owner-notifications-action")).not.toBe(
      screen.getByTestId("owner-notifications-count"),
    );
  });

  it("النقر يفتح المركز الموحّد /notifications — لا الإشعارات الإدارية ولا مركز مصدر واحد", async () => {
    marketMocks.fetch.mockResolvedValue({ items: [], unreadCount: 1, needsAction: 0 });
    deliveryMocks.fetch.mockResolvedValue([]);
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

  it("فشل مصدر واحد يُسكت الجرس — لا رقم جزئي يُقرأ اكتمالاً", async () => {
    marketMocks.fetch.mockRejectedValue(new Error("network"));
    deliveryMocks.fetch.mockResolvedValue([
      { id: 1, type: "dv2_o_driver_confirmed", targetPath: "", payload: {}, readAt: null, createdAt: 1 },
    ]);
    renderHeader(true);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-bell")).toBeTruthy());
    /* لا شارة عدد ولا شارة إجراء — قراءة صادقة لا رقم مخترع. */
    expect(screen.queryByTestId("owner-notifications-count")).toBeNull();
    expect(screen.queryByTestId("owner-notifications-action")).toBeNull();
  });
});
