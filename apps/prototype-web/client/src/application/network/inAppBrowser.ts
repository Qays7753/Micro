/**
 * د1 (أمر phase3-general — 27/12/2026): كشف متصفحات التطبيقات الداخلية
 * (واتساب، إنستغرام، فيسبوك) عند ضغط الدخول فقط.
 *
 * متصفحات التطبيقات الداخلية تعرّف نفسها في سلسلة وكيل المستخدم بعلامات
 * `FBAN`/`FBAV` (فيسبوك) و`Instagram` و`WhatsApp`. Google OAuth داخلها
 * غير موثوق (يحبس الرجوع داخل حاوية التطبيق)، لذلك الباب الوحيد للدخول
 * `startGoogleSignIn` يفحصها قبل التوجيه: ضغط الدخول داخل متصفح داخلي لا
 * ينتقل إلى Google، بل تظهر حالة «افتح في المتصفح» مع نسخ رابط الصفحة
 * (أصل الموقع والمسار فقط — بلا `?` وما بعدها). فتح أي صفحة بلا ضغط
 * الدخول لا يُظهر شيئًا (الكشف يُستدعى من ضغطة الدخول حصرًا).
 *
 * رموز التصميم (حارس §9): كل ألوان الإشعار من متغيرات --vf-* الرمزية
 * حصراً — بلا أي hex/rgb خام — فيتكيف مع الوضع الداكن الدائم مع التطبيق.
 */

/** هل وكيل المستخدم لمتصفح داخلي لتطبيق معروف؟ (فحص نقي قابل للاختبار) */
export function inAppBrowserUserAgent(userAgent: string): boolean {
  const ua = userAgent.toLowerCase();
  return ua.includes("fban") || ua.includes("fbav") || ua.includes("instagram") || ua.includes("whatsapp");
}

/** رابط «افتح في المتصفح»: أصل الموقع والمسار فقط — بلا `?` وبلا `#`. */
export function openInBrowserLinkFor(location: { origin: string; pathname: string }): string {
  const origin = location.origin.endsWith("/") ? location.origin.slice(0, -1) : location.origin;
  const pathname = location.pathname === "/" ? "/" : location.pathname;
  return `${origin}${pathname}`;
}

/** محتوى الحافظة: مسار Clipboard API ثم execCommand، وإلا null (يُعرض الرابط يدويًا). */
async function copyToClipboard(text: string): Promise<boolean> {
  const navigatorWithClipboard = navigator as Navigator & {
    clipboard?: { writeText?: (value: string) => Promise<void> };
  };
  if (navigatorWithClipboard.clipboard?.writeText !== undefined) {
    try {
      await navigatorWithClipboard.clipboard.writeText(text);
      return true;
    } catch {
      /* المحاولة الاحتياطية أدناه. */
    }
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  } catch {
    return false;
  }
}

/**
 * حالة «افتح في المتصفح»: إشعار مثبّت أسفل الشاشة، يُنشأ عند ضغط الدخول من
 * متصفح داخلي فقط، بلا أي انتقال. نسخ الرابط بضغطة، والرابط معروض للنسخ
 * اليدوي دائمًا، والإغلاق بيد المستخدم. أي نسخة سابقة تُستبدل (لا تراكم).
 */
export function showOpenInBrowserNotice(link: string): void {
  document.getElementById("micro-in-app-browser-notice")?.remove();
  const notice = document.createElement("div");
  notice.id = "micro-in-app-browser-notice";
  notice.dir = "rtl";
  notice.lang = "ar";
  notice.setAttribute("role", "alert");
  notice.setAttribute("data-testid", "in-app-browser-notice");
  notice.style.cssText = [
    "position:fixed",
    "inset-inline:0",
    "bottom:0",
    "z-index:2147483000",
    "margin:12px",
    "padding:16px",
    "background:var(--vf-surface)",
    "color:var(--vf-ink)",
    "border:1px solid var(--vf-border-soft)",
    "border-radius:12px",
    "box-shadow:var(--vf-shadow-e2)",
    "font:16px/1.6 system-ui, sans-serif",
  ].join(";");
  const title = document.createElement("p");
  const titleStrong = document.createElement("strong");
  titleStrong.textContent = "افتح في المتصفح";
  title.appendChild(titleStrong);
  const explanation = document.createElement("p");
  explanation.textContent =
    "متصفح التطبيق لا يكمل الدخول بحساب Google. انسخ رابط هذه الصفحة وافتحه في Chrome أو Safari على هاتفك، ثم أكمل الدخول من هناك.";
  explanation.style.margin = "8px 0";
  const linkLine = document.createElement("p");
  const linkBdi = document.createElement("bdi");
  linkBdi.dir = "ltr";
  linkBdi.textContent = link;
  linkLine.appendChild(linkBdi);
  linkLine.style.cssText = "margin:8px 0;word-break:break-all";
  const actions = document.createElement("div");
  actions.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.textContent = "نسخ رابط الصفحة";
  copyButton.style.cssText =
    "padding:8px 16px;border:1px solid var(--vf-ink);border-radius:8px;background:var(--vf-ink);color:var(--vf-ink-on-dark);font:inherit";
  const status = document.createElement("p");
  status.style.margin = "8px 0 0";
  status.setAttribute("data-testid", "in-app-browser-copy-status");
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.textContent = "إغلاق";
  closeButton.style.cssText =
    "padding:8px 16px;border:1px solid var(--vf-border);border-radius:8px;background:var(--vf-surface);color:var(--vf-ink);font:inherit";
  copyButton.addEventListener("click", () => {
    void copyToClipboard(link).then(done => {
      status.textContent = done
        ? "تم نسخ الرابط — افتحه في متصفح هاتفك."
        : "تعذر النسخ تلقائيًا — انسخ الرابط أعلاه بيدك.";
    });
  });
  closeButton.addEventListener("click", () => notice.remove());
  actions.append(copyButton, closeButton);
  notice.append(title, explanation, linkLine, actions, status);
  document.body.appendChild(notice);
}
