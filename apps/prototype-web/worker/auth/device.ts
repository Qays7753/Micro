/**
 * وصف جهاز مختصر من User-Agent (أمر ما قبل الإطلاق 4.6 — SYS-82): نوع
 * المتصفح ونظام التشغيل فقط، بلا IP خام ولا سلسلة UA خام ولا أي معرّف
 * جهاز — الوصف ليس مصادقة جلسة أبدًا (الحاجز الحقيقي هو الكوكي HttpOnly
 * والتجزئة الخادمية). غير المعروف يبقى null فلا يُخترع وصف.
 */

/** المتصفحات المعروفة بالترتيب الأسبق للأدق (Edge وSamsung يُعرَفان قبل
 * Chrome لأن سلاسل UA الخاصة بهما تحوي كلمة Chrome أيضًا). */
const BROWSERS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "Samsung Internet", pattern: /SamsungBrowser\/\d+/i },
  { name: "Edge", pattern: /Edg(?:e|A|iOS)?\/\d+/i },
  { name: "Opera", pattern: /OPR\/\d+|Opera Mini/i },
  { name: "Firefox", pattern: /Firefox\/\d+/i },
  { name: "Chrome", pattern: /Chrome\/\d+/i },
  { name: "Safari", pattern: /Version\/\d+.*Safari|Safari\/\d+/i },
];

/** أنظمة التشغيل المعروفة. */
const OPERATING_SYSTEMS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "Windows", pattern: /Windows NT|Windows Phone/i },
  { name: "iOS", pattern: /iPhone|iPad|iPod/i },
  { name: "Android", pattern: /Android/i },
  { name: "macOS", pattern: /Macintosh|Mac OS X/i },
  { name: "Linux", pattern: /Linux|X11/i },
];

/** وصف مختصر «متصفح · نظام» أو null حين لا يمكن التعرف — لا IP ولا UA خام. */
export function describeDevice(userAgent: string | null): string | null {
  if (userAgent === null || userAgent.length === 0 || userAgent.length > 512) return null;
  const browser = BROWSERS.find(entry => entry.pattern.test(userAgent))?.name ?? null;
  const os = OPERATING_SYSTEMS.find(entry => entry.pattern.test(userAgent))?.name ?? null;
  if (browser === null && os === null) return null;
  if (browser === null) return os;
  if (os === null) return browser;
  return `${browser} · ${os}`;
}
