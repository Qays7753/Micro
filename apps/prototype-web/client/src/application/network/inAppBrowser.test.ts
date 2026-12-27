/**
 * د1 (أمر phase3-general — 27/12/2026): اختبار كشف متصفحات التطبيقات
 * الداخلية عند ضغط الدخول — يمس الدخول (اختبار جديد مسموح بهذه الفئة).
 *
 * يثبّت: العلامات الأربع المعروفة تُكشف (FBAN/FBAV/Instagram/WhatsApp)،
 * ومتصفحات Chrome وSafari العادية لا تُكشف، ورابط «افتح في المتصفح» هو
 * أصل الموقع والمسار فقط — بلا `?` وما بعدها وبلا `#`.
 */
import { describe, expect, it } from "vitest";
import { inAppBrowserUserAgent, openInBrowserLinkFor } from "./inAppBrowser.ts";

const CHROME_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

describe("د1: كشف متصفح التطبيق الداخلي عند ضغط الدخول", () => {
  it("علامات فيسبوك (FBAN وFBAV) تُكشف", () => {
    expect(
      inAppBrowserUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) FBAN/FBIOS;FBAV/450.0"),
    ).toBe(true);
    expect(inAppBrowserUserAgent("Mozilla/5.0 (Linux; Android 13) [FBAN/FBAV;FBBV/450.0;]")).toBe(true);
  });

  it("إنستغرام وواتساب يُكشفان", () => {
    expect(
      inAppBrowserUserAgent("Instagram 319.0.0.29.109 (iPhone14,2; iOS 17_0;) AppleWebKit/605.1.15"),
    ).toBe(true);
    expect(inAppBrowserUserAgent("Mozilla/5.0 (Linux; Android 13) WhatsApp/2.24.5.74 ")).toBe(true);
    expect(inAppBrowserUserAgent("Mozilla/5.0 (Linux; Android 13; ) wHazAapp/2.24.5.74")).toBe(false);
  });

  it("Chrome وSafari (المتصفح المثبّت) لا يُكشفان", () => {
    expect(inAppBrowserUserAgent(CHROME_UA)).toBe(false);
    expect(inAppBrowserUserAgent(SAFARI_UA)).toBe(false);
    expect(inAppBrowserUserAgent("")).toBe(false);
  });

  it("رابط «افتح في المتصفح» أصل الموقع والمسار فقط — بلا ? وبلا #", () => {
    expect(
      openInBrowserLinkFor({
        origin: "https://micro-prototype.pages.dev",
        pathname: "/market/listing/9",
      }),
    ).toBe("https://micro-prototype.pages.dev/market/listing/9");
    expect(openInBrowserLinkFor({ origin: "https://example.org/", pathname: "/" })).toBe(
      "https://example.org/",
    );
  });
});
