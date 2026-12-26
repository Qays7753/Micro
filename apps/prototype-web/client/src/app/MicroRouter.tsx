/**
 * Micro design reminder: routes render inside one continuous Android-like shell;
 * every destination has a clear next action and no desktop-only navigation split.
 *
 * M6.1 (المرحلة ٦ — جرد الحذف): أُزيلت مسارات مانج المالية القديمة كلها
 * (الطلبات والمسودات والبيع المباشر والجدولة والمالية القديمة والموردون
 * والصناديق والمخزون والكتالوج والأصول والقروض والأطراف والتحصيل والأساس)
 * مع صفحاتها المحذوفة؛ الباقي أسطح مانج-في₂ (M5) وأدواتي والسوق والتوصيل
 * واسأل والمشرف وملف المالك والإعدادات والتأسيس.
 */
import { lazy, Suspense, useState, type ComponentType, type ReactNode } from "react";
import { Redirect, Route, Switch, useLocation, useParams } from "wouter";
import { MicroAppShell } from "@/components/layout/MicroAppShell";
import { pathnameOnly } from "@/app/routeClassifier";
import { useNetworkSession } from "@/app/useNetworkSession";
/* لوحة الإدارة (أ.3 بقرار D-010، الخطوة 3): فرع إداري مستقل يغلّف كل
 * مسار يبدأ بـ/admin بدل MicroAppShell — الفصل هنا على مستوى الموجّه،
 * والمسارات العادية تبقى على MicroAppShell كما هي بلا أي تغيير. */
import { AdminRouteBarrier, isAdminPath } from "@/app/AdminRouteBarrier";
/* الإطار الإداري كله يُحمَّل كسولاً — حزمة الإقلاع تحمل الحارس الصغير فقط. */
const AdminRouter = lazy(() => import("@/app/AdminRouter").then(m => ({ default: m.AdminRouter })));
import { StartupGate } from "@/app/StartupGate";
/* بوابة الدخول (أمر المالك — البرومبت الموحّد 2026-12-01، الجزء 2): غلاف
 * واحد بسطر واحد أمام أي صفحة تحتاج جلسة Micro موثّقة — هلأ على أسطح مانج
 * حصرًا (كل مسارات /manage و/finance و/orders و/)؛ السوق والتوصيل وأدواتها
 * واسأل والمشرف كما هي بلا تغيير سلوك. التطبيق على جزء جديد لاحقًا =
 * السطر نفسه: component={requireSession(SomePage)}. */
import { requireSession } from "@/app/RequireNetworkSession";
/* W3 (brand launch splash): one-shot in-app launch splash at the existing startup boundary. */
import { BrandLaunchSplash } from "@/components/brand/BrandLaunchSplash";

/* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): إحالتان قديمتان
 * بمعرّف — wouter's Redirect لا يعوّض معاملات المسار، فالحاملان الصغيران
 * أدناه يقرآن المعرف ويحوّلان إلى نظيره v2 الحي (النمط الموثّق نفسه
 * لإحالات /setup و/finance/more: حامل تحويل لا صفحة). */
function LegacyBookingParamRedirect() {
  const params = useParams<{ id?: string }>();
  return <Redirect to={`/v2/bookings/${params.id ?? ""}`} />;
}
function LegacyDriverBookingParamRedirect() {
  const params = useParams<{ id?: string }>();
  return <Redirect to={`/v2/driver/requests/${params.id ?? ""}`} />;
}

/* لوحة الإدارة — الخطوة 4 (أ.13): إحالة المسارات القديمة إلى نظائرها
 * داخل الإطار الإداري. المدير الذي يفتح /market/review أو أي مسار من
 * /v2/admin/delivery/* يُحوَّل إلى مكانه تحت /admin (فتح الرابط مباشرة
 * وتحديث الصفحة يعطيان الصفحة الصحيحة)، وغير المدير يرى الشاشة كما هي
 * تماماً (بوابة الجلسة والمفتاح وحساب الصلاحيات كما كان). */
function AdminLegacyRoute({ to, children }: { to: string; children: ReactNode }) {
  const { session, loading, failed } = useNetworkSession();
  if (!loading && !failed && session.isAdmin === true) return <Redirect to={to} />;
  return <>{children}</>;
}

/** غلاف مسار إداري قديم: المدير → نظيره داخل /admin؛ وغيره → الشاشة كما هي. */
function adminLegacyRoute(to: string, Screen: ComponentType): ComponentType {
  function AdminLegacyScreen() {
    return (
      <AdminLegacyRoute to={to}>
        <Screen />
      </AdminLegacyRoute>
    );
  }
  return AdminLegacyScreen;
}

/* M5.2 (مانج-في₂ المرحلة 5 — UX §1): «مشروعي الآن» P-10 — وجهة الفتح
 * دائمًا؛ التطبيق يفتح عليه، وبغياب مشروع مالي يحوّل إلى P-01 (الورقة
 * الكاملة). نهج التبويب: مسار “/” كما هو — التغيير الوحيد المسموح على
 * الشريط هو الاسم («الرئيسية» ← «مشروعي الآن» — قرار ١١/D-12).
 * M-11 (أمر 26/12/2026): وجهة الفتح «/» حسب الواجهة النشطة — صفحة السائق
 * إن كانت الواجهة driver، والسوق لمن هو مورد فقط، وإلا P-10 كما كانت
 * (تُحمَّل كسولاً داخل SurfaceRootPage نفسها). */
const SurfaceRootPage = lazy(() => import("@/pages/SurfaceRootPage"));
const SettingsPage = lazy(() => import("@/pages/Settings"));
/* المجموعة ١ (ملف المالك): /profile — سطح بلا مقعد سادس؛ الدخول من الترويسة/الإعدادات. */
const Profile = lazy(() => import("@/pages/Profile"));
/* 6.3 (SYS-42/45): مركز إشعارات المالك الموحّد — مدخل الجرس الشخصي. */
const OwnerNotificationsPage = lazy(() => import("@/pages/OwnerNotifications"));
const NotFound = lazy(() => import("@/pages/NotFound"));
/* M5.1 (مانج-في₂ المرحلة 5 — UX §1 خريطة التطبيق): أسطح مانج الجديدة تحت
 * `pages/manage/` بمساراتها الخاصة؛ نموذج البداية P-01 عمق كامل (ورقة) —
 * يفتح من البطاقة الافتتاحية عند غياب مشروع مالي (R-24: الحساب الواحد
 * مشروع واحد). */
const ManageStartPage = lazy(() => import("@/pages/manage/StartPage"));
/* M5.2: إعدادات المشروع P-11 وتدفق العودة بعد الانقطاع P-12/P-13/P-14 —
 * كلها أوراق عمق كاملة (النماذج تخفي الشريط — UX §1.2). */
const ManageSettingsPage = lazy(() => import("@/pages/manage/SettingsPage"));
const ManageReturnOrdersPage = lazy(() => import("@/pages/manage/ReturnOrdersPage"));
const ManageReturnBalancesPage = lazy(() => import("@/pages/manage/ReturnBalancesPage"));
const ManageReturnConfirmPage = lazy(() => import("@/pages/manage/ReturnConfirmPage"));
/* M5.3: متتبّع الطلبات P-20 وتفاصيل الطلب P-21 (قارئان يبقيان الشريط —
 * U-005) ومنتجاتي P-22 قائمة قارئة، ومحرر المنتج P-23/P-24 ورقة عمق
 * كاملة بمسارها الخاص. */
const ManageTrackerPage = lazy(() => import("@/pages/manage/TrackerPage"));
const ManageSaleDetailPage = lazy(() => import("@/pages/manage/SaleDetailPage"));
const ManageProductsPage = lazy(() => import("@/pages/manage/ProductsPage"));
const ManageProductEditorPage = lazy(() => import("@/pages/manage/ProductEditorPage"));
/* M5.4: المالية P-30 في مقعد تبويب «المالية» + تقاريرها P-31/P-32/P-33
 * (قارئات يبقين الشريط السفلي — U-005). */
const ManageFinancePage = lazy(() => import("@/pages/manage/FinancePage"));
const ManageIncomePage = lazy(() => import("@/pages/manage/IncomePage"));
const ManagePositionPage = lazy(() => import("@/pages/manage/PositionPage"));
const ManageSourcesPage = lazy(() => import("@/pages/manage/SourcesPage"));
/* M5.5: الصناديق P-37 سطح قراءة (U-005) وP-38/P-39/P-40 أوراق عمق كاملة
 * (النماذج تخفي الشريط — UX §1.2). */
const ManageBoxesPage = lazy(() => import("@/pages/manage/BoxesPage"));
const ManageBoxAddPage = lazy(() => import("@/pages/manage/BoxAddPage"));
const ManageBoxMergePage = lazy(() => import("@/pages/manage/BoxMergePage"));
const ManageBoxSplitPage = lazy(() => import("@/pages/manage/BoxSplitPage"));
/* M5.6: الحركات والمستحقات — P-41/P-42/P-44/P-45 قارئات (U-005) وP-46
 * ورقة عمق كاملة (النموذج يخفي الشريط). */
const ManageActivityPage = lazy(() => import("@/pages/manage/ActivityPage"));
const ManageActivityDetailPage = lazy(() => import("@/pages/manage/ActivityDetailPage"));
/* P-43 (تدقيق M9): النسخ السابقة صفحة قراءة مستقلة من P-42. */
const ManageActivityVersionsPage = lazy(() => import("@/pages/manage/ActivityVersionsPage"));
const ManageBalancesPage = lazy(() => import("@/pages/manage/BalancesPage"));
const ManageBalanceLinePage = lazy(() => import("@/pages/manage/BalanceLinePage"));
const ManageAddPriorPage = lazy(() => import("@/pages/manage/AddPriorPage"));
/* M5.7: نافذة المطابقة P-50–P-53 — تدفق عمق واحد متصل الخطوات (يخفي الشريط). */
const ManageReconcilePage = lazy(() => import("@/pages/manage/ReconcilePage"));
/* M5.8: نماذج العمليات P-60–P-68 — أوراق عمق كاملة (النماذج تخفي الشريط —
 * UX §1.2). نماذج الطلب والتوصيل والدفعة تقبل الوضع العادي (:saleId) ووضع
 * التصحيح (بلا معرف — الهدف يُحمَّل من الحركة نفسها). */
const ManageOpSalePage = lazy(() => import("@/pages/manage/OpSalePage"));
const ManageOpCollectPage = lazy(() => import("@/pages/manage/OpCollectPage"));
const ManageOpExpensePage = lazy(() => import("@/pages/manage/OpExpensePage"));
const ManageOpOwnerPage = lazy(() => import("@/pages/manage/OpOwnerPage"));
const ManageOpTransferPage = lazy(() => import("@/pages/manage/OpTransferPage"));
const ManageOpSaleDeliveryPage = lazy(() => import("@/pages/manage/OpSaleDeliveryPage"));
const ManageOpPrepaymentPage = lazy(() => import("@/pages/manage/OpPrepaymentPage"));
/* M5.9: نوافذ المواقف P-70–P-80 — أوراق عمق بموقفها (تأكيدات وأسئلة). */
const ManageOpDeliverPage = lazy(() => import("@/pages/manage/OpDeliverPage"));
const ManageOpCancelSalePage = lazy(() => import("@/pages/manage/OpCancelSalePage"));
const ManageOpReturnPage = lazy(() => import("@/pages/manage/OpReturnPage"));
const ManageOpUndoDeliveryPage = lazy(() => import("@/pages/manage/OpUndoDeliveryPage"));
const ManageOpPriceCorrectionPage = lazy(() => import("@/pages/manage/OpPriceCorrectionPage"));
const ManageOpWriteOffPage = lazy(() => import("@/pages/manage/OpWriteOffPage"));
const ManageOpTrackerHidePage = lazy(() => import("@/pages/manage/OpTrackerHidePage"));
const ManageOpCancelOperationPage = lazy(() => import("@/pages/manage/OpCancelOperationPage"));
/* «أدواتي» → S10 (UNIT-030): وجهة أدوات المشروع الخمس. */
const Tools = lazy(() => import("@/pages/Tools"));
/* NAV-001: السوق — المقعد الخامس. الموجة 1 (سوق Micro — أمر
 * docs/market/orders/wave-1.md الخطوة 4): شاشات التصفح الجديدة M-01 إلى
 * M-04 وM-16 تحت /market، والقديمة Market.tsx مُحذوفة معها. */
const MarketHome = lazy(() => import("@/pages/market/MarketHome"));
const MarketCategories = lazy(() => import("@/pages/market/MarketCategories"));
const MarketCategory = lazy(() => import("@/pages/market/MarketCategory"));
const MarketSearchResults = lazy(() => import("@/pages/market/MarketSearchResults"));
const MarketSearchPanel = lazy(() => import("@/pages/market/MarketSearchPanel"));
/* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): صفحات v1 الخمس
 * لمالك المشروع وطابور مراجعة الوثائق حُذفت مع مساراتها الخادمية كاملة —
 * المسارات السبعة القديمة تبقى إحالات صادقة إلى بدائلها v2 الحية حتى لا
 * ينكسر أي رابط قديم محفوظ (نمط /setup و/finance/more نفسه). */
/* ديليفري v2 (خطة التسليم 2أ): G-03/G-05 خلف بوابة المفتاح delivery_v2
 * (مغلق حتى 4ج) وبوابة الجلسة — الإشعارات تُطلب بجلسة موثّقة. */
const DeliveryNotificationsPage = lazy(() => import("@/pages/delivery/DeliveryNotificationsPage"));
const DeliveryNotificationsSetupPage = lazy(() => import("@/pages/delivery/DeliveryNotificationsSetupPage"));

/* ديليفري v2 (خطة التسليم 3ب — الدليل والحجز والرد): أسطح الزائر
 * وصاحب المشروع والسائق — الدليل والملف للزائر بلا بوابة جلسة خلف
 * بوابة المفتاح الصادقة، والباقي خلف الجلسة والبوابة. */
const DeliveryDirectoryPage = lazy(() => import("@/pages/delivery/DeliveryDirectoryPage"));
const DirectoryLoginPage = lazy(() =>
  import("@/pages/delivery/QuickProjectPages").then(m => ({ default: m.DirectoryLoginPage })),
);
const DriverPublicProfilePage = lazy(() => import("@/pages/delivery/DriverPublicProfilePage"));
const SharedDriverEntryPage = lazy(() =>
  import("@/pages/delivery/DriverPublicProfilePage").then(m => ({ default: m.SharedDriverEntryPage })),
);
const BookingFormPage = lazy(() => import("@/pages/delivery/BookingFormPage"));
const MyBookingsPage = lazy(() => import("@/pages/delivery/MyBookingsPage"));
const OwnerMoneyPage = lazy(() => import("@/pages/delivery/OwnerMoneyPage"));
const DriverLogPage = lazy(() => import("@/pages/delivery/DriverLogPage"));
const AdminDeliveryCasesPage = lazy(() => import("@/pages/delivery/AdminDeliveryCasesPage"));
const AdminCaseDetailPage = lazy(() => import("@/pages/delivery/AdminCaseDetailPage"));
const AdminProjectPage = lazy(() => import("@/pages/delivery/AdminProjectPage"));
const BookingDetailPage = lazy(() => import("@/pages/delivery/BookingDetailPage"));
const DriverRequestsPage = lazy(() =>
  import("@/pages/delivery/DriverRequestsPages").then(m => ({ default: m.DriverRequestsPage })),
);
const DriverRequestDetailPage = lazy(() =>
  import("@/pages/delivery/DriverRequestsPages").then(m => ({ default: m.DriverRequestDetailPage })),
);
const DriverWorkPage = lazy(() =>
  import("@/pages/delivery/DriverRequestsPages").then(m => ({ default: m.DriverWorkPage })),
);
const QuickProjectPage = lazy(() =>
  import("@/pages/delivery/QuickProjectPages").then(m => ({ default: m.QuickProjectPage })),
);
/* M-17 (أمر 26/12/2026): AdminProjectSuspendPage حُذفت — الإيقاف صار
 * داخل AdminProjectPage بجانب «إعادة التوصيل» (الشاشة القديمة كانت
 * تسرد مشاريع المدير نفسه فارغةً دائماً). */

/* ديليفري v2 (خطة التسليم 3أ — السائق، التقديم والقبول): أسطح السائق
 * D-01…D-16 وأسطح الإدارة A-01…A-07 — كلها خلف بوابة المفتاح الصادقة
 * وببوابة الجلسة. */
const DriverChooseRolePage = lazy(() => import("@/pages/delivery/DriverChooseRolePage"));
const DriverApplyIntroPage = lazy(() => import("@/pages/delivery/DriverApplyIntroPage"));
const DriverApplicationPage = lazy(() => import("@/pages/delivery/DriverApplicationPage"));
const DriverStatusPage = lazy(() => import("@/pages/delivery/DriverStatusPage"));
const DriverWelcomePage = lazy(() => import("@/pages/delivery/DriverWelcomePage"));
const DriverProfilePage = lazy(() => import("@/pages/delivery/DriverProfilePage"));
const DriverPricesPage = lazy(() => import("@/pages/delivery/DriverPricesPage"));
const DriverRoutePage = lazy(() => import("@/pages/delivery/DriverRoutePage"));
const DriverEditInfoPage = lazy(() => import("@/pages/delivery/DriverEditInfoPage"));
const AdminDeliveryPage = lazy(() => import("@/pages/delivery/AdminDeliveryPage"));
const AdminFlagsPage = lazy(() => import("@/pages/delivery/AdminFlagsPage"));
const AdminDocumentsPage = lazy(() => import("@/pages/delivery/AdminDocumentsPage"));
const AdminRouteRequestsPage = lazy(() => import("@/pages/delivery/AdminRouteRequestsPage"));
const DriverPickerPage = lazy(() => import("@/pages/delivery/DriverPickerPage"));
const AdminDriverRequestsPage = lazy(() => import("@/pages/delivery/AdminDriverRequestsPage"));
const AdminDriverReviewPage = lazy(() => import("@/pages/delivery/AdminDriverReviewPage"));
const AdminProfileChangePage = lazy(() => import("@/pages/delivery/AdminProfileChangePage"));
const AdminDriversPage = lazy(() => import("@/pages/delivery/AdminDriversPage"));
const AdminDriverLogPage = lazy(() => import("@/pages/delivery/AdminDriverLogPage"));
const AdminSuspendDriverPage = lazy(() => import("@/pages/delivery/AdminSuspendDriverPage"));
const DeliveryV2GateLazy = lazy(() =>
  import("@/pages/delivery/DeliveryV2Gate").then(mod => ({ default: mod.DeliveryV2Gate })),
);
/* مسارات G-03/G-05 مركّبة عند مستوى الوحدة (مراجع مستقرة للموجه):
 * البوابة الصادقة للمفتاح ثم الصفحة. */
function DeliveryNotificationsRoute() {
  return (
    <DeliveryV2GateLazy>
      <DeliveryNotificationsPage />
    </DeliveryV2GateLazy>
  );
}
function DeliveryNotificationsSetupRoute() {
  return (
    <DeliveryV2GateLazy>
      <DeliveryNotificationsSetupPage />
    </DeliveryV2GateLazy>
  );
}
/** غلاف عام لأي صفحة ديليفري v2 (المفتاح الصادق ثم الصفحة). */
function DeliveryV2GateLazyWrapped(Page: React.ComponentType) {
  return function DeliveryV2Route() {
    return (
      <DeliveryV2GateLazy>
        <Page />
      </DeliveryV2GateLazy>
    );
  };
}
const AskMicro = lazy(() => import("@/pages/AskMicro"));
/* صفحة الخصوصية (الجزء 2): مسار عام بلا بوابة — رابطها في سطر الموافقة
 * تحت زر الدخول بحساب Google، ومرجع التواصل فيها بأمر المالك. */
const Privacy = lazy(() => import("@/pages/Privacy"));
/* الموجة 3 (أمر docs/market/orders/wave-3.md الخطوة 3): صفحة التفاصيل
 * الجديدة M-09 في بيت السوق — القديمة حُذفت بملفها (سجل الحذف موثق). */
const MarketListing = lazy(() => import("@/pages/market/MarketListing"));
/* الموجة 4 (أمر docs/market/orders/wave-4.md الخطوة 4): محرر النشر S-05
 * الجديد بثلاث خطوات ومعاينة — يأخذ /market/vendor/new (المسار نفسه الذي
 * كان للمحرر القديم) والمسار الجديد /market/vendor/listing/:id/edit
 * (الموجة 8 — الخطوة 1: محرر العالم القديم /market/vendor/:id حُذفت
 * وصارت إحالة دائمة إلى مساحة المورد). */
const MarketEditor = lazy(() => import("@/pages/market/MarketEditor"));
const MarketMyListings = lazy(() => import("@/pages/market/MarketMyListings"));
/* الموجة 6 (أمر docs/market/orders/wave-6.md الخطوة 3): المحفوظة M-11
 * على /market/saved ومركز تنبيهات السوق على /market/notifications —
 * فرعيتان بشريط سفلي (سطحان) من بلاطة «المحفوظة» في M-01 والجرس (K1.1). */
const MarketSaved = lazy(() => import("@/pages/market/MarketSaved"));
const MarketNotifications = lazy(() => import("@/pages/market/MarketNotifications"));
/* S10 (UNIT-031/032): حاسبة التخطيط T01 — أداة تفكير بلا أثر مالي ومحفوظاتها داخلها. */
const CostCalculator = lazy(() => import("@/pages/CostCalculator"));
/* S10 (UNIT-032): الرابط القديم للتفصيل صار إحالة إلى الحاسبة — لا صفحة مستقلة. */
const EstimateDetail = lazy(() => import("@/pages/EstimateDetail"));
/* S10 (UNIT-030): أدوات التخطيط T02–T05 — نقية بلا حفظ. */
const HourValue = lazy(() => import("@/pages/HourValue"));
const SalesQuantity = lazy(() => import("@/pages/SalesQuantity"));
const InvoiceShare = lazy(() => import("@/pages/InvoiceShare"));
const IdeaReview = lazy(() => import("@/pages/IdeaReview"));

export function MicroRouter() {
  /* W3: the splash mounts once per page load, overlays the shell until the startup gate
   * settles and the bounded motion finishes, then unmounts — it never reappears on
   * ordinary navigation (state lives here, set to false only). */
  const [splashActive, setSplashActive] = useState(true);
  const [gateSettled, setGateSettled] = useState(false);
  /* أ.3 (D-010): الفصل على مستوى الموجّه — مسارات /admin على الإطار الإداري
   * وحده، وكل ما عداها على القشرة العامة كما هي. */
  const [location] = useLocation();
  if (isAdminPath(pathnameOnly(location))) {
    return (
      <Suspense fallback={<RouteLoadingState />}>
        <AdminRouter />
      </Suspense>
    );
  }
  return (
    /* أ.2.3: حساب الإدارة يُعاد إلى /admin من أي مسار في التطبيق العادي
     * (الفحص على مستوى الموجّه بقراءة session.isAdmin داخل الحارس). */
    <AdminRouteBarrier>
      <MicroAppShell>
        <Suspense fallback={<RouteLoadingState />}>
          {/* S02-B (SH-04 — UNIT-042): بوابة القفل أُلغيت بقرار المالك — لا
           * غطاء ولا مؤقتات ولا طلب رمز عند الفتح أو العودة؛ حراس بيانات ٠٤٤
           * (المعاينة والتأكيد والنسخة الرجوع الدائمة والسياج) مستقلة عن القفل
           * وتبقى كما هي. */}
          <StartupGate onSettled={() => setGateSettled(true)}>
            <Switch>
              <Route path="/manage/start" component={requireSession(ManageStartPage)} />
              <Route path="/manage/settings" component={requireSession(ManageSettingsPage)} />
              <Route path="/manage/return/orders" component={requireSession(ManageReturnOrdersPage)} />
              <Route path="/manage/return/balances" component={requireSession(ManageReturnBalancesPage)} />
              <Route path="/manage/return/confirm" component={requireSession(ManageReturnConfirmPage)} />
              <Route path="/manage/tracker" component={requireSession(ManageTrackerPage)} />
              <Route path="/manage/sale/:id" component={requireSession(ManageSaleDetailPage)} />
              <Route path="/manage/products/new" component={requireSession(ManageProductEditorPage)} />
              <Route path="/manage/products/:id" component={requireSession(ManageProductEditorPage)} />
              <Route path="/manage/products" component={requireSession(ManageProductsPage)} />
              {/* M5.4: تقارير المالية P-31/P-32/P-33 — الأكثر تحديدًا قبل P-30. */}
              <Route path="/manage/finance/income" component={requireSession(ManageIncomePage)} />
              <Route path="/manage/finance/position" component={requireSession(ManagePositionPage)} />
              <Route path="/manage/finance/sources" component={requireSession(ManageSourcesPage)} />
              <Route path="/manage/finance" component={requireSession(ManageFinancePage)} />
              {/* M5.5: الصناديق — الأوراق الأخص قبل سطح P-37. */}
              {/* M5.6: الحركات والمستحقات — الأخص قبل القوائم. */}
              <Route path="/manage/balances/add-prior" component={requireSession(ManageAddPriorPage)} />
              <Route path="/manage/balances/:id" component={requireSession(ManageBalanceLinePage)} />
              <Route path="/manage/balances" component={requireSession(ManageBalancesPage)} />
              <Route path="/manage/reconcile" component={requireSession(ManageReconcilePage)} />
              {/* M5.8: نماذج العمليات — الأخص (بمعرف الطلب) قبل العاري (وضع التصحيح). */}
              <Route
                path="/manage/op/sale-delivery/:saleId"
                component={requireSession(ManageOpSaleDeliveryPage)}
              />
              <Route path="/manage/op/sale-delivery" component={requireSession(ManageOpSaleDeliveryPage)} />
              <Route
                path="/manage/op/prepayment/:saleId"
                component={requireSession(ManageOpPrepaymentPage)}
              />
              <Route path="/manage/op/prepayment" component={requireSession(ManageOpPrepaymentPage)} />
              <Route path="/manage/op/sale" component={requireSession(ManageOpSalePage)} />
              <Route path="/manage/op/collect" component={requireSession(ManageOpCollectPage)} />
              <Route path="/manage/op/expense" component={requireSession(ManageOpExpensePage)} />
              <Route path="/manage/op/owner" component={requireSession(ManageOpOwnerPage)} />
              <Route path="/manage/op/transfer" component={requireSession(ManageOpTransferPage)} />
              {/* M5.9: نوافذ المواقف — مساراتها المؤجلة من M5.2–M5.8. */}
              <Route path="/manage/op/deliver/:saleId" component={requireSession(ManageOpDeliverPage)} />
              <Route
                path="/manage/op/cancel-sale/:saleId"
                component={requireSession(ManageOpCancelSalePage)}
              />
              <Route path="/manage/op/return/:saleId" component={requireSession(ManageOpReturnPage)} />
              <Route
                path="/manage/op/undo-delivery/:saleId"
                component={requireSession(ManageOpUndoDeliveryPage)}
              />
              <Route
                path="/manage/op/price-correction/:saleId"
                component={requireSession(ManageOpPriceCorrectionPage)}
              />
              <Route path="/manage/op/writeoff" component={requireSession(ManageOpWriteOffPage)} />
              <Route path="/manage/op/write-off" component={requireSession(ManageOpWriteOffPage)} />
              <Route
                path="/manage/op/tracker-hide/:saleId"
                component={requireSession(ManageOpTrackerHidePage)}
              />
              <Route
                path="/manage/op/cancel/:operationId"
                component={requireSession(ManageOpCancelOperationPage)}
              />
              <Route
                path="/manage/activity/:id/versions"
                component={requireSession(ManageActivityVersionsPage)}
              />
              <Route path="/manage/activity/:id" component={requireSession(ManageActivityDetailPage)} />
              <Route path="/manage/activity" component={requireSession(ManageActivityPage)} />
              <Route path="/manage/boxes/add" component={requireSession(ManageBoxAddPage)} />
              <Route path="/manage/boxes/merge" component={requireSession(ManageBoxMergePage)} />
              <Route path="/manage/boxes/split" component={requireSession(ManageBoxSplitPage)} />
              <Route path="/manage/boxes" component={requireSession(ManageBoxesPage)} />
              {/* قرار المالك (2026-12-01 — إزالة شاشة /setup): أي رابط قديم
               * محفوظ إلى /setup يُحوّل إلى البداية (بوابة الدخول ثم P-10/P-01) —
               * لا شاشة إعداد قديمة قبل الدخول ولا بعده أبدًا. */}
              <Route path="/setup">
                <Redirect to="/" />
              </Route>
              {/* S10 (UNIT-030): أدوات المشروع — خمس أدوات فقط، لا أداة سادسة (الهجرة النهائية للتنقل ملك S16). */}
              <Route path="/tools" component={Tools} />
              {/* EX-D18 (عقد 26 §8 — بوابة الكود 2026-11-12): مسارات السوق —
                القارئات أسطح، والمحررات عمق (routeClassifier). */}
              {/* الموجة 1 (سوق Micro — أمر wave-1.md الخطوة 4): شاشات التصفح
                M-01 (الرئيسية)، وM-02 (كل الأقسام)، وM-03 (القسم)، وM-04
                (النتائج)، وM-16 (لوحة البحث — عمق يخفي الشريط). التفاصيل
                القديمة تبقى حتى الموجة 3 ومساحة المورد ومحرره حتى موجتيهما. */}
              <Route path="/market" component={MarketHome} />
              <Route path="/market/categories" component={MarketCategories} />
              <Route path="/market/category/:slug" component={MarketCategory} />
              <Route path="/market/search" component={MarketSearchResults} />
              <Route path="/market/search/panel" component={MarketSearchPanel} />
              <Route path="/market/vendor" component={MarketMyListings} />
              <Route path="/market/vendor/new" component={MarketEditor} />
              <Route path="/market/vendor/listing/:id/edit" component={MarketEditor} />
              {/* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1): التبديل —
                محرر العالم القديم حُذفت (pages/MarketListingEditor.tsx) فمساره
                صار إحالة دائمة إلى مساحة المورد الجديدة (أي رابط قديم يعمل). */}
              <Route path="/market/vendor/:id">
                <Redirect to="/market/vendor" />
              </Route>
              <Route path="/market/listing/:id" component={MarketListing} />
              {/* الموجة 6 (أمر wave-6.md الخطوة 3): المحفوظة M-11 ومركز
                تنبيهات السوق — فرعيتان بشريط سفلي من M-01. */}
              <Route path="/market/saved" component={MarketSaved} />
              <Route path="/market/notifications" component={MarketNotifications} />
              {/* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1): التبديل — طابور
                المراجعة القديمة حُذفت (pages/MarketReview.tsx) فالمسار القديم
                صار إحالة دائمة إلى تبويب الإعلانات من شاشة الإدارة الجديدة
                /admin/market — المدير والزائر معاً (بوابة الجلسة الصادقة
                داخلها كما في «بانتظارك»)؛ أمر الخطوة 1 نفسه. */}
              <Route path="/market/review">
                <Redirect to="/admin/market?tab=listings" />
              </Route>
              {/* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): كل مسار v1
                قديم يُحوَّل إلى بديله v2 الحي — لا رابط قديم يعطي صفحة
                مكسورة أبدًا (نمط إحالات /setup و/finance/more الموثّق):
                بيت التوصيل → حجوزاتي v2، المحرر → نموذج v2، التفاصيل
                بالمعرّف نفسه، سائقوني → الدليل العام v2، طابور مراجعة
                الوثائق → وثائق الإدارة v2، وبوابة السائق المستقلة (OD01)
                استُبدلت بشريط السائق الخاص (م.2) → طلبات السائق v2. */}
              <Route path="/delivery">
                <Redirect to="/v2/bookings" />
              </Route>
              <Route path="/delivery/booking/new">
                <Redirect to="/v2/booking/new" />
              </Route>
              <Route path="/delivery/booking/:id" component={LegacyBookingParamRedirect} />
              <Route path="/delivery/drivers">
                <Redirect to="/v2/directory" />
              </Route>
              <Route path="/delivery/review">
                <Redirect to="/v2/admin/delivery/documents" />
              </Route>
              <Route path="/driver">
                <Redirect to="/v2/driver/requests" />
              </Route>
              <Route path="/driver/booking/:id" component={LegacyDriverBookingParamRedirect} />
              {/* ديليفري v2 (خطة التسليم 2أ بند 6/7): G-03 صندوق الإشعارات
                وG-05 تفعيل الإشعارات وتجربتها — خلف بوابة المفتاح الصادقة
                وببوابة الجلسة؛ 4ب: القديم أُزيل والإحالات أعلاه تحمله. */}
              <Route path="/v2/notifications" component={requireSession(DeliveryNotificationsRoute)} />
              <Route
                path="/v2/notifications/setup"
                component={requireSession(DeliveryNotificationsSetupRoute)}
              />
              {/* 3أ — G-01 اختيار الدور وD-01…D-16 أسطح السائق */}
              <Route
                path="/v2/choose-role"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverChooseRolePage))}
              />
              <Route
                path="/v2/driver/apply"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverApplyIntroPage))}
              />
              <Route
                path="/v2/driver/apply/:step"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverApplicationPage))}
              />
              <Route
                path="/v2/driver/status"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverStatusPage))}
              />
              <Route
                path="/v2/driver/welcome"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverWelcomePage))}
              />
              <Route
                path="/v2/driver/profile"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverProfilePage))}
              />
              <Route
                path="/v2/driver/prices"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverPricesPage))}
              />
              <Route
                path="/v2/driver/route"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverRoutePage))}
              />
              <Route
                path="/v2/driver/edit"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverEditInfoPage))}
              />
              {/* 3أ — A-01…A-07 لوحة إدارة التوصيل */}
              <Route
                path="/v2/admin/delivery"
                component={adminLegacyRoute(
                  "/admin/delivery",
                  requireSession(DeliveryV2GateLazyWrapped(AdminDeliveryPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/requests"
                component={adminLegacyRoute(
                  "/admin/delivery/requests",
                  requireSession(DeliveryV2GateLazyWrapped(AdminDriverRequestsPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/requests/:id"
                component={adminLegacyRoute(
                  "/admin/delivery/requests/:id",
                  requireSession(DeliveryV2GateLazyWrapped(AdminDriverReviewPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/changes/:id"
                component={adminLegacyRoute(
                  "/admin/delivery/changes/:id",
                  requireSession(DeliveryV2GateLazyWrapped(AdminProfileChangePage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/drivers"
                component={adminLegacyRoute(
                  "/admin/delivery/drivers",
                  requireSession(DeliveryV2GateLazyWrapped(AdminDriversPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/drivers/:id"
                component={adminLegacyRoute(
                  "/admin/delivery/drivers/:id",
                  requireSession(DeliveryV2GateLazyWrapped(AdminDriverLogPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/drivers/:id/suspend"
                component={adminLegacyRoute(
                  "/admin/delivery/drivers/:id/suspend",
                  requireSession(DeliveryV2GateLazyWrapped(AdminSuspendDriverPage)),
                )}
              />

              {/* 3ب — الدليل والحجز والرد: الزائر بلا جلسة، والباقي خلف الجلسة والمفتاح */}
              <Route path="/v2/directory">
                <DeliveryV2GateLazy>
                  <DeliveryDirectoryPage />
                </DeliveryV2GateLazy>
              </Route>
              <Route path="/v2/directory/login">
                <DeliveryV2GateLazy>
                  <DirectoryLoginPage />
                </DeliveryV2GateLazy>
              </Route>
              <Route path="/v2/directory/driver/:driverProfileId">
                <DeliveryV2GateLazy>
                  <DriverPublicProfilePage />
                </DeliveryV2GateLazy>
              </Route>
              {/* V-02 الرابط المشارك «شارك ملفي» — /d/{رقم السائق}: عام للزائر مباشرة (ر-ز1) */}
              <Route path="/d/:driverNo">
                <DeliveryV2GateLazy>
                  <SharedDriverEntryPage />
                </DeliveryV2GateLazy>
              </Route>
              <Route
                path="/v2/quick-project"
                component={requireSession(DeliveryV2GateLazyWrapped(QuickProjectPage))}
              />
              <Route
                path="/v2/booking/new"
                component={requireSession(DeliveryV2GateLazyWrapped(BookingFormPage))}
              />
              {/* 4أ — O-14 «من يوصّل الطلب؟» من طلبات مانج (الاسم والعنوان فقط). */}
              <Route
                path="/v2/booking/pick"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverPickerPage))}
              />
              <Route
                path="/v2/bookings"
                component={requireSession(DeliveryV2GateLazyWrapped(MyBookingsPage))}
              />
              <Route
                path="/v2/bookings/:bookingId"
                component={requireSession(DeliveryV2GateLazyWrapped(BookingDetailPage))}
              />
              {/* 3ج — O-15: المبالغ لدى السائقين وصفحة السائق الواحد (ر-ص9). */}
              <Route path="/v2/money" component={requireSession(DeliveryV2GateLazyWrapped(OwnerMoneyPage))} />
              <Route
                path="/v2/money/:driverProfileId"
                component={requireSession(DeliveryV2GateLazyWrapped(OwnerMoneyPage))}
              />
              <Route
                path="/v2/driver/requests"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverRequestsPage))}
              />
              <Route
                path="/v2/driver/requests/:bookingId"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverRequestDetailPage))}
              />
              <Route
                path="/v2/driver/work"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverWorkPage))}
              />
              {/* 3د — D-11 «سجلّي»: السمعة والأجور والتقييمات والمبالغ. */}
              <Route
                path="/v2/driver/log"
                component={requireSession(DeliveryV2GateLazyWrapped(DriverLogPage))}
              />
              {/* M-17 (أمر 26/12/2026): مسار الإيقاف المستقل حُذف مع
               * شاشته (كان يطلب «مشاريعي» فتفرغ دائماً) — الإيقاف داخل
               * صفحة المشروع الإدارية نفسها الآن. */}
              {/* 3ج — A-08/A-09 طابور الإدارة وA-15 المشروع. */}
              <Route
                path="/v2/admin/delivery/cases"
                component={adminLegacyRoute(
                  "/admin/delivery/cases",
                  requireSession(DeliveryV2GateLazyWrapped(AdminDeliveryCasesPage)),
                )}
              />
              {/* 4أ — A-11 الإشارات المتكررة وA-12 الوثائق وA-13 طلبات الطرق. */}
              <Route
                path="/v2/admin/delivery/flags"
                component={adminLegacyRoute(
                  "/admin/delivery/flags",
                  requireSession(DeliveryV2GateLazyWrapped(AdminFlagsPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/documents"
                component={adminLegacyRoute(
                  "/admin/delivery/documents",
                  requireSession(DeliveryV2GateLazyWrapped(AdminDocumentsPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/route-requests"
                component={adminLegacyRoute(
                  "/admin/delivery/route-requests",
                  requireSession(DeliveryV2GateLazyWrapped(AdminRouteRequestsPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/cases/:caseId"
                component={adminLegacyRoute(
                  "/admin/delivery/cases/:caseId",
                  requireSession(DeliveryV2GateLazyWrapped(AdminCaseDetailPage)),
                )}
              />
              <Route
                path="/v2/admin/delivery/projects/:projectId"
                component={adminLegacyRoute(
                  "/admin/delivery/projects/:projectId",
                  requireSession(DeliveryV2GateLazyWrapped(AdminProjectPage)),
                )}
              />

              <Route path="/ask" component={AskMicro} />
              {/* S10 (UNIT-031/032): حاسبة التخطيط T01 بعمق كامل مع محفوظاتها داخلها؛
                والرابط القديم /tools/estimate/:id صار إحالة إليها (لا صفحة مستقلة). */}
              <Route path="/tools/calculator" component={CostCalculator} />
              <Route path="/tools/estimate/:id" component={EstimateDetail} />
              {/* S10 (UNIT-030): أدوات التخطيط T02–T05 — مسارات عميقة كاملة بلا حفظ. */}
              <Route path="/tools/hour-value" component={HourValue} />
              <Route path="/tools/sales-quantity" component={SalesQuantity} />
              <Route path="/tools/invoice-share" component={InvoiceShare} />
              <Route path="/tools/idea-review" component={IdeaReview} />
              {/* S17 (DOC-026 / UNIT-033 — قرار المالك المعتمد): فحص البيانات
               * القديم تقاعد مع سطح مانج القديم (المرحلة ٦) — الرابط يوجه إلى
               * الإعدادات (نمط الإحالات الصادقة نفسه). */}
              <Route path="/tools/integrity">
                <Redirect to="/settings" />
              </Route>
              {/* M5.4 (مانج-في₂ المرحلة 5 — UX P-30): مقعد «المالية» يفتح مالية
               * مانج (نمط M5.2/M5.3 في مقعدَي «/» و«الطلبات»). */}
              <Route path="/finance" component={requireSession(ManageFinancePage)} />
              {/* F01: سطح «المزيد» — قارئ منظم لا يكتب شيئًا؛ بديله الكنوني المالية. */}
              {/* UNIT-013: /finance/more يقود إلى المالية — لا صفحة أكثر. */}
              <Route path="/finance/more">
                <Redirect to="/finance" />
              </Route>
              {/* M5.3 (مانج-في₂ المرحلة 5 — UX P-20): مقعد «الطلبات» يفتح متتبّع
               * مانج (نمط M5.2 في «/»). */}
              <Route path="/orders" component={requireSession(ManageTrackerPage)} />
              {/* §2.2: المراجعة اندمجت نبضة داخل مالي؛ المسار القديم يقود إليها لا إلى 404. */}
              <Route path="/review">
                <Redirect to="/finance" />
              </Route>
              {/* صفحة الخصوصية (الجزء 2): مسار عام — سطر الموافقة تحت زر Google يرتبط به. */}
              <Route path="/privacy" component={Privacy} />
              {/* 6.3 (SYS-42/45): مركز إشعارات المالك الموحّد (السوق والتوصيل)
               * — خلف الجلسة؛ الزائر يعبر بوابة الدخول ويعود. */}
              <Route path="/notifications" component={requireSession(OwnerNotificationsPage)} />
              <Route path="/settings" component={SettingsPage} />
              <Route path="/profile" component={Profile} />
              {/* M5.2: P-10 «مشروعي الآن» يحل محل الرئيسية القديمة في مقعد
               * الفتح «/» — الشريط السفلي نفسه ومساراته؛ التسمية من الكتالوج.
               * M-11 (أمر 26/12/2026): الفتح حسب الواجهة النشطة — السائق
               * يفتح على صفحة السائق والمورد فقط على السوق. */}
              <Route path="/" component={requireSession(SurfaceRootPage)} />
              <Route component={NotFound} />
            </Switch>
          </StartupGate>
        </Suspense>
        {splashActive ? (
          <BrandLaunchSplash gateSettled={gateSettled} onRelease={() => setSplashActive(false)} />
        ) : null}
      </MicroAppShell>
    </AdminRouteBarrier>
  );
}

function RouteLoadingState() {
  return (
    <div className="micro-route-loading" role="status">
      جارٍ فتح المسار…
    </div>
  );
}
