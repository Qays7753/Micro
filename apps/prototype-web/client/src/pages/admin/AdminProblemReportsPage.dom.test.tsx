/** @vitest-environment jsdom */
/**
 * أمر «أبلغ عن مشكلة» (30/12/2026) — ب3: صفحة «بلاغات المستخدمين»
 * /admin/problem-reports.
 *
 *  - النص كما كُتب (نص عادي — وسوم HTML تظهر حرفياً ولا تُفعَّل) والاسم
 *    والشاشة والنسخة والوقت وزر «تمت المعالجة»، وبند القائمة موجود.
 *  - تعليم البلاغ ينقله إلى آخر القائمة ويبقى بعد إعادة التحميل،
 *    والتراجع يعيده، وفشل التعليم يُعلن ويُبقي الصف.
 *  - الحالات الأربع: تحميل وخطأ وفارغ ومرفوض — كصفحة «الأعطال».
 *  - «عرض المزيد» يكمل الصفحة التالية، وفشله يبقي ما ظهر.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminShell } from "@/components/layout/AdminShell";
import AdminProblemReportsPage from "@/pages/admin/AdminProblemReportsPage";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));

const networkMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  set: vi.fn(),
}));

vi.mock("@/application/admin", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/admin")>();
  return {
    ...actual,
    fetchAdminProblemReports: networkMocks.fetch,
    setAdminProblemReportHandled: networkMocks.set,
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

const NOW = Date.UTC(2026, 11, 30, 10, 0, 0);

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "report-1",
    text: "زر الحفظ لا يعمل",
    screen: "/market",
    appVersion: "sha1abcdef",
    createdAt: NOW,
    handledAt: null,
    reporterName: "أحمد",
    reportNo: 12,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseNetworkSession.mockReturnValue(sessionState());
  window.history.pushState({}, "", "/admin/problem-reports");
});

afterEach(() => {
  cleanup();
});

describe("ب3: صفحة «بلاغات المستخدمين»", () => {
  it("تُرسم للإدارة: النص نصاً عادياً (وسوم HTML حرفية) وكل الحقول، وبند القائمة موجود", async () => {
    networkMocks.fetch.mockResolvedValueOnce({
      rows: [row({ text: '<img src=x onerror="alert(1)"> لا تعمل' })],
      nextOffset: null,
      computedAt: NOW,
    });
    const { container } = render(
      <AdminShell>
        <AdminProblemReportsPage />
      </AdminShell>,
    );
    await waitFor(() => {
      expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(1);
    });
    const text = screen.getByTestId("admin-problem-report-text");
    expect(text.textContent).toBe('<img src=x onerror="alert(1)"> لا تعمل');
    /* نص عادي: لا عنصر img ولا سكربت مفعّل. */
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    const rowText = screen.getByTestId("admin-problem-report-row").textContent ?? "";
    expect(rowText).toContain("أحمد");
    expect(rowText).toContain("/market");
    expect(rowText).toContain("sha1abcdef");
    /* ف38 (أمر 2/1/2027): الرقم نفسه الذي قيل للمرسل ظاهر في القائمة. */
    expect(screen.getByTestId("admin-problem-report-no").textContent).toBe("بلاغ 12");
    expect(screen.getByTestId("admin-problem-report-handled").textContent).toContain("تمت المعالجة");
    expect(screen.getByTestId("admin-nav-problem-reports").textContent).toContain("بلاغات المستخدمين");
  });

  it("الحالات الأربع: تحميل وخطأ وفارغ ومرفوض — كصفحة «الأعطال»", async () => {
    /* تحميل: وعد معلّق ثم صفوف. */
    let resolvePage: ((value: unknown) => void) | null = null;
    networkMocks.fetch.mockReturnValueOnce(
      new Promise(resolve => {
        resolvePage = resolve;
      }),
    );
    render(<AdminProblemReportsPage />);
    expect(screen.getByText("جارٍ تحميل البلاغات…")).toBeTruthy();
    resolvePage!({ rows: [row()], nextOffset: null, computedAt: NOW });
    await waitFor(() => expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(1));
    cleanup();

    /* خطأ الشبكة. */
    networkMocks.fetch.mockRejectedValueOnce(new ApiError(500, { code: "internal_error", message: "خطأ" }));
    render(<AdminProblemReportsPage />);
    await waitFor(() => expect(screen.getByText("تعذر تحميل البلاغات الآن — أعد المحاولة.")).toBeTruthy());
    cleanup();

    /* فارغ. */
    networkMocks.fetch.mockResolvedValueOnce({ rows: [], nextOffset: null, computedAt: NOW });
    render(<AdminProblemReportsPage />);
    await waitFor(() => expect(screen.getByTestId("admin-problem-reports-empty")).toBeTruthy());
    expect(screen.getByText("لا توجد بلاغات.")).toBeTruthy();
    cleanup();

    /* مرفوض: 403 من الخادم. */
    networkMocks.fetch.mockRejectedValueOnce(new ApiError(403, { code: "forbidden", message: "لا" }));
    render(<AdminProblemReportsPage />);
    await waitFor(() => expect(screen.getByTestId("admin-problem-reports-refused")).toBeTruthy());
    cleanup();

    /* غير الإدارة من الجلسة: رفض صادق ولا نداء. */
    mockedUseNetworkSession.mockReturnValue(
      sessionState({ session: { authenticated: true, isAdmin: false, identity: null } }),
    );
    networkMocks.fetch.mockClear();
    render(<AdminProblemReportsPage />);
    expect(screen.getByTestId("admin-problem-reports-refused")).toBeTruthy();
    expect(networkMocks.fetch).not.toHaveBeenCalled();
  });

  it("«عرض المزيد» يكمل الصفحة التالية بلا تكرار — وفشله يبقي ما ظهر", async () => {
    networkMocks.fetch
      .mockResolvedValueOnce({ rows: [row({ id: "a" }), row({ id: "b" })], nextOffset: 2, computedAt: NOW })
      .mockResolvedValueOnce({ rows: [row({ id: "c" })], nextOffset: null, computedAt: NOW });
    render(<AdminProblemReportsPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(2));
    fireEvent.click(screen.getByTestId("admin-problem-reports-more"));
    await waitFor(() => expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(3));
    expect(screen.queryByTestId("admin-problem-reports-more")).toBeNull();
    cleanup();

    networkMocks.fetch
      .mockResolvedValueOnce({ rows: [row({ id: "a" })], nextOffset: 1, computedAt: NOW })
      .mockRejectedValueOnce(new ApiError(500, { code: "internal_error", message: "خطأ" }));
    render(<AdminProblemReportsPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(1));
    fireEvent.click(screen.getByTestId("admin-problem-reports-more"));
    await waitFor(() => expect(screen.getByText("تعذّر تحميل المزيد — ما ظهر يبقى.")).toBeTruthy());
    expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(1);
  });

  it("تعليم البلاغ ينقله إلى آخر القائمة ويبقى بعد إعادة التحميل — والتراجع يعيده", async () => {
    networkMocks.fetch.mockResolvedValueOnce({
      rows: [
        row({ id: "a", createdAt: NOW, text: "بلاغ أحدث" }),
        row({ id: "b", createdAt: NOW - 1000, text: "بلاغ أقدم" }),
        row({ id: "c", createdAt: NOW - 5000, handledAt: NOW - 100, text: "بلاغ معالج قديم" }),
      ],
      nextOffset: null,
      computedAt: NOW,
    });
    networkMocks.set.mockResolvedValueOnce({ ok: true, handledAt: NOW + 1000 });
    render(<AdminProblemReportsPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(3));
    const rowsBefore = screen.getAllByTestId("admin-problem-report-row");
    expect(rowsBefore[0]!.getAttribute("data-handled")).toBe("false");
    fireEvent.click(screen.getAllByTestId("admin-problem-report-handled")[0]!);
    await waitFor(() => {
      const rows = screen.getAllByTestId("admin-problem-report-row");
      expect(rows.map(item => item.getAttribute("data-handled"))).toEqual(["false", "true", "true"]);
    });
    /* الصف المعالج صار آخر القائمة (بعد غير المعالج) وبقي في محله. */
    expect(networkMocks.set).toHaveBeenCalledWith("a", true);
    const rowsAfter = screen.getAllByTestId("admin-problem-report-row");
    expect(rowsAfter[1]!.textContent).toContain("بلاغ أحدث");
    expect(rowsAfter[1]!.textContent).toContain("تراجع عن المعالجة");

    /* إعادة التحميل: الخادم يعيد الصف معالجاً — والقائمة تحترمه. */
    cleanup();
    networkMocks.fetch.mockResolvedValueOnce({
      rows: [
        row({ id: "b", createdAt: NOW - 1000, text: "بلاغ أقدم" }),
        row({ id: "a", createdAt: NOW, handledAt: NOW + 1000, text: "بلاغ أحدث" }),
        row({ id: "c", createdAt: NOW - 5000, handledAt: NOW - 100, text: "بلاغ معالج قديم" }),
      ],
      nextOffset: null,
      computedAt: NOW,
    });
    render(<AdminProblemReportsPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(3));
    expect(screen.getAllByTestId("admin-problem-report-row")[1]!.getAttribute("data-handled")).toBe("true");

    /* التراجع: يعيد الصف غير معالج. */
    networkMocks.set.mockResolvedValueOnce({ ok: true, handledAt: null });
    fireEvent.click(screen.getAllByTestId("admin-problem-report-handled")[1]!);
    await waitFor(() => {
      const rows = screen.getAllByTestId("admin-problem-report-row");
      expect(rows.map(item => item.getAttribute("data-handled"))).toEqual(["false", "false", "true"]);
    });
  });

  it("فشل التعليم يُعلن ويُبقي الصف على حاله", async () => {
    networkMocks.fetch.mockResolvedValueOnce({
      rows: [row({ id: "a" })],
      nextOffset: null,
      computedAt: NOW,
    });
    networkMocks.set.mockRejectedValueOnce(new ApiError(500, { code: "internal_error", message: "خطأ" }));
    render(<AdminProblemReportsPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-problem-report-row").length).toBe(1));
    fireEvent.click(screen.getByTestId("admin-problem-report-handled"));
    await waitFor(() => expect(screen.getByText("تعذّر تحديث البلاغ — أعد المحاولة.")).toBeTruthy());
    expect(screen.getByTestId("admin-problem-report-row").getAttribute("data-handled")).toBe("false");
  });
});
