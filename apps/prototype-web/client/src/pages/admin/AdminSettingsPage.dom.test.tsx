/** @vitest-environment jsdom */
/**
 * المهمة 5 — شاشة إعدادات الإدارة لقائمة مختبِري ديليفري v2:
 * تحميل القائمة، تحرير الإيميلات (سطر لكل إيميل)، الحفظ عبر الباب الإداري،
 * ورفض غير المشرف. لا يغيّر الشاشة المفتاح العام أبدًا.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNetworkSession } from "@/app/useNetworkSession";
import AdminSettingsPage from "@/pages/admin/AdminSettingsPage";

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));

const serviceMocks = vi.hoisted(() => ({
  fetchAdminSetting: vi.fn(),
  updateAdminSetting: vi.fn(),
}));

vi.mock("@/application/admin", () => ({
  fetchAdminSetting: serviceMocks.fetchAdminSetting,
  updateAdminSetting: serviceMocks.updateAdminSetting,
}));

const mockedUseNetworkSession = vi.mocked(useNetworkSession);

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchAdminSetting.mockResolvedValue(["tester@example.test"]);
  serviceMocks.updateAdminSetting.mockImplementation(async (_key: string, value: unknown) => value);
  mockedUseNetworkSession.mockReturnValue({
    session: { authenticated: true, isAdmin: true },
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  } as unknown as ReturnType<typeof useNetworkSession>);
});

afterEach(() => {
  cleanup();
});

describe("المهمة 5 — شاشة إعدادات الإدارة", () => {
  it("يحمّل القائمة ويحفظ الإيميلات بعد تحريرها — سطرًا لكل إيميل", async () => {
    render(<AdminSettingsPage />);
    await waitFor(() => expect(screen.getByTestId("admin-testers-input")).toBeTruthy());
    await waitFor(() =>
      expect((screen.getByTestId("admin-testers-input") as HTMLTextAreaElement).value).toBe(
        "tester@example.test",
      ),
    );

    fireEvent.change(screen.getByTestId("admin-testers-input"), {
      target: { value: "tester@example.test\nsecond@example.test\n" },
    });
    fireEvent.click(screen.getByTestId("admin-testers-save"));

    await waitFor(() =>
      expect(serviceMocks.updateAdminSetting).toHaveBeenCalledWith("delivery_v2_testers", [
        "tester@example.test",
        "second@example.test",
      ]),
    );
    await waitFor(() => expect(screen.getByTestId("admin-testers-saved")).toBeTruthy());
  });

  it("غير المشرف يرى الرفض الصادق ولا تُحمَّل القائمة", async () => {
    mockedUseNetworkSession.mockReturnValue({
      session: { authenticated: true, isAdmin: false },
      loading: false,
      failed: false,
      refresh: vi.fn(),
      signIn: vi.fn(),
      signOutAndRefresh: vi.fn(),
    } as unknown as ReturnType<typeof useNetworkSession>);
    render(<AdminSettingsPage />);
    expect(screen.getByTestId("admin-settings-refused")).toBeTruthy();
    expect(serviceMocks.fetchAdminSetting).not.toHaveBeenCalled();
  });
});
