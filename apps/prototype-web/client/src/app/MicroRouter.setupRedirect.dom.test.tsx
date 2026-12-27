/** @vitest-environment jsdom */
/**
 * قرار المالك (2026-12-01 — إزالة شاشة /setup): التركيب الكامل على التطبيق
 * الحقيقي — مستخدم جديد كاملًا (بلا تخزين محلي وبلا جلسة) أول ما يفتح "/"
 * يرى بوابة الدخول أولًا (لا /setup في أي نقطة)، وأي رابط قديم إلى /setup
 * يُحوَّل إلى "/"، وزر الدخول يوجَّه عبر startGoogleSignIn بوجهة الرجوع.
 */
import "fake-indexeddb/auto";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";

/* حدود الشبكة محاكاة عند حد الخدمة نفسه — جلسة ضيف ثابتة هنا. */
const networkMock = vi.hoisted(() => ({
  startGoogleSignIn: vi.fn(),
}));
vi.mock("@/application/network", () => ({
  fetchSession: vi.fn(async () => ({ authenticated: false })),
  startGoogleSignIn: networkMock.startGoogleSignIn,
  signOut: vi.fn(async () => {}),
}));

/* jsdom يفتقر إلى matchMedia (يستخدمه ThemeContext ومطابقة التقليل الحركي). */
beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

function navigateTo(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

async function mountApp() {
  const utils = render(<App />);
  await waitFor(
    () => {
      /* #52 (المرحلة 2-ج): نص الإقلاع المعتمد بلا «المحلي». */
      expect(screen.queryByText("جارٍ فتح مشروعك…")).toBeNull();
    },
    { timeout: 4000 },
  );
  return utils;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

afterAll(() => {
  window.history.pushState({}, "", "/");
});

describe("مستخدم جديد كاملًا — أول شاشة هي بوابة الدخول، لا شاشة إعداد إطلاقًا", () => {
  it('فتح "/": بوابة الدخول أولًا — لا "إعداد مشروعك" ولا "تأسيس محلي" في أي نقطة', async () => {
    navigateTo("/");
    await mountApp();
    /* بوابة الدخول (الجزء 2) تظهر داخل الشل — أول شاشة حقيقية للمستخدم الجديد. */
    expect(await screen.findByTestId("network-session-gate")).toBeTruthy();
    expect(screen.getByRole("button", { name: "الدخول عبر Google" })).toBeTruthy();
    /* لا أثر لشاشة الإعداد القديمة أبدًا — لا عنوانها ولا أزرارها. */
    expect(screen.queryByText("إعداد مشروعك")).toBeNull();
    expect(screen.queryByText("تأسيس محلي")).toBeNull();
    expect(screen.queryByText("احفظ وابدأ")).toBeNull();
    expect(screen.queryByText("استعادة نسخة احتياطية")).toBeNull();
    /* الموقع بقي في البداية — لا تحويل إلى /setup في أي لحظة. */
    expect(window.location.pathname).toBe("/");
  });

  it("زر الدخول في المسار الجديد: التنقّل الكامل عبر startGoogleSignIn بوجهة الرجوع الحالية", async () => {
    navigateTo("/");
    await mountApp();
    const signInButton = await screen.findByRole("button", { name: "الدخول عبر Google" });
    fireEvent.click(signInButton);
    expect(networkMock.startGoogleSignIn).toHaveBeenCalledTimes(1);
    expect(networkMock.startGoogleSignIn).toHaveBeenCalledWith("/");
  });

  it('رابط قديم محفوظ إلى "/setup": يُحوَّل إلى "/" وبوابة الدخول — لا شاشة إعداد', async () => {
    navigateTo("/setup");
    await mountApp();
    /* التحويل الفوري: الموقع ينتهي إلى "/" والشاشة بوابة الدخول. */
    await waitFor(() => {
      expect(window.location.pathname).toBe("/");
    });
    expect(await screen.findByTestId("network-session-gate")).toBeTruthy();
    expect(screen.queryByText("إعداد مشروعك")).toBeNull();
    expect(screen.queryByText("تأسيس محلي")).toBeNull();
  });
});
