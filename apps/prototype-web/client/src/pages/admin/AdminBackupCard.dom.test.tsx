/** @vitest-environment jsdom */
/**
 * أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 5): بطاقة النسخ الاحتياطي
 * في صفحة إعدادات الإدارة — الحالات: مُفعَّلة بآخر نسخة جيدة (الوقت والحجم
 * والصفوف والصور)، ومتأخرة (تنبيه 26 ساعة)، وغير مُفعَّلة، وبلا نسخة بعد،
 * وفشل القراءة. وغير الإدارة لا يرى البطاقة.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminBackupCard, { formatBackupBytes } from "@/pages/admin/AdminBackupCard";
import { useNetworkSession } from "@/app/useNetworkSession";

vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: vi.fn() }));
vi.mock("@/application/admin", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/admin")>();
  return { ...actual, fetchAdminBackupStatus: vi.fn() };
});

const mockedSession = vi.mocked(useNetworkSession);
const mockedFetch = vi.mocked((await import("@/application/admin")).fetchAdminBackupStatus);

function asAdmin(isAdmin: boolean) {
  mockedSession.mockReturnValue({
    session: { authenticated: true, isAdmin, identity: { email: "admin@example.test", displayName: "قيس" } },
    loading: false,
    failed: false,
  } as unknown as ReturnType<typeof useNetworkSession>);
}

const FINISHED = Date.UTC(2027, 0, 1, 21, 35, 0); // 00:35 بتوقيت عمّان
const lastGood = {
  day: "2027-01-02",
  finishedAt: FINISHED,
  bytes: 1_572_864,
  rows: 879,
  parts: 7,
  photos: 12,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("بطاقة النسخ الاحتياطي المشفّر في صفحة إعدادات الإدارة", () => {
  it("تعرض آخر نسخة جيدة: الوقت والحجم وعدد الصفوف وعدد الصور", async () => {
    asAdmin(true);
    mockedFetch.mockResolvedValue({ configured: true, lastGood, stale: false, checkedAt: FINISHED });
    render(<AdminBackupCard />);
    await waitFor(() => expect(screen.getByText(/آخر نسخة مشفّرة جيدة/)).toBeTruthy());
    const text = document.body.textContent ?? "";
    expect(text).toContain("1.5 ميغابايت");
    expect(text).toContain("879 صفًّا");
    expect(text).toContain("12 صورة");
    expect(text).toContain("7 جزءًا");
    expect(text).not.toContain("26 ساعة");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("تنبيه صريح حين لا توجد نسخة جيدة منذ أكثر من 26 ساعة", async () => {
    asAdmin(true);
    mockedFetch.mockResolvedValue({
      configured: true,
      lastGood: { ...lastGood, finishedAt: FINISHED - 30 * 3600_000 },
      stale: true,
      checkedAt: FINISHED,
    });
    render(<AdminBackupCard />);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain("لا نسخة جيدة منذ أكثر من 26 ساعة");
  });

  it("لم تُضبط بعد (لا نسخة جيدة مسجّلة): تصرح بذلك بلا أرقام وبلا ذكر ربط أو مفتاح", async () => {
    asAdmin(true);
    mockedFetch.mockResolvedValue({ configured: false, lastGood: null, stale: false, checkedAt: FINISHED });
    render(<AdminBackupCard />);
    await waitFor(() => expect(screen.getByText(/غير مُفعَّل بعد: لم تُسجَّل أي نسخة جيدة/)).toBeTruthy());
    expect(screen.queryByText(/ربط|مفتاح/)).toBeNull();
    expect(screen.queryByText(/آخر نسخة/)).toBeNull();
  });

  it("بلا نسخة بعد: جملة صادقة", async () => {
    asAdmin(true);
    mockedFetch.mockResolvedValue({ configured: true, lastGood: null, stale: false, checkedAt: FINISHED });
    render(<AdminBackupCard />);
    await waitFor(() => expect(screen.getByText(/لم تُسجَّل نسخة مشفّرة جيدة بعد/)).toBeTruthy());
  });

  it("فشل القراءة: تنبيه خطأ صادق", async () => {
    asAdmin(true);
    mockedFetch.mockRejectedValue(new Error("network"));
    render(<AdminBackupCard />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("تعذّر قراءة حالة النسخ"));
  });

  it("غير الإدارة لا يرى البطاقة ولا يقرأ شيئاً", () => {
    asAdmin(false);
    const { container } = render(<AdminBackupCard />);
    expect(container.textContent).toBe("");
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("تنسيق الحجم: بايت وكيلوبايت وميغابايت", () => {
    expect(formatBackupBytes(512)).toBe("512 بايت");
    expect(formatBackupBytes(2048)).toBe("2.0 كيلوبايت");
    expect(formatBackupBytes(1_572_864)).toBe("1.5 ميغابايت");
  });
});
