/**
 * أمر دفعة السيرفر 30/12/2026 — س7: فحص `/api/health` بمحاولتين. قرار
 * المالك: محاولة أولى بمهلة 1.5 ثانية، ثم محاولة ثانية واحدة بمهلة 5
 * ثوانٍ، ثم 503. والمحاولة الأولى المتأخرة لا تترك خطأ غير معالج.
 *
 * القبول: قاعدة تتأخر 3 ثوانٍ ترجع 200. وقاعدة متعطلة ترجع 503 خلال 7
 * ثوانٍ. وقاعدة سريعة تُسأل مرة واحدة.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { health } from "../api/auth.ts";

function stubEnv(prepare: () => { first: () => Promise<unknown> }): Parameters<typeof health>[0] {
  return {
    DB: { prepare } as never,
    MEDIA: {} as never,
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
  } as never;
}

describe("س7 — فحص /api/health بمحاولتين", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("قاعدة سريعة: 200 وتُسأل مرة واحدة", async () => {
    let calls = 0;
    const response = await health(
      stubEnv(() => {
        calls += 1;
        return { first: () => Promise.resolve({ ok: 1 }) };
      }),
    );
    expect(response.status).toBe(200);
    expect(calls).toBe(1);
  });

  it("قاعدة تتأخر 3 ثوانٍ: المحاولة الثانية تنجح وترجع 200", async () => {
    let calls = 0;
    const started = Date.now();
    const response = await health(
      stubEnv(() => {
        calls += 1;
        /* الأولى تتجاوز مهلة 1.5 ثانية فتُترك، والثانية ترد بعد 3 ثوانٍ. */
        return { first: () => new Promise(resolve => setTimeout(() => resolve({ ok: 1 }), 3000)) };
      }),
    );
    expect(response.status).toBe(200);
    expect(calls).toBe(2);
    /* لم تنتظر المحاولة الأولى حتى النهاية قبل بدء الثانية (1.5 ثم ~3). */
    expect(Date.now() - started).toBeGreaterThanOrEqual(3000);
    expect(Date.now() - started).toBeLessThan(5000);
  }, 15_000);

  it("قاعدة متعطلة: 503 خلال 7 ثوانٍ", async () => {
    let calls = 0;
    const started = Date.now();
    const response = await health(
      stubEnv(() => {
        calls += 1;
        /* الأولى معلقة (تتجاوز 1.5) والثانية ترفض فوراً — 503 سريع ضمن 7. */
        return {
          first: () =>
            calls === 1 ? new Promise(() => undefined) : Promise.reject(new Error("down")),
        };
      }),
    );
    expect(response.status).toBe(503);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("db_unavailable");
    expect(Date.now() - started).toBeLessThan(7000);
    expect(calls).toBe(2);
  }, 15_000);

  it("المحاولة الأولى المتأخرة لا تترك خطأ غير معالج", async () => {
    const unhandled: unknown[] = [];
    const handler = (error: unknown): void => {
      unhandled.push(error);
    };
    process.on("unhandledRejection", handler);
    try {
      const response = await health(
        stubEnv(() => ({
          /* الأولى ترفض بعد تجاوز المهلة (لا أحد ينتظرها) — يجب ألا تظهر
           * كخطأ غير معالج. */
          first: () =>
            new Promise((_, reject) => setTimeout(() => reject(new Error("late rejection")), 2000)),
        })),
      );
      expect(response.status).toBe(503);
      /* ننتظر أكثر من تأخير الرفض المتأخر لالتقاط أي خطأ غير معالج. */
      await new Promise(resolve => setTimeout(resolve, 2500));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", handler);
    }
  }, 15_000);
});
