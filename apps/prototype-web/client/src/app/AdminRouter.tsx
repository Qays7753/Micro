/**
 * لوحة الإدارة — فرع الإدارة في الموجّه (أ.3 بقرار المالك D-010، الخطوة 3):
 * الإطار الإداري (AdminShell) يغلّف مسارات /admin وحدها — الفصل على
 * مستوى الموجّه (MicroRouter.tsx) لا داخل الشاشات، والمسارات العادية
 * تبقى على MicroAppShell كما هي بلا أي تغيير.
 *
 * الخطوة 4 (أ.4/أ.13): «بانتظارك» تحل محل لوحة /admin القديمة، وشاشات
 * السوق والتوصيل تدخل الإطار بمساراتها الجديدة تحت /admin (المحتوى
 * نفسه والمكوّنات نفسها — بلا نسخ وبلا إعادة كتابة منطق)، والمسارات
 * القديمة تعمل وتحوّل المدير إلى نظائره هنا (MicroRouter). شاشات التوصيل
 * هنا خلف الجلسة (requireSession) وبلا بوابة المفتاح (أ.9): الإدارة لا
 * تمر على مفاتيح ميزات المستخدمين.
 *
 * الخطوة 5 (أ.6/أ.13): صفحة الشخص /admin/people/:id، وعرض الحجز للقراءة
 * /admin/delivery/bookings/:bookingNo، وعرض الإعلان المركز
 * /admin/market/review/listing/:id — روابط مباشرة تعمل بالتحديث من
 * نتائج البحث وصفحة الشخص والسجل.
 */
import { lazy, Suspense } from "react";
import { Route, Switch, useParams } from "wouter";
import { AdminShell } from "@/components/layout/AdminShell";
import { requireSession } from "@/app/RequireNetworkSession";

const AdminAwaitingPage = lazy(() => import("@/pages/admin/AdminAwaitingPage"));
const AdminSettingsPage = lazy(() => import("@/pages/admin/AdminSettingsPage"));
const AdminAuditPage = lazy(() => import("@/pages/admin/AdminAuditPage"));
/* الخطوة 5 (أ.6): صفحة الشخص وعرض الحجز للقراءة. */
const AdminPersonPage = lazy(() => import("@/pages/admin/AdminPersonPage"));
const AdminBookingViewPage = lazy(() => import("@/pages/admin/AdminBookingViewPage"));
/* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2): شاشة مراجعة السوق
 * الجديدة /admin/market بالتصميم MK-28 (أربع تبويبات — التبويب من ?tab=). */
const AdminMarketPage = lazy(() => import("@/pages/admin/AdminMarketPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));
/* أ.13 (الخطوة 4): الشاشات القائمة نفسها تدخل الإطار — بلا نسخ. مراجعة
 * السوق بوضع التضمين (زر «رجوع» يختفي لأن الإطار يوفر التنقل). */
const MarketReview = lazy(() => import("@/pages/MarketReview"));
/* شاشات إدارة التوصيل (A-01…A-17): المكوّنات نفسها التي تعمل على
 * مساراتها القديمة — خلف الجلسة وبلا بوابة المفتاح (أ.9). */
const AdminDeliveryPage = lazy(() => import("@/pages/delivery/AdminDeliveryPage"));
const AdminDriverRequestsPage = lazy(() => import("@/pages/delivery/AdminDriverRequestsPage"));
const AdminDriverReviewPage = lazy(() =>
  import("@/pages/delivery/AdminDriverReviewPage").then(m => ({
    default: m.AdminDriverReviewPage,
  })),
);
const AdminProfileChangePage = lazy(() =>
  import("@/pages/delivery/AdminProfileChangePage").then(m => ({
    default: m.AdminProfileChangePage,
  })),
);
const AdminDriversPage = lazy(() => import("@/pages/delivery/AdminDriversPage"));
const AdminDriverLogPage = lazy(() => import("@/pages/delivery/AdminDriverLogPage"));
const AdminSuspendDriverPage = lazy(() => import("@/pages/delivery/AdminSuspendDriverPage"));
const AdminProjectSuspendPage = lazy(() =>
  import("@/pages/delivery/QuickProjectPages").then(m => ({ default: m.AdminProjectSuspendPage })),
);
const AdminDeliveryCasesPage = lazy(() => import("@/pages/delivery/AdminDeliveryCasesPage"));
const AdminCaseDetailPage = lazy(() =>
  import("@/pages/delivery/AdminCaseDetailPage").then(m => ({ default: m.AdminCaseDetailPage })),
);
const AdminProjectPage = lazy(() => import("@/pages/delivery/AdminProjectPage"));
const AdminFlagsPage = lazy(() =>
  import("@/pages/delivery/AdminFlagsPage").then(m => ({ default: m.AdminFlagsPage })),
);
const AdminDocumentsPage = lazy(() => import("@/pages/delivery/AdminDocumentsPage"));
const AdminRouteRequestsPage = lazy(() =>
  import("@/pages/delivery/AdminRouteRequestsPage").then(m => ({
    default: m.AdminRouteRequestsPage,
  })),
);

/* المسارات ذات المعاملات: الشاشة تقرأ معرفها من المسار (useParams) —
 * تُركّب كعنصر خلف الجلسة (bouter's typed routes تعطي props للمسارات
 * ذات المعاملات، والشاشات القائمة لا تتوقعها). */
const SessionedAdminDriverReviewPage = requireSession(AdminDriverReviewPage);
const SessionedAdminProfileChangePage = requireSession(AdminProfileChangePage);
const SessionedAdminDriverLogPage = requireSession(AdminDriverLogPage);
const SessionedAdminSuspendDriverPage = requireSession(AdminSuspendDriverPage);
const SessionedAdminCaseDetailPage = requireSession(AdminCaseDetailPage);
const SessionedAdminProjectPage = requireSession(AdminProjectPage);
const SessionedAdminPersonPage = requireSession(AdminPersonPage);
/* الخطوة 5 (أ.6): عرض الإعلان المركز في غلاف مراجعة السوق — الشاشة
 * القائمة نفسها بوضع التضمين والتركيز. */
function AdminListingFocusRoute() {
  const params = useParams<{ listingId?: string }>();
  return <MarketReview embedded focus={{ kind: "listing", id: params.listingId ?? "" }} />;
}
const SessionedAdminFlagsPage = requireSession(AdminFlagsPage);

/** فرع الإدارة في الموجّه: الإطار يغلّف مسارات /admin وحدها. */
export function AdminRouter() {
  return (
    <AdminShell>
      <Suspense fallback={<RouteLoadingState />}>
        <Switch>
          {/* الخطوة 4 (أ.4): «بانتظارك» — قائمة الطوابير الموحدة. */}
          <Route path="/admin" component={AdminAwaitingPage} />
          <Route path="/admin/settings" component={AdminSettingsPage} />
          <Route path="/admin/audit" component={AdminAuditPage} />
          {/* الخطوة 5 (أ.6): صفحة الشخص — من البحث وكل رابط اسم شخص. */}
          <Route path="/admin/people/:identityId">
            <SessionedAdminPersonPage />
          </Route>
          {/* الخطوة 5 (أ.6/أ.11 البند 5): عرض الحجز للقراءة — الشاشة نفسها بلا
           * شريط قرار للحجز الذي ليس لدى الإدارة. */}
          <Route
            path="/admin/delivery/bookings/:bookingNo"
            component={requireSession(AdminBookingViewPage)}
          />
          {/* الموجة 7 (الخطوة 2): الشاشة الجديدة للمراجعة بالنموذج الجديد —
           * بوابة الجلسة الإدارية داخلها (نمط «بانتظارك» نفسه). */}
          <Route path="/admin/market" component={AdminMarketPage} />
          {/* أ.13: السوق والتوصيل داخل الإطار — الشاشات القائمة نفسها.
           * القاعدة الحاكمة (wave-7): القديم يبقى حياً بالرابط حتى الموجة 8. */}
          <Route path="/admin/market/review" component={() => <MarketReview embedded />} />
          {/* الخطوة 5 (أ.6): عرض الإعلان المركز — من البحث وصفوف إعلانات الشخص. */}
          <Route path="/admin/market/review/listing/:listingId">
            <AdminListingFocusRoute />
          </Route>
          <Route path="/admin/delivery" component={requireSession(AdminDeliveryPage)} />
          <Route path="/admin/delivery/requests" component={requireSession(AdminDriverRequestsPage)} />
          <Route path="/admin/delivery/requests/:id">
            <SessionedAdminDriverReviewPage />
          </Route>
          <Route path="/admin/delivery/changes/:id">
            <SessionedAdminProfileChangePage />
          </Route>
          <Route path="/admin/delivery/drivers" component={requireSession(AdminDriversPage)} />
          <Route path="/admin/delivery/drivers/:id">
            <SessionedAdminDriverLogPage />
          </Route>
          <Route path="/admin/delivery/drivers/:id/suspend">
            <SessionedAdminSuspendDriverPage />
          </Route>
          <Route
            path="/admin/delivery/projects/suspend"
            component={requireSession(AdminProjectSuspendPage)}
          />
          <Route path="/admin/delivery/cases" component={requireSession(AdminDeliveryCasesPage)} />
          <Route path="/admin/delivery/cases/:caseId">
            <SessionedAdminCaseDetailPage />
          </Route>
          <Route path="/admin/delivery/projects/:projectId">
            <SessionedAdminProjectPage />
          </Route>
          <Route path="/admin/delivery/flags">
            <SessionedAdminFlagsPage />
          </Route>
          <Route path="/admin/delivery/documents" component={requireSession(AdminDocumentsPage)} />
          <Route path="/admin/delivery/route-requests" component={requireSession(AdminRouteRequestsPage)} />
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
