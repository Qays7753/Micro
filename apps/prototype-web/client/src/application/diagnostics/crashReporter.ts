/**
 * ح3 (أمر المالك pre-trial-hardening — 28/12/2026): وحدة إرسال أعطال
 * الشاشات إلى الإدارة — وحدة منفصلة، لا تغيّر عقد localDiagnosticsService
 * إطلاقاً (يبقى محلياً بلا شبكة كما هو).
 *
 * ما يُرسَل — ولا شيء غيره (قائمة مغلقة):
 *  - رمز العطل: render_crash / uncaught_error / unhandled_rejection /
 *    chunk_load_failed.
 *  - اسم نوع الخطأ من قائمة مغلقة (TypeError وأمثالها) — وغيرها «other».
 *  - الشاشة: قالب المسار من routeTemplateFor — بلا معرفات ولا استعلام.
 *  - نسخة التطبيق: appIdentity.
 *  - موضع الكود: «ملف:سطر:عمود» من أول إطار من ملفات التطبيق نفسه — أو فارغ.
 *
 * ممنوع إرساله أو حفظه: نص رسالة الخطأ، وأثر المكدس كاملاً، والرابط
 * الكامل، واسم أو معرف المستخدم، وأي مبلغ أو نص كتبه المستخدم.
 *
 * الانضباط: فشل الإرسال صامت بلا إعادة محاولة ولا عطل جديد؛ العطل نفسه
 * يُرسل مرة واحدة في كل فتحة للتطبيق وبحد أقصى 10 في الفتحة؛ لا إرسال
 * في بيئة الاختبار والتطوير (هوية البناء المحلية)؛ أخطاء إضافات المتصفح
 * (موضعها ليس من ملفات التطبيق، ومنها إضافات Safari بصيغة «fn@url»)
 * تُتجاهل بالكامل.
 *
 * ح3-تكملة أ (29/12/2026): appFrameLocation صارت تفهم أشكال أثر الخطأ
 * في Safari وFirefox كما تفهمها في Chrome.
 * ح3-تكملة ب (29/12/2026): مستمع error صار بالتقاط (يرى فشل تحميل ملفات
 * السكربت التي لا تطفو)، وأضيف vite:preloadError — والعطل الواحد بلاغ
 * واحد فقط (بصمة واحدة للمسارين).
 */

import { appIdentity, LOCAL_DEV_APP_IDENTITY } from "@/application/identity/buildIdentity";
import { routeTemplateFor } from "./routeTemplate";

/** رموز العطل — قائمة مغلقة حرفياً من نص الأمر. */
export type CrashReportCode = "render_crash" | "uncaught_error" | "unhandled_rejection" | "chunk_load_failed";

/** أسماء أنواع الأخطاء المقبولة — قائمة مغلقة، وما عداها «other». */
const KNOWN_ERROR_TYPES: readonly string[] = [
  "AggregateError",
  "EvalError",
  "Error",
  "InternalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
];

/** حد الإرسالات في الفتحة الواحدة (نص الأمر: 10). */
const MAX_REPORTS_PER_SESSION = 10;

/** بصمات ما أُرسل في هذه الفتحة — العطل الواحد مرة واحدة في كل فتحة. */
const sentFingerprints = new Set<string>();
let sessionReportCount = 0;

/** مسار الإرسال — الباب الوحيد، وكل ما فيه صامت. */
const CRASH_REPORT_PATH = "/api/client/crash-report";

function errorTypeOf(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  return KNOWN_ERROR_TYPES.includes(name) ? name : "other";
}

/**
 * موضع الكود من أول إطار ذي موضع في أثر الخطأ — «ملف:سطر:عمود» — أو
 * null عند إطار ليس من ملفات التطبيق (إضافة متصفح مثلاً: يُتجاهل العطل
 * كله) أو فارغ إن لا إطار أصلاً (chunk_load_failed ونحوه).
 *
 * ح3-تكملة أ (29/12/2026): أشكال أسطر الأطر في المتصفحات كلها تنتهي
 * بـ«url:سطر:عمود» — Chrome: « at fn (url:س:ع) » أو « at url:س:ع »،
 * وSafari وFirefox: « fn@url:س:ع » أو «@url:س:ع» (وقد يسبق اسم الدالة
 * فراغاً مثل « global code@url:س:ع »). قبلها كانت الصياغة تفهم Chrome
 * فقط: سطر «Foo@url:س:ع» يُتخطى فلا يُستخرج موضع أصلاً، وسطر «@url:س:ع»
 * يُقرأ رابطه بالـ«@» فيُعد إضافة متصفح فَيُتجاهل العطل كله ظلماً.
 */
function appFrameLocation(stack: string | undefined): string | null {
  if (stack === undefined || stack === "") return "";
  const origin = globalThis.location?.origin;
  if (origin === undefined) return "";
  /* ذيل السطر «url:س:ع» واحد في كل المتصفحات؛ الرابط هو ما بعد آخر «@»
   * فيه (اسم الدالة قبل الرابط في شكل Safari/Firefox لا يدخل الرابط)،
   * ثم يُشترط مخطط برابط (http:// وأمثاله) وإلا فالسطر ليس إطاراً ذا
   * موضع (سطر الرسالة مثلاً انتهى بأرقام). */
  const framePattern = /\(?(\S+):(\d+):(\d+)\)?\s*$/;
  for (const rawLine of stack.split("\n")) {
    const line = rawLine.trim();
    if (line === "") continue;
    const match = framePattern.exec(line);
    if (match === null) continue;
    let url = match[1] ?? "";
    if (url === "") continue;
    const atSign = url.lastIndexOf("@");
    if (atSign >= 0) url = url.slice(atSign + 1);
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) continue;
    if (!url.startsWith(origin)) return null; /* ليس من ملفات التطبيق — تجاهل */
    const fileName = url.slice(url.lastIndexOf("/") + 1).split("?")[0] ?? "";
    if (fileName === "") return null;
    return `${fileName}:${match[2]}:${match[3]}`;
  }
  return "";
}

/** هل انتهت الحصة؟ (الوصول للحالة يقرأ فقط — لا رمي ممكن هنا.) */
function quotaAllows(): boolean {
  return sessionReportCount < MAX_REPORTS_PER_SESSION;
}

/** الإرسال الصامت الوحيد: بلا رد ننتظره وبلا استثناء يطفو أبداً. */
function postReport(payload: {
  code: CrashReportCode;
  errorType: string;
  screen: string;
  appVersion: string;
  location: string;
}): void {
  try {
    void fetch(CRASH_REPORT_PATH, {
      method: "POST",
      headers: { "content-type": "application/json", "x-micro-api": "1" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    }).catch(() => {
      /* فشل الإرسال صامت — لا إعادة ولا عطل جديد (نص الأمر). */
    });
  } catch {
    /* شبكة مقطوعة قبل الطلب نفسه: صامت كذلك. */
  }
}

/**
 * إبلاغ الإدارة بعطل شاشة — النداء الآمن من أي سياق: لا يرمي أبداً ولا
 * يعيد وعداً يُنتظر. العطل نفسه يُرسل مرة واحدة في الفتحة (بصمة الحقول
 * الخمسة)، وبحد 10 إرسالات في الفتحة، وبلا أي إرسال في الاختبار والتطوير.
 */
export function reportClientCrash(code: CrashReportCode, error: unknown): void {
  try {
    if (appIdentity === LOCAL_DEV_APP_IDENTITY) return;
    if (typeof fetch !== "function") return;
    if (globalThis.location === undefined) return;
    const screen = routeTemplateFor(globalThis.location.pathname ?? "/");
    const stack = error instanceof Error ? error.stack : undefined;
    const location = appFrameLocation(stack);
    if (location === null) return; /* موضع أول إطار ليس من ملفات التطبيق — تجاهل */
    const errorType = errorTypeOf(error);
    const fingerprint = `${code}|${errorType}|${screen}|${appIdentity}|${location}`;
    if (sentFingerprints.has(fingerprint)) return;
    if (!quotaAllows()) return;
    sentFingerprints.add(fingerprint);
    sessionReportCount += 1;
    postReport({ code, errorType, screen, appVersion: appIdentity, location });
  } catch {
    /* العطل المُبلِّغ نفسه لا يولد عطلاً جديداً (نص الأمر). */
  }
}

/**
 * معالج «error» المشترك — تثبيته بالتقاط (capture) في ح3-تكملة ب
 * (29/12/2026): خطأ تحميل المورد (سكربت/ورقة أنماط) يُطلق على العنصر
 * نفسه ولا يطفو، فلا يراه مستمع window إلا في مرحلة الالتقاط. الصور
 * وغيرها ليست أعطال شاشات.
 */
const handleWindowError = (event: Event): void => {
  const target = (event as { target?: unknown }).target;
  /* خطأ تحميل مورد (سكربت/ورقة أنماط): رمز فشل تحميل الشظية. */
  if (
    target !== null &&
    typeof target === "object" &&
    target !== globalThis &&
    typeof (target as Element).nodeName === "string"
  ) {
    const nodeName = (target as Element).nodeName;
    if (nodeName === "SCRIPT" || nodeName === "LINK") {
      reportClientCrash("chunk_load_failed", null);
    }
    return; /* صور وغيرها ليست أعطال شاشات. */
  }
  reportClientCrash("uncaught_error", (event as ErrorEvent).error ?? null);
};

/**
 * تثبيت مستمعي الإقلاع: error (بالتقاط — ليرى فشل تحميل ملفات السكربت
 * التي لا تطفو إلى window) وunhandledrejection (نص الأمر: عند الإقلاع)
 * وvite:preloadError (ح3-تكملة ب 29/12/2026: Vite يطلقه على window عند
 * فشل التحميل المسبق للشظايا — Event قابل للإلغاء حمولته في payload).
 * العطل الواحد بلاغ واحد فقط: فشل الشظية نفسه قد يظهر في المسارين معاً،
 * وبصمة chunk_load_failed واحدة (موضع فارغ) توحّدهما؛ لا يُلغى السلوك
 * الافتراضي للحدث — المرسِل لا يغيّر سلوك التطبيق.
 */
export function installCrashReportListeners(): void {
  try {
    globalThis.addEventListener?.("error", handleWindowError, { capture: true });
    globalThis.addEventListener?.("unhandledrejection", (event: Event) => {
      reportClientCrash("unhandled_rejection", (event as { reason?: unknown }).reason ?? null);
    });
    globalThis.addEventListener?.("vite:preloadError", () => {
      reportClientCrash("chunk_load_failed", null);
    });
  } catch {
    /* التثبيت نفسه لا يتعطل أبداً. */
  }
}
