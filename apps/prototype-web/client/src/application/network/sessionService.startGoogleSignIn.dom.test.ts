/** @vitest-environment jsdom */
/**
 * حادثة الإنتاج 2026-12-01 (زر الدخول ما وصل للسيرفر): عقد الدخول الحرفي —
 * startGoogleSignIn يوجّه المتصفح تنقّلًا كاملًا (window.location.assign) إلى
 * مسار الخادم `/api/auth/google/start` مع وجهة رجوع داخلية آمنة — لا تنقّل
 * داخلي داخل الموجّه أبدًا (هو ما كان يقتل الوصول للخادم لو حصل).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startGoogleSignIn } from "./sessionService";

const assignMock = vi.fn();

beforeEach(() => {
  assignMock.mockClear();
  Object.defineProperty(window, "location", {
    value: { ...window.location, assign: assignMock },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("startGoogleSignIn — عقد التنقّل الكامل إلى الخادم", () => {
  it("تنقّل كامل (window.location.assign) إلى /api/auth/google/start مع returnTo", () => {
    startGoogleSignIn("/");
    expect(assignMock).toHaveBeenCalledTimes(1);
    expect(assignMock).toHaveBeenCalledWith("/api/auth/google/start?returnTo=%2F");
  });

  it("وجهة رجوع داخلية عميقة تُمرَّر كما هي بعد ترميزها", () => {
    startGoogleSignIn("/manage/tracker");
    expect(assignMock).toHaveBeenCalledWith("/api/auth/google/start?returnTo=%2Fmanage%2Ftracker");
  });

  it('الوجهات الخارجية وغير الداخلية تُقهر إلى "/" — لا فتح خارجي ولا open redirect', () => {
    startGoogleSignIn("https://evil.example.test/phish");
    startGoogleSignIn("//evil.example.test");
    startGoogleSignIn("");
    expect(assignMock).toHaveBeenNthCalledWith(1, "/api/auth/google/start?returnTo=%2F");
    expect(assignMock).toHaveBeenNthCalledWith(2, "/api/auth/google/start?returnTo=%2F");
    expect(assignMock).toHaveBeenNthCalledWith(3, "/api/auth/google/start?returnTo=%2F");
  });
});
