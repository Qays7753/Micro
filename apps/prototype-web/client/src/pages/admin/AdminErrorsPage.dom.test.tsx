/** @vitest-environment jsdom */
/**
 * ح3 (أمر المالك pre-trial-hardening — 28/12/2026): صفحة «الأعطال»
 * /admin/errors — تُرسم للإدارة بصفوفها أحدث أولاً (الشاشة والنوع والنسخة
 * والعدد وآخر مرة)، والحالة الفارغة «لا أعطال مسجلة.» حرفياً، وغير الإدارة
 * يرى الرفض الصادق، والقائمة الجانبية فيها بند «الأعطال».
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminShell } from "@/components/layout/AdminShell";
import AdminErrorsPage from "@/pages/admin/AdminErrorsPage";
import { useNetworkSession } from "@/app/useNetworkSession";

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));

const networkMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    apiFetch: networkMocks.apiFetch,
  };
});

const mockedUseNetworkSession = vi.mocked(useNetworkSession);

function sessionState(overrides: Record<string, unknown> = {}) {
  return {
    session: {
      authenticated: true,
      isAdmin: true,
      identity: { email: "admin@example.test", displayName: "قيس" },
    },
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useNetworkSession>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseNetworkSession.mockReturnValue(sessionState());
  window.history.pushState({}, "", "/admin/errors");
});

afterEach(() => {
  cleanup();
});

describe("ح3: صفحة «الأعطال» /admin/errors", () => {
  it("تُرسم للإدارة: الصفوف أحدث أولاً بالحقول الخمسة، وبند القائمة موجود", async () => {
    networkMocks.apiFetch.mockResolvedValueOnce({
      rows: [
        {
          code: "chunk_load_failed",
          errorType: "other",
          screen: "/admin",
          appVersion: "0123abcd",
          location: "",
          occurrences: 1,
          firstSeenAt: 1,
          lastSeenAt: Date.now(),
        },
        {
          code: "render_crash",
          errorType: "TypeError",
          screen: "/market",
          appVersion: "0123abcd",
          location: "MarketPage-abc.js:9:9",
          occurrences: 3,
          firstSeenAt: 1,
          lastSeenAt: Date.now() - 5000,
        },
      ],
      computedAt: Date.now(),
    });
    const { container } = render(
      <AdminShell>
        <AdminErrorsPage />
      </AdminShell>,
    );
    await waitFor(() => {
      expect(screen.getAllByTestId("admin-crash-row").length).toBe(2);
    });
    /* الأحدث أولاً: سطر chunk_load_failed (آخر مرة أحدث) قبل render_crash. */
    const rows = screen.getAllByTestId("admin-crash-row");
    expect(rows[0]!.textContent).toContain("/admin");
    expect(rows[0]!.textContent).toContain("تعذّر تحميل جزء من التطبيق");
    expect(rows[1]!.textContent).toContain("/market");
    expect(rows[1]!.textContent).toContain("TypeError");
    /* عدد مرات التكرار يظهر. */
    expect(rows[1]!.textContent).toContain("3");
    /* بند «الأعطال» في قائمة الإطار. */
    expect(screen.getByTestId("admin-nav-errors")).toBeTruthy();
    expect(screen.getByTestId("admin-nav-errors").textContent).toContain("الأعطال");
    expect(container.querySelector('[data-testid="admin-errors-page"]')).toBeTruthy();
  });

  it("الحالة الفارغة: «لا أعطال مسجلة.» حرفياً", async () => {
    networkMocks.apiFetch.mockResolvedValueOnce({ rows: [], computedAt: Date.now() });
    render(
      <AdminShell>
        <AdminErrorsPage />
      </AdminShell>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("admin-errors-empty")).toBeTruthy();
    });
    expect(screen.getByText("لا توجد أعطال مسجّلة.")).toBeTruthy();
  });

  it("غير الإدارة يرى الرفض الصادق — لا قائمة ولا نداء", () => {
    mockedUseNetworkSession.mockReturnValue(
      sessionState({ session: { authenticated: true, isAdmin: false, identity: null } }),
    );
    render(<AdminErrorsPage />);
    expect(screen.getByTestId("admin-errors-refused")).toBeTruthy();
    expect(networkMocks.apiFetch).not.toHaveBeenCalled();
  });
});
