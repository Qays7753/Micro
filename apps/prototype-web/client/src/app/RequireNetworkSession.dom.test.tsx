/** @vitest-environment jsdom */
/*
 * بوابة الدخول على مستوى التطبيق (أمر المالك — البرومبت الموحّد 2026-12-01،
 * الجزء 2): فحوص DOM للحالات الأربع الصادقة لبوابة الجلسة — التحميل، فشل
 * التحقق (ليس «غير مسجّل» — S12/F-15: الانقطاع لا يتحول إلى شاشة دخول)،
 * الزائر (زر Google + سطر الموافقة بلا checkbox ولا أي تخزين)، والمسجّل
 * (الطفل يُرسم). الخدمة محاكاة عند حد الشبكة نفسها (@/application/network)
 * وسلوك startGoogleSignIn المحروس باختباراته لا يُعاد اختباره هنا — يُثبت
 * فقط تمرير وجهة الرجوع الحالية (الموقع الحالي) كما هي.
 */
import React, { type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requireSession } from "@/app/RequireNetworkSession";

const wouterMocks = vi.hoisted(() => ({ location: "/manage/tracker", navigate: vi.fn() }));
vi.mock("wouter", async () => {
  const ReactModule = await import("react");
  return {
    useLocation: () => [wouterMocks.location, wouterMocks.navigate],
    Link: ({ href, className, children }: { href: string; className?: string; children: ReactNode }) =>
      ReactModule.createElement("a", { className, "data-testid": "privacy-link", href }, children),
  };
});

const networkMock = vi.hoisted(() => ({
  sessionResponse: Promise.resolve<{ authenticated: boolean }>({ authenticated: false }),
  startGoogleSignIn: vi.fn(),
}));

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  /* M-01 (تصليح خ3-كشف): ApiError الحقيقي ضروري — منطق المكان الواحد
   * (networkSessionFetch) يفحص error instanceof ApiError عند فشل الجلب،
   * وكانت المحاكاة بلا تصدير له فيرمي خطأ المحاكئ داخل معالج الإعادتين
   * فيموت الاختبار بمهلة بدل إثبات إعادة المحاولة؛ التوكييدات كما هي. */
  return {
    ...actual,
    fetchSession: vi.fn(() => networkMock.sessionResponse),
    startGoogleSignIn: networkMock.startGoogleSignIn,
    signOut: vi.fn(async () => {}),
  };
});

function Probe() {
  return <section data-testid="protected-child">محتوى محمي</section>;
}

const GatedProbe = requireSession(Probe);

beforeEach(() => {
  vi.clearAllMocks();
  networkMock.sessionResponse = Promise.resolve({ authenticated: false });
});

afterEach(() => {
  cleanup();
});

describe("NetworkSessionGate — الحالات الصادقة الأربع", () => {
  it("التحميل: الطفل لا يُرسم قبل حسم الجلسة، ولا شاشة دخول مبكرة", () => {
    networkMock.sessionResponse = new Promise(() => {});
    render(<GatedProbe />);
    expect(screen.getByText("جارٍ التحقق من الجلسة…")).toBeTruthy();
    expect(screen.queryByTestId("protected-child")).toBeNull();
    expect(screen.queryByTestId("network-session-gate")).toBeNull();
  });

  it("6.8 (SYS-57/59): «لاحقًا» للزائر — تنقل إلى السوق العام بلا إقفال", async () => {
    render(<GatedProbe />);
    expect(await screen.findByTestId("network-session-gate")).toBeTruthy();
    expect(screen.getByRole("button", { name: "لاحقًا" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "لاحقًا" }));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/market");
  });

  it("الزائر: زر Google + سطر الموافقة برابط /privacy — لا checkbox ولا أي تخزين", async () => {
    render(<GatedProbe />);
    expect(await screen.findByTestId("network-session-gate")).toBeTruthy();
    expect(screen.getByText("يتطلب هذا القسم تسجيل الدخول")).toBeTruthy();
    expect(screen.getByRole("button", { name: "الدخول عبر Google" })).toBeTruthy();
    expect(screen.queryByTestId("protected-child")).toBeNull();
    /* سطر الموافقة: نص حرفي + رابط سياسة الخصوصية إلى /privacy تحته. */
    expect(screen.getByText("بتسجيل دخولك، فإنك توافق على", { exact: false })).toBeTruthy();
    const privacyLink = screen.getByTestId("privacy-link");
    expect(privacyLink.getAttribute("href")).toBe("/privacy");
    expect(privacyLink.textContent).toBe("سياسة الخصوصية");
    /* لا checkbox ولا أي تخزين للموافقة — نص ورابط فقط. */
    expect(document.querySelector("input[type=checkbox]")).toBeNull();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("الزائر: زر الدخول يمرر الموقع الحالي وجهةَ رجوع كما هي", async () => {
    render(<GatedProbe />);
    const signInButton = await screen.findByRole("button", { name: "الدخول عبر Google" });
    fireEvent.click(signInButton);
    expect(networkMock.startGoogleSignIn).toHaveBeenCalledTimes(1);
    expect(networkMock.startGoogleSignIn).toHaveBeenCalledWith("/manage/tracker");
  });

  it("المسجّل: الطفل يُرسم كاملًا ولا شاشة دخول", async () => {
    networkMock.sessionResponse = Promise.resolve({
      authenticated: true,
      identity: { email: "owner@example.test", displayName: "Owner" },
    });
    render(<GatedProbe />);
    expect(await screen.findByTestId("protected-child")).toBeTruthy();
    expect(screen.queryByTestId("network-session-gate")).toBeNull();
  });

  it("فشل التحقق ليس «غير مسجّل»: إعادة محاولة صادقة بلا زر دخول، ثم النجاح يرسم الطفل", async () => {
    /* M-01: منطق المكان الواحد يعيد المحاولة مرتين (500+1500مللي) قبل
     * إعلان الفشل — مهلة الانتظار هنا تسع الإعادتين (نحو ثانيتين). */
    networkMock.sessionResponse = Promise.reject(new TypeError("network down"));
    render(<GatedProbe />);
    expect(await screen.findByTestId("network-session-gate-failed", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("تعذّر الوصول إلى الخدمة الآن");
    expect(screen.getByRole("button", { name: "إعادة المحاولة" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "الدخول عبر Google" })).toBeNull();
    expect(screen.queryByTestId("protected-child")).toBeNull();
    /* إعادة المحاولة بعد عودة الاتصال تحسم الجلسة وتفتح الطفل. */
    networkMock.sessionResponse = Promise.resolve({
      authenticated: true,
      identity: { email: "owner@example.test", displayName: "Owner" },
    });
    fireEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
    await waitFor(() => {
      expect(screen.getByTestId("protected-child")).toBeTruthy();
    });
  });
});
