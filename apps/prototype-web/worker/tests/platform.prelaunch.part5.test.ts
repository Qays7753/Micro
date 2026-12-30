/**
 * أمر ما قبل الإطلاق — الجزء 5.1 (صحة وسجلات — SYS-34 وامتداده). ما يُختبر:
 *  - **فحص القاعدة في health**: SELECT 1 حيًا يمر (الحالة الحالية كما هي)؛
 *    وفشل الاستعلام أو تجاوز الحد الزمني → 503 db_unavailable بلا أي
 *    تفاصيل (لا نص خطأ ولا بنية).
 *  - **الفشل غير المعالج يُسجَّل بمعرّف**: مسار يرمي خطأ خامًا → 500
 *    internal_error بمعرّف عشوائي يعود للعميل، وسطر السجل يحمل المعرّف
 *    والمسار واسم الخطأ حصرًا — لا رسالة خام ولا حمولة ولا بيانات شخصية.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRouter, type RouteContext } from "../router.ts";
import { health } from "../api/auth.ts";

function stubEnv(dbPrepare: () => { first: () => Promise<unknown> }): Parameters<typeof health>[0] {
  return {
    DB: { prepare: () => dbPrepare() } as never,
    MEDIA: {} as never,
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
  } as never;
}

function routeContext(pathAndQuery: string): Omit<RouteContext, "params"> {
  const url = new URL(`https://micro.test${pathAndQuery}`);
  return {
    request: new Request(url.toString(), { method: "GET" }),
    url,
    env: {} as RouteContext["env"],
  };
}

describe("أمر ما قبل الإطلاق 5.1 — صحة health وفحص القاعدة (SYS-34)", () => {
  it("قاعدة حية: الحالة كما هي (200 ok)", async () => {
    const response = await health(stubEnv(() => ({ first: () => Promise.resolve({ ok: 1 }) })));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; ready: boolean };
    expect(body.status).toBe("ok");
    expect(body.ready).toBe(true);
  });

  it("فشل الاستعلام: 503 db_unavailable بلا أي تفاصيل", async () => {
    const response = await health(
      stubEnv(() => ({
        first: () => Promise.reject(new Error("connection refused: secret-hint")),
      })),
    );
    expect(response.status).toBe(503);
    /* النسخ قبل الاستهلاك: لا clone بعد قراءة الجسم — والفحص أن الجسم
     * الخام نفسه لا يحمل أي تفاصيل (لا بنية الخطأ ولا نصه). */
    const rawPromise = response.clone().text();
    const body = (await response.json()) as { error: { code: string; details?: unknown } };
    expect(body.error.code).toBe("db_unavailable");
    expect(body.error.details === null || body.error.details === undefined).toBe(true);
    const raw = await rawPromise;
    expect(raw).not.toContain("secret-hint");
  });

  it("تجاوز الحد الزمني: 503 db_unavailable (قاعدة متعطلة لا تعلّق النبضة)", async () => {
    /* مهلة الاختبار رُفعت إلى 15 ثانية (أمر دفعة السيرفر 30/12/2026 — س7):
     * الفحص صار محاولتين (1.5 ثم 5 ثوانٍ) فالقاعدة المعلقة ترجع 503 بعد
     * ~6.5 ثانية (ضمن قبول الأمر: «قاعدة متعطلة ترجع 503 خلال 7 ثوانٍ») —
     * كان الاختبار ينتهي خلال 1.5 ثانية بالمحاولة الواحدة القديمة. */
    const response = await health(
      stubEnv(() => ({
        first: () => new Promise(() => undefined) /* لا يرد أبدًا — قاعدة معلقة */,
      })),
    );
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("db_unavailable");
  }, 15_000);
});

describe("أمر ما قبل الإطلاق 5.1 — تسجيل الفشل غير المعالج بمعرّف (امتداد SYS-34)", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it("خطأ خام: 500 بمعرّف يعود للعميل، والسطر المعرّف والمسار واسم الخطأ فقط", async () => {
    const router = new ApiRouter();
    router.get("api/pl51-boom", () => {
      throw new Error("boom with secret-payload");
    });
    const result = await router.dispatch(routeContext("/api/pl51-boom?token=private"));
    expect(result.status).toBe(500);
    const body = JSON.parse(await result.text()) as {
      error: { code: string; details: { reason: string; errorId?: string } };
    };
    expect(body.error.code).toBe("internal_error");
    expect(body.error.details.reason).toBe("unhandled");
    expect(typeof body.error.details.errorId).toBe("string");
    expect(body.error.details.errorId!.length).toBeGreaterThan(0);

    /* سطر السجل: المعرّف والمسار (بلا الاستعلام!) واسم الخطأ فقط — لا
     * رسالة خام ولا حمولة ولا بيانات شخصية. */
    expect(logSpy).toHaveBeenCalledTimes(1);
    const line = String(logSpy.mock.calls[0]![0]);
    expect(line).toContain(`id=${body.error.details.errorId}`);
    expect(line).toContain("path=/api/pl51-boom");
    expect(line).toContain("name=Error");
    expect(line).not.toContain("boom with secret-payload");
    expect(line).not.toContain("token=private");
  });

  it("HttpError كما هي: تمرير الحالة والتفاصيل بلا سجل خطأ", async () => {
    const router = new ApiRouter();
    router.get("api/pl51-http", () => {
      const error = new Error("conflict") as Error & { status: number; code: string; details: unknown };
      error.status = 409;
      error.code = "conflict";
      error.details = { reason: "test" };
      throw error;
    });
    /* HttpError الحقيقي يُنشأ من http.ts — نستعمله هنا مباشرة. */
    const { HttpError } = await import("../http.ts");
    router.get("api/pl51-http2", () => {
      throw new HttpError(409, "conflict", { reason: "test" });
    });
    const result = await router.dispatch(routeContext("/api/pl51-http2"));
    expect(result.status).toBe(409);
    expect(logSpy).not.toHaveBeenCalled();
  });
});

/* ═══ أمر ما قبل الإطلاق 5.3 + 5.4 — النبضة المجدولة وأصل الدخول ═══ */

describe("أمر ما قبل الإطلاق 5.3 — النبضة المجدولة (امتداد SYS-34)", () => {
  it("runScheduledTask: المهمة الناجلة ترجع قيمتها، والفاشلة معرّفًا بلا رسالة خام", async () => {
    const { runScheduledTask } = await import("../api/scheduledRun.ts");
    const okTask = await runScheduledTask("probe-ok", async () => 42);
    expect(okTask).toEqual({ ok: true, value: 42 });

    const logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const failed = await runScheduledTask("probe-boom", async () => {
        throw new Error("secret-payload-here");
      });
      expect(failed.ok).toBe(false);
      if (!failed.ok) {
        expect(failed.error).toContain("probe-boom:");
        expect(failed.error).not.toContain("secret-payload-here");
      }
      expect(logSpy).toHaveBeenCalledTimes(1);
      const line = String(logSpy.mock.calls[0]![0]);
      expect(line).toContain("scheduled task probe-boom failed id=");
      expect(line).toContain("name=Error");
      expect(line).not.toContain("secret-payload-here");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("حد معدل المسار: 60/دقيقة فوق فحص التوكن — والعدّ المسبق يقيده فورًا", async () => {
    const { startWorker, rawDb } = await import("./harness.ts");
    const { minuteBucket } = await import("../ratelimit.ts");
    const TOKEN = "tok-53-rate";
    const PATH = "/api/internal/delivery-v2/scheduled/run";
    const worker = await startWorker({ bindings: { SCHEDULED_RUN_TOKEN: TOKEN } });
    try {
      /* التوكن أولاً: بلا رأس 401 قبل أي استهلاك للحد. */
      const noToken = await worker.fetch(PATH, { method: "POST", headers: { "x-micro-api": "1" } });
      expect(noToken.status).toBe(401);

      /* عدّ النافذة مسبقًا إلى السقف نفسه (٦٠) بدل ٦١ نداء متتابعًا بطيئًا —
       * نفس صيغة الدلو والنافذة في ratelimit.ts حرفيًا؛ النداء التالي هو
       * الحادي والستون فيقرأ 429 (توكن صحيح بعد الفحص). */
      const db = await rawDb(worker);
      const now = Date.now();
      const bucket = minuteBucket("scheduled-internal", "global", now);
      const windowStart = Math.floor(now / (60 * 1000)) * (60 * 1000);
      await db
        .prepare("INSERT INTO rate_counter (bucket, window_start, count) VALUES (?, ?, 60)")
        .bind(bucket, windowStart)
        .run();
      const throttled = await worker.fetch(PATH, {
        method: "POST",
        headers: { "x-micro-api": "1", "x-scheduled-token": TOKEN },
      });
      expect(throttled.status).toBe(429);
      const throttledBody = (await throttled.json()) as { error: { code: string } };
      expect(throttledBody.error.code).toBe("too_many_requests");
    } finally {
      await worker.close();
    }
  });
});

describe("أمر ما قبل الإطلاق 5.4 — أصل redirect الدخول (SYS-89)", () => {
  it("PUBLIC_ORIGIN مضبوطًا: redirect_uri يحمله، وبدونه url.origin كما هو", async () => {
    const { startWorker } = await import("./harness.ts");
    const worker = await startWorker({
      bindings: {
        GOOGLE_CLIENT_ID: "test-client-id",
        GOOGLE_CLIENT_SECRET: "test-secret",
        PUBLIC_ORIGIN: "https://login.example.org",
      },
    });
    try {
      const start = await worker.fetch("/api/auth/google/start?returnTo=/");
      expect(start.status).toBe(302);
      const location = new URL(start.headers.get("location") ?? "");
      const redirectUri = new URL(location.searchParams.get("redirect_uri") ?? "").origin;
      expect(redirectUri).toBe("https://login.example.org");
    } finally {
      await worker.close();
    }

    const workerDefault = await startWorker({
      bindings: { GOOGLE_CLIENT_ID: "test-client-id", GOOGLE_CLIENT_SECRET: "test-secret" },
    });
    try {
      const start = await workerDefault.fetch("/api/auth/google/start?returnTo=/");
      expect(start.status).toBe(302);
      const location = new URL(start.headers.get("location") ?? "");
      const redirectUri = new URL(location.searchParams.get("redirect_uri") ?? "").origin;
      expect(redirectUri).toBe(new URL(workerDefault.origin).origin);
    } finally {
      await workerDefault.close();
    }
  });
});
