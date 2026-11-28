/**
 * Micro design reminder: routes render inside one continuous Android-like shell;
 * every destination has a clear next action and no desktop-only navigation split.
 */
import { lazy, Suspense, useState } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { MicroAppShell } from "@/components/layout/MicroAppShell";
import { StartupGate } from "@/app/StartupGate";
import { CapabilityCreateGate } from "@/app/CapabilityRouteGate";
/* W3 (brand launch splash): one-shot in-app launch splash at the existing startup boundary. */
import { BrandLaunchSplash } from "@/components/brand/BrandLaunchSplash";

/* M5.2 (مانج-في₂ المرحلة 5 — UX §1): «مشروعي الآن» P-10 — وجهة الفتح
 * دائمًا؛ التطبيق يفتح عليه، وبغياب مشروع مالي يحوّل إلى P-01 (الورقة
 * الكاملة). الصفحة القديمة (pages/Home.tsx) تبقى بملفها حتى حذف المرحلة ٦.
 * نهج التبويب: مسار “/” كما هو — التغيير الوحيد المسموح على الشريط هو
 * الاسم («الرئيسية» ← «مشروعي الآن» — قرار ١١/D-12). */
const ManageNowPage = lazy(() => import("@/pages/manage/NowPage"));
/* M5.3: صفحة الطلبات القديمة (pages/Orders.tsx) تبقى بملفها حتى حذف
 * المرحلة ٦ — مقعد «/orders» صار متتبّع مانج P-20 (نمط M5.2 في «/»). */
const DirectSaleEditor = lazy(() => import("@/pages/DirectSaleEditor"));
const SettingsPage = lazy(() => import("@/pages/Settings"));
/* المجموعة ١ (ملف المالك): /profile — سطح بلا مقعد سادس؛ الدخول من الترويسة/الإعدادات. */
const Profile = lazy(() => import("@/pages/Profile"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const Setup = lazy(() => import("@/pages/Setup"));
const Foundation = lazy(() => import("@/pages/Foundation"));
const DraftEditor = lazy(() => import("@/pages/DraftEditor"));
const NewDraft = lazy(() => import("@/pages/NewDraft"));
const CostEditor = lazy(() => import("@/pages/CostEditor"));
const AgreementEditor = lazy(() => import("@/pages/AgreementEditor"));
const OrderDetail = lazy(() => import("@/pages/OrderDetail"));
/* المجموعة ٣ (عقد D5): مراجعة التسليم — سطح كامل قبل الالتزام. */
const DeliveryReview = lazy(() => import("@/pages/DeliveryReview"));
const Schedule = lazy(() => import("@/pages/Schedule"));
const ScheduleEditor = lazy(() => import("@/pages/ScheduleEditor"));
/* M5.4: صفحة المالية القديمة (pages/Finance.tsx) تبقى بملفها حتى حذف
 * المرحلة ٦ — مقعد «/finance» صار مالية مانج P-30. */
/* Wave 4.2 — P-4.2-4 (F01): «المالية ← المزيد» — سطح قراءة يبقي الشريط السفلي. */
/* UNIT-013 / AF-D (تنفيذ S15 بالأمر الموحد §5): دليل «المزيد» 014 فقد
 * استقلاله — لوحة وظائف المالية داخل 013 هي الفهرسة الوحيدة؛ المسار
 * القديم يحوَّل إلى المالية لا إلى فهرس ثانٍ. */
/* Stage 2 — OPS-005/006: «القادم والاستحقاقات» — قارئ موحد يبقي الشريط السفلي. */
const FinanceUpcoming = lazy(() => import("@/pages/FinanceUpcoming"));
/* OPS-003 (عقد ٤١): المصاريف المتكررة — قائمة سطح، وتفصيل سطح، والمحرر عمق. */
const FinanceRecurring = lazy(() => import("@/pages/FinanceRecurring"));
const RecurringExpenseDetail = lazy(() => import("@/pages/RecurringExpenseDetail"));
const RecurringExpenseEditor = lazy(() => import("@/pages/RecurringExpenseEditor"));
const OwnerEntitlement = lazy(() => import("@/pages/OwnerEntitlement"));
/* X-05 (و٣): المدخل الواحد لسحب المالك — يسأل «سحب من المشروع لنفسك؟» ويكتب إلى المسار الصحيح. */
const OwnerWithdrawalEditor = lazy(() => import("@/pages/OwnerWithdrawalEditor"));
const G5DeclarationEditor = lazy(() => import("@/pages/G5DeclarationEditor"));
const FinancialEventEditor = lazy(() => import("@/pages/FinancialEventEditor"));
const Suppliers = lazy(() => import("@/pages/Suppliers"));
const SupplierPurchaseEditor = lazy(() => import("@/pages/SupplierPurchaseEditor"));
const CashWallets = lazy(() => import("@/pages/CashWallets"));
const CashWalletEditor = lazy(() => import("@/pages/CashWalletEditor"));
/* D-004: إكمال رصيد الافتتاح المجهول لاحقًا — حدث موثق إضافي لا إعادة كتابة. */
const CashOpeningLaterEditor = lazy(() => import("@/pages/CashOpeningLaterEditor"));
const CashTransferEditor = lazy(() => import("@/pages/CashTransferEditor"));
const CashAdjustmentEditor = lazy(() => import("@/pages/CashAdjustmentEditor"));
const CashReversalEditor = lazy(() => import("@/pages/CashReversalEditor"));
const InventoryMaterials = lazy(() => import("@/pages/InventoryMaterials"));
const MaterialEditor = lazy(() => import("@/pages/MaterialEditor"));
const InventoryMovementEditor = lazy(() => import("@/pages/InventoryMovementEditor"));
const InventoryReversalEditor = lazy(() => import("@/pages/InventoryReversalEditor"));
const Catalog = lazy(() => import("@/pages/Catalog"));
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
const Parties = lazy(() => import("@/pages/Parties"));
const CashDistribution = lazy(() => import("@/pages/CashDistribution"));
const CashCount = lazy(() => import("@/pages/CashCount"));
/* المجموعة ٤ (عقد ٢٩): الأصول والقروض وتصنيف العربون — أسطح قراءة ومحررات عميقة. */
const Assets = lazy(() => import("@/pages/Assets"));
const AssetEditor = lazy(() => import("@/pages/AssetEditor"));
const AssetDetail = lazy(() => import("@/pages/AssetDetail"));
const Loans = lazy(() => import("@/pages/Loans"));
const LoanEditor = lazy(() => import("@/pages/LoanEditor"));
const LoanDetail = lazy(() => import("@/pages/LoanDetail"));
/* FIN-001 (WS-178 — Wave 6): القروض المستلمة — التزام اقتراض يسدَّد؛ المحرر
 * والتفصيل مساران عميقان كسابقة القرض الصادر (الأكثر تحديدًا قبل الأعم). */
const ReceivedLoanEditor = lazy(() => import("@/pages/ReceivedLoanEditor"));
const ReceivedLoanDetail = lazy(() => import("@/pages/ReceivedLoanDetail"));
/* المجموعة ٢ (Scope B): ورقة التحصيل — سطح تحصيل مخصص واعٍ بالسياق والمصدر. */
const Collect = lazy(() => import("@/pages/Collect"));
/* المجموعة ٢ (§9.1): دفتر المحفظة — قراءة سطحية فوق سياق المحافظ. */
const WalletLedger = lazy(() => import("@/pages/WalletLedger"));
/* المجموعة ٢ (§9.2): كشف الفترة — قراءة سطحية من مالي. */
const Statement = lazy(() => import("@/pages/Statement"));
/* المجموعة ٥ (عقد ٣٠): القارئ الكامل للنشاط — سطح قراءة في بيت مالي. */
const FinanceActivity = lazy(() => import("@/pages/FinanceActivity"));
/* UNIT-040 (تنفيذ S15 بالأمر الموحد §5): المشاركة ملغاة بالكامل — لا مسار
 * معاينة مشاركة بعد الآن؛ ما يبقى هو تنزيل الكشف (016) والنسخ الاحتياطي
 * (044) بأدواتهما الخاصة. */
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

/* EXE-009 (OWN-002): إحالة المسار الموازي القديم لسحب المالك إلى المدخل
 * الموحد — تحفظ وسم ?from كاملًا فيعيد الخروج بعد الحفظ لمصدره الأصلي. */
export function OwnerWithdrawalLegacyRedirect() {
  const [location] = useLocation();
  const query = location.includes("?") ? location.slice(location.indexOf("?")) : "";
  return <Redirect to={`/finance/withdraw${query}`} />;
}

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
            <Route path="/manage/activity/:id" component={ManageActivityDetailPage} />
            <Route path="/manage/activity" component={ManageActivityPage} />
            <Route path="/manage/boxes/add" component={ManageBoxAddPage} />
            <Route path="/manage/boxes/merge" component={ManageBoxMergePage} />
            <Route path="/manage/boxes/split" component={ManageBoxSplitPage} />
            <Route path="/manage/boxes" component={ManageBoxesPage} />
            <Route path="/setup" component={Setup} />
            {/* §2.5: صفحة الأساس — باب أمامي دائم الوصول لا يُغلق بعد اليوم الأول (القرار ٧). */}
            <Route path="/foundation" component={Foundation} />
            <Route path="/orders/new" component={NewDraft} />
            {/* و٥ (§٥-١): محرر النية الفارغ — المسودة تُنشأ عند أول إدخال حقيقي لا عند النقر.
             * (المجموعة ٣): المسار الحرفي `/orders/draft/new` حُذف — كان يطابق أولًا في
             * Switch بلا معاملات فيصل params.id غير معرّف للمحرر؛ النمط `:id` يغطيه
             * بـ id="new" كما تختبره U-004/G3. */}
            <Route path="/direct-sales/new" component={DirectSaleEditor} />
            <Route path="/direct-sales/:id" component={DirectSaleEditor} />
            <Route path="/orders/draft/:id/agreement" component={AgreementEditor} />
            <Route path="/orders/draft/:id/cost" component={CostEditor} />
            {/* G-004: حرس مسار الإنشاء — الرابط العميق البارد إلى مسودة
             * جديدة والطلبات متوقفة يعرض وضع القدرة المتوقفة لا المحرر. */}
            <Route path="/orders/draft/:id">
              {params => (
                <CapabilityCreateGate capability="orders" isCreate={params.id === "new"}>
                  <DraftEditor />
                </CapabilityCreateGate>
              )}
            </Route>
            {/* المجموعة ٣ (عقد D5): مراجعة التسليم قبل المسار الأكثر تحديدًا */}
            <Route path="/orders/:id/deliver" component={DeliveryReview} />
            <Route path="/orders/:id" component={OrderDetail} />
            <Route path="/schedule/:id" component={ScheduleEditor} />
            <Route path="/schedule" component={Schedule} />
            {/* EXE-009 (OWN-002): المسار الموازي القديم لسحب المالك (حدث عام
             * مباشر) يحال للمدخل الموحد /finance/withdraw الذي يوجه للمسار
             * الصحيح بحسب السياسة — لا كاتب موازٍ يتجاوز التوجيه. الوسم ?from
             * يبقى محفوظًا في الإحالة. */}
            <Route path="/finance/new/owner_withdrawal_cash">
              <OwnerWithdrawalLegacyRedirect />
            </Route>
            <Route path="/finance/new/:type" component={FinancialEventEditor} />
            <Route path="/finance/withdraw" component={OwnerWithdrawalEditor} />
            <Route path="/finance/owner-entitlement" component={OwnerEntitlement} />
            <Route path="/finance/g5/declaration" component={G5DeclarationEditor} />
            <Route path="/suppliers/purchase/:id/payment" component={SupplierPurchaseEditor} />
            {/* G-004: حرس مسار الإنشاء — شراء مورد جديد والموردين متوقفة. */}
            <Route path="/suppliers/purchase/:id">
              {params => (
                <CapabilityCreateGate capability="suppliers" isCreate={params.id === "new"}>
                  <SupplierPurchaseEditor />
                </CapabilityCreateGate>
              )}
            </Route>
            <Route path="/suppliers" component={Suppliers} />
            <Route path="/cash/wallet/new" component={CashWalletEditor} />
            {/* المجموعة ٢ (§9.1): دفتر المحفظة — قارئ، يبقى التنقل السفلي، ويعود لمحافظه. */}
            <Route path="/cash/wallet/:id" component={WalletLedger} />
            <Route path="/cash/wallet/:id/opening-later" component={CashOpeningLaterEditor} />
            <Route path="/cash/transfer" component={CashTransferEditor} />
            <Route path="/cash/distribute" component={CashDistribution} />
            <Route path="/cash/count" component={CashCount} />
            <Route path="/cash/wallet/:id/adjust" component={CashAdjustmentEditor} />
            <Route path="/cash/entry/:id/reverse" component={CashReversalEditor} />
            <Route path="/cash" component={CashWallets} />
            {/* المجموعة ٢ (Scope B): ورقة التحصيل — تحصيل الذمم من كل المداخل المعتمدة. */}
            <Route path="/collect" component={Collect} />
            {/* G-004: حرس مسار الإنشاء — مادة جديدة والمخزون متوقف.
             * تأكيد رصيد مادة قائمة (/:id/confirm) تصحيح موثق لا يُحرس. */}
            <Route path="/inventory/material/new">
              <CapabilityCreateGate capability="inventory" isCreate={true}>
                <MaterialEditor />
              </CapabilityCreateGate>
            </Route>
            {/* المجموعة ٢ (عقد ٢٨): تأكيد رصيد مادة قائمة — نفس مكوّن الرحلة بوضع التأكيد. */}
            <Route path="/inventory/material/:id/confirm" component={MaterialEditor} />
            <Route path="/inventory/movement/:id/reverse" component={InventoryReversalEditor} />
            {/* G-004: حرس مسار الإنشاء — حركة جديدة (استلام/استهلاك/هدر/ضبط)
             * والمخزون متوقف. عكس حركة قائمة (/:id/reverse) تصحيح موثق. */}
            <Route path="/inventory/movement/:type">
              {params => (
                <CapabilityCreateGate capability="inventory" isCreate={true}>
                  <InventoryMovementEditor key={params.type} />
                </CapabilityCreateGate>
              )}
            </Route>
            <Route path="/inventory" component={InventoryMaterials} />
            <Route path="/catalog" component={Catalog} />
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
                صار قسمًا داخل الإعدادات — المسار المستقل القديم يوجه إليها
                (لا صفحة مستقلة ولا 404؛ نمط /finance/more نفسه). */}
            <Route path="/tools/integrity">
              <Redirect to="/settings" />
            </Route>
            {/* المجموعة ٤ (عقد ٢٩): محررا الأصل والقرض قبل المسارات الأكثر تحديدًا */}
            <Route path="/assets/new" component={AssetEditor} />
            <Route path="/assets/:id" component={AssetDetail} />
            <Route path="/assets" component={Assets} />
            {/* FIN-001 (WS-178 — Wave 6): مسارا القرض المستلم قبل /loans/:id
             * (وإلا لابتلعه نمط :id بمعرف "received"). */}
            <Route path="/loans/received/new" component={ReceivedLoanEditor} />
            <Route path="/loans/received/:id" component={ReceivedLoanDetail} />
            <Route path="/loans/new" component={LoanEditor} />
            <Route path="/loans/:id" component={LoanDetail} />
            <Route path="/loans" component={Loans} />
            <Route path="/parties" component={Parties} />
            {/* M5.4 (مانج-في₂ المرحلة 5 — UX P-30): مقعد «المالية» يفتح مالية
             * مانج (نمط M5.2/M5.3 في مقعدَي «/» و«الطلبات»)؛ صفحة المالية
             * القديمة تبقى بملفها حتى حذف المرحلة ٦. */}
            <Route path="/finance" component={ManageFinancePage} />
            {/* F01: سطح «المزيد» — قارئ منظم لا يكتب شيئًا؛ بديله الكنوني المالية. */}
            {/* UNIT-013: /finance/more يقود إلى المالية — لا صفحة أكثر. */}
            <Route path="/finance/more">
              <Redirect to="/finance" />
            </Route>
            <Route path="/finance/upcoming" component={FinanceUpcoming} />
            {/* OPS-003 (عقد ٤١): تذكيرات المصروف المتكرر — القائمة والتفصيل سطحان
             * يبقيان التنقل السفلي؛ المحرر عمق كإخوته (يخفي الشريط ويحرس
             * المدخلات غير المحفوظة). الأكثر تحديدًا قبل الأعم. */}
            <Route path="/finance/recurring/new" component={RecurringExpenseEditor} />
            <Route path="/finance/recurring/:id/edit" component={RecurringExpenseEditor} />
            <Route path="/finance/recurring/:id" component={RecurringExpenseDetail} />
            <Route path="/finance/recurring" component={FinanceRecurring} />
            {/* المجموعة ٢ (§9.2): كشف الفترة — قراءة بسيطة تربط كل سطر بمصدره. */}
            <Route path="/finance/statement" component={Statement} />
            <Route path="/finance/activity" component={FinanceActivity} />
            {/* UNIT-040: مسار /share/preview أزيل بقرار الإلغاء — لا معاينة
             * مشاركة؛ الوصلة القديمة تسقط إلى 404 الصادقة لا إلى بديل مشاركة. */}
            {/* M5.3 (مانج-في₂ المرحلة 5 — UX P-20): مقعد «الطلبات» يفتح متتبّع
             * مانج (نمط M5.2 في مقعد «/»); صفحة الطلبات القديمة تبقى بملفها
             * حتى حذف المرحلة ٦. */}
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
