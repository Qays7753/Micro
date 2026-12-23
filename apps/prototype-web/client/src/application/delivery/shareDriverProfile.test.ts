/** @vitest-environment jsdom */
/**
 * الجزء 6.2 (SYS-43/91/94): عقد مشاركة ملف السائق — الحالات الأربع
 * (shared/copied/cancelled/failed) وبناء الرابط المطلق من أصل الصفحة.
 * الإنجاز في D-04 يُمنح فقط بعد «shared»/«copied»؛ الإلغاء ليس إنجازًا.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { driverProfileShareUrl, shareDriverProfile } from "./shareDriverProfile";

type ShareFn = (data?: ShareData) => Promise<void>;

function stubShare(impl: ShareFn | undefined): void {
  if (impl === undefined) {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  } else {
    Object.defineProperty(navigator, "share", { configurable: true, value: impl });
  }
}

function stubClipboard(impl: ((text: string) => Promise<void>) | undefined): void {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: impl === undefined ? undefined : { writeText: impl },
  });
}

afterEach(() => {
  stubShare(undefined);
  stubClipboard(undefined);
  vi.restoreAllMocks();
});

describe("6.2 — رابط ملف السائق العام", () => {
  it("يُبنى من أصل الصفحة الحية بمسار ‎/d/{الرقم}", () => {
    expect(driverProfileShareUrl(1042)).toBe(`${window.location.origin}/d/1042`);
  });
});

describe("6.2 — مشاركة الجهاز أولاً", () => {
  it("نجاح المشاركة ⇒ «shared» والحمولة تحمل الرابط والعنوان", async () => {
    const share = vi.fn<(data?: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    stubShare(share);
    stubClipboard(vi.fn());
    const outcome = await shareDriverProfile({ driverNo: 1042, title: "شارك ملفي" });
    expect(outcome).toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "شارك ملفي", url: `${window.location.origin}/d/1042` });
  });

  it("النص الاختياري يمر إن مُرّر — الحمولة {title, text, url}", async () => {
    const share = vi.fn<(data?: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    stubShare(share);
    await shareDriverProfile({ driverNo: 7, title: "عنوان", text: "نص جاهز" });
    expect(share).toHaveBeenCalledWith({
      title: "عنوان",
      text: "نص جاهز",
      url: expect.stringContaining("/d/7"),
    });
  });

  it("إلغاء المستخدم (AbortError) ⇒ «cancelled» — لا نسخ ولا إنجاز", async () => {
    const share = vi
      .fn<(data?: ShareData) => Promise<void>>()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));
    const clipboard = vi.fn<(text: string) => Promise<void>>();
    stubShare(share);
    stubClipboard(clipboard);
    const outcome = await shareDriverProfile({ driverNo: 1042, title: "شارك ملفي" });
    expect(outcome).toBe("cancelled");
    expect(clipboard).not.toHaveBeenCalled();
  });
});

describe("6.2 — النسخ الاحتياطي", () => {
  it("المشاركة غائبة ⇒ نسخ الرابط ⇒ «copied»", async () => {
    stubShare(undefined);
    const clipboard = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    stubClipboard(clipboard);
    const outcome = await shareDriverProfile({ driverNo: 1042, title: "شارك ملفي" });
    expect(outcome).toBe("copied");
    expect(clipboard).toHaveBeenCalledWith(`${window.location.origin}/d/1042`);
  });

  it("فشل مشاركة غير الإلغاء (NotAllowedError) ⇒ نسخ احتياطي ⇒ «copied»", async () => {
    const share = vi
      .fn<(data?: ShareData) => Promise<void>>()
      .mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    const clipboard = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    stubShare(share);
    stubClipboard(clipboard);
    const outcome = await shareDriverProfile({ driverNo: 1042, title: "شارك ملفي" });
    expect(outcome).toBe("copied");
  });

  it("المشاركة غائبة والنسخ يفشل ⇒ «failed» الصادقة", async () => {
    stubShare(undefined);
    stubClipboard(vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error("clipboard")));
    const outcome = await shareDriverProfile({ driverNo: 1042, title: "شارك ملفي" });
    expect(outcome).toBe("failed");
  });

  it("فشل المشاركة ثم فشل النسخ ⇒ «failed» — لا إنجاز إطلاقًا", async () => {
    const share = vi.fn<(data?: ShareData) => Promise<void>>().mockRejectedValue(new Error("no share"));
    stubShare(share);
    stubClipboard(vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error("no clipboard")));
    const outcome = await shareDriverProfile({ driverNo: 1042, title: "شارك ملفي" });
    expect(outcome).toBe("failed");
  });
});
