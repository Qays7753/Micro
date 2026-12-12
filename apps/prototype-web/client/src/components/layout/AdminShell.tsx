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
 *  - الشريط الجانبي يمينًا بعرض 240 عند 1024 فأكثر؛ وتحت 1024 والهاتف
 *    يفتحه زر القائمة، والضغط على عنصر يغلق القائمة ويفتح شاشته.
 *  - عناصر السوق والتوصيل تفتح شاشاتها القائمة كما هي خارج الإطار
 *    مؤقتًا (الخطوة 4 تنقلها داخله) — لا نسخ جديدة ولا تعديل فيها.
 *  - الحاوية: عمود واحد بعرض كامل على الكمبيوتر والهاتف، والشاشات
 *    المصممة للهاتف بلا ترتيب سطح مكتب يحدّها 720 في وسط المحتوى.
 *  - الحساب العادي يفتح /admin: «هذا الحساب ليس حساب إدارة.» وزر
 *    «ارجع إلى Micro» (أ.2.4). الخادم يبقى الحكم — هذا تنقل وتجربة.
 */
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { lazy, Suspense } from "react";
import { ChevronDown, LogOut, Menu } from "lucide-react";
import { getNavigationLabel } from "@/app/navigation";
import { pathnameOnly } from "@/app/routeClassifier";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button } from "@/components/primitives";

const AdminPanel = lazy(() => import("@/pages/admin/AdminPanel"));
const AdminSettingsPage = lazy(() => import("@/pages/admin/AdminSettingsPage"));
const AdminAuditPage = lazy(() => import("@/pages/admin/AdminAuditPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));

/** هل هذا مسار لوحة الإدارة؟ (قرار الفرع في الموجّه — أ.3) */
export function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

/**
 * أ.2.3: حساب الإدارة يُعاد إلى /admin من أي مسار في التطبيق العادي.
 * المستثنى (حتى تصل الإدارة إلى شاشاتها التي يفتحها الشريط الجانبي
 * مؤقتًا خارج الإطار حتى الخطوة 4): مراجعة السوق وكل /v2/admin/*.
 * لا توجد مسارات دخول/خروج في العميل (دخول Google خادمي)، وروابط
 * الوسائط والوثائق في شاشات الإدارة عناوين /api لا مسارات صفحات.
 */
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

/**
 * الحارس القشري للفرع العادي: يقرأ session.isAdmin على مستوى الموجّه،
 * وحين يتحقق أن الداخل مدير على مسار عادي يعيده إلى /admin. أثناء
 * التحميل وفشل التحقق يعرض المحتوى كما هو (لا حجب ولا ادعاء)، ولغير
 * المدير لا أثر إطلاقًا. الحماية الفعلية خادمية (أ.1/أ.2 من الخطوة 2).
 */
export function AdminRouteBarrier({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { session, loading, failed } = useNetworkSession();
  if (loading || failed || session.isAdmin !== true) return <>{children}</>;
  const pathname = pathnameOnly(location);
  if (isAdminPath(pathname) || isAdminBarrierExempt(pathname)) return <>{children}</>;
  return <Redirect to="/admin" />;
}

/** بنود الشريط الجانبي بترتيب أ.3 — الشاشات القائمة تفتح كما هي اليوم. */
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
    items: [{ href: "/market/review", label: "مراجعة السوق", testid: "admin-nav-market-review" }],
  },
  {
    id: "delivery",
    label: "التوصيل",
    items: [
      { href: "/v2/admin/delivery", label: "المهام والبحث", testid: "admin-nav-delivery-tasks" },
      { href: "/v2/admin/delivery/cases", label: "لدى الإدارة", testid: "admin-nav-delivery-cases" },
      { href: "/v2/admin/delivery/requests", label: "طلبات السائقين", testid: "admin-nav-delivery-requests" },
      { href: "/v2/admin/delivery/drivers", label: "السائقون", testid: "admin-nav-delivery-drivers" },
      { href: "/v2/admin/delivery/flags", label: "الإشارات المتكررة", testid: "admin-nav-delivery-flags" },
      { href: "/v2/admin/delivery/documents", label: "الوثائق", testid: "admin-nav-delivery-documents" },
      {
        href: "/v2/admin/delivery/route-requests",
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
      { href: "/admin/settings", label: "الإعدادات", testid: "admin-nav-settings" },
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
 * الحاوية: عمود واحد بعرض كامل على الكمبيوتر والهاتف، والشاشات المصممة
 * للهاتف بلا ترتيب سطح مكتب (لوحة /admin الحالية) يحدّها 720 في وسط
 * مساحة المحتوى حتى لا تتمدد على الكمبيوتر (أ.3).
 */
function contentFrameOf(pathname: string): "full" | "phone-max" {
  return pathname === "/admin" ? "phone-max" : "full";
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
              {section.items.map(item => (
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
              ))}
            </div>
          ))}
        </nav>
        <main className="admin-frame-main" data-content-frame={contentFrame}>
          {children}
        </main>
      </div>
    </div>
  );
}

/** فرع الإدارة في الموجّه: الإطار يغلّف مسارات /admin وحدها. */
export function AdminRouter() {
  return (
    <AdminShell>
      <Suspense fallback={<RouteLoadingState />}>
        <Switch>
          <Route path="/admin" component={AdminPanel} />
          <Route path="/admin/settings" component={AdminSettingsPage} />
          <Route path="/admin/audit" component={AdminAuditPage} />
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </AdminShell>
  );
}

function RouteLoadingState() {
  return (
    <div className="micro-route-loading" role="status">
      جارٍ فتح المسار…
    </div>
  );
}
