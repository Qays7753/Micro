/**
 * Micro design reminder: navigation stays phone-first, task-oriented, and uses
 * the official semantic design system rather than a generic admin dashboard.
 */
import type { LucideIcon } from "lucide-react";
import { CircleUserRound, ClipboardList, History, House, Store, Truck, WalletCards } from "lucide-react";
/* M5.1+ (مانج-في₂ المرحلة 5): كتالوج نصوص مانج (§10/§11) — مصدر تسميات
 * أسطح مانج حصرًا (لا حرفية عربية لسطح مانج في هذا الملف). */
import { t as manageT } from "@/application/manage/strings";
import { pathnameOnly } from "@/app/routeClassifier";

export type NavigationItem = { href: string; label: string; icon: LucideIcon };

/* M-11 (أمر 26/12/2026 — المواصفة 9.0/الكونسبت §4.2): شريط السائق
 * بأربعة تبويبات — الطلبات، عملي، سجلّي، ملفي — القائمة نفسها تعرّفها
 * BottomNav القائم (لا شريط ثانٍ). تسمياتها حرفية من المواصفة (2260).
 * البادئة العامة بلا «dl.» — نمط تسميات المقاعد الخمسة نفسه. */
export const driverNavigation: readonly NavigationItem[] = [
  { href: "/v2/driver/requests", label: "الطلبات", icon: ClipboardList },
  { href: "/v2/driver/work", label: "مهامي", icon: Truck },
  { href: "/v2/driver/log", label: "سجلّي", icon: History },
  { href: "/v2/driver/profile", label: "ملفي", icon: CircleUserRound },
];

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

/** اسم المساعد في كل مكان (أمر الشاشة 31/12/2026: «اسأل مايكرو»). */
export const ASK_NAME = "اسأل مايكرو";

/** صفحات المالية التي تحمل زر «اسأل مايكرو» أعلى يسار الترويسة (أمر الشاشة
 * 31/12/2026 — ح1): الرئيسية ومانج والمالية والطلبات؛ ولا يظهر في السوق ولا
 * التوصيل ولا الإدارة ولا في «اسأل مايكرو» نفسها. القاعدة مسارً مجردًا فقط. */
export function showsAskEntry(location: string): boolean {
  const pathname = pathnameOnly(location);
  return (
    pathname === "/" ||
    pathname === "/orders" ||
    pathname === "/review" ||
    pathname.startsWith("/manage/") ||
    pathname.startsWith("/finance")
  );
}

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
  /* EX-D21 (Phase B): مدخل «اسأل مايكرو» — سطح عمق واحد بلا شريط سفلي.
   * أمر «شاشة اسأل مايكرو» 31/12/2026 (DOC-079/WS-277): الاسم في كل مكان
   * «اسأل مايكرو»، ومدخله زر بشعار مايكرو أعلى صفحات المالية (showsAskEntry). */
  if (pathname === "/ask" || pathname.startsWith("/ask/")) return ASK_NAME;
  /* EX-D18 (عقد 26 §8): تسميات سياقية لمسارات السوق فوق مقعد الشريط نفسه. */
  if (pathname === "/market/vendor" || pathname.startsWith("/market/vendor/")) return "مساحة المورد";
  if (pathname.startsWith("/market/listing/")) return "تفاصيل الإعلان";
  /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 3): تسمية سياقية لمساري
   * المحفوظة ومركز التنبيهات فوق مقعد السوق نفسه. */
  if (pathname === "/market/saved") return "المحفوظة";
  /* أمر ما قبل الإطلاق 6.5 (SYS-58 — معجم «الإشعارات»): مركز إشعارات المالك
   * الموحّد — «الإشعارات» للمستخدم؛ «بانتظارك» للإدارة وحدها (أعلاه). */
  if (pathname === "/notifications") return "الإشعارات";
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
  /* #45 (المرحلة 2-ج): نوافذ الطلب بأسمائها الحقيقية — سطر لكل مسار قبل
   * السطر العام، بنصوص الكتالوج (كانت كلها «بيع أو طلب»). */
  if (pathname.startsWith("/manage/op/deliver")) return manageT("a.deliver");
  if (pathname.startsWith("/manage/op/return")) return manageT("a.return");
  if (pathname.startsWith("/manage/op/cancel-sale")) return manageT("op.cancel_sale");
  if (pathname.startsWith("/manage/op/writeoff") || pathname.startsWith("/manage/op/write-off"))
    return manageT("f.short_writeoff");
  if (pathname.startsWith("/manage/op/price-correction")) return manageT("a.price_correction");
  if (pathname.startsWith("/manage/op/undo-delivery")) return manageT("a.undo_delivery");
  if (pathname.startsWith("/manage/op/cancel")) return manageT("a.cancel");
  if (pathname.startsWith("/manage/op/tracker-hide")) return manageT("a.hide_tracker");
  if (pathname.startsWith("/manage/op/")) return manageT("op.sale");
  if (pathname.startsWith("/manage/reconcile")) return manageT("op.reconcile");
  if (pathname.startsWith("/manage/settings")) return manageT("t.settings");
  if (pathname.startsWith("/manage/saved-components")) return manageT("s.saved_components");
  if (pathname.startsWith("/manage/products") || pathname.startsWith("/manage/product"))
    return manageT("s.products");
  if (pathname.startsWith("/manage/sale/")) return manageT("op.sale");
  /* M5.3: المتتبّع P-20 — تسميته الخاصة قبل سقف «/manage» العام. */
  if (pathname.startsWith("/manage/tracker")) return manageT("s.tracker");
  /* أمر «راجع فلوسك» 29/12/2026 (ر4): تسمية الشاشة الواحدة — من كتالوج
   * مانج (s.money_review) قبل مسارات العودة (ر6 يحوّلها). */
  if (pathname === "/manage/review" || pathname.startsWith("/manage/review/")) {
    return manageT("s.money_review");
  }
  /* أمر «مواعيد الدفع» 30/12/2026 (د2): تسمية الشاشة. */
  if (pathname === "/manage/payment-dates" || pathname.startsWith("/manage/payment-dates/")) {
    return manageT("s.payment_dates");
  }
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
  /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): تسمية صفحة «مركز التحكم» داخل الإطار الإداري. */
  if (pathname === "/admin/control" || pathname.startsWith("/admin/control/")) return "مركز التحكم";
  /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2): الشاشة الجديدة
   * /admin/market — والموجة 8 (الخطوة 1): مسار المراجعة القديمة صار
   * إحالة دائمة فسقطت تسميته الميتة (نمط v1: التسمية تسقط مع صفحتها). */
  if (pathname === "/admin/market" || pathname.startsWith("/admin/market/")) return "مراجعة السوق";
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

/* ─── أمر ما قبل الإطلاق 6.5 (SYS-58/49/92) ─────────────────────────── */

/** ملكية عنوان الصفحة: المسار الذي سجّلته صفحته المعرّفة — القشرة لا تكتب
 * فوق عنوان مسار مملوك لصفحته (تشتق عنوانها من محتواها، كعنوان الإعلان)،
 * وتعود للتسمية الكنونية متى لا مالك للمسار الحالي. */
let pageOwnedTitlePath: string | null = null;

/** للصفحات: تسجيل ملكية عنوان مسارها — يُجرَّد الموقع داخلها (استعلام
 * وقيمة معامل) ليطابق تجريد القشرة نفسه؛ الصفحة تمرر موقعها الحي. */
export function claimPageTitle(location: string, title: string): void {
  pageOwnedTitlePath = pathnameOnly(location);
  document.title = title;
}

/** للقشرة: عنوان المسار الحالي — عنوان صفحته المعرّفة إن وجد، وإلا التسمية
 * الكنونية. تُمرر النتيجة إلى document.title كما كانت القشرة تفعل. */
export function shellDocumentTitleFor(pathname: string): string {
  return pageOwnedTitlePath === pathname ? document.title : getNavigationLabel(pathname);
}

/** جملة حفظ البيانات حسب السياق (SYS-49/92 + M-07 أمر 27/12/2026): بيانات
 * مانج المالية في حسابك على الخادم؛ والحساب والسوق والتوصيل سحابية — ومحفوظات
 * الحاسبة على الجهاز — في سطر واحد صادق على كل سياق. */
export function storageTruthNoteFor(pathname: string): string {
  const manageSurface =
    pathname.startsWith("/manage") || pathname === "/finance" || pathname === "/orders" || pathname === "/";
  return manageSurface
    ? "بيانات مشروعك المالية محفوظة في حسابك. وتبقى حسابات الأدوات على هذا الجهاز."
    : "بيانات حسابك ومشروعك والسوق والتوصيل محفوظة في حسابك على خادم Micro.";
}
