/** @vitest-environment jsdom */
/**
 * المهمة 5 + الخطوة 3 (أ.8 + أ.14.4): شاشة إعدادات الإدارة لقائمة مختبِري
 * ديليفري v2 — تحميل القائمة، والسطر الثابت فوق الإعدادات، والحفظ يفتح
 * ورقة «غيّر {الاسم}؟» فيها القيمة قبل وبعد والسبب الإلزامي (3 أحرف على
 * الأقل بعد التقليم — القيمة الموحدة مع خادم الخطوة 2) ثم الإرسال مع
 * السبب، ورفض غير المشرف. لا يغيّر الشاشة المفتاح العام أبدًا.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/application/network/apiClient";
import { useNetworkSession } from "@/app/useNetworkSession";
import AdminSettingsPage from "@/pages/admin/AdminSettingsPage";

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));

const serviceMocks = vi.hoisted(() => ({
  fetchAdminSetting: vi.fn(),
  updateAdminSetting: vi.fn(),
  /* أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 5): بطاقة النسخ في هذه
   * الصفحة تقرأ حالتها من الخدمة نفسها؛ الصفحة هنا تُختبر بلا نسخة مُضبوطة. */
  fetchAdminBackupStatus: vi.fn(),
}));

vi.mock("@/application/admin", () => ({
  fetchAdminSetting: serviceMocks.fetchAdminSetting,
  updateAdminSetting: serviceMocks.updateAdminSetting,
  fetchAdminBackupStatus: serviceMocks.fetchAdminBackupStatus,
}));

const mockedUseNetworkSession = vi.mocked(useNetworkSession);

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchAdminSetting.mockResolvedValue(["tester@example.test"]);
  serviceMocks.updateAdminSetting.mockImplementation(async (_key: string, value: unknown) => value);
  serviceMocks.fetchAdminBackupStatus.mockResolvedValue({
    configured: false,
    lastGood: null,
    stale: false,
    checkedAt: 0,
  });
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
  it("يحمّل القائمة ويعرض السطر الثابت فوق الإعدادات", async () => {
    render(<AdminSettingsPage />);
    await waitFor(() => expect(screen.getByTestId("admin-testers-input")).toBeTruthy());
    await waitFor(() =>
      expect((screen.getByTestId("admin-testers-input") as HTMLTextAreaElement).value).toBe(
        "tester@example.test",
      ),
    );
    expect(screen.getByTestId("admin-settings-steady-line").textContent).toBe(
      "إدارة الأقسام تعمل دائماً، مهما كانت هذه المفاتيح.",
    );
  });

  it("الحفظ يفتح ورقة السبب: قبل/بعد ظاهران والزر مقفول دون 3 أحرف (أ.8/أ.14.4)", async () => {
    render(<AdminSettingsPage />);
    await waitFor(() => expect(screen.getByTestId("admin-testers-input")).toBeTruthy());

    fireEvent.change(screen.getByTestId("admin-testers-input"), {
      target: { value: "tester@example.test\nsecond@example.test\n" },
    });
    fireEvent.click(screen.getByTestId("admin-testers-save"));
    expect(screen.getByTestId("admin-settings-sheet")).toBeTruthy();
    expect(screen.getByText("غيّر مختبرو التوصيل الجديد؟")).toBeTruthy();
    /* القيمة قبل وبعد ظاهرتان في الورقة. */
    expect(screen.getByTestId("admin-settings-before-after").textContent).toContain("tester@example.test");
    expect(screen.getByTestId("admin-settings-before-after").textContent).toContain("second@example.test");
    /* السبب إلزامي: الزر مقفول والسبب القصير لا يكفي (3 أحرف على الأقل بعد التقليم). */
    const confirm = screen.getByTestId("admin-settings-confirm") as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("admin-settings-reason"), { target: { value: "م" } });
    expect(confirm.disabled).toBe(true);
    /* 3 أحرف تفتح الزر. */
    fireEvent.change(screen.getByTestId("admin-settings-reason"), { target: { value: "abc" } });
    expect(confirm.disabled).toBe(false);
    /* التراجع يغلق الورقة بلا إرسال. */
    fireEvent.click(screen.getByTestId("admin-settings-cancel"));
    expect(screen.queryByTestId("admin-settings-sheet")).toBeNull();
    expect(serviceMocks.updateAdminSetting).not.toHaveBeenCalled();
  });

  it("الإرسال يحمل القيمة والسبب معاً إلى باب الإدارة", async () => {
    render(<AdminSettingsPage />);
    await waitFor(() => expect(screen.getByTestId("admin-testers-input")).toBeTruthy());

    fireEvent.change(screen.getByTestId("admin-testers-input"), {
      target: { value: "tester@example.test\nsecond@example.test\n" },
    });
    fireEvent.click(screen.getByTestId("admin-testers-save"));
    fireEvent.change(screen.getByTestId("admin-settings-reason"), {
      target: { value: "إضافة مختبِر جديد للتجربة" },
    });
    fireEvent.click(screen.getByTestId("admin-settings-confirm"));

    await waitFor(() =>
      expect(serviceMocks.updateAdminSetting).toHaveBeenCalledWith(
        "delivery_v2_testers",
        ["tester@example.test", "second@example.test"],
        "إضافة مختبِر جديد للتجربة",
        /* مركز التحكم (البند 1): القيمة التي رآها المدير حين فتح القائمة. */
        ["tester@example.test"],
      ),
    );
    await waitFor(() => expect(screen.getByTestId("admin-testers-saved")).toBeTruthy());
    /* بعد الحفظ تُغلق الورقة. */
    expect(screen.queryByTestId("admin-settings-sheet")).toBeNull();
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

  /* ص11 (أمر 29/12/2026): انقطاع ثم حفظ — رسالة الانقطاع الصادقة «أنت غير
   * متصل. لم يُحفظ شيء.» لا رسالة تهتم البيانات، والورقة مفتوحة والمدخلات
   * باقية (القبول: اللافتة والرسالة والمدخلات باقية). */
  it("ص11: انقطاع الشبكة عند الحفظ يعرض «أنت غير متصل. لم يُحفظ شيء.» والمدخلات باقية", async () => {
    serviceMocks.updateAdminSetting.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AdminSettingsPage />);
    await waitFor(() => expect(screen.getByTestId("admin-testers-input")).toBeTruthy());

    fireEvent.change(screen.getByTestId("admin-testers-input"), {
      target: { value: "tester@example.test\nsecond@example.test\n" },
    });
    fireEvent.click(screen.getByTestId("admin-testers-save"));
    fireEvent.change(screen.getByTestId("admin-settings-reason"), { target: { value: "سبب واضح" } });
    fireEvent.click(screen.getByTestId("admin-settings-confirm"));

    await waitFor(() => expect(screen.getByText("أنت غير متصل. لم يُحفظ شيء.")).toBeTruthy());
    /* الورقة مفتوحة والمدخلات باقية — لم يُحفظ شيء فعلاً. */
    expect(screen.getByTestId("admin-settings-sheet")).toBeTruthy();
    expect((screen.getByTestId("admin-testers-input") as HTMLTextAreaElement).value).toBe(
      "tester@example.test\nsecond@example.test\n",
    );
    expect((screen.getByTestId("admin-settings-reason") as HTMLTextAreaElement).value).toBe("سبب واضح");
    expect(screen.queryByTestId("admin-testers-saved")).toBeNull();
  });

  /* ص11: خطأ السيرفر وخطأ البيانات يبقيان رسالتيهما كما هما — رسالة
   * الانقطاع لا تظهر إلا للانقطاع. */
  it("ص11: خطأ السيرفر عند الحفظ يبقي رسالته كما هي ولا رسالة انقطاع", async () => {
    serviceMocks.updateAdminSetting.mockRejectedValue(
      new ApiError(500, { code: "server_error", message: "خطأ" }),
    );
    render(<AdminSettingsPage />);
    await waitFor(() => expect(screen.getByTestId("admin-testers-input")).toBeTruthy());

    fireEvent.click(screen.getByTestId("admin-testers-save"));
    fireEvent.change(screen.getByTestId("admin-settings-reason"), { target: { value: "سبب واضح" } });
    fireEvent.click(screen.getByTestId("admin-settings-confirm"));

    await waitFor(() =>
      expect(screen.getByText(/تعذر حفظ القائمة — تأكد من أن كل سطر إيميل صالح/)).toBeTruthy(),
    );
    expect(screen.queryByText("أنت غير متصل. لم يُحفظ شيء.")).toBeNull();
  });
});
