/** @vitest-environment jsdom */
/* EXE-016 (NAV-003) — عقود الروابط العميقة على التطبيق الحقيقي (نمط R2):
 * المسار المجهول يفشل بأمان صادق، والرابط القديم الواضح (/review) يمر عبر
 * تحويله المحدود.
 *
 * M6.1 (المرحلة ٦ — جرد الحذف): عقود الروابط العميقة لمسارات النقد القديم
 * (/cash/distribute وdestinationWalletId وmode=cover) حُذفت مع صفحاتها
 * ومخدمها — الباقي هنا غطاء عقد التنقل الصادق للمسارات الحية. */
import "fake-indexeddb/auto";
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { createBrowserLocalStore } from "@/storage/local/createBrowserLocalStore";
import { ProfileService } from "@/application/profile/profileService";
import { PreferenceService } from "@/application/preferences/preferenceService";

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

async function seedSession() {
  const store = createBrowserLocalStore();
  const profiles = new ProfileService(store);
  const preferences = new PreferenceService(store);
  const saved = await profiles.create("ورشة الروابط");
  if (!saved.ok) throw new Error("profile save failed: " + saved.message);
  const themed = await preferences.save("light");
  if (!themed.ok) throw new Error("theme preference failed: " + themed.message);
}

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

beforeEach(async () => {
  vi.clearAllMocks();
  await seedSession();
});
afterEach(() => {
  cleanup();
  window.history.pushState({}, "", "/");
});
afterAll(() => {
  window.history.pushState({}, "", "/");
});

describe("EXE-016 — عقود الروابط العميقة على التطبيق الحقيقي", () => {
  it("المسار المجهول يفشل بأمان: NotFound بلا انفجار مع مخرج واحد واضح", async () => {
    navigateTo("/nope-not-a-route");
    await mountApp();
    expect(await screen.findByRole("heading", { name: "هذه الصفحة ليست جزءًا من هذا الإصدار" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "العودة إلى الرئيسية" })).toBeTruthy();
  });

  it("الرابط القديم الواضح /review يمر عبر توافقه المحدود إلى مالي", async () => {
    navigateTo("/review");
    await mountApp();
    /* بوابة الدخول (OPS-011 — البرومبت الموحّد الجزء 2، 2026-12-01): التحويل
     * القديم نفسه باقٍ حرفيًا إلى /finance، لكن أسطح مانج الآن خلف بوابة
     * الجلسة — بلا خادم جلسة في الاختبار تعرض البوابة فشل تحققها الصادق
     * (S12/F-15) بدل صفحة المالية؛ عقد الرابط هو التحويل لا الرسم. */
    expect(await screen.findByTestId("network-session-gate-failed")).toBeTruthy();
    expect(window.location.pathname).toBe("/finance");
  });
});
