/**
 * #42 (المرحلة 2-ج — أمر المالك 26/12/2026): «بعد الحفظ بيرجع لصفحة غلط» —
 * كل رابط يفتح نموذج عملية يرسل `from` = الصفحة الحالية بمعاملاتها
 * (مشفّرة)، فبعد الحفظ يعود المستخدم إلى مصدر فتح النموذج. دالة مشتركة
 * واحدة لكل الصفحات — بلا تكرار محلي، والنماذج تقرأ `from` كما تفعل
 * اليوم (وجهة الحفظ) وتتحقق من صلاحيته (مسار مانج أو «/»).
 *
 * لا معنى ماليًا هنا: تسميات ونقل فقط (نفس باب QuickActionBar).
 */
import { useCallback } from "react";
import { useLocation, useSearch } from "wouter";

/** رابط نموذج يحمل المصدر: يُشفَّر المصدر كاملاً (مسار + معاملات). */
export function manageFormLink(formPath: string, source: string): string {
  const joiner = formPath.includes("?") ? "&" : "?";
  return `${formPath}${joiner}from=${encodeURIComponent(source)}`;
}

/** المصدر الحالي: مسار الصفحة بمعاملاتها ("/manage/tracker?day=…&mode=list").
 *  بحث wouter يبدأ بـ«?» أصلاً فتُقشر قبل الوصل. */
function currentPageUrl(path: string, search: string): string {
  const query = search.startsWith("?") ? search.slice(1) : search;
  return query.length > 0 ? `${path}?${query}` : path;
}

/** خطاف روابط النماذج من هذه الصفحة: `formTo("/manage/op/expense")` يفتح
 *  النموذج وعودته بعد الحفظ إلى هذه الصفحة بمعاملاتها. */
export function useManageFormLinks(): (formPath: string) => string {
  const [location] = useLocation();
  const search = useSearch();
  return useCallback(
    (formPath: string) => manageFormLink(formPath, currentPageUrl(location, search)),
    [location, search],
  );
}
