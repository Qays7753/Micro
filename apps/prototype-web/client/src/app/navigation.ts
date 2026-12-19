/**
 * Micro design reminder: navigation stays phone-first, task-oriented, and uses
 * the official semantic design system rather than a generic admin dashboard.
 */
import type { LucideIcon } from "lucide-react";
import { ClipboardList, House, Store, Truck, WalletCards } from "lucide-react";
/* M5.1+ (مانج-في₂ المرحلة 5): كتالوج نصوص مانج (§10/§11) — مصدر تسميات
 * أسطح مانج حصرًا (لا حرفية عربية لسطح مانج في هذا الملف). */
import { t as manageT } from "@/application/manage/strings";

export type NavigationItem = { href: string; label: string; icon: LucideIcon };

/* SH-21 (تنفيذ S16 بالأمر الموحد §4 — NAV-01 V15 §1): الشريط السفلي خمسة
 * مقاعد ثابتة بهذا الترتيب من اليمين إلى اليسار على الهاتف العربي:
 * المالية، الطلبات، الرئيسية، التوصيل، السوق. الرئيسية وجهة الفتح الوسطى.
 * M5.2 (مانج-في₂ المرحلة 5 — قرار ١١/D-12): تسمية مقعد الفتح صارت
 * «مشروعي الآن» (s.now من كتالوج مانج) — التعديل الوحيد المسموح على
 * الشريط؛ المقر والترتيب والأيقونة كما هم. لا مقعد سادس للإعدادات أو
 * الأدوات أو اسأل Micro. */
export const primaryNavigation: readonly NavigationItem[] = [
  /* M5.4 (مانج-في₂ المرحلة 5 — UX P-30): مقعد «المالية» يفتح مالية مانج
   * والتسمية من كتالوج مانج (tab.finance) — المقر والترتيب كما هما. */
  { href: "/manage/finance", label: manageT("tab.finance"), icon: WalletCards },
  { href: "/orders", label: "الطلبات", icon: ClipboardList },
  /* M5.2 (قرار ١١/D-12): «الرئيسية» ← «مشروعي الآن» — التعديل الوحيد
   * المسموح على الشريط السفلي؛ التسمية من كتالوج مانج (s.now). */
  { href: "/", label: manageT("s.now"), icon: House },
  /* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): مقعد «التوصيل» يفتح
   * حجوزاتي v2 الحية — مقعد v1 (/delivery) أُزيل مع صفحته وصار إحالة
   * (نمط المالية/فالرانس في M5.2/M5.4 نفسه: المقر والترتيب والتسمية كما هي). */
  { href: "/v2/bookings", label: "التوصيل", icon: Truck },
  { href: "/market", label: "السوق", icon: Store },
];

export function getNavigationLabel(pathname: string) {
  /* M6.1 (المرحلة ٦ — جرد الحذف): تسميات مسارات مانج المالية القديمة
   * (المواعيد/النقد/المخزون/الموردون/الأطراف/الأصول/القروض/التحصيل/البيع
   * المباشر/الكتالوج/الأساس/تسليم الطلب القديم) حُذفت مع صفحاتها — المصدر
   * الوحيد للنجاة هو الموجّه الحي (MicroRouter). */
  if (pathname.startsWith("/finance")) return "المالية";
  if (pathname.startsWith("/tools")) return "أدواتي";
  if (pathname.startsWith("/settings")) return "الإعدادات";
  /* المجموعة ١: ملف المالك — تسمية سياقية للترويسة بلا مقعد تنقل جديد. */
  if (pathname.startsWith("/profile")) return "ملف المالك";
  /* EX-D21 (Phase B): مدخل Ask Micro الشامل — سطح عمق واحد بلا شريط سفلي،
   * يُدخل من القائمة (سياق المالك) أو من ترويسة بوابة السائق (سياق السائق). */
  if (pathname === "/ask" || pathname.startsWith("/ask/")) return "اسأل Micro";
  /* EX-D18 (عقد 26 §8): تسميات سياقية لمسارات السوق فوق مقعد الشريط نفسه. */
  if (pathname === "/market/vendor" || pathname.startsWith("/market/vendor/")) return "مساحة المورد";
  if (pathname.startsWith("/market/listing/")) return "تفاصيل الإعلان";
  if (pathname.startsWith("/market/review")) return "مراجعة السوق";
  /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 3): تسمية سياقية لمساري
   * المحفوظة ومركز التنبيهات فوق مقعد السوق نفسه. */
  if (pathname === "/market/saved") return "المحفوظة";
  if (pathname === "/market/notifications") return "تنبيهات السوق";
  if (pathname === "/market" || pathname.startsWith("/market")) return "السوق";
  /* الجزء 4ب (08/12/2026): مسارات v1 (/delivery و/delivery/drivers
   * و/delivery/review و/driver) صارت إحالات لحظية إلى v2 — تسمياتها
   * الموتى سقطت مع صفحاتها (نمط M6.1: تسميات المسارات المحذوفة تسقط
   * مع صفحاتها)؛ المسار القديم يسقط إلى تسمية بادئته العامة حتى تحيله
   * الإحالة إلى نظيره v2 الحي. */
  /* M5.1+ (مانج-في₂ المرحلة 5): أسطح مانج الجديدة — تسميات سياقية من
   * كتالوج مانج (§10) عبر بابه المعلن: لا حرفية نص هنا لسطح مانج. */
  if (pathname.startsWith("/manage/start")) return manageT("t.project_name");
  if (pathname.startsWith("/manage/op/sale-delivery")) return manageT("f.sale_delivery");
  if (pathname.startsWith("/manage/op/prepayment")) return manageT("a.prepayment");
  if (pathname.startsWith("/manage/op/collect")) return manageT("op.collect_pay");
  if (pathname.startsWith("/manage/op/expense")) return manageT("op.expense");
  if (pathname.startsWith("/manage/op/owner")) return manageT("op.owner");
  if (pathname.startsWith("/manage/op/transfer")) return manageT("op.transfer");
  if (pathname.startsWith("/manage/op/")) return manageT("op.sale");
  if (pathname.startsWith("/manage/reconcile")) return manageT("op.reconcile");
  if (pathname.startsWith("/manage/settings")) return manageT("t.settings");
  if (pathname.startsWith("/manage/products") || pathname.startsWith("/manage/product"))
    return manageT("s.products");
  if (pathname.startsWith("/manage/sale/")) return manageT("op.sale");
  /* M5.3: المتتبّع P-20 — تسميته الخاصة قبل سقف «/manage» العام. */
  if (pathname.startsWith("/manage/tracker")) return manageT("s.tracker");
  if (pathname.startsWith("/manage/return/orders")) return manageT("s.overdue_orders");
  if (pathname.startsWith("/manage/return/")) return manageT("s.balances");
  if (pathname.startsWith("/manage/boxes")) return manageT("s.boxes");
  if (pathname.startsWith("/manage/activity")) return manageT("s.activity");
  if (pathname.startsWith("/manage/balances")) return manageT("s.balances");
  if (pathname.startsWith("/manage/finance/income")) return manageT("rep.income");
  if (pathname.startsWith("/manage/finance/position")) return manageT("rep.position");
  if (pathname.startsWith("/manage/finance/sources")) return manageT("rep.sources");
  if (pathname.startsWith("/manage/finance")) return manageT("tab.finance");
  if (pathname.startsWith("/manage")) return manageT("s.now");
  /* لوحة الإدارة (أ.3 بقرار D-010، الخطوة 3): تسميات سياقية لمساراتها
   * داخل الإطار الإداري — الأخص قبل العام. الخطوة 4 (أ.4/أ.13): «بانتظارك»
   * تحل محل اللوحة القديمة، وأقسام السوق والتوصيل داخل الإطار. */
  if (pathname === "/admin/audit" || pathname.startsWith("/admin/audit/")) return "السجل";
  if (pathname === "/admin/settings" || pathname.startsWith("/admin/settings/")) return "إعدادات الإدارة";
  /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026):
   * الشاشة الجديدة /admin/market — الأخص قبل القديم الذي يبقى حياً. */
  if (pathname === "/admin/market") return "مراجعة السوق";
  if (pathname.startsWith("/admin/market/review")) return "مراجعة السوق";
  if (pathname.startsWith("/admin/delivery/changes/")) return "تعديل ملف سائق";
  if (pathname.startsWith("/admin/delivery/requests/")) return "مراجعة تقديم سائق";
  if (pathname.startsWith("/admin/delivery/drivers/")) return "سجل السائق";
  if (pathname.startsWith("/admin/delivery/projects/")) return "مشروع التوصيل";
  if (pathname.startsWith("/admin/delivery/cases/")) return "لدى الإدارة";
  if (pathname.startsWith("/admin/delivery/requests")) return "طلبات السائقين";
  if (pathname.startsWith("/admin/delivery/documents")) return "الوثائق";
  if (pathname.startsWith("/admin/delivery/route-requests")) return "طلبات الطرق والدعوات";
  if (pathname.startsWith("/admin/delivery/flags")) return "الإشارات المتكررة";
  if (pathname.startsWith("/admin/delivery/drivers")) return "السائقون";
  if (pathname.startsWith("/admin/delivery/cases")) return "لدى الإدارة";
  if (pathname.startsWith("/admin/delivery")) return "المهام والبحث";
  if (pathname.startsWith("/admin")) return "بانتظارك";
  return (
    primaryNavigation.find(
      item => item.href === pathname || (item.href !== "/" && pathname.startsWith(item.href)),
    )?.label ?? "مايكرو"
  );
}
