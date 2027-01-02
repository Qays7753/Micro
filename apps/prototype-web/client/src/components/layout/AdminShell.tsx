/**
 * لوحة الإدارة — الإطار (أ.3 المعدّل بقرار المالك D-010، 12/12/2026):
 * هيكل إدارة مستقل يغلّف كل مسار يبدأ بـ/admin بدل MicroAppShell — الفصل
 * على مستوى الموجّه (MicroRouter.tsx) لا داخل الشاشات؛ بمخرجاته يزول
 * تلقائيًا كل عنصر من شريط مستخدم التطبيق (مربع الحساب والإشعارات
 * و«اسأل مايكرو») عن مسارات الإدارة، والمسارات العادية تبقى على
 * MicroAppShell كما هي بلا أي تغيير.
 *
 * الخطوة 3 (الإطار ووضع العمود الواحد):
 *  - الشريط العلوي: «Micro · الإدارة» واسم المدير بقائمة فيها «اخرج»
 *    (تسجيل الخروج القائم signOutAndRefresh). لا حقل بحث في هذه الخطوة
 *    إطلاقًا — يُضاف مع وظيفته في الخطوة 5 (لا حقل بلا وظيفة).
 *
 * الخطوة 5 (أ.6): حقل البحث في الشريط العلوي — في كل شاشة إدارة،
 * والاختصار «/» يركّز عليه، والقائمة المنسدلة بأقسامها الثلاثة وEnter
 * يفتح الأولى. يظهر لحساب الإدارة وحده.
 *  - الشريط الجانبي يمينًا بعرض 240 عند 1024 فأكثر؛ وتحت 1024 والهاتف
 *    يفتحه زر القائمة، والضغط على عنصر يغلق القائمة ويفتح شاشته.
 *  - عناصر السوق والتوصيل تفتح شاشاتها القائمة كما هي خارج الإطار
 *    مؤقتًا (الخطوة 4 تنقلها داخله) — لا نسخ جديدة ولا تعديل فيها.
 *  - الحاوية: عمود واحد بعرض كامل على الكمبيوتر والهاتف، والشاشات
 *    المصممة للهاتف بلا ترتيب سطح مكتب يحدّها 720 في وسط المحتوى.
 *  - الحساب العادي يفتح /admin: «هذا الحساب ليس حساب إدارة.» وزر
 *    «ارجع إلى Micro» (أ.2.4). حارس تحويل المدير (أ.2.3) في وحدة
 *    app/AdminRouteBarrier.tsx الصغيرة. الخادم يبقى الحكم — هذا تنقل
 *    وتجربة.
 */
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ChevronDown, LogOut, Menu } from "lucide-react";
/* أنماط الإطار تسافر مع الشريحة الإدارية الكسولة لا مع حزمة إقلاع
 * المستخدمين (Vite يقسم CSS بالاستيراد المكوّني كما JS). */
import "@/styles/admin.css";
import { getNavigationLabel } from "@/app/navigation";
import { pathnameOnly } from "@/app/routeClassifier";
import { useNetworkSession } from "@/app/useNetworkSession";
import { confirmSignoutWithUnsentSteps } from "@/application/session";
import { Button } from "@/components/primitives";
/* الخطوة 4 (أ.4): عدد «بانتظارك» بجانب بنده في الشريط الجانبي. */
import { AdminAwaitingCountProvider, useAdminAwaitingCount } from "./AdminAwaitingCount";
/* الخطوة 5 (أ.6): حقل البحث في الشريط العلوي — في كل شاشة إدارة. */
import { AdminSearch } from "./AdminSearch";
/* ص11 (أمر 29/12/2026): لافتة الانقطاع نفسها الموجودة في السوق. */
import { PwaRuntimeNotice } from "@/pwa/PwaRuntimeNotice";

/** هل هذا مسار لوحة الإدارة؟ (قرار الفرع في الموجّه — أ.3) */
export function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

/** بنود الشريط الجانبي بترتيب أ.3 — الخطوة 4 (أ.13): الأقسام داخل
 * الإطار بمساراتها الجديدة تحت /admin، والعدد بجانب «بانتظارك» (أ.4). */
const SIDEBAR_SECTIONS: readonly {
  id: string;
  label: string | null;
  items: readonly { href: string; label: string; testid: string }[];
}[] = [
  {
    id: "awaiting",
    label: null,
    items: [{ href: "/admin", label: "بانتظارك", testid: "admin-nav-awaiting" }],
  },
  {
    id: "market",
    label: "السوق",
    /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026):
     * الشاشة الجديدة /admin/market تأخذ مكان المسار القديم في تنقل
     * الإدارة. الموجة 8 (أمر wave-8.md): القديم حُذف نهائياً — الخطوة 1
     * حوّلت مساراته القديمة تحويلاً دائماً وهذه هي شاشة السوق الوحيدة. */
    items: [{ href: "/admin/market", label: "مراجعة السوق", testid: "admin-nav-market-review" }],
  },
  {
    id: "delivery",
    label: "التوصيل",
    items: [
      { href: "/admin/delivery", label: "المهام والبحث", testid: "admin-nav-delivery-tasks" },
      { href: "/admin/delivery/cases", label: "لدى الإدارة", testid: "admin-nav-delivery-cases" },
      { href: "/admin/delivery/requests", label: "طلبات السائقين", testid: "admin-nav-delivery-requests" },
      { href: "/admin/delivery/drivers", label: "السائقون", testid: "admin-nav-delivery-drivers" },
      { href: "/admin/delivery/flags", label: "الإشارات المتكررة", testid: "admin-nav-delivery-flags" },
      { href: "/admin/delivery/documents", label: "الوثائق", testid: "admin-nav-delivery-documents" },
      {
        href: "/admin/delivery/route-requests",
        label: "طلبات الطرق والدعوات",
        testid: "admin-nav-delivery-routes",
      },
    ],
  },
  {
    id: "records",
    label: null,
    items: [
      { href: "/admin/audit", label: "السجل", testid: "admin-nav-audit" },
      /* ح3 (أمر pre-trial-hardening — 28/12/2026): «الأعطال» — قارئ أعطال
       * الشاشات المبلَّغة، بلا أي بيانات شخصية. */
      { href: "/admin/errors", label: "الأعطال", testid: "admin-nav-errors" },
      /* أمر «أبلغ عن مشكلة» (30/12/2026): «بلاغات المستخدمين» بجانب
       * «الأعطال» — قارئ/معلّم إداري بلا أي فعل تجاري. */
      { href: "/admin/problem-reports", label: "بلاغات المستخدمين", testid: "admin-nav-problem-reports" },
      /* أمر «اسأل مايكرو» (31/12/2026): «المساعد الذكي» — تشغيل المساعد
       * والصوت وحدوده واستهلاكه؛ مطفأ افتراضياً. */
      { href: "/admin/ask", label: "المساعد الذكي", testid: "admin-nav-ask" },
      { href: "/admin/settings", label: "الإعدادات", testid: "admin-nav-settings" },
      /* مركز التحكم (أمر 2/1/2027): فتح الأقسام وإغلاقها والحدود والرسائل. */
      { href: "/admin/control", label: "مركز التحكم", testid: "admin-nav-control" },
    ],
  },
];

/** أ.2.4: الحساب العادي الذي يفتح /admin يرى الرفض الصادق وواحدة واضحة. */
function AdminAccessRefusal() {
  const [, navigate] = useLocation();
  return (
    <div className="admin-frame admin-frame--refusal" dir="rtl" data-testid="admin-access-refusal">
      <h1>هذا الحساب ليس حساب إدارة.</h1>
      <Button action="secondary" onClick={() => navigate("/")} data-testid="admin-back-to-micro">
        ارجع إلى Micro
      </Button>
    </div>
  );
}

/**
 * الحاوية: عمود واحد بعرض كامل، والشاشات المصممة للهاتف بلا ترتيب سطح
 * مكتب (شاشات السوق والتوصيل القائمة — أ.13) يحدّها 720 في وسط مساحة
 * المحتوى؛ و«بانتظارك» (الخطوة 4) بتخطيط قائمة + تفاصيل بعرض كامل
 * (D-010)، والسجل والإعدادات بعرض كامل.
 */
function contentFrameOf(pathname: string): "full" | "phone-max" {
  if (pathname.startsWith("/admin/market/") || pathname.startsWith("/admin/delivery/")) {
    return "phone-max";
  }
  return "full";
}

/** بند «بانتظارك» — العدد بجانبه دائماً (أ.3/أ.4)، وقبل أول قراءة ناجحة
 * يظهر الشريط بلا رقم (لا صفر كاذب قبل القراءة). */
function AwaitingSidebarItem({
  href,
  testid,
  active,
  onOpen,
}: {
  href: string;
  testid: string;
  active: boolean;
  onOpen: () => void;
}) {
  const { count } = useAdminAwaitingCount();
  return (
    <button
      type="button"
      className="admin-frame-sidebar-item"
      data-active={active}
      data-testid={testid}
      onClick={onOpen}
    >
      <span>بانتظارك</span>
      {count !== null ? <span className="admin-frame-sidebar-count">{count}</span> : null}
    </button>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const [location, navigate] = useLocation();
  const pathname = pathnameOnly(location);
  const { session, loading, failed, signOutAndRefresh } = useNetworkSession();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  /* عنوان المستند يتبع المسار الكنوني نفسه الذي تستعمله القشرة العامة. */
  useEffect(() => {
    document.title = getNavigationLabel(pathname);
  }, [pathname]);

  /* إغلاق قائمة الحساب بالنقر خارجها وبزري Escape — نمط قائمة الشعار نفسه. */
  const closeAccountMenu = useCallback((restoreFocus: boolean) => {
    setAccountMenuOpen(false);
    if (restoreFocus) accountButtonRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (accountMenuRef.current?.contains(event.target as Node)) return;
      if (accountButtonRef.current?.contains(event.target as Node)) return;
      closeAccountMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeAccountMenu(true);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [accountMenuOpen, closeAccountMenu]);

  /* الضغط على بند في الشريط الجانبي يغلق القائمة (الهاتف) ويفتح شاشته. */
  const sidebarNavigate = (href: string) => {
    setSidebarOpen(false);
    navigate(href);
  };

  const signOut = () => {
    /* خ2 (المرحلة 1): تحذير الأمر عند خطوات سائق غير مرسلة — الرفض يوقف
     * الخروج (الخطوات ستُمسح معه). */
    if (!confirmSignoutWithUnsentSteps()) return;
    closeAccountMenu(true);
    void signOutAndRefresh();
  };

  /* أ.2.4: الحساب العادي الموثق لا يرى الإطار — الرفض الصادق يحل محله. */
  if (!loading && !failed && session.authenticated && session.isAdmin !== true) {
    return <AdminAccessRefusal />;
  }

  const adminName = session.identity?.displayName?.trim() || session.identity?.email?.trim() || "الإدارة";
  const contentFrame = contentFrameOf(pathname);
  const isActive = (href: string) =>
    href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <AdminAwaitingCountProvider>
      <div className="admin-frame" data-sidebar-open={sidebarOpen} dir="rtl">
        <header className="admin-frame-topbar">
          <button
            className="admin-frame-menu-button"
            type="button"
            aria-label="قائمة لوحة الإدارة"
            aria-expanded={sidebarOpen}
            aria-controls="admin-frame-sidebar"
            data-testid="admin-sidebar-toggle"
            onClick={() => setSidebarOpen(open => !open)}
          >
            <Menu aria-hidden="true" />
          </button>
          <span className="admin-frame-brand">Micro · الإدارة</span>
          {/* الخطوة 5 (أ.6): حقل البحث — كل شاشة إدارة، والاختصار «/». */}
          <AdminSearch />
          <div className="admin-frame-account">
            <button
              ref={accountButtonRef}
              className="admin-frame-account-button"
              type="button"
              aria-label="قائمة حساب الإدارة"
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              data-testid="admin-account-button"
              onClick={() => (accountMenuOpen ? closeAccountMenu(true) : setAccountMenuOpen(true))}
            >
              <span data-testid="admin-account-name">{adminName}</span>
              <ChevronDown aria-hidden="true" data-open={accountMenuOpen} />
            </button>
            {accountMenuOpen ? (
              <div
                ref={accountMenuRef}
                className="admin-frame-account-menu"
                role="menu"
                aria-label="حساب الإدارة"
                data-testid="admin-account-menu"
              >
                <button className="admin-frame-account-item" type="button" role="menuitem" onClick={signOut}>
                  <LogOut aria-hidden="true" />
                  <span>اخرج</span>
                </button>
              </div>
            ) : null}
          </div>
        </header>
        <div className="admin-frame-body">
          {sidebarOpen ? (
            <button
              className="admin-frame-backdrop"
              type="button"
              aria-label="أغلق القائمة"
              data-testid="admin-sidebar-backdrop"
              onClick={() => setSidebarOpen(false)}
            />
          ) : null}
          <nav
            id="admin-frame-sidebar"
            className="admin-frame-sidebar"
            aria-label="أقسام لوحة الإدارة"
            data-testid="admin-sidebar"
          >
            {SIDEBAR_SECTIONS.map(section => (
              <div className="admin-frame-sidebar-group" key={section.id}>
                {section.label ? <p className="admin-frame-sidebar-group-label">{section.label}</p> : null}
                {section.items.map(item =>
                  item.testid === "admin-nav-awaiting" ? (
                    <AwaitingSidebarItem
                      key={item.href}
                      href={item.href}
                      testid={item.testid}
                      active={isActive(item.href)}
                      onOpen={() => sidebarNavigate(item.href)}
                    />
                  ) : (
                    <button
                      key={item.href}
                      type="button"
                      className="admin-frame-sidebar-item"
                      data-active={isActive(item.href)}
                      data-testid={item.testid}
                      onClick={() => sidebarNavigate(item.href)}
                    >
                      {item.label}
                    </button>
                  ),
                )}
              </div>
            ))}
          </nav>
          <main className="admin-frame-main" data-content-frame={contentFrame}>
            {/* ص11 (أمر 29/12/2026): لافتة الانقطاع نفسها الموجودة في السوق
             * تظهر في إطار الإدارة — بطاقة «أنت غير متصل الآن» بrole=status. */}
            <PwaRuntimeNotice />
            {children}
          </main>
        </div>
      </div>
    </AdminAwaitingCountProvider>
  );
}
