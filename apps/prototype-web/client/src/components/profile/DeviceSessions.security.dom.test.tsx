/** @vitest-environment jsdom */
/**
 * أمر ما قبل الإطلاق — الجزء 4.6 (الواجهة — SYS-22/82/23): قسم جلسات
 * الأجهزة والسجل الأمني في ملف الحساب. ما يُختبر:
 *  - **وصف الجهاز (SYS-82):** كل جلسة تعرض وصفها المختصر من الخادم،
 *    والجلسة الأقدم بلا وصف تبقى بلا وصف مخترع.
 *  - **سحب جهاز واحد (SYS-22):** زر لكل جلسة — سحب الجهاز الآخر يستدعي
 *    DELETE بمعرّفه ويعيد القراءة فيختفي؛ وسحب الجلسة الحالية (الخادم
 *    أخلى الكوكي) يحوّل القسم إلى حالة الخروج ويستدعي onSignedOut.
 *  - **السجل الأمني (SYS-23):** الأحداث بأوصافها العربية (دخول/جهاز
 *    جديد/خروج) مع وصف الجهاز، وحالة الفشل الصادقة مع إعادة المحاولة.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { DeviceSessionsSection } from "@/components/profile/DeviceSessionsSection";
import { SecurityLogSection } from "@/components/profile/SecurityLogSection";

const serviceMocks = vi.hoisted(() => ({
  fetchDeviceSessions: vi.fn(),
  revokeDeviceSession: vi.fn(),
  signOutAllDevices: vi.fn(),
  signOutOtherDevices: vi.fn(),
  fetchSecurityLog: vi.fn(),
}));

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    ApiError: actual.ApiError,
    fetchDeviceSessions: serviceMocks.fetchDeviceSessions,
    revokeDeviceSession: serviceMocks.revokeDeviceSession,
    signOutAllDevices: serviceMocks.signOutAllDevices,
    signOutOtherDevices: serviceMocks.signOutOtherDevices,
    fetchSecurityLog: serviceMocks.fetchSecurityLog,
  };
});

const NOW = Date.parse("2026-12-22T10:00:00.000Z");

beforeEach(() => {
  serviceMocks.fetchDeviceSessions.mockReset();
  serviceMocks.revokeDeviceSession.mockReset();
  serviceMocks.signOutAllDevices.mockReset();
  serviceMocks.signOutOtherDevices.mockReset();
  serviceMocks.fetchSecurityLog.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("أمر ما قبل الإطلاق 4.6 — قسم جلسات الأجهزة (SYS-22/82)", () => {
  it("يعرض وصف كل جهاز، وسحب الجهاز الآخر يستدعي المسار ويعيد القراءة", async () => {
    serviceMocks.fetchDeviceSessions.mockResolvedValue([
      {
        id: "ses_current",
        createdAt: NOW,
        expiresAt: NOW + 1000,
        current: true,
        device: "Chrome · Windows",
      },
      {
        id: "ses_other",
        createdAt: NOW - 86400000,
        expiresAt: NOW + 1000,
        current: false,
        device: "Firefox · Linux",
      },
      {
        id: "ses_old",
        createdAt: NOW - 2 * 86400000,
        expiresAt: NOW + 1000,
        current: false,
        device: null,
      },
    ]);
    serviceMocks.revokeDeviceSession.mockResolvedValue({ current: false });
    render(<DeviceSessionsSection onSignedOut={() => undefined} />);

    expect(await screen.findByText("Chrome · Windows")).toBeDefined();
    expect(screen.getByText("Firefox · Linux")).toBeDefined();
    /* الجلسة الأقدم بلا وصف — لا وصف مخترع لها. */
    expect(screen.queryByText("جهاز غير معروف")).toBeNull();

    const user = userEvent.setup();
    /* زران للجهازين غير الحاليين — أول سحب يستهدف ses_other (الأحدث). */
    await user.click(screen.getAllByRole("button", { name: "إخراج هذا الجهاز" })[0]!);
    await waitFor(() => {
      expect(serviceMocks.revokeDeviceSession).toHaveBeenCalledWith("ses_other");
    });
    /* إعادة القراءة بعد السحب — القائمة تُجلب من جديد. */
    await waitFor(() => {
      expect(serviceMocks.fetchDeviceSessions.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("أمر دفعة السيرفر س2: زر «أخرج الأجهزة الأخرى كلها» يظهر حين توجد أجهزة أخرى، ويُبقي هذا الهاتف داخلاً ويعيد القراءة", async () => {
    serviceMocks.fetchDeviceSessions.mockResolvedValue([
      { id: "ses_current", createdAt: NOW, expiresAt: NOW + 1000, current: true, device: "Chrome · Windows" },
      { id: "ses_other", createdAt: NOW - 86400000, expiresAt: NOW + 1000, current: false, device: null },
    ]);
    serviceMocks.signOutOtherDevices.mockResolvedValue(1);
    const onSignedOut = vi.fn();
    render(<DeviceSessionsSection onSignedOut={onSignedOut} />);
    expect(await screen.findByText("Chrome · Windows")).toBeDefined();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "أخرج الأجهزة الأخرى كلها" }));
    await waitFor(() => expect(serviceMocks.signOutOtherDevices).toHaveBeenCalledTimes(1));
    /* هذا الهاتف يبقى داخلاً: لا خروج ولا onSignedOut، ويعاد قراءة القائمة. */
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(screen.queryByText(/تم تسجيل الخروج من كل الأجهزة/)).toBeNull();
    await waitFor(() => {
      expect(serviceMocks.fetchDeviceSessions.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    /* الزر القديم باقٍ كما هو. */
    expect(screen.getByRole("button", { name: "تسجيل الخروج من كل الأجهزة" })).toBeDefined();
  });

  it("أمر دفعة السيرفر س2: لا زر «أخرج الأجهزة الأخرى» حين توجد الجلسة الحالية وحدها", async () => {
    serviceMocks.fetchDeviceSessions.mockResolvedValue([
      { id: "ses_current", createdAt: NOW, expiresAt: NOW + 1000, current: true, device: null },
    ]);
    render(<DeviceSessionsSection onSignedOut={() => undefined} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "اخرج من هذا الجهاز" })).toBeDefined());
    expect(screen.queryByRole("button", { name: "أخرج الأجهزة الأخرى كلها" })).toBeNull();
  });

  it("سحب الجلسة الحالية يحوّل القسم إلى حالة الخروج ويستدعي onSignedOut", async () => {
    serviceMocks.fetchDeviceSessions.mockResolvedValue([
      { id: "ses_current", createdAt: NOW, expiresAt: NOW + 1000, current: true, device: "Safari · iOS" },
    ]);
    serviceMocks.revokeDeviceSession.mockResolvedValue({ current: true });
    const onSignedOut = vi.fn();
    render(<DeviceSessionsSection onSignedOut={onSignedOut} />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "اخرج من هذا الجهاز" }));
    await waitFor(() => {
      expect(onSignedOut).toHaveBeenCalled();
    });
    expect(
      await screen.findByText("تم تسجيل الخروج من كل الأجهزة — هذه الصفحة لم تعد ضمن جلسة نشطة."),
    ).toBeDefined();
  });
});

describe("أمر ما قبل الإطلاق 4.6 — قسم السجل الأمني (SYS-23)", () => {
  it("يعرض الأحداث الشخصية بأنواعها وأجهزتها، وحالة الفشل صادقة مع إعادة محاولة", async () => {
    /* فشل أول ثم نجاح بعد إعادة المحاولة. */
    serviceMocks.fetchSecurityLog.mockRejectedValueOnce(new Error("down")).mockResolvedValue([
      { kind: "new_device", at: NOW, device: "Firefox · Linux" },
      { kind: "signin", at: NOW - 3600_000, device: "Chrome · Windows" },
      { kind: "signout", at: NOW - 7200_000, device: null },
    ]);
    render(<SecurityLogSection />);

    expect(await screen.findByRole("alert")).toBeDefined();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "إعادة المحاولة" }));

    const section = await screen.findByTestId("security-log");
    expect(section.textContent).toContain("جهاز جديد");
    expect(section.textContent).toContain("Firefox · Linux");
    expect(section.textContent).toContain("دخول");
    expect(section.textContent).toContain("Chrome · Windows");
    expect(section.textContent).toContain("خروج");
    /* لا بريد ولا IP — الحقول الآمنة فقط. */
    expect(section.textContent).not.toContain("@");
  });
});
