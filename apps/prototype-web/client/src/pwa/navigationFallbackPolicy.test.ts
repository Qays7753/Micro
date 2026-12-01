/** @vitest-environment jsdom */
/**
 * حادثة الإنتاج 2026-12-01 (زر الدخول): سياسة احتياطي تنقّل عامل الخدمة —
 * كل مسارات `/api` أرض الخادم حصرًا: لا يخدمها عامل الخدمة أبدًا فيمر
 * التنقّل الكامل (الدخول ورجوعه) إلى الشبكة. تُثبَّت الحدود بالمسارات
 * الحقيقية المرسومة في الإنتاج، لا بمرادفات مختصرة.
 */
import { describe, expect, it } from "vitest";
import {
  isServiceWorkerFallbackPath,
  SERVICE_WORKER_NAVIGATION_FALLBACK_ALLOWLIST,
} from "./navigationFallbackPolicy";

describe("سياسة احتياطي تنقّل عامل الخدمة (حادثة زر الدخول)", () => {
  it("مسارات الخدمة كلها مستثناة — تنقّل الدخول ورجوعه يمرّان إلى الخادم", () => {
    /* الزر يوجّه المتصفح تنقّلًا كاملًا إلى مسار الخادم — يجب أن يصل. */
    expect(isServiceWorkerFallbackPath("/api/auth/google/start")).toBe(false);
    /* رجوع Google (redirect_uri) تنقّل كامل أيضًا — يجب أن يصل كذلك. */
    expect(isServiceWorkerFallbackPath("/api/auth/google/callback")).toBe(false);
    /* بقية مسارات الخدمة المرسومة. */
    expect(isServiceWorkerFallbackPath("/api/auth/session")).toBe(false);
    expect(isServiceWorkerFallbackPath("/api/auth/signout")).toBe(false);
    expect(isServiceWorkerFallbackPath("/api/manage-v2/setup")).toBe(false);
    expect(isServiceWorkerFallbackPath("/api")).toBe(false);
  });

  it("مسارات الواجهة تُخدم من الاحتياطي كما كانت — تجربة دون اتصال سليمة", () => {
    expect(isServiceWorkerFallbackPath("/")).toBe(true);
    expect(isServiceWorkerFallbackPath("/settings")).toBe(true);
    expect(isServiceWorkerFallbackPath("/privacy")).toBe(true);
    expect(isServiceWorkerFallbackPath("/manage/tracker")).toBe(true);
    expect(isServiceWorkerFallbackPath("/tools/calculator")).toBe(true);
    expect(isServiceWorkerFallbackPath("/market")).toBe(true);
    expect(isServiceWorkerFallbackPath("/market/listing/lst_1")).toBe(true);
    expect(isServiceWorkerFallbackPath("/delivery/booking/new")).toBe(true);
    expect(isServiceWorkerFallbackPath("/ask")).toBe(true);
    expect(isServiceWorkerFallbackPath("/profile")).toBe(true);
  });

  it("الاستثناء القائم لأدوات التوليد باقٍ كما كان حرفيًا", () => {
    expect(isServiceWorkerFallbackPath("/__manus__/probe")).toBe(false);
  });

  it("مسار يشبه api لكنه ليس مسار خدمة يبقى مسار واجهة عاديًا", () => {
    expect(isServiceWorkerFallbackPath("/apiflow")).toBe(true);
    expect(isServiceWorkerFallbackPath("/market/api-like")).toBe(true);
  });

  it("قائمة واحدة قانونية — النمط مطابق للحرف في vite.config.ts عبر الاستيراد", () => {
    /* vite.config.ts يستورد هذه القائمة نفسها (لا نسخة ثانية تنجرف). */
    expect(SERVICE_WORKER_NAVIGATION_FALLBACK_ALLOWLIST.length).toBe(1);
    expect(String(SERVICE_WORKER_NAVIGATION_FALLBACK_ALLOWLIST[0])).toBe(
      String(/^\/(?!(__manus__|api($|\/)))/),
    );
  });
});
