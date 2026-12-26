/**
 * M5.1 (Manage v2 phase 5 — IMPACT §12 «Client API»): خرائط أخطاء مانج-في₂
 * — استخراج رمز §11 من مغلّف خطأ الشبكة الموحّد.
 *
 * الخادم يرفض عمليات §5 بمغلّف `{ error: { code: "e-amount", details:
 * { code: "E-AMOUNT" } } }` — الرمز الكبير في `details.code` هو مفتاح
 * الكتالوج الحرفي (§11). أي شيء آخر (شبكة/خادم/مجهول) يرجع null: الشاشة
 * تعرض رسالة E-OFFLINE عند انقطاع الاتصال (T56) أو تترك الخطأ للسياق.
 */
import { ApiError } from "@/application/network";

/** رمز §11 (E-AMOUNT…) من خطأ نداء — null إذا لم يكن رفضًا موصوفًا. */
export function manageErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const details = error.details as { code?: unknown } | null | undefined;
  if (details !== null && typeof details === "object" && typeof details.code === "string") {
    return details.code;
  }
  return null;
}

/** هل الخطأ انقطاع اتصال (T56: E-OFFLINE — لا يُحفظ شيء)؟ */
export function isNetworkFailure(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof ApiError && error.status === 0);
}

/** #26/#27 (المرحلة 2-أ — أمر المالك 26/12/2026): تصنيف فشل تحميل صفحات
 * مانج — الدالة المشتركة الواحدة التي تستخدمها كل الصفحات (جذر M-49: فشل
 * طلب واحد بـ500/503 ليس «لا مشروع» فلا ينقل صاحب المشروع إلى «أنشئ
 * مشروعك»). التصنيف:
 *  - offline: انقطاع الشبكة (T56) ← E-OFFLINE مع إعادة محاولة، لا فراغاً.
 *  - auth: 401 ← الصفحة تستدعي refresh من useNetworkSession فتظهر شاشة
 *    الدخول الموجودة (NetworkSessionGate) — لا شاشة ولا تحويل جديد، ولا
 *    انتقال إلى /manage/start.
 *  - project-missing: 404 بـdetails.surface = manage_v2_project وحده
 *    (requireProject: «لا مشروع مالي بعد» ← P-01/R-24) ← صفحة البداية.
 *  - not-found: 404 آخر (طلب/منتج/موعد دفع غير موجود) ← حالة «غير موجود»
 *    الصادقة عند من تملكها (صفحة الطلب مثلاً) — ليس خطأً مؤقتاً.
 *  - temporary: كل ما عداهما (500/503/مجهول) ← رسالة الخطأ مع إعادة
 *    محاولة، بلا أي انتقال. */
export type ManageLoadFailureKind = "offline" | "auth" | "project-missing" | "not-found" | "temporary";

/** تصنيف خطأ تحميل واحد لكل صفحات مانج — القرار حسب مغلّف الخادم الموحّد. */
export function classifyManageLoadFailure(error: unknown): ManageLoadFailureKind {
  if (isNetworkFailure(error)) return "offline";
  if (error instanceof ApiError) {
    if (error.status === 401) return "auth";
    if (error.status === 404) {
      const details = error.details as { surface?: unknown } | null | undefined;
      if (details !== null && typeof details === "object" && details.surface === "manage_v2_project") {
        return "project-missing";
      }
      return "not-found";
    }
  }
  return "temporary";
}
