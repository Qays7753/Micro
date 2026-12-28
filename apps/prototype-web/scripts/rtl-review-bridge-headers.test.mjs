/**
 * ت1 (أمر المالك 28/12/2026 — live-trial-round1): اختبار إعادة كتابة رأس
 * الأصل في جسر أداة التجربة — قبل الإصلاح كان الجسر يمرر رؤوس المتصفح كما
 * هي (Origin: http://127.0.0.1:8787) فيفشل كل POST بـ403 origin_mismatch
 * عند العامل؛ والقبول: POST من المتصفح على 127.0.0.1:8787 ينجح، وPOST
 * بأصل غريب يبقى 403، ولا يُمس worker/auth/csrf.ts.
 */
import { describe, expect, it } from "vitest";
import { RTL_INTERNAL_ORIGIN, bridgeHeadersOf, isBridgeOwnOrigin } from "./rtl-review-bridge-headers.mjs";

describe("ت1 (أمر المالك 28/12/2026 — live-trial-round1) — أصل الجسر المحلي", () => {
  it("أصل الجسر نفسه (127.0.0.1 وlocalhost بمنفذه) يُعاد كتابته إلى rtl.local — فنجاح POST المتصفح", () => {
    expect(
      bridgeHeadersOf({ origin: "http://127.0.0.1:8787", "content-type": "application/json" }, 8787),
    ).toEqual({
      origin: RTL_INTERNAL_ORIGIN,
      "content-type": "application/json",
    });
    expect(bridgeHeadersOf({ origin: "http://localhost:8787" }, 8787)).toEqual({
      origin: RTL_INTERNAL_ORIGIN,
    });
    /* منفذ مخصص بمتغير البيئة محترم بنفس القاعدة. */
    expect(bridgeHeadersOf({ origin: "http://127.0.0.1:9999" }, 9999).origin).toBe(RTL_INTERNAL_ORIGIN);
  });

  it("الأصل الغريب يمر كما هو — يبقى الرفض عند العامل (403) صادقاً", () => {
    const foreign = { origin: "https://evil.example", "content-type": "application/json" };
    expect(bridgeHeadersOf(foreign, 8787)).toBe(foreign);
    expect(bridgeHeadersOf({ origin: "http://127.0.0.1:8788" }, 8787).origin).toBe("http://127.0.0.1:8788");
    expect(isBridgeOwnOrigin("https://evil.example", 8787)).toBe(false);
  });

  it("بلا رأس أصل (curl بلا متصفح) لا يتغير شيء — ولا تُفقد بقية الرؤوس", () => {
    const none = { "content-type": "application/json" };
    expect(bridgeHeadersOf(none, 8787)).toBe(none);
    const rewritten = bridgeHeadersOf(
      { origin: "http://127.0.0.1:8787", "content-type": "application/json", cookie: "micro_session=s" },
      8787,
    );
    expect(rewritten.cookie).toBe("micro_session=s");
    expect(rewritten["content-type"]).toBe("application/json");
  });
});
