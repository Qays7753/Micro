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
    const response = await health(
      stubEnv(() => ({
        first: () => new Promise(() => undefined) /* لا يرد أبدًا — قاعدة معلقة */,
      })),
    );
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("db_unavailable");
  });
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
