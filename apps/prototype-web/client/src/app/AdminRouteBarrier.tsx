/**
 * لوحة الإدارة — حارس تحويل المدير (أ.2.3، الخطوة 3): حساب الإدارة الذي
 * يفتح مساراً في التطبيق العادي يُعاد إلى /admin. الفحص على مستوى
 * الموجّه بقراءة session.isAdmin، وهو وحدة صغيرة عمداً: تسافر مع حزمة
 * الإقلاع لأن الموجّه يستوردها مباشرة، بينما الإطار الإداري كله (الشريطان
 * والحاوية) يُحمَّل كسولاً من فرع AdminRouter فلا تدفعه أسطح المستخدمين.
 *
 * المستثنى من التحويل: كل /v2/admin/*. الموجة 8 (سوق Micro — أمر
 * wave-8.md الخطوة 1): إعفاء /market/review بقي عمداً جزءاً من سلسلة
 * الإحالة الدائمة نفسها — بدونه يُقفز المدير إلى /admin العامة قبل أن
 * تصل إحالة المسار إلى تبويب الإعلانات من /admin/market (الهدف المقرر).
 * لا توجد مسارات دخول/خروج في العميل (دخول Google خادمي)، وروابط الوسائط
 * والوثائق في شاشات الإدارة عناوين /api لا مسارات صفحات.
 *
 * أثناء تحميل الجلسة وفشل التحقق يعرض المحتوى كما هو (لا حجب ولا ادعاء)،
 * ولغير المدير لا أثر إطلاقاً. الحماية الفعلية خادمية (أ.1/أ.2 من
 * الخطوة 2) — هذا تنقل وتجربة لا حماية.
 */
import { type ReactNode } from "react";
import { Redirect, useLocation } from "wouter";
import { pathnameOnly } from "@/app/routeClassifier";
import { useNetworkSession } from "@/app/useNetworkSession";

/** هل هذا مسار لوحة الإدارة؟ (قرار الفرع في الموجّه — أ.3). */
export function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

const ADMIN_BARRIER_EXEMPT: readonly { exact?: string; prefix?: string }[] = [
  { exact: "/market/review" },
  { prefix: "/v2/admin/" },
];

function isAdminBarrierExempt(pathname: string): boolean {
  return ADMIN_BARRIER_EXEMPT.some(
    rule =>
      (rule.exact !== undefined && pathname === rule.exact) ||
      (rule.prefix !== undefined && pathname.startsWith(rule.prefix)),
  );
}

export function AdminRouteBarrier({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { session, loading, failed } = useNetworkSession();
  if (loading || failed || session.isAdmin !== true) return <>{children}</>;
  const pathname = pathnameOnly(location);
  if (isAdminPath(pathname) || isAdminBarrierExempt(pathname)) return <>{children}</>;
  return <Redirect to="/admin" />;
}
