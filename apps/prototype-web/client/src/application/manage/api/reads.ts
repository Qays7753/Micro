/**
 * M5.1 (Manage v2 phase 5 — IMPACT §12 «Client API»): عميل قراءات مانج-في₂ —
 * نداءات GET لموديولات القراءة الخادمية (§8 الأشكال، المنتجات، سجل
 * المطابقة). العميل يستهلك الاستجابة كما هي: كل رقم مالي يصل نصًا جاهزًا.
 */
import { apiFetch } from "@/application/network";

import type {
  ManagePeriod,
  Figure,
  UnknownFigure,
  ManageFiguresResponse,
  ProjectStateResponse,
  ReconciliationLogResponse,
  SaleRow,
  OrdersCalendarResponse,
  PaymentDatesResponse,
  ReviewMoneyResponse,
  ReviewMoneyPaymentCard,
  ExpenseOccurrenceSuggestion,
  SaleDetailsResponse,
  ProductItem,
  SavedComponentItem,
  ActivityRow,
  ActivityCompoundRow,
  ActivityLogFilters,
  OperationVersion,
  BalanceLineDetails,
  ReconcileBoxDiff,
  ReconcileDiffResponse,
  SaleDraftResponse,
  ProductDraftResponse,
  LineSuggestionsResponse,
  NameSuggestionsResponse,
  CollectContextResponse,
  DeliverContextResponse,
} from "./shapes.js";

export type {
  ManagePeriod,
  Figure,
  UnknownFigure,
  ManageFiguresResponse,
  ProjectStateResponse,
  ReconciliationLogResponse,
  SaleRow,
  OrdersCalendarResponse,
  PaymentDatesResponse,
  PaymentDatesRow,
  PaymentDatesHeader,
  PaymentSchedule,
  ReviewMoneyResponse,
  ReviewMoneyPaymentCard,
  ExpenseOccurrenceSuggestion,
  SaleDetailsResponse,
  ProductItem,
  SavedComponentItem,
  ActivityRow,
  ActivityCompoundRow,
  ActivityLogFilters,
  OperationVersion,
  BalanceLineDetails,
  ReconcileBoxDiff,
  ReconcileDiffResponse,
  SaleDraftResponse,
  ProductDraftResponse,
  LineSuggestionsResponse,
  NameSuggestionsResponse,
  CollectContextResponse,
  DeliverContextResponse,
} from "./shapes.js";

/** M5.1 — موديول القراءة الواحد (§8/§8.2): كل رقم معروض مصدره هنا.
 * أمر حدود الخطة المجانية (البند 3، «أرسل أقل»): `lists: false` للشاشات
 * التي لا تعرض قوائم الطلبات والذمم — يعيد الخادم القوائم فارغة وبقية
 * الأرقام كاملة (ميغابايتات أقل على مشروع كبير). الشاشة التي تقرأ
 * `salesList` أو `balanceLines` أو `openSales` تطلب الجواب الكامل. */
export function fetchManageFigures(
  period: ManagePeriod = "month",
  options: { lists?: boolean } = {},
): Promise<ManageFiguresResponse> {
  const lists = options.lists === false ? "&lists=none" : "";
  return apiFetch<ManageFiguresResponse>(`/api/manage-v2/figures?period=${period}${lists}`);
}

/** أرقام الشهر بلا قوائم الطلبات والذمم — للشاشات التي لا تعرضها (أمر
 * حدود الخطة المجانية، «أرسل أقل»): الجواب مطابق للجواب الكامل في كل رقم
 * والقوائم الثلاث فارغة. */
export function fetchManageFiguresWithoutLists(): Promise<ManageFiguresResponse> {
  return fetchManageFigures("month", { lists: false });
}

/** M5.2 — حالة المشروع: الاسم + بطاقة العودة (§7.2). */
export function fetchManageProject(): Promise<ProjectStateResponse> {
  return apiFetch<ProjectStateResponse>("/api/manage-v2/project");
}

/** M5.2 — سجل المطابقة وعلامة R-8 (تذكير P-10). */
export function fetchReconciliationLog(): Promise<ReconciliationLogResponse> {
  return apiFetch<ReconciliationLogResponse>("/api/manage-v2/reconciliations");
}

/** M5.2 — صفوف الطلب (P-10/P-12/P-20). */
export function fetchManageSaleRows(): Promise<{ sales: SaleRow[] }> {
  return apiFetch<{ sales: SaleRow[] }>("/api/manage-v2/sale-rows");
}

/** تقويم «الطلبات» (أمر المنطق 22/12 — الجزء 2، مواصفة التقويم ج2/ج4):
 * مدى شامل الطرفين حتى 42 يومًا؛ لكل يوم العدد والنقطة وقائمته من
 * البيانات نفسها، وoverdueTotal كل متأخرة في المشروع. */
export function fetchOrdersCalendar(from: string, to: string): Promise<OrdersCalendarResponse> {
  return apiFetch<OrdersCalendarResponse>(
    `/api/manage-v2/orders-calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
}

/** «مواعيد الدفع» (أمر المنطق 22/12 — الجزء 3، §2.2/§2.4/§2.5): القائمة
 * بمصدرَيها ومجموعاتها ورأس «يبقى بعدها» — كلها من وحدة القراءة. */
export function fetchPaymentDates(): Promise<PaymentDatesResponse> {
  return apiFetch<PaymentDatesResponse>("/api/manage-v2/payment-dates");
}

/** «راجع فلوسك» (أمر 29/12/2026 — ر1): القراءة الواحدة التي تجمع ما هو
 * مفتوح للشاشة /manage/review — المداخل الثلاثة تفتحها نفسها. */
export function fetchReviewMoney(): Promise<ReviewMoneyResponse> {
  return apiFetch<ReviewMoneyResponse>("/api/manage-v2/review-money");
}

/** PS-11: «موعداً مفتوحاً مقترحاً» لنموذج المصروف من الأزرار السريعة —
 * دفعة مفتوحة بالتصنيف نفسه خلال 10 أيام؛ قراءة بجسم (نمط product-draft). */
export function fetchExpenseOccurrenceSuggestion(category: string): Promise<ExpenseOccurrenceSuggestion> {
  return apiFetch<ExpenseOccurrenceSuggestion>("/api/manage-v2/expense-occurrence-suggestion", {
    method: "POST",
    body: JSON.stringify({ category }),
  });
}

/** M5.4 — آخر 5 حركات (P-30 §10): صفوف C-10 بنصوص الخادم — ق4 (27/12/2026):
 *  بعد التجميع بدالة R-28 نفسها، فالاستجابة مفردة/مجمّعة كالسجل الكامل. */
export function fetchRecentActivity(): Promise<{ activity: ActivityLogRow[] }> {
  return apiFetch<{ activity: ActivityLogRow[] }>("/api/manage-v2/recent-activity");
}

/** صف السجل (M5.6 — P-41): مفرد أو مجمّع (R-28). */
export type ActivityLogRow = (ActivityRow & { compound: false }) | ActivityCompoundRow;

/** M5.6 — السجل الكامل (P-41): التجميع والفلاتر في الخادم. */
export function fetchActivityLog(filters: ActivityLogFilters = {}): Promise<{ rows: ActivityLogRow[] }> {
  const params = new URLSearchParams();
  if (filters.search !== undefined && filters.search.length > 0) params.set("search", filters.search);
  if (filters.type !== undefined) params.set("type", filters.type);
  if (filters.period !== undefined) params.set("period", filters.period);
  const query = params.toString();
  return apiFetch<{ rows: ActivityLogRow[] }>(
    `/api/manage-v2/activity${query.length > 0 ? `?${query}` : ""}`,
  );
}

/** M5.6 — تفاصيل حركة (P-42) + نسخها السابقة (P-43).
 * #12 (المرحلة 2-ج): returnedFromRemainderFils — ما خصه المرتجع نفسه من
 * متبقي الطلب (رقم خادمي لتعديل المرتجع بلا سؤال رد خاطئ). */
export function fetchOperationDetails(
  operationId: string,
): Promise<
  OperationVersion & { previousVersions: OperationVersion[]; returnedFromRemainderFils: number | null }
> {
  return apiFetch<
    OperationVersion & { previousVersions: OperationVersion[]; returnedFromRemainderFils: number | null }
  >(`/api/manage-v2/activity/${encodeURIComponent(operationId)}`);
}

/** M5.6 — تفاصيل المستحق أو الالتزام (P-45). */
export function fetchBalanceLine(lineId: string): Promise<BalanceLineDetails> {
  return apiFetch<BalanceLineDetails>(`/api/manage-v2/line/${encodeURIComponent(lineId)}`);
}

/** فروق المطابقة واقتراح التحويل (M5.7 — P-50/P-51). */
export function fetchReconcileDiff(
  counted: Array<{ boxId: string; countedFils: number }>,
): Promise<ReconcileDiffResponse> {
  return apiFetch("/api/manage-v2/reconcile-diff", {
    method: "POST",
    body: JSON.stringify({ boxes: counted }),
  });
}

/** M5.3 — تفاصيل الطلب (P-21). */
export function fetchSaleDetails(saleId: string): Promise<SaleDetailsResponse> {
  return apiFetch<SaleDetailsResponse>(`/api/manage-v2/sale/${encodeURIComponent(saleId)}`);
}

/** M5.3 — قائمة المنتجات (P-22): النشطة والمؤرشفة (شكل الخادم حرفيًا:
 *  { active, archived } — كل منهما ProductItem[]). */
export function fetchManageProducts(): Promise<{ active: ProductItem[]; archived: ProductItem[] }> {
  return apiFetch<{ active: ProductItem[]; archived: ProductItem[] }>("/api/manage-v2/products");
}

/** أمر «المكونات المحفوظة» (31/12/2026 — م2): قائمة المكوّنات المحفوظة
 * (الفعّالة والمؤرشفة) مع عدد المنتجات التي تستعمل كل واحد — شكل الخادم
 * حرفياً (كل رقم منه خادمي D-5). */
export function fetchSavedComponents(): Promise<{
  active: SavedComponentItem[];
  archived: SavedComponentItem[];
}> {
  return apiFetch<{ active: SavedComponentItem[]; archived: SavedComponentItem[] }>(
    "/api/manage-v2/saved-components",
  );
}

/** تدقيق ما بعد التنفيذ (R-23 V1) — تكلفة الوحدة الحية لمحرر المنتج
 * (P-23): قراءة بجسم؛ العميل يرسل صفوفه (اسم + فلس مفروس من النص —
 * تحليل فقط) والخادم يجيب بالـΣ بنصه الجاهز (عقد «الصف الكامل» نفسه
 * الذي يطبقه الحفظ). */
export function fetchProductDraft(input: {
  /* ت1 (تصحيحات مراجعة PR 501): معرّف المنتج المُحرَّر — منه يقرأ الخادم
   * تكلفة الواحد المخزنة للصف القائم (منتج جديد: غياب). */
  productId?: string;
  components: Array<{
    name: string;
    costFils: number | null;
    /* م3: الصف المربوط يرسل معرّف المكوّن والعدد — بلا أي مبلغ يُثق به
     * (الخادم يقرأ التكلفة من المكوّن نفسه)؛ وت1: علامة الاختيار الحديث
     * (منطقية فقط). */
    savedComponentId?: string;
    quantityMilli?: number;
    newlyChosen?: boolean;
  }>;
}): Promise<ProductDraftResponse> {
  return apiFetch("/api/manage-v2/product-draft", {
    method: "POST",
    body: JSON.stringify({
      ...(input.productId === undefined ? {} : { productId: input.productId }),
      components: input.components,
    }),
  });
}

/** M5.8 — أرقام مسودة البيع (P-60/P-62): قراءة بجسم — السعر المقترح
 * والربح المتوقع وتكلفة كل بند، كلها نصوص الخادم الجاهزة. */
export function fetchSaleDraft(input: {
  lines: Array<Record<string, unknown>>;
  finalPriceFils?: number | null;
  deliveryCostFils?: number;
  /** M5.9 (P-71 من P-60): التحصيل المرشَّح — المتبقي بعده رقم خادمي. */
  collectFils?: number;
}): Promise<SaleDraftResponse> {
  return apiFetch("/api/manage-v2/sale-draft", {
    method: "POST",
    body: JSON.stringify({
      lines: input.lines,
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
      ...(input.deliveryCostFils === undefined ? {} : { deliveryCostFils: input.deliveryCostFils }),
      ...(input.collectFils === undefined ? {} : { collectFils: input.collectFils }),
    }),
  });
}

/** M5.8 — اقتراحات اختيار البند (P-61): المنتجات النشطة والأوصاف السابقة. */
export function fetchLineSuggestions(query: string): Promise<LineSuggestionsResponse> {
  return apiFetch(
    `/api/manage-v2/line-suggestions${query.length > 0 ? `?q=${encodeURIComponent(query)}` : ""}`,
  );
}

/** تدقيق ما بعد التنفيذ (C-05/R-14) — الأسماء السابقة (الأحدث استخدامًا)
 * لحقول الأسماء: تحمَّل مرة عند الفتح وتُفلتر محليًا أثناء الكتابة
 * («المطابقة بعد حذف المسافات»). */
export function fetchNameSuggestions(): Promise<NameSuggestionsResponse> {
  return apiFetch("/api/manage-v2/name-suggestions");
}

/** M5.8 — سياق التحصيل (P-63): مجاميع الأسماء المفتوحة بالاتجاه والخط المقفول.
 * #15 (المرحلة 2-ج): collectFils اختياري — المتبقي بعد التحصيل المرشَّح
 * (P-71 «بقي {amount}») طرحٌ خادمي، والواجهة تمرر المبلغ فقط.
 * #39 (المرحلة 2-ج): excludeOperationId اختياري — وضع التعديل: يعاد إلى
 * متبقي سطر الحركة الأصلية ما أنقصته (التحصيل والشطب معاً). */
export function fetchCollectContext(input: {
  direction: "to_me" | "by_me";
  lineId?: string;
  collectFils?: number;
  excludeOperationId?: string;
}): Promise<CollectContextResponse> {
  return apiFetch("/api/manage-v2/collect-context", {
    method: "POST",
    body: JSON.stringify({
      direction: input.direction,
      ...(input.lineId === undefined ? {} : { lineId: input.lineId }),
      ...(input.collectFils === undefined ? {} : { collectFils: input.collectFils }),
      ...(input.excludeOperationId === undefined ? {} : { excludeOperationId: input.excludeOperationId }),
    }),
  });
}

/** M5.9 — سياق التسليم (P-70): «المبلغ كاملاً» للسعر المرشَّح والتاريخ
 * الفعلي الافتراضي والمتبقي بعد التحصيل المرشَّح (P-71). */
export function fetchDeliverContext(input: {
  saleId: string;
  finalPriceFils?: number;
  collectFils?: number;
}): Promise<DeliverContextResponse> {
  return apiFetch("/api/manage-v2/deliver-context", {
    method: "POST",
    body: JSON.stringify({
      saleId: input.saleId,
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
      ...(input.collectFils === undefined ? {} : { collectFils: input.collectFils }),
    }),
  });
}
