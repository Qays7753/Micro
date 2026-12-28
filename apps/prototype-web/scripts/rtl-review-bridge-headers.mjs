/**
 * ت1 (أمر المالك 28/12/2026 — live-trial-round1): رؤوس الجسر المحلي —
 * متصفح حقيقي يفتح أداة التجربة على 127.0.0.1:8787 يرسل رأس Origin بعنوان
 * الجسر نفسه، والجسر يمرره للعامل كما هو بينما العامل يخدم باسم
 * http://rtl.local — فيفشل فحص assertSameOrigin (worker/auth/csrf.ts) بـ403
 * origin_mismatch على كل POST («لا تملك صلاحية هذا الفعل» — تقرير التجربة
 * الحية، المشكلة 1: التوقف الكامل عند «ابدأ»).
 *
 * القاعدة (نص الأمر): رأس الأصل المساوي لعنوان الجسر المحلي نفسه يُستبدل
 * بـhttp://rtl.local قبل mf.dispatchFetch؛ وأي أصل آخر يمر كما هو ليبقى
 * مرفوضاً عند العامل — فالوكيل الخارجي لم يعد ضرورياً ولا يُلمس csrf.ts.
 */

/** اسم الخدمة الداخلي الذي يخدم العامل تحته داخل الجسر. */
export const RTL_INTERNAL_ORIGIN = "http://rtl.local";

/** هل الأصل هو عنوان الجسر المحلي نفسه (127.0.0.1 أو localhost بمنفذ الجسر)؟ */
export function isBridgeOwnOrigin(origin, port) {
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

/** رؤوس الطلب كما تُمرَّر للعامل — أصل الجسر يعاد كتابته وحده. */
export function bridgeHeadersOf(headers, port) {
  const origin = headers.origin;
  if (typeof origin === "string" && isBridgeOwnOrigin(origin, port)) {
    return { ...headers, origin: RTL_INTERNAL_ORIGIN };
  }
  return headers;
}
