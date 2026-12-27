/** @vitest-environment jsdom */
/**
 * لوحة الإدارة — الخطوة 3 (أ.2.3): على التطبيق الحقيقي الكامل بحساب إدارة
 * موثّق (جلسة مُحاكاة عند حد الخدمة نفسه): الإدارة تُعاد من أي مسار عادي
 * إلى /admin والإطار يظهر بلا شريط مستخدم، وتصل إلى /market/review
 * و/v2/admin/delivery بلا تحويل (المستثنى من التحويل حتى الخطوة 4)،
 * والحساب العادي الذي يفتح /admin يرى الرفض الصادق.
 */
import "fake-indexeddb/auto";
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";

const appNetworkMocks = vi.hoisted(() => ({
  fetchSession: vi.fn(),
  apiFetch: vi.fn(),
}));

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    fetchSession: appNetworkMocks.fetchSession,
    apiFetch: appNetworkMocks.apiFetch,
  };
});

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
  appNetworkMocks.apiFetch.mockRejectedValue(new Error("network unavailable in jsdom"));
});

afterEach(() => {
  cleanup();
});

afterAll(() => {
  window.history.pushState({}, "", "/");
});

describe("الخطوة 3 — الوصول (أ.2.3/أ.2.4) على التطبيق الحقيقي", () => {
  it("الإدارة تُعاد من مسار عادي (/settings) إلى /admin والإطار يظهر بلا شريط مستخدم", async () => {
    appNetworkMocks.fetchSession.mockResolvedValue({
      authenticated: true,
      isAdmin: true,
      identity: { email: "admin@example.test", displayName: "قيس" },
    });
    navigateTo("/settings");
    await mountApp();
    expect(await screen.findByText("Micro · الإدارة", {}, { timeout: 4000 })).toBeTruthy();
    expect(window.location.pathname).toBe("/admin");
    expect(screen.getByTestId("admin-sidebar")).toBeTruthy();
    expect(screen.queryByTestId("micro-logo-menu-button")).toBeNull();
  });

  it("الموجة 8 (الخطوة 1): /market/review إحالة دائمة إلى تبويب الإعلانات من الشاشة الجديدة", async () => {
    appNetworkMocks.fetchSession.mockResolvedValue({
      authenticated: true,
      isAdmin: true,
      identity: { email: "admin@example.test", displayName: "قيس" },
    });
    navigateTo("/market/review");
    await mountApp();
    /* المسار القديم يعمل: الشاشة القديمة حُذفت (الموجة 8) فالإحالة الدائمة
     * تفتح الشاشة الجديدة /admin/market بتبويب الإعلانات داخل الإطار —
     * فتح الرابط مباشرة وتحديث الصفحة يعطيان الصفحة الصحيحة. */
    expect(await screen.findByText("Micro · الإدارة", {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() =>
      expect(window.location.pathname + window.location.search).toBe("/admin/market?tab=listings"),
    );
  });

  it("حساب الإدارة يفتح /v2/admin/delivery فيُحوَّل إلى نظيره داخل الإطار (أ.13 — الخطوة 4)", async () => {
    appNetworkMocks.fetchSession.mockResolvedValue({
      authenticated: true,
      isAdmin: true,
      identity: { email: "admin@example.test", displayName: "قيس" },
    });
    navigateTo("/v2/admin/delivery");
    await mountApp();
    /* المسار القديم يعمل ويحوّل المدير إلى /admin/delivery داخل الإطار —
     * وبلا بوابة المفتاح (أ.9: الإدارة لا تمر على مفاتيح ميزات
     * المستخدمين). */
    expect(await screen.findByText("Micro · الإدارة", {}, { timeout: 4000 })).toBeTruthy();
    expect(window.location.pathname).toBe("/admin/delivery");
    expect(screen.getByTestId("admin-sidebar")).toBeTruthy();
  });

  it("الحساب العادي يفتح /admin فيرى الرفض الصادق (أ.2.4)", async () => {
    appNetworkMocks.fetchSession.mockResolvedValue({
      authenticated: true,
      isAdmin: false,
      identity: { email: "user@example.test", displayName: "مستخدم" },
    });
    navigateTo("/admin");
    await mountApp();
    expect(await screen.findByTestId("admin-access-refusal", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("هذا الحساب ليس حساب إدارة.")).toBeTruthy();
    expect(screen.getByTestId("admin-back-to-micro")).toBeTruthy();
  });
});
