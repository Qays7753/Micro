/** @vitest-environment jsdom */
/**
 * ح3 (أمر المالك pre-trial-hardening — 28/12/2026): وحدة إرسال أعطال
 * الشاشات — الحمولة الخمسة حصراً بلا رسالة ولا أثر ولا رابط كامل ولا
 * هوية؛ مرة واحدة لكل عطل في الفتحة وبحد 10 في الفتحة؛ بلا إرسال في
 * بيئة الاختبار والتطوير (هوية البناء المحلية)؛ أخطاء إضافات المتصفح
 * (أول إطار ليس من ملفات التطبيق) تُتجاهل؛ ومستمعا الإقلاع يصنّفان.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* هوية البناء قابلة للتبديل: القيمة الحقيقية تُرسل، والمحلية تمنع. */
const identityState = { identity: "0123456789abcdef0123456789abcdef01234567" };
vi.mock("@/application/identity/buildIdentity", () => ({
  LOCAL_DEV_APP_IDENTITY: "micro-local-dev",
  get appIdentity() {
    return identityState.identity;
  },
}));

type CrashReporterModule = typeof import("./crashReporter");

async function freshModule(): Promise<CrashReporterModule> {
  vi.resetModules();
  return (await import("./crashReporter")) as CrashReporterModule;
}

/** رصد تسجيلات مستمعي الإقلاع ثم إزالتها بعد الاختبار — jsdom تشارك window
 * بين الاختبارات فتتراكم مستمعات الوحدات المتكررة وتكرر البلاغات. */
function trackedListenerInstall(): () => void {
  const registrations: Array<{ type: string; listener: EventListener; capture: boolean }> = [];
  const original = window.addEventListener.bind(window);
  const spy = vi.spyOn(window, "addEventListener");
  spy.mockImplementation(
    (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      const capture = options === true || (typeof options === "object" && options?.capture === true);
      if (typeof listener === "function") registrations.push({ type, listener, capture });
      return original(type, listener, options);
    },
  );
  return () => {
    for (const { type, listener, capture } of registrations)
      window.removeEventListener(type, listener, capture);
    registrations.length = 0;
    spy.mockRestore();
  };
}

let fetchCalls: { url: string; init: RequestInit }[] = [];

beforeEach(() => {
  fetchCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string, init: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    ),
  );
  (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(
    async (url: string, init: RequestInit) => {
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  identityState.identity = "0123456789abcdef0123456789abcdef01234567";
});

/** صنع خطأ بأثر مُحكم — القلب النصي للأثر كله، والنوع من الباني. */
function errorWithStack(
  stack: string,
  error: Error = new TypeError("خطأ حساس: أحمد دفع 25 ديناراً من حسابه"),
): Error {
  error.stack = stack;
  return error;
}

describe("ح3: وحدة إرسال أعطال الشاشات (crashReporter)", () => {
  it("الحمولة الخمسة حصراً — لا رسالة ولا أثر ولا رابط ولا هوية", async () => {
    const { reportClientCrash } = await freshModule();
    const error = errorWithStack(
      `TypeError: خطأ حساس: أحمد دفع 25 ديناراً\n    at Bomb (http://localhost:3000/assets/ErrorBoundary-abc123.js:42:7)\n    at next (http://localhost:3000/assets/main-def.js:1:1)`,
    );
    reportClientCrash("render_crash", error);
    await Promise.resolve();
    expect(fetchCalls.length).toBe(1);
    const body = JSON.parse(String(fetchCalls[0]!.init.body)) as Record<string, string>;
    expect(Object.keys(body).sort()).toEqual(["appVersion", "code", "errorType", "location", "screen"]);
    expect(body).toEqual({
      code: "render_crash",
      errorType: "TypeError",
      screen: "/",
      appVersion: "0123456789abcdef0123456789abcdef01234567",
      location: "ErrorBoundary-abc123.js:42:7",
    });
    /* الممنوعات حرفياً: نص الرسالة وأثر المكدس والرابط الكامل واسم المستخدم
     * والمبلغ — لا شيء منها في الطلب إطلاقاً. */
    const sent = String(fetchCalls[0]!.init.body);
    expect(sent).not.toContain("أحمد");
    expect(sent).not.toContain("دينار");
    expect(sent).not.toContain("orders/17");
    expect(sent).not.toContain("?q=");
    expect(sent).not.toContain("main-def.js");
  });

  it("العطل نفسه مرة واحدة في الفتحة، وبحد 10 إرسالات مختلفة في الفتحة", async () => {
    const { reportClientCrash } = await freshModule();
    const error = errorWithStack("TypeError: x\n    at http://localhost:3000/assets/A.js:1:1");
    reportClientCrash("render_crash", error);
    reportClientCrash("render_crash", error);
    expect(fetchCalls.length).toBe(1);
    /* 12 عطلاً مختلفة: الأول (أعلاه) + 9 منها = 10 تُرسل؛ والباقي لا. */
    for (let index = 0; index < 12; index += 1) {
      reportClientCrash(
        "uncaught_error",
        errorWithStack(`TypeError: ${index}\n    at http://localhost:3000/assets/F${index}.js:1:1`),
      );
    }
    expect(fetchCalls.length).toBe(10);
  });

  it("لا إرسال في بيئة الاختبار والتطوير (هوية البناء المحلية)", async () => {
    identityState.identity = "micro-local-dev";
    const { reportClientCrash } = await freshModule();
    reportClientCrash(
      "render_crash",
      errorWithStack("TypeError: x\n    at http://localhost:3000/assets/A.js:1:1"),
    );
    expect(fetchCalls.length).toBe(0);
  });

  it("أخطاء إضافات المتصفح تُتجاهل — أول إطار ليس من ملفات التطبيق", async () => {
    const { reportClientCrash } = await freshModule();
    reportClientCrash(
      "uncaught_error",
      errorWithStack(
        `TypeError: x\n    at chrome-extension://abcdef/content.js:1:1\n    at http://localhost:3000/assets/App.js:2:2`,
      ),
    );
    expect(fetchCalls.length).toBe(0);
  });

  it("النوع خارج القائمة يُرسَل «other» — والموضع الفارغ يبقى فارغاً", async () => {
    const { reportClientCrash } = await freshModule();
    const weird = new Error("x") as Error & { name: string };
    weird.name = "SomeCustomError";
    weird.stack = "SomeCustomError: x\n    at http://localhost:3000/assets/A.js:3:4";
    reportClientCrash("uncaught_error", weird);
    /* بلا أثر أصلاً (chunk_load_failed مثلاً): الموضع فارغ. */
    reportClientCrash("chunk_load_failed", null);
    await Promise.resolve();
    expect(fetchCalls.length).toBe(2);
    const first = JSON.parse(String(fetchCalls[0]!.init.body)) as Record<string, string>;
    expect(first.errorType).toBe("other");
    expect(first.location).toBe("A.js:3:4");
    const second = JSON.parse(String(fetchCalls[1]!.init.body)) as Record<string, string>;
    expect(second.location).toBe("");
  });

  it("فشل الإرسال صامت: لا رمي ولا إعادة محاولة", async () => {
    (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      throw new TypeError("network down");
    });
    const { reportClientCrash } = await freshModule();
    expect(() =>
      reportClientCrash(
        "render_crash",
        errorWithStack("TypeError: x\n    at http://localhost:3000/assets/A.js:1:1"),
      ),
    ).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
  });

  it("مستمعا الإقلاع: error غير معلَن، ومورد السكربت فشل شظية، والوعد المرفوض نوعه", async () => {
    const { installCrashReportListeners } = await freshModule();
    installCrashReportListeners();
    window.dispatchEvent(
      new ErrorEvent("error", {
        error: errorWithStack("TypeError: x\n    at http://localhost:3000/assets/B.js:5:6"),
      }),
    );
    /* خطأ تحميل مورد: target عنصر السكربت نفسه (المورد الفاشل). */
    const script = document.createElement("script");
    script.src = "/assets/chunk-missing.js";
    const scriptError = new Event("error");
    Object.defineProperty(scriptError, "target", { value: script });
    window.dispatchEvent(scriptError);
    const img = document.createElement("img");
    img.src = "/broken.png";
    const imgError = new Event("error");
    Object.defineProperty(imgError, "target", { value: img });
    const rejection = new Event("unhandledrejection");
    Object.defineProperty(rejection, "reason", {
      value: errorWithStack(
        "RangeError: y\n    at http://localhost:3000/assets/C.js:7:8",
        new RangeError("y"),
      ),
    });
    window.dispatchEvent(rejection);
    window.dispatchEvent(imgError);
    await Promise.resolve();
    expect(fetchCalls.length).toBe(3);
    const codes = fetchCalls.map(call => (JSON.parse(String(call.init.body)) as Record<string, string>).code);
    expect(codes).toEqual(["uncaught_error", "chunk_load_failed", "unhandled_rejection"]);
    const types = fetchCalls.map(
      call => (JSON.parse(String(call.init.body)) as Record<string, string>).errorType,
    );
    expect(types).toEqual(["TypeError", "other", "RangeError"]);
  });

  it("ح3-تكملة ب (29/12/2026): مستمع error بالتقاط يرى فشل تحميل السكربت من العنصر نفسه، وفشل الصورة ليس عطلاً", async () => {
    const cleanup = trackedListenerInstall();
    try {
      const { installCrashReportListeners } = await freshModule();
      installCrashReportListeners();
      /* خطأ تحميل المورد يُطلق على العنصر المتصل بالمستند ولا يطفو: لا
       * يصل window إلا عبر مستمع بالتقاط (capture) — وهو ما كان يفقد فشل
       * تحميل ملفات السكربت كلياً. */
      const script = document.createElement("script");
      script.src = "/assets/chunk-missing.js";
      document.head.appendChild(script);
      script.dispatchEvent(new Event("error"));
      script.remove();
      const img = document.createElement("img");
      img.src = "/broken.png";
      document.body.appendChild(img);
      img.dispatchEvent(new Event("error"));
      img.remove();
      await Promise.resolve();
      expect(fetchCalls.length).toBe(1);
      const body = JSON.parse(String(fetchCalls[0]!.init.body)) as Record<string, string>;
      expect(body.code).toBe("chunk_load_failed");
      expect(body.location).toBe("");
    } finally {
      cleanup();
    }
  });

  it("ح3-تكملة ب (29/12/2026): vite:preloadError — فشل التحميل الواحد بلاغ واحد فقط", async () => {
    const cleanup = trackedListenerInstall();
    try {
      const { installCrashReportListeners } = await freshModule();
      installCrashReportListeners();
      /* فشل تحميل واحد يظهر في مسارين: خطأ المورد (على العنصر، بلا طفو)، ثم
       * حدث Vite «vite:preloadError» على window (Event قابل للإلغاء حمولته
       * في payload) — بصمة chunk_load_failed واحدة = بلاغ واحد فقط. */
      const script = document.createElement("script");
      script.src = "/assets/chunk-missing.js";
      document.head.appendChild(script);
      script.dispatchEvent(new Event("error"));
      script.remove();
      const viteEvent = new Event("vite:preloadError", { cancelable: true });
      Object.defineProperty(viteEvent, "payload", {
        value: new TypeError("Failed to fetch dynamically imported module: /assets/chunk-missing.js"),
      });
      window.dispatchEvent(viteEvent);
      await Promise.resolve();
      expect(fetchCalls.length).toBe(1);
      const body = JSON.parse(String(fetchCalls[0]!.init.body)) as Record<string, string>;
      expect(body.code).toBe("chunk_load_failed");
    } finally {
      cleanup();
    }
  });

  it("الشاشة قالب المسار بلا معرفات ولا استعلام — من routeTemplateFor", async () => {
    const { reportClientCrash } = await freshModule();
    window.history.replaceState(null, "", "/orders/17?returnTo=%2Forders");
    reportClientCrash(
      "render_crash",
      errorWithStack("TypeError: x\n    at http://localhost:3000/assets/A.js:1:1"),
    );
    await Promise.resolve();
    const body = JSON.parse(String(fetchCalls[0]!.init.body)) as Record<string, string>;
    expect(body.screen).toBe("/orders/:id");
  });

  it("ح3-تكملة أ (29/12/2026): آثار Safari وFirefox تعطي الملف والسطر كما في Chrome", async () => {
    const { reportClientCrash } = await freshModule();
    /* Safari وFirefox: «Foo@url:س:ع» و«@url:س:ع» — الأول كان يُتخطى (لا
     * يبدأ بـ at/http/@) والثاني يُقرأ رابطه بالـ«@» فيُعد إضافة متصفح. */
    reportClientCrash(
      "uncaught_error",
      errorWithStack(`Foo@http://localhost:3000/assets/x.js:1:20\nBar@http://localhost:3000/assets/y.js:2:3`),
    );
    reportClientCrash(
      "uncaught_error",
      errorWithStack(`TypeError: x\n@http://localhost:3000/assets/z.js:3:4`),
    );
    await Promise.resolve();
    expect(fetchCalls.length).toBe(2);
    const first = JSON.parse(String(fetchCalls[0]!.init.body)) as Record<string, string>;
    const second = JSON.parse(String(fetchCalls[1]!.init.body)) as Record<string, string>;
    expect(first.location).toBe("x.js:1:20");
    expect(second.location).toBe("z.js:3:4");
  });

  it("ح3-تكملة أ (29/12/2026): إضافات Safari وغيرها تبقى مهملة — أول إطار ليس من ملفات التطبيق يُتجاهل العطل كله", async () => {
    const { reportClientCrash } = await freshModule();
    reportClientCrash(
      "uncaught_error",
      errorWithStack(
        `TypeError: x\nfoo@safari-extension://abcdef/content.js:1:20\nBar@http://localhost:3000/assets/App.js:2:3`,
      ),
    );
    expect(fetchCalls.length).toBe(0);
  });
});
