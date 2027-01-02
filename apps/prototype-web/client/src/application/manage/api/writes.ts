/**
 * M5.1 (Manage v2 phase 5 — IMPACT §12 «Client API»): عميل كتابات مانج-في₂
 * — نداءات POST لعمليات §5 عبر منفذ الشبكة الواحد.
 *
 * العقد (ملزم لكل دالة هنا):
 *  - العميل **رفيع**: يرسل المدخلات (فلس صحيح من presentation) ومفتاح
 *    تكرار لكل كتابة (R-25/T55: إعادة المحاولة بالمفتاح نفسه لا تكرر
 *    العملية أبدًا) ويُرجع نتيجة الخادم كما هي — لا رياضيات ولا قرارات.
 *  - أنواع الاستجابة تعكس شكل الخادن حرفيًا (ManageOperationOutcome من
 *    معالج M2.4) لكنها معرّفة هنا محليًا: R10 يمنع استيراد العميل من مجال
 *    مانج ومن عامل الخادم معًا — هذا عقد العميل المستقل لقناة HTTP.
 *  - كل الأفعال متصلة (R-23): الفشل بالشبكة يظهر E-OFFLINE على السطح
 *    ولا يُحفظ شيء (T56) — قرار العرض عند الصفحة، لا هنا.
 */
import { apiFetch, newIdempotencyKey } from "@/application/network";

import type { PaymentSchedule, SavedComponentItem } from "./shapes.js";

/** نتيجة العملية المحفوظة كما يرجعها معالج M2.4 (replay يرجعها حرفيًا). */
export interface ManageOperationResult {
  operationId: string;
  kind: string;
  effectiveOn: string;
  amountFils: number | null;
  entryIds: string[];
  data?: Record<string, unknown>;
}

/** بيانات رسائل نتيجة العملية كما يرسلها معالج M2.4 مسطّحة عند
 * `result.data` (تحصيل مباشر) أو داخل `result.data.companion` (رفيق
 * التسليم): الرسائل الجاهزة ونص الزيادة المحصَّلة (P-72/T23) — تُعرض
 * كما هي، لا حساب في العميل. (تدقيق ما بعد التنفيذ: كانت الصفحات تقرأ
 * شكلًا متداخلًا `companion.data.messages` لا يرسله الخادم أبدًا فماتت
 * نافذة P-72 على مسار التسليم.) */
export interface ManageOperationMessages {
  messages?: string[];
  overpayKeptFils?: number;
  overpayKeptText?: string;
}

/** الرفيق داخل `result.data.companion`: بيانات رسائله المسطّحة + هويته. */
export interface ManageCompanionData extends ManageOperationMessages {
  operationId?: string;
  kind?: string;
}

/** مخرج العملية: applied أول حفظ، replay إعادة نداء بالمفتاح نفسه. */
export interface ManageWriteOutcome {
  outcome: "applied" | "replay";
  result: ManageOperationResult;
}

function manageWrite<T>(path: string, body: Record<string, unknown>, requestId: string): Promise<T> {
  return apiFetch<T>(path, { method: "POST", body: JSON.stringify(body) }, { idempotencyKey: requestId });
}

/* ── أمر أساس القالب 2/1/2027 (البند 1 و4): سطر «ماذا سيتغير» — قراءة فقط
   من الخادم بجسم الحفظ نفسه (التأثير = نتيجة الفعل الحقيقي قبل أن تُرجَع
   معاملته). العميل يعرض النصوص الجاهزة ويخفي المبالغ حسب التفضيل وحده. ── */

/** مبلغ معلن قبل/بعد (فلس من الخادم، ونص جاهز بمهيّأ مانج نفسه). */
export interface ManageEffectChange {
  before: number | null;
  after: number | null;
  beforeText: string | null;
  afterText: string | null;
}

export interface ManageEffect {
  boxes: Array<ManageEffectChange & { kind: string }>;
  netProfit?: ManageEffectChange;
  netProfitMonth?: ManageEffectChange;
  receivables?: ManageEffectChange;
  payables?: ManageEffectChange;
  people: Array<{ name: string | null; toMe?: ManageEffectChange; byMe?: ManageEffectChange }>;
  sales: Array<{
    saleId: string;
    orderNo: number | null;
    status?: { before: string; after: string };
    remaining?: ManageEffectChange;
    paid?: ManageEffectChange;
  }>;
  result?: unknown;
}

/** كل حفظ لنموذج مانج — اسم مساره بعد /api/manage-v2/ (نفس أسماء السجلّ في الخادم). */
export type ManageSaveKind =
  | "add-box"
  | "add-prior-balance"
  | "expense"
  | "owner-deposit"
  | "owner-withdrawal"
  | "transfer"
  | "collect"
  | "pay"
  | "write-off"
  | "correct"
  | "cancel-operation"
  | "sale-create"
  | "prepayment"
  | "deliver"
  | "sale-deliver"
  | "sale-delivery-cost"
  | "cancel-sale"
  | "return"
  | "price-correction"
  | "undo-delivery"
  | "merge-boxes"
  | "split-boxes"
  | "reconcile"
  | "pay-schedule-occurrences"
  | "review-answer-undo"
  | "sale-save-undo"
  | "sale-update"
  | "payment-schedule-create"
  | "payment-schedule-update";

/** ماذا سيتغير لو حُفظ هذا الجسم الآن — بلا كتابة أي شيء. */
export function fetchManageEffect(
  kind: ManageSaveKind,
  body: Record<string, unknown>,
): Promise<ManageEffect> {
  return manageWrite(
    `/api/manage-v2/effect/${kind}`,
    body,
    typeof body.requestId === "string" ? body.requestId : freshRequestId("effect"),
  );
}

/** خطوة في سلسلة أثر: طلب حقيقي كما سيُرسل (kind = اسم مساره بعد /api/manage-v2/). */
export interface ManageEffectStep {
  kind: ManageSaveKind;
  body: Record<string, unknown>;
}

/** في سلسلة الأثر: جسم خطوة لاحقة يشير إلى الطلب الذي أنشأته الخطوة الأولى. */
export const CHAIN_CREATED_SALE = "$created";

/** أثر سلسلة طلبات (نموذج يحفظ بأكثر من طلب، كل طلب بمفتاح تكراره): الخادم
 *  يشغّل الخطوات كلها بالترتيب داخل معاملة واحدة راجعة، فالأثر المعلن فرق
 *  السلسلة كاملة لا مجموع آثار منفصلة. */
export function fetchManageEffectChain(steps: ManageEffectStep[]): Promise<ManageEffect> {
  return manageWrite("/api/manage-v2/effect-chain", { steps }, freshRequestId("effect-chain"));
}

/** فتحة افتتاح صندوق OP-SETUP: {unknown:true} أو {openingFils} صحيح. */
export type SetupBoxOpening = { unknown: true } | { openingFils: number };

export interface SetupBoxSlot {
  kind: "cash" | "account";
  opening: SetupBoxOpening;
}

/** مفتاح طلب مولّد للكتابات غير المعملية بمعرف الطلب (R-25). */
function freshRequestId(prefix: string): string {
  return `${prefix}-${globalThis.crypto?.randomUUID() ?? Math.random()}`;
}

/** M5.2 — كشف الانقطاع (§7.2-1): على فتح التطبيق — كتابة مباشرة حتيمية
 *  بالحالة (ليست عملية؛ المفتوح يتمدد لا يتكرر). */
export function detectAbsence(): Promise<{ absence: unknown }> {
  return manageWrite("/api/manage-v2/absence-detect", {}, freshRequestId("absence"));
}

/** M5.2 — تعديل اسم المشروع (P-11، R-17: بلا أثر مالي). */
export function renameProject(name: string): Promise<{ projectId: string; name: string }> {
  return manageWrite("/api/manage-v2/project-name", { name }, freshRequestId("rename"));
}

/** M5.2 — OP-COLLECT (§5): تحصيل (P-13: كامل المتبقي فورًا بصندوق واحد). */
export function collectPayment(input: {
  requestId: string;
  amountFils: number;
  box: "cash" | "account";
  balanceLineId?: string;
  counterpartyName?: string;
  effectiveOn?: string;
  shortfall?: "keep_outstanding" | "write_off";
  priorBalance?: boolean;
  /** P-63 «ملاحظة» (تدقيق M2) — اختيارية. */
  note?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/collect",
    { ...input, ...(input.note !== undefined && input.note.trim().length > 0 ? {} : { note: undefined }) },
    input.requestId,
  );
}

/** M5.2 — OP-PAY (§5): سداد (P-13: كامل متبقيها فورًا). */
export function payDebt(input: {
  requestId: string;
  amountFils: number;
  box: "cash" | "account";
  balanceLineId?: string;
  counterpartyName?: string;
  effectiveOn?: string;
  priorBalance?: boolean;
  /** P-63 «ملاحظة» (تدقيق M2) — اختيارية. */
  note?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/pay",
    { ...input, ...(input.note !== undefined && input.note.trim().length > 0 ? {} : { note: undefined }) },
    input.requestId,
  );
}

/** M5.3 — إخفاء من المتتبّع (P-21: الحذف من هنا وحده؛ إخفاء بلا أثر مالي T31). */
export function hideSaleFromTracker(saleId: string): Promise<{ sale: unknown }> {
  return manageWrite("/api/manage-v2/tracker-hide", { saleId }, freshRequestId("hide"));
}

/** M5.3 — إضافة إلى المتتبّع (من الحركات: بيع غير ظاهر — بلا أثر مالي). */
export function addSaleToTracker(saleId: string): Promise<{ sale: unknown }> {
  return manageWrite("/api/manage-v2/tracker-add", { saleId }, freshRequestId("add"));
}

/** M5.3 — حفظ منتج (إنشاء/تحديث — P-23، تحديث مباشر نمط المنتجات).
 * م3 (أمر «المكونات المحفوظة»): الصف المربوط يرسل المعرّف والعدد فقط —
 * التكلفة يقرأها الخادم من المكوّن نفسه (لا يثق بمبلغ من العميل). */
export function saveManageProduct(input: {
  productId: string;
  name: string;
  unitLabel?: string;
  unitPriceFils: number;
  components?: Array<
    | { name: string; costFils: number }
    | { savedComponentId: string; quantityMilli: number; newlyChosen?: boolean }
  >;
}): Promise<{
  product: {
    productId: string;
    name: string;
    unitLabel: string | null;
    unitPriceFils: number;
    unitCostFils: number | null;
    archived: boolean;
  };
}> {
  return manageWrite("/api/manage-v2/products", { ...input }, freshRequestId("product"));
}

/** M5.3 — أرشفة/إلغاؤها (P-24). */
export function archiveManageProduct(productId: string, archived: boolean): Promise<{ product: unknown }> {
  return manageWrite("/api/manage-v2/products/archive", { productId, archived }, freshRequestId("archive"));
}

/** أمر «المكونات المحفوظة» (31/12/2026 — م2): حفظ مكوّن محفوظ (R-17:
 * تحديث مباشر بلا عملية) — المعرّف من العميل هو مفتاح التكرار (نمط
 * المنتج)، والخادم يرفض تكرار الاسم بين الفعّالة بعد التطبيع العربي
 * برفض واضح على حقل الاسم. */
export function saveSavedComponent(input: {
  savedComponentId: string;
  name: string;
  unitLabel?: string;
  costFils: number;
  /* م4 (أمر «المكونات المحفوظة»): خيار «عدّله وحدّث المنتجات»، والمعرّف
   * الزمني المحمّل لكشف «تغيّر المكوّن من جهاز آخر» (رفض صريح بلا كتابة). */
  updateProducts?: boolean;
  expectedUpdatedAt?: string;
}): Promise<{ savedComponent: SavedComponentItem }> {
  return manageWrite("/api/manage-v2/saved-components", { ...input }, freshRequestId("saved-component"));
}

/** م3 (أمر «المكونات المحفوظة»): «احفظه في مكوناتي» من الصف الحر داخل
 * محرر المنتج — اعثر-أو-أنشئ بالاسم: الموجود الفعّال (بعد التطبيع
 * العربي) يُرجع كما هو ولا يُنشأ ثانٍ، والجديد يُنشئ بقيم الصف. */
export function findOrCreateSavedComponent(input: {
  savedComponentId: string;
  name: string;
  unitLabel?: string;
  costFils: number;
}): Promise<{ savedComponent: SavedComponentItem }> {
  return manageWrite(
    "/api/manage-v2/saved-components/find-or-create",
    { ...input },
    freshRequestId("saved-component-find"),
  );
}

/** أمر «المكونات المحفوظة» (31/12/2026 — م2): أرشفة/إلغاء أرشفة (لا
 * يغيّر أي منتج ولا أي طلب — INV-7). */
export function archiveSavedComponent(
  savedComponentId: string,
  archived: boolean,
): Promise<{ savedComponent: SavedComponentItem }> {
  return manageWrite(
    "/api/manage-v2/saved-components/archive",
    { savedComponentId, archived },
    freshRequestId("saved-component-archive"),
  );
}

/** M5.1 — OP-SETUP (§5): إنشاء المشروع وفتح الصناديك بقيود Q1. */
export function setupProject(input: {
  requestId: string;
  projectName: string;
  boxes: SetupBoxSlot[];
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/setup",
    { requestId: input.requestId, projectName: input.projectName, boxes: input.boxes },
    input.requestId,
  );
}

/** M5.5 — OP-ADD-BOX (§5، P-38): إضافة الصندوق الناقص (الحساب دائمًا من
 *  الواجهة — النقد موجود من البداية) بافتتاحه: Q1 اليوم إذا معروف. */
export function addManageBox(input: {
  requestId: string;
  kind: "cash" | "account";
  opening: SetupBoxOpening;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/add-box",
    { requestId: input.requestId, kind: input.kind, opening: input.opening },
    input.requestId,
  );
}

/** M5.6 — OP-ADD-PRIOR-BALANCE (§5، P-46): تسجيل مبلغ من قبل للمتابعة
 *  فقط — Q2/Q3 بلا حركة فلوس (لا يربح ولا يخسر). */
export function addPriorBalance(input: {
  requestId: string;
  direction: "to_me" | "by_me";
  counterpartyName: string;
  amountFils: number;
  originOn?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite("/api/manage-v2/add-prior-balance", { ...input }, input.requestId);
}

/** M5.7 — OP-RECONCILE (§7.1، P-50 «التالي»/P-52 «إنهاء»): إنهاء المطابقة —
 *  Q19 لكل صندوق بفرقه الباقي + سجل §3.10؛ السياق routine أو
 *  first_unknown_opening أو return_after_absence.
 *  #1 (المرحلة 2-ب): جسم الطلب حرفياً كما يطلب الخادم — لكل صندوق فعّال
 *  {box: نوعه، countedFils، recordedAtStartFils} حيث recordedAtStartFils هو
 *  الرصيد المسجَّل لحظة أول «التالي» (null للصندوق المجهول). كان الطلب
 *  يرسل {boxId, countedFils} فيرفضه الخادم بـE-AMOUNT فلا تنحفظ مطابقة
 *  أبداً. */
export function finishReconcile(input: {
  requestId: string;
  context: "routine" | "first_unknown_opening" | "return_after_absence";
  boxes: Array<{ box: "cash" | "account"; countedFils: number; recordedAtStartFils: number | null }>;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/reconcile",
    { requestId: input.requestId, context: input.context, boxes: input.boxes },
    input.requestId,
  );
}

/** M5.7 — OP-TRANSFER (§5، P-51 «تأكيد»): اقتراح التحويل — min |Δ| من
 *  الصندوق السالب إلى الموجب، قيد Q14 بتاريخ اليوم. */
export function transferBetweenBoxes(input: {
  requestId: string;
  fromBox: "cash" | "account";
  toBox: "cash" | "account";
  amountFils: number;
  /** يوم التحويل إن لم يكن اليوم؛ يقبله الخادم. */
  effectiveOn?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/transfer",
    {
      requestId: input.requestId,
      fromBox: input.fromBox,
      toBox: input.toBox,
      amountFils: input.amountFils,
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
    },
    input.requestId,
  );
}

/** M5.5 — OP-MERGE-BOXES (§5، P-39): دمج الصندوقين — Q14 يُصفّر الحساب
 *  إلى النقد ثم يُدمج صف الحساب. لا مدخلات. */
export function mergeManageBoxes(requestId: string): Promise<ManageWriteOutcome> {
  return manageWrite("/api/manage-v2/merge-boxes", { requestId }, requestId);
}

/** M5.5 — OP-SPLIT-BOXES (§5، P-40): فصل الصندوقين — إعادة تفعيل الحساب
 *  المدموج + مبلغ المستخدم قيدًا نقد→حساب (0 = تفعيل بلا قيد). */
export function splitManageBoxes(input: {
  requestId: string;
  amountFils: number;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/split-boxes",
    { requestId: input.requestId, amountFils: input.amountFils },
    input.requestId,
  );
}

/** M5.8 — OP-SALE-CREATE (§5، P-60): إنشاء الطلب/البيع المباشر — بلا
 * حركة فلوس؛ البنود بقطاتها تُحل في معاملة الخادم. */
export function createSale(input: {
  requestId: string;
  lines: Array<Record<string, unknown>>;
  plannedDeliveryOn: string;
  finalPriceFils?: number | null;
  customerName?: string;
  /** ق2 (27/12/2026): العنوان الحر الاختياري. */
  title?: string;
  tracked?: boolean;
  note?: string;
  registeredOn?: string;
  /** وقت الموعد بالدقائق منذ منتصف الليل (600 = 10:00 ص)؛ يقبله الخادم (`plannedTimeMinutes`). */
  plannedTimeMinutes?: number;
}): Promise<ManageWriteOutcome & { result: { data?: { saleId?: string } } }> {
  return manageWrite(
    "/api/manage-v2/sale-create",
    {
      requestId: input.requestId,
      lines: input.lines,
      plannedDeliveryOn: input.plannedDeliveryOn,
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
      ...(input.plannedTimeMinutes === undefined ? {} : { plannedTimeMinutes: input.plannedTimeMinutes }),
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.tracked === undefined ? {} : { tracked: input.tracked }),
      ...(input.note === undefined ? {} : { note: input.note }),
      ...(input.registeredOn === undefined ? {} : { registeredOn: input.registeredOn }),
    },
    input.requestId,
  );
}

/** M5.8 — OP-DELIVER (§5، P-60 «حفظ وتم التسليم»): التسليم بتحصيله الفوري
 * (حركة منفصلة في المعاملة نفسها) — التاريخ الفعلي بقواعد OP-DELIVER
 * حين لا يُرسل. س1/س3 (أمر المالك 29/12/2026): الاسم الاختياري يُحفظ على
 * البيع في المعاملة نفسها، والسعر لبيع بلا سعر فقط — فترسل الشاشة طلباً
 * واحداً لا طلبَي تعديل ثم تسليم. */
export function deliverSale(input: {
  requestId: string;
  saleId: string;
  actualDeliveryOn?: string;
  collection?: {
    amountFils: number;
    box: "cash" | "account";
    /** M5.9 (P-71): جواب «لن يُحصَّل» للتحصيل الفوري الجزئي. */
    shortfall?: "write_off";
  };
  customerName?: string;
  finalPriceFils?: number;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/deliver",
    {
      requestId: input.requestId,
      saleId: input.saleId,
      ...(input.actualDeliveryOn === undefined ? {} : { actualDeliveryOn: input.actualDeliveryOn }),
      ...(input.collection === undefined ? {} : { collection: input.collection }),
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
    },
    input.requestId,
  );
}

/** س3 (أمر المالك 29/12/2026 — customer-debt-name): الفعل الواحد
 * «حفظ وتم التسليم» — إنشاء البيع والتسليم والقبض الفوري وتكلفة التوصيل
 * في معاملة واحدة بمفتاح تكرار واحد؛ لا حفظ جزئي عند أي رفض (لا بيع ولا
 * رقم طلب مستهلك ولا حركة)، وضغطتان تعطيان بيعاً واحداً (replay حرفي). */
export function saveDeliveredSale(input: {
  requestId: string;
  lines: Array<Record<string, unknown>>;
  plannedDeliveryOn: string;
  finalPriceFils?: number;
  customerName?: string;
  title?: string;
  tracked?: boolean;
  note?: string;
  registeredOn?: string;
  actualDeliveryOn?: string;
  collection?: {
    amountFils: number;
    box: "cash" | "account";
    shortfall?: "write_off";
  };
  deliveryCost?: { amountFils: number; source: "cash" | "account" | "personal" };
}): Promise<{
  outcome: "applied" | "replay";
  result: {
    saleId: string;
    orderNo: number | null;
    operations: Array<{ operationId: string; kind: string }>;
    deliver: { status: string };
    messages?: string[];
    overpayKeptFils?: number;
    overpayKeptText?: string;
  };
}> {
  return manageWrite(
    "/api/manage-v2/sale-deliver",
    {
      requestId: input.requestId,
      lines: input.lines,
      plannedDeliveryOn: input.plannedDeliveryOn,
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.tracked === undefined ? {} : { tracked: input.tracked }),
      ...(input.note === undefined ? {} : { note: input.note }),
      ...(input.registeredOn === undefined ? {} : { registeredOn: input.registeredOn }),
      ...(input.actualDeliveryOn === undefined ? {} : { actualDeliveryOn: input.actualDeliveryOn }),
      ...(input.collection === undefined ? {} : { collection: input.collection }),
      ...(input.deliveryCost === undefined ? {} : { deliveryCost: input.deliveryCost }),
    },
    input.requestId,
  );
}

/** M5.8 — OP-SALE-DELIVERY-COST (§5، P-67): توصيل طلب دفعه صاحب المشروع. */
export function addSaleDeliveryCost(input: {
  requestId: string;
  saleId: string;
  amountFils: number;
  source: "cash" | "account" | "personal";
  effectiveOn?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/sale-delivery-cost",
    {
      requestId: input.requestId,
      saleId: input.saleId,
      amountFils: input.amountFils,
      source: input.source,
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
    },
    input.requestId,
  );
}

/** M5.8 — OP-PREPAYMENT (§5، P-68): دفعة مقدمة قبل التسليم. */
export function recordPrepayment(input: {
  requestId: string;
  saleId: string;
  amountFils: number;
  box: "cash" | "account";
  effectiveOn?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/prepayment",
    {
      requestId: input.requestId,
      saleId: input.saleId,
      amountFils: input.amountFils,
      box: input.box,
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
    },
    input.requestId,
  );
}

/** M5.8 — OP-EXPENSE (§5، P-64): مصروف أو شراء بقيود الدفع الثلاثة.
 * الجزء 3 (PS-3/PS-4): paymentOccurrence — مرجع الدفعة التي يغلقها الحفظ
 * داخل معاملة العملية نفسها («دفعت» من المواعيد أو اختيار PS-11). */
export function recordExpense(input: {
  requestId: string;
  amountFils: number;
  category: string;
  deliveryCostFils?: number;
  payment: { type: "full" | "credit" } | { type: "partial"; paidFils: number };
  source?: "cash" | "account" | "personal";
  supplierName?: string;
  effectiveOn?: string;
  note?: string;
  paymentOccurrence?: { scheduleId: string; dueOn: string };
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/expense",
    {
      requestId: input.requestId,
      amountFils: input.amountFils,
      category: input.category,
      ...(input.deliveryCostFils === undefined ? {} : { deliveryCostFils: input.deliveryCostFils }),
      payment: input.payment,
      ...(input.source === undefined ? {} : { source: input.source }),
      ...(input.supplierName === undefined ? {} : { supplierName: input.supplierName }),
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
      ...(input.note === undefined ? {} : { note: input.note }),
      ...(input.paymentOccurrence === undefined ? {} : { paymentOccurrence: input.paymentOccurrence }),
    },
    input.requestId,
  );
}

/* ── أمر مواعيد الدفع (الجزء 3 — §2.2/§2.3): كتابات R-17 مباشرة بلا
 * عملية ولا قيد (PS-2) — نمط المنتجات: المعرّف من العميل والمفتاح هو
 * المعرّف نفسه (إعادة النداء تعيد كتابة القيم نفسها). ───────────── */

/** §2.3 — «أضف موعداً»: إنشاء الموعد ودفعة الأولى. د3 (أمر «مواعيد
 * الدفع» 30/12/2026): المعرّف اختياري من النداء — الشاشة تولّده مرة
 * لكل فتح للورقة وتعيد استعماله عند إعادة المحاولة، فضغطتان لا
 * تنشئان موعدين (المفتاح هو المعرّف نفسه — نمط المنتجات). */
export function createPaymentSchedule(input: {
  scheduleId?: string;
  name: string;
  amountFils: number;
  firstDueOn: string;
  repeat?: "none" | "monthly";
  category?: string;
}): Promise<{ schedule: PaymentSchedule }> {
  return manageWrite(
    "/api/manage-v2/payment-schedule-create",
    {
      scheduleId: input.scheduleId ?? crypto.randomUUID(),
      name: input.name,
      amountFils: input.amountFils,
      firstDueOn: input.firstDueOn,
      ...(input.repeat === undefined ? {} : { repeat: input.repeat }),
      ...(input.category === undefined ? {} : { category: input.category }),
    },
    freshRequestId("schedule"),
  );
}

/** PS-9 — تعديل موعد: يسري على الدفعات المفتوحة القادمة وحدها. */
export function updatePaymentSchedule(input: {
  scheduleId: string;
  name?: string;
  amountFils?: number;
  firstDueOn?: string;
  repeat?: "none" | "monthly";
  category?: string;
}): Promise<{ schedule: PaymentSchedule }> {
  return manageWrite(
    "/api/manage-v2/payment-schedule-update",
    {
      scheduleId: input.scheduleId,
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.amountFils === undefined ? {} : { amountFils: input.amountFils }),
      ...(input.firstDueOn === undefined ? {} : { firstDueOn: input.firstDueOn }),
      ...(input.repeat === undefined ? {} : { repeat: input.repeat }),
      ...(input.category === undefined ? {} : { category: input.category }),
    },
    freshRequestId("schedule-update"),
  );
}

/** PS-10 — «أوقف الموعد»: لا يحذف ما دُفع. */
export function stopPaymentSchedule(
  scheduleId: string,
  stoppedOn: string,
): Promise<{ schedule: PaymentSchedule }> {
  return manageWrite(
    "/api/manage-v2/payment-schedule-stop",
    { scheduleId, stoppedOn },
    freshRequestId("schedule-stop"),
  );
}

/** PS-8 — «لن أدفعه هذه المرة»: skipped بلا أثر مالي؛ الشهر التالي يبقى. */
export function skipPaymentOccurrence(
  scheduleId: string,
  dueOn: string,
): Promise<{ occurrence: { occurrenceId: string; status: "skipped" } }> {
  return manageWrite(
    "/api/manage-v2/payment-occurrence-skip",
    { scheduleId, dueOn },
    freshRequestId("occurrence-skip"),
  );
}

/** أمر «راجع فلوسك» — ر2 («دفعتها كلها»/«دفعت بعضها»، §2.6): مسار واحد
 * يستقبل الموعد وقائمة تواريخ دفعاته والصندوق — معاملة واحدة وrequest_id
 * واحد وعملية مصروف لكل دفعة بمبلغ السيرفر؛ رد التراجع (ر3) يحمل
 * معرّفات العمليات التي أنشأها الجواب. */
export function payScheduleOccurrences(input: {
  requestId: string;
  scheduleId: string;
  dueOns: string[];
  box: "cash" | "account";
}): Promise<{
  outcome: "applied" | "replay";
  result: {
    operations: Array<{ operationId: string; kind: string }>;
    warnings?: string[];
  };
}> {
  return manageWrite(
    "/api/manage-v2/pay-schedule-occurrences",
    {
      requestId: input.requestId,
      scheduleId: input.scheduleId,
      dueOns: input.dueOns,
      box: input.box,
    },
    input.requestId,
  );
}

/** أمر «راجع فلوسك» — ر3 («تراجع» عن جواب): مسار واحد يستقبل العمليات
 * التي أنشأها جواب واحد ويعكسها كلها في معاملة واحدة — خلال 60 ثانية
 * بساعة السيرفر وعلى عمليات طلب واحد لا لمستها حركة أحدث؛ مفتاح الطلب
 * نفسه يعيد الرد المخزون فلا تعكس الضغطة الثانية شيئاً. */
export function undoReviewAnswer(input: { requestId: string; operationIds: string[] }): Promise<{
  outcome: "applied" | "replay";
  result: {
    operations: Array<{ operationId: string; kind: string }>;
    undone: Array<{ operationId: string; kind: string }>;
  };
}> {
  return manageWrite(
    "/api/manage-v2/review-answer-undo",
    { requestId: input.requestId, operationIds: input.operationIds },
    input.requestId,
  );
}

/** أمر «تم الحفظ» مع «تراجع» 30/12/2026 — ت3 («تراجع» عن بيع أو طلب كامل):
 * مسار واحد يستقبل saleId ومعرّفات طلبات الحفظ نفسها (حتى 3 طلبات في
 * «حفظ فقط») فيعكس عمليات الحفظ كلها في معاملة واحدة خلال 60 ثانية بساعة
 * السيرفر؛ والبيع يبقى في السجل ملغياً ورقمه لا يُعاد استعماله. */
export function undoSaleSave(input: {
  requestId: string;
  saleId: string;
  requestIds: string[];
  /** عمليات مفردة من الحفظ نفسه خارج البيع تنعكس معه (بطاقة «اسأل» ببيع وتحصيل). */
  operationIds?: string[];
}): Promise<{
  outcome: "applied" | "replay";
  result: {
    saleId: string;
    operations: Array<{ operationId: string; kind: string }>;
    undone: Array<{ operationId: string; kind: string }>;
  };
}> {
  return manageWrite(
    "/api/manage-v2/sale-save-undo",
    {
      requestId: input.requestId,
      saleId: input.saleId,
      requestIds: input.requestIds,
      ...(input.operationIds === undefined ? {} : { operationIds: input.operationIds }),
    },
    input.requestId,
  );
}

/** §2.2 — تاريخ استحقاق خط «عليك» (تعديل مباشر لا عملية — R-17).
 * dueOn = null يمسح التاريخ (الدين يبقى في «لمين عليك» وحده). */
export function setBalanceLineDueOn(
  lineId: string,
  dueOn: string | null,
): Promise<{ line: { lineId: string; dueOn: string | null } }> {
  return manageWrite("/api/manage-v2/balance-line-due", { lineId, dueOn }, freshRequestId("line-due"));
}

/** M5.8 — Q10 (§5، P-65 «إيداع»): من مالي الشخصي أو مبلغ مستدان باسم. */
export function ownerDeposit(input: {
  requestId: string;
  amountFils: number;
  box: "cash" | "account";
  source: { type: "personal" } | { type: "borrowed"; name: string };
  effectiveOn?: string;
  /** P-65 «ملاحظة» (تدقيق M3) — اختيارية. */
  note?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/owner-deposit",
    {
      requestId: input.requestId,
      amountFils: input.amountFils,
      box: input.box,
      source: input.source,
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
      ...(noteOf(input.note) === undefined ? {} : { note: noteOf(input.note) }),
    },
    input.requestId,
  );
}

/** M5.8 — Q12/Q13 (§5، P-65 «سحب»): سحب شخصي أو سلفة لشخص باسم. */
export function ownerWithdrawal(input: {
  requestId: string;
  amountFils: number;
  box: "cash" | "account";
  type: { type: "personal" } | { type: "loan_given"; name: string };
  effectiveOn?: string;
  /** P-65 «ملاحظة» (تدقيق M3) — اختيارية. */
  note?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/owner-withdrawal",
    {
      requestId: input.requestId,
      amountFils: input.amountFils,
      box: input.box,
      type: input.type,
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
      ...(noteOf(input.note) === undefined ? {} : { note: noteOf(input.note) }),
    },
    input.requestId,
  );
}

/** M5.8 — OP-CORRECT (§5، وضع التصحيح من P-42): تعديل حركة ماضية —
 * عكسٌ وإعادة ترحيل في عملية واحدة؛ المدخلات المصحَّحة بشكل العملية الأصلية. */
export function correctOperation(input: {
  requestId: string;
  operationId: string;
  inputs: Record<string, unknown>;
  /** س1 (أمر المالك 29/12/2026): الاسم الاختياري يُحفظ على بيع الحركة
   *  المصحَّحة في المعاملة نفسها. */
  customerName?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/correct",
    {
      requestId: input.requestId,
      operationId: input.operationId,
      inputs: input.inputs,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    },
    input.requestId,
  );
}

/** M5.8 — تعديل حقول الطلب ومسودته (R-17، P-60 edit): تحديث مباشر بلا
 * عملية ولا قيد — البنود (استبدال كامل) والتاريخ المخطط والسعر النهائي
 * قبل التسليم فقط (E-LINES-LOCKED بعده)، والحقول الدائمة دومًا. */
export function updateSaleFields(input: {
  saleId: string;
  customerName?: string | null;
  /** ق2 (27/12/2026): العنوان الحر — تحديث مباشر (R-17) بلا أثر مالي. */
  title?: string | null;
  note?: string | null;
  registeredOn?: string;
  tracked?: boolean;
  hiddenFromTracker?: boolean;
  plannedDeliveryOn?: string;
  finalPriceFils?: number | null;
  lines?: Array<Record<string, unknown>>;
}): Promise<{ sale: Record<string, unknown> }> {
  return manageWrite(
    "/api/manage-v2/sale-fields",
    {
      saleId: input.saleId,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.note === undefined ? {} : { note: input.note }),
      ...(input.registeredOn === undefined ? {} : { registeredOn: input.registeredOn }),
      ...(input.tracked === undefined ? {} : { tracked: input.tracked }),
      ...(input.hiddenFromTracker === undefined ? {} : { hiddenFromTracker: input.hiddenFromTracker }),
      ...(input.plannedDeliveryOn === undefined ? {} : { plannedDeliveryOn: input.plannedDeliveryOn }),
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
      ...(input.lines === undefined ? {} : { lines: input.lines }),
    },
    freshRequestId("sale-fields"),
  );
}

/** M5.9 — OP-CANCEL-SALE (§5، P-73): الإلغاء النهائي — Q15 بالمحتفَظ به
 * وجواب الرد؛ الإلغاء دائمًا اليوم (استثناء R-26 الصريح). */
export function cancelSale(input: {
  requestId: string;
  saleId: string;
  keptFils: number;
  refund?: { mode: "now"; box: "cash" | "account" } | { mode: "later" };
  /** P-73 «C-04 تاريخ الإلغاء» (تدقيق M4) — الافتراضي اليوم. */
  effectiveOn?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/cancel-sale",
    {
      requestId: input.requestId,
      saleId: input.saleId,
      keptFils: input.keptFils,
      ...(input.refund === undefined ? {} : { refund: input.refund }),
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
    },
    input.requestId,
  );
}

/** M5.9 — OP-RETURN (§5، P-74): مرتجع مبلغ على طلب مسلَّم — Q16 وجواب
 * الرد الإجباري. */
export function returnSale(input: {
  requestId: string;
  saleId: string;
  amountFils: number;
  refund: { mode: "now"; box: "cash" | "account" } | { mode: "later" };
  effectiveOn?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/return",
    {
      requestId: input.requestId,
      saleId: input.saleId,
      amountFils: input.amountFils,
      refund: input.refund,
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
    },
    input.requestId,
  );
}

/** M5.9 — OP-UNDO-DELIVERY (§5، P-75): عكس التسليم وتحويل المحصَّل دفعات. */
export function undoDelivery(input: { requestId: string; saleId: string }): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/undo-delivery",
    { requestId: input.requestId, saleId: input.saleId },
    input.requestId,
  );
}

/** M5.9 — OP-PRICE-CORRECTION (§5، P-76): تصحيح السعر بعد التسليم — Q20
 * للقديم وQ5 جديد بالسعر الجديد بتاريخ التسليم الأصلي. س1 (أمر المالك
 * 29/12/2026): الاسم الاختياري يُحفظ على البيع في المعاملة نفسها. */
export function correctPrice(input: {
  requestId: string;
  saleId: string;
  newPriceFils: number;
  customerName?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/price-correction",
    {
      requestId: input.requestId,
      saleId: input.saleId,
      newPriceFils: input.newPriceFils,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    },
    input.requestId,
  );
}

/** M5.9 — OP-WRITE-OFF (§5، P-77): «لن يُحصَّل» — Q17 بمبلغ صريح (الافتراضي
 * كامل المتبقي يحسمه الخادم عند حذفه). */
export function writeOffLine(input: {
  requestId: string;
  balanceLineId: string;
  amountFils: number;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/write-off",
    { requestId: input.requestId, balanceLineId: input.balanceLineId, amountFils: input.amountFils },
    input.requestId,
  );
}

/** M5.9 — OP-CANCEL-OPERATION (§5، P-79): إلغاء حركة بحركة عكسية Q20. */
export function cancelOperation(input: {
  requestId: string;
  operationId: string;
  /** س1 (أمر المالك 29/12/2026): الاسم الاختياري يُحفظ على بيع الحركة
   *  في المعاملة نفسها. */
  customerName?: string;
}): Promise<ManageWriteOutcome> {
  return manageWrite(
    "/api/manage-v2/cancel-operation",
    {
      requestId: input.requestId,
      operationId: input.operationId,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    },
    input.requestId,
  );
}

/** «ملاحظة» اختيارية: تقصّ الفراغ — الفارغة غير مرسلة أصلاً (تدقيق M2/M3). */
function noteOf(note: string | undefined): string | undefined {
  if (note === undefined) return undefined;
  const trimmed = note.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}
