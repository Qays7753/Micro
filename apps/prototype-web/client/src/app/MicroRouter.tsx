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
const SettingsTechnicalPage = lazy(() => import("@/pages/SettingsTechnicalPage"));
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
/* أمر «راجع فلوسك» 29/12/2026 (ر4): الشاشة الواحدة /manage/review — اسم
 * ومدخل واحد لما هو موجود، تحل محل صفحات العودة الثلاث (ر6 يحوّلها). */
const ManageMoneyReviewPage = lazy(() => import("@/pages/manage/MoneyReviewPage"));
/* أمر «مواعيد الدفع» 30/12/2026 (د2): شاشة المواعيد /manage/payment-dates —
 * قائمة بما سيدفعه صاحب المشروع ومتى، تذكيراً لا قيداً. */
const ManagePaymentDatesPage = lazy(() => import("@/pages/manage/PaymentDatesPage"));
const ManageReturnOrdersPage = lazy(() => import("@/pages/manage/ReturnOrdersPage"));
const ManageReturnBalancesPage = lazy(() => import("@/pages/manage/ReturnBalancesPage"));
const ManageReturnConfirmPage = lazy(() => import("@/pages/manage/ReturnConfirmPage"));
/* M5.3: متتبّع الطلبات P-20 وتفاصيل الطلب P-21 (قارئان يبقيان الشريط —
 * U-005) ومنتجاتي P-22 قائمة قارئة، ومحرر المنتج P-23/P-24 ورقة عمق
 * كاملة بمسارها الخاص. */
const ManageTrackerPage = lazy(() => import("@/pages/manage/TrackerPage"));
const ManageSaleDetailPage = lazy(() => import("@/pages/manage/SaleDetailPage"));
const ManageProductsPage = lazy(() => import("@/pages/manage/ProductsPage"));
/* أمر «المكونات المحفوظة» (31/12/2026 — م2): صفحة «مكوناتي» المفتوحة من
 * «منتجاتي» — قائمة ومحرر داخل الصفحة (قراءة تُبقي الشريط — U-005). */
const ManageSavedComponentsPage = lazy(() => import("@/pages/manage/SavedComponentsPage"));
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
/* ديليفري v2 (خطة التسليم 2أ): G-05 تفعيل الإشعارات خلف بوابة المفتاح
 * delivery_v2 وبوابة الجلسة؛ أما G-03 /v2/notifications فقد صارت بش5
 * (أمر مركز إشعارات واحد 29/12/2026) إحالة بديلة إلى /notifications
 * بلا بوابة مفتاح — لكنها تبقى محمية بـrequireSession كالمركز الواحد
 * نفسه (إصلاح اختبار RequireNetworkSession.routes: الإحالة وحدها لا
 * تكشف وجهة محمية لزائر بلا جلسة). */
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
/* مسارات G-05 مركّبة عند مستوى الوحدة (مراجع مستقرة للموجه): البوابة
 * الصادقة للمفتاح ثم الصفحة — أما G-03 فقد صارت إحالة بش5 (المكوّن
 * المحمّل نفسه يرجع إلى /notifications). */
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
/* مركز التحكم (أمر 2/1/2027 — البند 3): بوابات السوق واسأل مايكرو عند
 * المسارات — ملفات صفحات السوق واسأل مايكرو نفسها كما هي. */
import { withSwitchGate } from "@/components/controlCenter/SwitchGate";
const AskMicroGated = withSwitchGate("ask", AskMicro);
/* صفحة الخصوصية (الجزء 2): مسار عام بلا بوابة — رابطها في سطر الموافقة
 * تحت زر الدخول بحساب Google، ومرجع التواصل فيها بأمر المالك. */
const Privacy = lazy(() => import("@/pages/Privacy"));
/* الموجة 3 (أمر docs/market/orders/wave-3.md الخطوة 3): صفحة التفاصيل
 * الجديدة M-09 في بيت السوق — القديمة حُذفت بملفها (سجل الحذف موثق). */
const MarketListing = lazy(() => import("@/pages/market/MarketListing"));
const MarketHomeGated = withSwitchGate("market", MarketHome);
const MarketCategoriesGated = withSwitchGate("market", MarketCategories);
const MarketCategoryGated = withSwitchGate("market", MarketCategory);
const MarketSearchResultsGated = withSwitchGate("market", MarketSearchResults);
const MarketListingGated = withSwitchGate("market", MarketListing);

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

/* M-50 (أمر 27/12/2026 — المشروع الواحد): كل مكوّن محمي يُبنى مرة
 * واحدة على مستوى الملف بدل component={requireSession(X)} داخل الرسم،
 * الذي كان يصنع مكوّناً جديداً في كل رسم فتُهدم الشاشة وتُبنى من جديد
 * (طلبات الرئيسية تُرسل مرتين إلى ثلاث وقد تضيع قيم نموذج مفتوح).
 * المرجع المستقر نفسه لأي غلاف آخر يُستدعى داخل الرسم (بوابة المفتاح
 * والإحالة الإدارية القديمة) — الثوابت التالية تُنشأ مرة واحدة عند
 * تحميل الوحدة وتُعطى للموجّه كما هي. */
const GatedManageStartPage = requireSession(ManageStartPage);
const GatedManageSettingsPage = requireSession(ManageSettingsPage);
const GatedManageMoneyReviewPage = requireSession(ManageMoneyReviewPage);
const GatedManagePaymentDatesPage = requireSession(ManagePaymentDatesPage);
const GatedManageReturnOrdersPage = requireSession(ManageReturnOrdersPage);
const GatedManageReturnBalancesPage = requireSession(ManageReturnBalancesPage);
const GatedManageReturnConfirmPage = requireSession(ManageReturnConfirmPage);
const GatedManageTrackerPage = requireSession(ManageTrackerPage);
const GatedManageSaleDetailPage = requireSession(ManageSaleDetailPage);
const GatedManageProductEditorPage = requireSession(ManageProductEditorPage);
const GatedManageProductsPage = requireSession(ManageProductsPage);
const GatedManageSavedComponentsPage = requireSession(ManageSavedComponentsPage);
const GatedManageIncomePage = requireSession(ManageIncomePage);
const GatedManagePositionPage = requireSession(ManagePositionPage);
const GatedManageSourcesPage = requireSession(ManageSourcesPage);
const GatedManageFinancePage = requireSession(ManageFinancePage);
const GatedManageAddPriorPage = requireSession(ManageAddPriorPage);
const GatedManageBalanceLinePage = requireSession(ManageBalanceLinePage);
const GatedManageBalancesPage = requireSession(ManageBalancesPage);
const GatedManageReconcilePage = requireSession(ManageReconcilePage);
const GatedManageOpSaleDeliveryPage = requireSession(ManageOpSaleDeliveryPage);
const GatedManageOpPrepaymentPage = requireSession(ManageOpPrepaymentPage);
const GatedManageOpSalePage = requireSession(ManageOpSalePage);
const GatedManageOpCollectPage = requireSession(ManageOpCollectPage);
const GatedManageOpExpensePage = requireSession(ManageOpExpensePage);
const GatedManageOpOwnerPage = requireSession(ManageOpOwnerPage);
const GatedManageOpTransferPage = requireSession(ManageOpTransferPage);
const GatedManageOpDeliverPage = requireSession(ManageOpDeliverPage);
const GatedManageOpCancelSalePage = requireSession(ManageOpCancelSalePage);
const GatedManageOpReturnPage = requireSession(ManageOpReturnPage);
const GatedManageOpUndoDeliveryPage = requireSession(ManageOpUndoDeliveryPage);
const GatedManageOpPriceCorrectionPage = requireSession(ManageOpPriceCorrectionPage);
const GatedManageOpWriteOffPage = requireSession(ManageOpWriteOffPage);
const GatedManageOpTrackerHidePage = requireSession(ManageOpTrackerHidePage);
const GatedManageOpCancelOperationPage = requireSession(ManageOpCancelOperationPage);
const GatedManageActivityVersionsPage = requireSession(ManageActivityVersionsPage);
const GatedManageActivityDetailPage = requireSession(ManageActivityDetailPage);
const GatedManageActivityPage = requireSession(ManageActivityPage);
const GatedManageBoxAddPage = requireSession(ManageBoxAddPage);
const GatedManageBoxMergePage = requireSession(ManageBoxMergePage);
const GatedManageBoxSplitPage = requireSession(ManageBoxSplitPage);
const GatedManageBoxesPage = requireSession(ManageBoxesPage);
const GatedDeliveryNotificationsSetupRoute = requireSession(DeliveryNotificationsSetupRoute);
/* ش5 + إصلاح RequireNetworkSession.routes (أمر مركز إشعارات واحد 29/12/2026):
 * إحالة /v2/notifications تبقى خلف بوابة الجلسة بلا بوابة مفتاح التوصيل. */
const GatedDeliveryNotificationsPage = requireSession(DeliveryNotificationsPage);
const GatedDriverChooseRolePage = requireSession(DeliveryV2GateLazyWrapped(DriverChooseRolePage));
const GatedDriverApplyIntroPage = requireSession(DeliveryV2GateLazyWrapped(DriverApplyIntroPage));
const GatedDriverApplicationPage = requireSession(DeliveryV2GateLazyWrapped(DriverApplicationPage));
const GatedDriverStatusPage = requireSession(DeliveryV2GateLazyWrapped(DriverStatusPage));
const GatedDriverWelcomePage = requireSession(DeliveryV2GateLazyWrapped(DriverWelcomePage));
const GatedDriverProfilePage = requireSession(DeliveryV2GateLazyWrapped(DriverProfilePage));
const GatedDriverPricesPage = requireSession(DeliveryV2GateLazyWrapped(DriverPricesPage));
const GatedDriverRoutePage = requireSession(DeliveryV2GateLazyWrapped(DriverRoutePage));
const GatedDriverEditInfoPage = requireSession(DeliveryV2GateLazyWrapped(DriverEditInfoPage));
const GatedAdminDeliveryPage = requireSession(DeliveryV2GateLazyWrapped(AdminDeliveryPage));
const GatedAdminDriverRequestsPage = requireSession(DeliveryV2GateLazyWrapped(AdminDriverRequestsPage));
const GatedAdminDriverReviewPage = requireSession(DeliveryV2GateLazyWrapped(AdminDriverReviewPage));
const GatedAdminProfileChangePage = requireSession(DeliveryV2GateLazyWrapped(AdminProfileChangePage));
const GatedAdminDriversPage = requireSession(DeliveryV2GateLazyWrapped(AdminDriversPage));
const GatedAdminDriverLogPage = requireSession(DeliveryV2GateLazyWrapped(AdminDriverLogPage));
const GatedAdminSuspendDriverPage = requireSession(DeliveryV2GateLazyWrapped(AdminSuspendDriverPage));
const GatedQuickProjectPage = requireSession(DeliveryV2GateLazyWrapped(QuickProjectPage));
const GatedBookingFormPage = requireSession(DeliveryV2GateLazyWrapped(BookingFormPage));
const GatedDriverPickerPage = requireSession(DeliveryV2GateLazyWrapped(DriverPickerPage));
const GatedMyBookingsPage = requireSession(DeliveryV2GateLazyWrapped(MyBookingsPage));
const GatedBookingDetailPage = requireSession(DeliveryV2GateLazyWrapped(BookingDetailPage));
const GatedOwnerMoneyPage = requireSession(DeliveryV2GateLazyWrapped(OwnerMoneyPage));
const GatedDriverRequestsPage = requireSession(DeliveryV2GateLazyWrapped(DriverRequestsPage));
const GatedDriverRequestDetailPage = requireSession(DeliveryV2GateLazyWrapped(DriverRequestDetailPage));
const GatedDriverWorkPage = requireSession(DeliveryV2GateLazyWrapped(DriverWorkPage));
const GatedDriverLogPage = requireSession(DeliveryV2GateLazyWrapped(DriverLogPage));
const GatedAdminDeliveryCasesPage = requireSession(DeliveryV2GateLazyWrapped(AdminDeliveryCasesPage));
const GatedAdminFlagsPage = requireSession(DeliveryV2GateLazyWrapped(AdminFlagsPage));
const GatedAdminDocumentsPage = requireSession(DeliveryV2GateLazyWrapped(AdminDocumentsPage));
const GatedAdminRouteRequestsPage = requireSession(DeliveryV2GateLazyWrapped(AdminRouteRequestsPage));
const GatedAdminCaseDetailPage = requireSession(DeliveryV2GateLazyWrapped(AdminCaseDetailPage));
const GatedAdminProjectPage = requireSession(DeliveryV2GateLazyWrapped(AdminProjectPage));
const GatedOwnerNotificationsPage = requireSession(OwnerNotificationsPage);
const GatedSurfaceRootPage = requireSession(SurfaceRootPage);
const LegacyAdminDeliveryPageRoute = adminLegacyRoute("/admin/delivery", GatedAdminDeliveryPage);
const LegacyAdminDriverRequestsPageRoute = adminLegacyRoute(
  "/admin/delivery/requests",
  GatedAdminDriverRequestsPage,
);
const LegacyAdminDriverReviewPageRoute = adminLegacyRoute(
  "/admin/delivery/requests/:id",
  GatedAdminDriverReviewPage,
);
const LegacyAdminProfileChangePageRoute = adminLegacyRoute(
  "/admin/delivery/changes/:id",
  GatedAdminProfileChangePage,
);
const LegacyAdminDriversPageRoute = adminLegacyRoute("/admin/delivery/drivers", GatedAdminDriversPage);
const LegacyAdminDriverLogPageRoute = adminLegacyRoute(
  "/admin/delivery/drivers/:id",
  GatedAdminDriverLogPage,
);
const LegacyAdminSuspendDriverPageRoute = adminLegacyRoute(
  "/admin/delivery/drivers/:id/suspend",
  GatedAdminSuspendDriverPage,
);
const LegacyAdminDeliveryCasesPageRoute = adminLegacyRoute(
  "/admin/delivery/cases",
  GatedAdminDeliveryCasesPage,
);
const LegacyAdminFlagsPageRoute = adminLegacyRoute("/admin/delivery/flags", GatedAdminFlagsPage);
const LegacyAdminDocumentsPageRoute = adminLegacyRoute("/admin/delivery/documents", GatedAdminDocumentsPage);
const LegacyAdminRouteRequestsPageRoute = adminLegacyRoute(
  "/admin/delivery/route-requests",
  GatedAdminRouteRequestsPage,
);
const LegacyAdminCaseDetailPageRoute = adminLegacyRoute(
  "/admin/delivery/cases/:caseId",
  GatedAdminCaseDetailPage,
);
const LegacyAdminProjectPageRoute = adminLegacyRoute(
  "/admin/delivery/projects/:projectId",
  GatedAdminProjectPage,
);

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
              <Route path="/manage/start" component={GatedManageStartPage} />
              <Route path="/manage/settings" component={GatedManageSettingsPage} />
              <Route path="/manage/review" component={GatedManageMoneyReviewPage} />
              <Route path="/manage/payment-dates" component={GatedManagePaymentDatesPage} />
              <Route path="/manage/return/orders" component={GatedManageReturnOrdersPage} />
              <Route path="/manage/return/balances" component={GatedManageReturnBalancesPage} />
              <Route path="/manage/return/confirm" component={GatedManageReturnConfirmPage} />
              <Route path="/manage/tracker" component={GatedManageTrackerPage} />
              <Route path="/manage/sale/:id" component={GatedManageSaleDetailPage} />
              <Route path="/manage/products/new" component={GatedManageProductEditorPage} />
              <Route path="/manage/products/:id" component={GatedManageProductEditorPage} />
              <Route path="/manage/products" component={GatedManageProductsPage} />
              {/* أمر «المكونات المحفوظة» (31/12/2026 — م2): «مكوناتي» — قائمة
               * قراءة تُبقي الشريط السفلي (U-005)، والمحرر ورقة داخلها. */}
              <Route path="/manage/saved-components" component={GatedManageSavedComponentsPage} />
              {/* M5.4: تقارير المالية P-31/P-32/P-33 — الأكثر تحديدًا قبل P-30. */}
              <Route path="/manage/finance/income" component={GatedManageIncomePage} />
              <Route path="/manage/finance/position" component={GatedManagePositionPage} />
              <Route path="/manage/finance/sources" component={GatedManageSourcesPage} />
              <Route path="/manage/finance" component={GatedManageFinancePage} />
              {/* M5.5: الصناديق — الأوراق الأخص قبل سطح P-37. */}
              {/* M5.6: الحركات والمستحقات — الأخص قبل القوائم. */}
              <Route path="/manage/balances/add-prior" component={GatedManageAddPriorPage} />
              <Route path="/manage/balances/:id" component={GatedManageBalanceLinePage} />
              <Route path="/manage/balances" component={GatedManageBalancesPage} />
              <Route path="/manage/reconcile" component={GatedManageReconcilePage} />
              {/* M5.8: نماذج العمليات — الأخص (بمعرف الطلب) قبل العاري (وضع التصحيح). */}
              <Route path="/manage/op/sale-delivery/:saleId" component={GatedManageOpSaleDeliveryPage} />
              <Route path="/manage/op/sale-delivery" component={GatedManageOpSaleDeliveryPage} />
              <Route path="/manage/op/prepayment/:saleId" component={GatedManageOpPrepaymentPage} />
              <Route path="/manage/op/prepayment" component={GatedManageOpPrepaymentPage} />
              <Route path="/manage/op/sale" component={GatedManageOpSalePage} />
              <Route path="/manage/op/collect" component={GatedManageOpCollectPage} />
              <Route path="/manage/op/expense" component={GatedManageOpExpensePage} />
              <Route path="/manage/op/owner" component={GatedManageOpOwnerPage} />
              <Route path="/manage/op/transfer" component={GatedManageOpTransferPage} />
              {/* M5.9: نوافذ المواقف — مساراتها المؤجلة من M5.2–M5.8. */}
              <Route path="/manage/op/deliver/:saleId" component={GatedManageOpDeliverPage} />
              <Route path="/manage/op/cancel-sale/:saleId" component={GatedManageOpCancelSalePage} />
              <Route path="/manage/op/return/:saleId" component={GatedManageOpReturnPage} />
              <Route path="/manage/op/undo-delivery/:saleId" component={GatedManageOpUndoDeliveryPage} />
              <Route
                path="/manage/op/price-correction/:saleId"
                component={GatedManageOpPriceCorrectionPage}
              />
              <Route path="/manage/op/writeoff" component={GatedManageOpWriteOffPage} />
              <Route path="/manage/op/write-off" component={GatedManageOpWriteOffPage} />
              <Route path="/manage/op/tracker-hide/:saleId" component={GatedManageOpTrackerHidePage} />
              <Route path="/manage/op/cancel/:operationId" component={GatedManageOpCancelOperationPage} />
              <Route path="/manage/activity/:id/versions" component={GatedManageActivityVersionsPage} />
              <Route path="/manage/activity/:id" component={GatedManageActivityDetailPage} />
              <Route path="/manage/activity" component={GatedManageActivityPage} />
              <Route path="/manage/boxes/add" component={GatedManageBoxAddPage} />
              <Route path="/manage/boxes/merge" component={GatedManageBoxMergePage} />
              <Route path="/manage/boxes/split" component={GatedManageBoxSplitPage} />
              <Route path="/manage/boxes" component={GatedManageBoxesPage} />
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
              <Route path="/market" component={MarketHomeGated} />
              <Route path="/market/categories" component={MarketCategoriesGated} />
              <Route path="/market/category/:slug" component={MarketCategoryGated} />
              <Route path="/market/search" component={MarketSearchResultsGated} />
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
              <Route path="/market/listing/:id" component={MarketListingGated} />
              {/* الموجة 6 ثم ش5 (أمر مركز إشعارات واحد 29/12/2026): المحفوظة
                M-11 بشريط سفلي، ومركز تنبيهات السوق القديم صار إحالة
                بديلة إلى المركز الواحد /notifications. */}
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
              {/* ش5 (أمر مركز إشعارات واحد 29/12/2026): الروابط القديمة
                تصل الصفحة الواحدة — /v2/notifications إحالة بديلة خلف
                بوابة الجلسة وبلا بوابة مفتاح التوصيل، و/v2/notifications/setup
                تبقى كما هي خلف بوابة المفتاح والجلسة، والمركز الواحد
                /notifications خلف الجلسة. */}
              <Route path="/v2/notifications" component={GatedDeliveryNotificationsPage} />
              <Route path="/v2/notifications/setup" component={GatedDeliveryNotificationsSetupRoute} />
              {/* 3أ — G-01 اختيار الدور وD-01…D-16 أسطح السائق */}
              <Route path="/v2/choose-role" component={GatedDriverChooseRolePage} />
              <Route path="/v2/driver/apply" component={GatedDriverApplyIntroPage} />
              <Route path="/v2/driver/apply/:step" component={GatedDriverApplicationPage} />
              <Route path="/v2/driver/status" component={GatedDriverStatusPage} />
              <Route path="/v2/driver/welcome" component={GatedDriverWelcomePage} />
              <Route path="/v2/driver/profile" component={GatedDriverProfilePage} />
              <Route path="/v2/driver/prices" component={GatedDriverPricesPage} />
              <Route path="/v2/driver/route" component={GatedDriverRoutePage} />
              <Route path="/v2/driver/edit" component={GatedDriverEditInfoPage} />
              {/* 3أ — A-01…A-07 لوحة إدارة التوصيل */}
              <Route path="/v2/admin/delivery" component={LegacyAdminDeliveryPageRoute} />
              <Route path="/v2/admin/delivery/requests" component={LegacyAdminDriverRequestsPageRoute} />
              <Route path="/v2/admin/delivery/requests/:id" component={LegacyAdminDriverReviewPageRoute} />
              <Route path="/v2/admin/delivery/changes/:id" component={LegacyAdminProfileChangePageRoute} />
              <Route path="/v2/admin/delivery/drivers" component={LegacyAdminDriversPageRoute} />
              <Route path="/v2/admin/delivery/drivers/:id" component={LegacyAdminDriverLogPageRoute} />
              <Route
                path="/v2/admin/delivery/drivers/:id/suspend"
                component={LegacyAdminSuspendDriverPageRoute}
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
              <Route path="/v2/quick-project" component={GatedQuickProjectPage} />
              <Route path="/v2/booking/new" component={GatedBookingFormPage} />
              {/* 4أ — O-14 «من يوصّل الطلب؟» من طلبات مانج (الاسم والعنوان فقط). */}
              <Route path="/v2/booking/pick" component={GatedDriverPickerPage} />
              <Route path="/v2/bookings" component={GatedMyBookingsPage} />
              <Route path="/v2/bookings/:bookingId" component={GatedBookingDetailPage} />
              {/* 3ج — O-15: المبالغ لدى السائقين وصفحة السائق الواحد (ر-ص9). */}
              <Route path="/v2/money" component={GatedOwnerMoneyPage} />
              <Route path="/v2/money/:driverProfileId" component={GatedOwnerMoneyPage} />
              <Route path="/v2/driver/requests" component={GatedDriverRequestsPage} />
              <Route path="/v2/driver/requests/:bookingId" component={GatedDriverRequestDetailPage} />
              <Route path="/v2/driver/work" component={GatedDriverWorkPage} />
              {/* 3د — D-11 «سجلّي»: السمعة والأجور والتقييمات والمبالغ. */}
              <Route path="/v2/driver/log" component={GatedDriverLogPage} />
              {/* M-17 (أمر 26/12/2026): مسار الإيقاف المستقل حُذف مع
               * شاشته (كان يطلب «مشاريعي» فتفرغ دائماً) — الإيقاف داخل
               * صفحة المشروع الإدارية نفسها الآن. */}
              {/* 3ج — A-08/A-09 طابور الإدارة وA-15 المشروع. */}
              <Route path="/v2/admin/delivery/cases" component={LegacyAdminDeliveryCasesPageRoute} />
              {/* 4أ — A-11 الإشارات المتكررة وA-12 الوثائق وA-13 طلبات الطرق. */}
              <Route path="/v2/admin/delivery/flags" component={LegacyAdminFlagsPageRoute} />
              <Route path="/v2/admin/delivery/documents" component={LegacyAdminDocumentsPageRoute} />
              <Route path="/v2/admin/delivery/route-requests" component={LegacyAdminRouteRequestsPageRoute} />
              <Route path="/v2/admin/delivery/cases/:caseId" component={LegacyAdminCaseDetailPageRoute} />
              <Route path="/v2/admin/delivery/projects/:projectId" component={LegacyAdminProjectPageRoute} />

              {/* مركز التحكم (أمر 2/1/2027 — البند 3ج): البوابة عند المسار —
                القسم متوقف فتُعرض رسالة الإغلاق بدل الصفحة. */}
              <Route path="/ask" component={AskMicroGated} />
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
              <Route path="/finance" component={GatedManageFinancePage} />
              {/* F01: سطح «المزيد» — قارئ منظم لا يكتب شيئًا؛ بديله الكنوني المالية. */}
              {/* UNIT-013: /finance/more يقود إلى المالية — لا صفحة أكثر. */}
              <Route path="/finance/more">
                <Redirect to="/finance" />
              </Route>
              {/* M5.3 (مانج-في₂ المرحلة 5 — UX P-20): مقعد «الطلبات» يفتح متتبّع
               * مانج (نمط M5.2 في «/»). */}
              <Route path="/orders" component={GatedManageTrackerPage} />
              {/* §2.2: المراجعة اندمجت نبضة داخل مالي؛ المسار القديم يقود إليها لا إلى 404. */}
              <Route path="/review">
                <Redirect to="/finance" />
              </Route>
              {/* صفحة الخصوصية (الجزء 2): مسار عام — سطر الموافقة تحت زر Google يرتبط به. */}
              <Route path="/privacy" component={Privacy} />
              {/* 6.3 (SYS-42/45): مركز إشعارات المالك الموحّد (السوق والتوصيل)
               * — خلف الجلسة؛ الزائر يعبر بوابة الدخول ويعود. */}
              <Route path="/notifications" component={GatedOwnerNotificationsPage} />
              <Route path="/settings" component={SettingsPage} />
              {/* ف36 (أمر 2/1/2027): الصفحة التقنية الداخلية الواحدة. */}
              <Route path="/settings/technical" component={SettingsTechnicalPage} />
              <Route path="/profile" component={Profile} />
              {/* M5.2: P-10 «مشروعي الآن» يحل محل الرئيسية القديمة في مقعد
               * الفتح «/» — الشريط السفلي نفسه ومساراته؛ التسمية من الكتالوج.
               * M-11 (أمر 26/12/2026): الفتح حسب الواجهة النشطة — السائق
               * يفتح على صفحة السائق والمورد فقط على السوق. */}
              <Route path="/" component={GatedSurfaceRootPage} />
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
      جارٍ فتح الصفحة…
    </div>
  );
}
