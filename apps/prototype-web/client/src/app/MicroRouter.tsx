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
import { lazy, Suspense, useState } from "react";
import { Redirect, Route, Switch } from "wouter";
import { MicroAppShell } from "@/components/layout/MicroAppShell";
import { StartupGate } from "@/app/StartupGate";
/* W3 (brand launch splash): one-shot in-app launch splash at the existing startup boundary. */
import { BrandLaunchSplash } from "@/components/brand/BrandLaunchSplash";

/* M5.2 (مانج-في₂ المرحلة 5 — UX §1): «مشروعي الآن» P-10 — وجهة الفتح
 * دائمًا؛ التطبيق يفتح عليه، وبغياب مشروع مالي يحوّل إلى P-01 (الورقة
 * الكاملة). نهج التبويب: مسار “/” كما هو — التغيير الوحيد المسموح على
 * الشريط هو الاسم («الرئيسية» ← «مشروعي الآن» — قرار ١١/D-12). */
const ManageNowPage = lazy(() => import("@/pages/manage/NowPage"));
const SettingsPage = lazy(() => import("@/pages/Settings"));
/* المجموعة ١ (ملف المالك): /profile — سطح بلا مقعد سادس؛ الدخول من الترويسة/الإعدادات. */
const Profile = lazy(() => import("@/pages/Profile"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const Setup = lazy(() => import("@/pages/Setup"));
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
/* NAV-001: السوق — المقعد الخامس، إعلان «قريبًا» صادق بلا أي أثر مالي. */
const Market = lazy(() => import("@/pages/Market"));
const Delivery = lazy(() => import("@/pages/Delivery"));
const DeliveryBookingEditor = lazy(() => import("@/pages/DeliveryBookingEditor"));
const DeliveryBookingDetail = lazy(() => import("@/pages/DeliveryBookingDetail"));
const DeliveryDrivers = lazy(() => import("@/pages/DeliveryDrivers"));
const DeliveryReviewQueue = lazy(() => import("@/pages/DeliveryReviewQueue"));
const DriverPortal = lazy(() => import("@/pages/DriverPortal"));
/* EX-D21 (Phase B): مدخل Ask Micro الشامل — عمق موحد للسياقين. */
const AskMicro = lazy(() => import("@/pages/AskMicro"));
/* Post-Group 6 continuous completion (G02 — Q129): لوحة المشرف — وحدة
 * منفصلة بمسار وتخطيط خاصين (pages/admin + application/admin) يسهل فصلها
 * لاحقًا؛ محمية من الخادم (كل مساراتها admin-only). */
const AdminPanel = lazy(() => import("@/pages/admin/AdminPanel"));
const DriverBookingDetail = lazy(() => import("@/pages/DriverBookingDetail"));
const MarketListingDetail = lazy(() => import("@/pages/MarketListingDetail"));
const MarketVendorWorkspace = lazy(() => import("@/pages/MarketVendorWorkspace"));
const MarketListingEditor = lazy(() => import("@/pages/MarketListingEditor"));
const MarketReview = lazy(() => import("@/pages/MarketReview"));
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
  return (
    <MicroAppShell>
      <Suspense fallback={<RouteLoadingState />}>
        {/* S02-B (SH-04 — UNIT-042): بوابة القفل أُلغيت بقرار المالك — لا
         * غطاء ولا مؤقتات ولا طلب رمز عند الفتح أو العودة؛ حراس بيانات ٠٤٤
         * (المعاينة والتأكيد والنسخة الرجوع الدائمة والسياج) مستقلة عن القفل
         * وتبقى كما هي. */}
        <StartupGate onSettled={() => setGateSettled(true)}>
          <Switch>
            <Route path="/manage/start" component={ManageStartPage} />
            <Route path="/manage/settings" component={ManageSettingsPage} />
            <Route path="/manage/return/orders" component={ManageReturnOrdersPage} />
            <Route path="/manage/return/balances" component={ManageReturnBalancesPage} />
            <Route path="/manage/return/confirm" component={ManageReturnConfirmPage} />
            <Route path="/manage/tracker" component={ManageTrackerPage} />
            <Route path="/manage/sale/:id" component={ManageSaleDetailPage} />
            <Route path="/manage/products/new" component={ManageProductEditorPage} />
            <Route path="/manage/products/:id" component={ManageProductEditorPage} />
            <Route path="/manage/products" component={ManageProductsPage} />
            {/* M5.4: تقارير المالية P-31/P-32/P-33 — الأكثر تحديدًا قبل P-30. */}
            <Route path="/manage/finance/income" component={ManageIncomePage} />
            <Route path="/manage/finance/position" component={ManagePositionPage} />
            <Route path="/manage/finance/sources" component={ManageSourcesPage} />
            <Route path="/manage/finance" component={ManageFinancePage} />
            {/* M5.5: الصناديق — الأوراق الأخص قبل سطح P-37. */}
            {/* M5.6: الحركات والمستحقات — الأخص قبل القوائم. */}
            <Route path="/manage/balances/add-prior" component={ManageAddPriorPage} />
            <Route path="/manage/balances/:id" component={ManageBalanceLinePage} />
            <Route path="/manage/balances" component={ManageBalancesPage} />
            <Route path="/manage/reconcile" component={ManageReconcilePage} />
            {/* M5.8: نماذج العمليات — الأخص (بمعرف الطلب) قبل العاري (وضع التصحيح). */}
            <Route path="/manage/op/sale-delivery/:saleId" component={ManageOpSaleDeliveryPage} />
            <Route path="/manage/op/sale-delivery" component={ManageOpSaleDeliveryPage} />
            <Route path="/manage/op/prepayment/:saleId" component={ManageOpPrepaymentPage} />
            <Route path="/manage/op/prepayment" component={ManageOpPrepaymentPage} />
            <Route path="/manage/op/sale" component={ManageOpSalePage} />
            <Route path="/manage/op/collect" component={ManageOpCollectPage} />
            <Route path="/manage/op/expense" component={ManageOpExpensePage} />
            <Route path="/manage/op/owner" component={ManageOpOwnerPage} />
            <Route path="/manage/op/transfer" component={ManageOpTransferPage} />
            {/* M5.9: نوافذ المواقف — مساراتها المؤجلة من M5.2–M5.8. */}
            <Route path="/manage/op/deliver/:saleId" component={ManageOpDeliverPage} />
            <Route path="/manage/op/cancel-sale/:saleId" component={ManageOpCancelSalePage} />
            <Route path="/manage/op/return/:saleId" component={ManageOpReturnPage} />
            <Route path="/manage/op/undo-delivery/:saleId" component={ManageOpUndoDeliveryPage} />
            <Route path="/manage/op/price-correction/:saleId" component={ManageOpPriceCorrectionPage} />
            <Route path="/manage/op/writeoff" component={ManageOpWriteOffPage} />
            <Route path="/manage/op/write-off" component={ManageOpWriteOffPage} />
            <Route path="/manage/op/tracker-hide/:saleId" component={ManageOpTrackerHidePage} />
            <Route path="/manage/op/cancel/:operationId" component={ManageOpCancelOperationPage} />
            <Route path="/manage/activity/:id/versions" component={ManageActivityVersionsPage} />
            <Route path="/manage/activity/:id" component={ManageActivityDetailPage} />
            <Route path="/manage/activity" component={ManageActivityPage} />
            <Route path="/manage/boxes/add" component={ManageBoxAddPage} />
            <Route path="/manage/boxes/merge" component={ManageBoxMergePage} />
            <Route path="/manage/boxes/split" component={ManageBoxSplitPage} />
            <Route path="/manage/boxes" component={ManageBoxesPage} />
            <Route path="/setup" component={Setup} />
            {/* S10 (UNIT-030): أدوات المشروع — خمس أدوات فقط، لا أداة سادسة (الهجرة النهائية للتنقل ملك S16). */}
            <Route path="/tools" component={Tools} />
            {/* NAV-001: السوق — سطح يبقي التنقل السفلي؛ إعلان توسعة لا وظيفة. */}
            {/* EX-D18 (عقد 26 §8 — بوابة الكود 2026-11-12): مسارات السوق —
                القارئات أسطح، والمحررات عمق (routeClassifier). */}
            <Route path="/market" component={Market} />
            <Route path="/market/vendor" component={MarketVendorWorkspace} />
            <Route path="/market/vendor/new" component={MarketListingEditor} />
            <Route path="/market/vendor/:id" component={MarketListingEditor} />
            <Route path="/market/listing/:id" component={MarketListingDetail} />
            <Route path="/market/review" component={MarketReview} />
            {/* EX-D18 (عقد 26 §8): تجربة صاحب المشروع للتوصيل أسطح قارئة
                ومحررها عمق؛ بوابة السائق /driver سياق مستقل تمامًا (OD01). */}
            <Route path="/delivery" component={Delivery} />
            <Route path="/delivery/booking/new" component={DeliveryBookingEditor} />
            <Route path="/delivery/booking/:id" component={DeliveryBookingDetail} />
            <Route path="/delivery/drivers" component={DeliveryDrivers} />
            {/* طابور مراجعة التوصيل للمراجع المخول (OD17/OD22/OD28–OD31) —
                سطح قارئ كطابور مراجعة السوق (عقد 26 §8). */}
            <Route path="/delivery/review" component={DeliveryReviewQueue} />
            <Route path="/driver" component={DriverPortal} />
            <Route path="/driver/booking/:id" component={DriverBookingDetail} />
            <Route path="/ask" component={AskMicro} />
            {/* G02 (Q129): لوحة المشرف — مسار خاص بوحدة منفصلة، محمي خادميًا؛
                غير المشرف يرى رفضًا صادقًا داخلها لا إخفاء تنقل فقط. */}
            <Route path="/admin" component={AdminPanel} />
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
            <Route path="/finance" component={ManageFinancePage} />
            {/* F01: سطح «المزيد» — قارئ منظم لا يكتب شيئًا؛ بديله الكنوني المالية. */}
            {/* UNIT-013: /finance/more يقود إلى المالية — لا صفحة أكثر. */}
            <Route path="/finance/more">
              <Redirect to="/finance" />
            </Route>
            {/* M5.3 (مانج-في₂ المرحلة 5 — UX P-20): مقعد «الطلبات» يفتح متتبّع
             * مانج (نمط M5.2 في «/»). */}
            <Route path="/orders" component={ManageTrackerPage} />
            {/* §2.2: المراجعة اندمجت نبضة داخل مالي؛ المسار القديم يقود إليها لا إلى 404. */}
            <Route path="/review">
              <Redirect to="/finance" />
            </Route>
            <Route path="/settings" component={SettingsPage} />
            <Route path="/profile" component={Profile} />
            {/* M5.2: P-10 «مشروعي الآن» يحل محل الرئيسية القديمة في مقعد
             * الفتح «/» — الشريط السفلي نفسه ومساراته؛ التسمية من الكتالوج. */}
            <Route path="/" component={ManageNowPage} />
            <Route component={NotFound} />
          </Switch>
        </StartupGate>
      </Suspense>
      {splashActive ? (
        <BrandLaunchSplash gateSettled={gateSettled} onRelease={() => setSplashActive(false)} />
      ) : null}
    </MicroAppShell>
  );
}

function RouteLoadingState() {
  return (
    <div className="micro-route-loading" role="status">
      جارٍ فتح المسار…
    </div>
  );
}
