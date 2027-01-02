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
 * /admin/delivery/bookings/:bookingNo — روابط مباشرة تعمل بالتحديث من
 * نتائج البحث وصفحة الشخص والسجل.
 *
 * الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1): التبديل — شاشة
 * المراجعة القديمة (/admin/market/review وعرض الإعلان المركز
 * /admin/market/review/listing/:id) حُذفت، ومساراها صارا إحالتين دائمتين
 * إلى تبويب الإعلانات من الشاشة الجديدة /admin/market (الروابط القديمة
 * تعمل بالتحديث والتحديث المباشر — لا رابط قديم يعطي صفحة مكسورة).
 */
import { lazy, Suspense } from "react";
import { Redirect, Route, Switch } from "wouter";
import { AdminShell } from "@/components/layout/AdminShell";
import { requireSession } from "@/app/RequireNetworkSession";

const AdminAwaitingPage = lazy(() => import("@/pages/admin/AdminAwaitingPage"));
const AdminSettingsPage = lazy(() => import("@/pages/admin/AdminSettingsPage"));
/* مركز التحكم (أمر 2/1/2027 — الوكيل 2): الصفحة الواحدة لفتح الأقسام
 * وإغلاقها والحدود والرسائل والاسترجاع، داخل الإطار الإداري. */
const AdminControlCenterPage = lazy(() => import("@/pages/admin/AdminControlCenterPage"));
const AdminAuditPage = lazy(() => import("@/pages/admin/AdminAuditPage"));
/* ح3 (أمر pre-trial-hardening — 28/12/2026): صفحة «الأعطال» /admin/errors —
 * قارئ إداري بلا أي فعل (بوابة الجلسة الإدارية داخلها كنمط «بانتظارك»). */
const AdminErrorsPage = lazy(() => import("@/pages/admin/AdminErrorsPage"));
/* أمر «أبلغ عن مشكلة» (30/12/2026): صفحة «بلاغات المستخدمين» — قارئ/
 * معلّم إداري داخل الإطار الإداري كنمط «الأعطال». */
const AdminProblemReportsPage = lazy(() => import("@/pages/admin/AdminProblemReportsPage"));
/* أمر خادم المساعد الذكي (31/12/2026) — ذ8: صفحة إدارة «المساعد الذكي» —
 * إعدادات وحالة واستهلاك داخل الإطار الإداري كنمط «الإعدادات». */
const AdminAskPage = lazy(() => import("@/pages/admin/AdminAskPage"));
/* الخطوة 5 (أ.6): صفحة الشخص وعرض الحجز للقراءة. */
const AdminPersonPage = lazy(() => import("@/pages/admin/AdminPersonPage"));
const AdminBookingViewPage = lazy(() => import("@/pages/admin/AdminBookingViewPage"));
/* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2): شاشة مراجعة السوق
 * الجديدة /admin/market بالتصميم MK-28 (أربع تبويبات — التبويب من ?tab=). */
const AdminMarketPage = lazy(() => import("@/pages/admin/AdminMarketPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));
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
/* M-17 (أمر 26/12/2026): AdminProjectSuspendPage حُذفت — الإيقاف صار
 * داخل AdminProjectPage بجانب «إعادة التوصيل» (الشاشة القديمة كانت
 * تسرد مشاريع المدير نفسه فارغةً دائماً). */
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
const SessionedAdminFlagsPage = requireSession(AdminFlagsPage);

/** فرع الإدارة في الموجّه: الإطار يغلّف مسارات /admin وحدها. */
export function AdminRouter() {
  return (
    <AdminShell>
      <Suspense fallback={<RouteLoadingState />}>
        <Switch>
          {/* الخطوة 4 (أ.4): «بانتظارك» — قائمة الطوابير الموحدة. */}
          <Route path="/admin" component={AdminAwaitingPage} />
          <Route path="/admin/control" component={AdminControlCenterPage} />
          <Route path="/admin/settings" component={AdminSettingsPage} />
          <Route path="/admin/audit" component={AdminAuditPage} />
          <Route path="/admin/errors" component={AdminErrorsPage} />
          {/* أمر «أبلغ عن مشكلة» (30/12/2026): بلاغات المستخدمين. */}
          <Route path="/admin/problem-reports" component={AdminProblemReportsPage} />
          {/* أمر «اسأل مايكرو» (31/12/2026): إدارة المساعد الذكي. */}
          <Route path="/admin/ask" component={AdminAskPage} />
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
          {/* الموجة 8 (الخطوة 1 — التبديل): مسارا المراجعة القديمة إحالتان
           * دائمتان إلى تبويب الإعلانات من الشاشة الجديدة (الشاشة القديمة
           * حُذفت؛ الروابط القديمة من البحث وصفحة الشخص والسجل تصل). */}
          <Route path="/admin/market/review">
            <Redirect to="/admin/market?tab=listings" />
          </Route>
          <Route path="/admin/market/review/listing/:listingId">
            <Redirect to="/admin/market?tab=listings" />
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
          {/* M-17 (أمر 26/12/2026): مسار إيقاف المشروع المستقل حُذف — الإيقاف
           * داخل صفحة المشروع /admin/delivery/projects/:projectId نفسها. */}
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
      جارٍ فتح الصفحة…
    </div>
  );
}
