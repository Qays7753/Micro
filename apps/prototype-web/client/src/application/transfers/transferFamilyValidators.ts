/** Transfer family validators: the per-family shape guards moved verbatim
 * from localTransferService (Group 10, Phase 10-D). Pure unknown->boolean
 * predicates with the same literal contracts - no behavior change.
 *
 * M6.1 (المرحلة ٦ — قرار D-1): المدققات الباقية للعائلات الخمس وحدها
 * (الهوية/مالك المشروع/التفضيلات داخل validateSnapshot، وتقديرات التكلفة
 * وإيصالات الأوامر هنا) — مدققات العائلات المحذوفة أُزيلت معها.
 */
/* R2 (M-02): نواة التاريخ المحلي الكنسية — نفس البرميل الذي تستهلكه
 * الوحدات المجالية الأخرى (لا حافة استيراد جديدة). */
import { isValidTimestamp } from "@micro-domain/shared/index.js";
import { localOwnerProfileId } from "@/storage/local/types";

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const isString = (value: unknown): value is string => typeof value === "string";
/* R2 (M-02، 2026-10-08 — تصويب المراجعة النهائية FA-05): القاعدة من
 * نواة المجال (isValidTimestamp) — كانت نسخة موازية بلا مالك؛ السلوك
 * متكافل قطعًا (غير فارغ + Date.parse ليس NaN). */
export const isDate = (value: unknown): value is string => isString(value) && isValidTimestamp(value);
export const isMoney = (value: unknown): value is number =>
  /* عقد الإغلاق العميق (AV-05 — حدود المبالغ): المبلغ المستورد عدد صحيح آمن
   * موجب — قيمة فوق ٢^٥٣−١ تفقد دقتها في الجمع فتُرفض قبل أي معاينة. */
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export const isOptionalMoney = (value: unknown): value is number | null => value === null || isMoney(value);
export const isTimeMinutes = (value: unknown): value is number | null =>
  value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0);
export const isPositiveQuantity = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;
export const isKnownState = (value: unknown) =>
  value === "known" ||
  value === "estimated" ||
  value === "incomplete" ||
  value === "variable" ||
  value === "stale" ||
  value === "partial";
export const isScheduleDuration = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 15 && value <= 720 && value % 15 === 0;
export const isSignedMoney = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

export function validateOwnerProfile(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (!isRecord(value)) return false;
  return (
    value.id === localOwnerProfileId &&
    isString(value.ownerId) &&
    value.ownerId.length >= 8 &&
    value.ownerId.length <= 64 &&
    (value.displayName === null || (isString(value.displayName) && value.displayName.length <= 80)) &&
    (value.email === null || (isString(value.email) && value.email.length <= 120)) &&
    /* حقول مستقبلية محجوزة — null فقط في هذه المرحلة؛ أي قيمة أخرى ترفض الملف. */
    value.provider === null &&
    value.externalAccountId === null &&
    isDate(value.createdAt) &&
    isDate(value.updatedAt)
  );
}

/* تقدير مستقل: نفس مدخلات الحاسبة بلا مراجع مسودة أو طلب — أداة تفكير بلا أثر مالي. */
export function validCostEstimate(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    !isString(value.title) ||
    value.title.trim().length === 0 ||
    value.currency !== "JOD" ||
    !isPositiveQuantity(value.quantity) ||
    !Array.isArray(value.materialItems) ||
    !isMoney(value.packagingMinor) ||
    !isMoney(value.deliveryMinor) ||
    !isMoney(value.wasteMinor) ||
    !isMoney(value.safetyBufferMinor) ||
    !isMoney(value.plannedCostMinor) ||
    !isMoney(value.unitCostMinor) ||
    !isMoney(value.priceFloorMinor) ||
    !isKnownState(value.knowledgeState) ||
    !(value.note === null || value.note === undefined || isString(value.note)) ||
    !isDate(value.createdAt) ||
    !isDate(value.updatedAt)
  )
    return false;
  if (!(
    value.time === null ||
    value.time === undefined ||
    (isRecord(value.time) &&
      isTimeMinutes(value.time.minutes) &&
      isOptionalMoney(value.time.hourlyRateMinor) &&
      (value.time.confidence === "known" || value.time.confidence === "estimated"))
  ))
    return false;
  /* S10 (UNIT-032/SH-14): حساب T01 المحفوظ — حقل اختياري متوافق رجعيًا
   * (نمط S06/S09 المدروس): الغياب/null = تقدير قديم يقبل كما هو؛ والوجود
   * باب محروس يفحص شكله كاملًا قبل أي كتابة هدف (رفض ما قبل المعاينة). */
  if (!(
    value.planning === undefined ||
    value.planning === null ||
    validPlanningCalculationFields(value.planning)
  ))
    return false;
  /* S10: مفتاح نية الحفظ — اختياري (null/نص) للتوافق الرجعي. */
  if (!(
    value.createdOperationKey === undefined ||
    value.createdOperationKey === null ||
    isString(value.createdOperationKey)
  ))
    return false;
  return value.materialItems.every(
    item =>
      isRecord(item) &&
      isString(item.name) &&
      isString(item.unit) &&
      isPositiveQuantity(item.quantity) &&
      isMoney(item.unitPriceMinor) &&
      (item.confidence === "known" || item.confidence === "estimated") &&
      /* المجموعة ٣ (عقد D2): هوية المادة في بند التكلفة — اختيارية null أو نص. */
      (item.materialId === undefined || item.materialId === null || isString(item.materialId)),
  );
}

/* S10 (UNIT-032/SH-14): بوابة شكل حساب التخطيط المحفوظ — المفتاح نفسه لكل
 * الحقول قبل أي معاينة أو كتابة؛ الملف المُلاعب بحقل ناقص الشكل يُرفض كاملًا. */
export function validPlanningCalculationFields(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !isMoney(value.inputSchemaVersion) ||
    !isMoney(value.calculationVersion) ||
    !Array.isArray(value.groups) ||
    value.groups.length === 0 ||
    !isMoney(value.packagingMinor) ||
    !isMoney(value.wasteMinor) ||
    !isMoney(value.deliveryMinor) ||
    !Array.isArray(value.otherRevenues) ||
    !Array.isArray(value.otherExpenses)
  )
    return false;
  if (!(
    value.time === null ||
    value.time === undefined ||
    (isRecord(value.time) &&
      isTimeMinutes(value.time.minutes) &&
      isOptionalMoney(value.time.hourlyRateMinor) &&
      (value.time.confidence === "known" || value.time.confidence === "estimated"))
  ))
    return false;
  const seenGroupIds = new Set<string>();
  for (const group of value.groups) {
    if (
      !isRecord(group) ||
      !isString(group.groupId) ||
      group.groupId.trim().length === 0 ||
      seenGroupIds.has(group.groupId) ||
      !isString(group.label) ||
      group.label.trim().length === 0 ||
      (group.offeringType !== "product" && group.offeringType !== "service") ||
      !(
        typeof group.repeatQuantity === "number" &&
        Number.isSafeInteger(group.repeatQuantity) &&
        group.repeatQuantity >= 1
      ) ||
      (group.costMode !== "details" && group.costMode !== "total") ||
      !Array.isArray(group.unitComponents) ||
      !(
        group.totalCostMinor === null ||
        group.totalCostMinor === undefined ||
        isMoney(group.totalCostMinor)
      ) ||
      !(
        group.sellingPriceMinor === null ||
        group.sellingPriceMinor === undefined ||
        isMoney(group.sellingPriceMinor)
      )
    )
      return false;
    seenGroupIds.add(group.groupId);
    if (
      !group.unitComponents.every(
        (item: unknown) =>
          isRecord(item) &&
          isString(item.name) &&
          isString(item.unit) &&
          isPositiveQuantity(item.quantity) &&
          isMoney(item.unitPriceMinor) &&
          (item.confidence === "known" || item.confidence === "estimated") &&
          (item.materialId === undefined || item.materialId === null || isString(item.materialId)),
      )
    )
      return false;
  }
  if (!validPlanningExtraRows(value.otherRevenues) || !validPlanningExtraRows(value.otherExpenses))
    return false;
  if (!(value.discount === null || value.discount === undefined || validPlanningDiscount(value.discount)))
    return false;
  if (!(
    value.commission === null ||
    value.commission === undefined ||
    validPlanningCommission(value.commission)
  ))
    return false;
  return validPlanningSavedResult(value.savedResult);
}

function validPlanningExtraRows(rows: unknown): boolean {
  const seenRowIds = new Set<string>();
  for (const row of rows as unknown[]) {
    if (
      !isRecord(row) ||
      !isString(row.rowId) ||
      row.rowId.trim().length === 0 ||
      seenRowIds.has(row.rowId) ||
      !isMoney(row.amountMinor) ||
      !(row.description === null || row.description === undefined || isString(row.description))
    )
      return false;
    seenRowIds.add(row.rowId);
  }
  return true;
}

function validPlanningDiscount(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.mode === "amount") return isMoney(value.amountMinor);
  if (value.mode === "percent") return isMoney(value.percentCenti);
  return false;
}

function validPlanningCommission(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.mode === "amount") return isMoney(value.amountMinor);
  if (value.mode === "percent")
    return (
      isMoney(value.percentCenti) &&
      (value.basis === "products_after_discount" || value.basis === "order_total")
    );
  return false;
}

function validPlanningSavedResult(value: unknown): boolean {
  return (
    isRecord(value) &&
    isMoney(value.productsCostMinor) &&
    (value.sellingTotalMinor === null ||
      value.sellingTotalMinor === undefined ||
      isMoney(value.sellingTotalMinor)) &&
    (value.expectedTotalMinor === null ||
      value.expectedTotalMinor === undefined ||
      isMoney(value.expectedTotalMinor)) &&
    /* ت6 (أمر المالك 28/12/2026 — live-trial-round1): CT قد تكون null —
     * عمولة نسبية بلا أسعار (نمط الحقول القابلة للفراغ الأخرى نفسه). */
    (value.pricingCostMinor === null ||
      value.pricingCostMinor === undefined ||
      isMoney(value.pricingCostMinor)) &&
    /* R2-F1 (مراجعة S10): الربح المتوقع والهامش قد يكونان سالبين بصدق —
     * «سعر البيع حر بلا حد أدنى» ينتج خسارة متوقعة وهامشًا سالبًا (مثال
     * U031-AC23) وهي حالة عقدية مشروعة؛ رفضها بقفل النسخ الاحتياطي كله
     * خطأ. isSignedMoney بسابقة profitMinor للدورة (X-06 نفسها). */
    (value.expectedProfitMinor === null ||
      value.expectedProfitMinor === undefined ||
      isSignedMoney(value.expectedProfitMinor)) &&
    (value.marginPercentCenti === null ||
      value.marginPercentCenti === undefined ||
      isSignedMoney(value.marginPercentCenti)) &&
    isKnownState(value.knowledgeState)
  );
}

/* S14 (DOC-023 / UNIT-002 — أمر ba2ce7b4 §5): إيصال الأمر — دليل استرداد
 * نتيجة لا يعيد تنفيذ أثرًا عند الاستعادة؛ معرّفه هو أمره وفريد داخل الملف. */
export function validCommandReceipt(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    value.id.trim().length === 0 ||
    !isString(value.commandId) ||
    value.commandId !== value.id ||
    !isString(value.commandType) ||
    value.commandType.trim().length === 0 ||
    !isString(value.generation) ||
    value.generation.trim().length === 0 ||
    typeof value.payloadVersion !== "number" ||
    !Number.isSafeInteger(value.payloadVersion) ||
    value.payloadVersion < 1 ||
    !isString(value.payloadDigest) ||
    value.payloadDigest.trim().length === 0 ||
    !isDate(value.recordedAt)
  )
    return false;
  if (value.outcome === "confirmed") {
    if (value.failureCode != null || value.failureMessage != null) return false;
  } else if (value.outcome === "failed") {
    if (typeof value.failureCode !== "string" || value.failureCode.trim().length === 0) return false;
    if (
      value.failureMessage !== null &&
      value.failureMessage !== undefined &&
      !isString(value.failureMessage)
    )
      return false;
  } else return false;
  if (!Array.isArray(value.resultRefs)) return false;
  for (const ref of value.resultRefs) {
    if (typeof ref !== "string" || !/^[a-z_]+:[^:\s]+$/.test(ref)) return false;
  }
  if (value.outcome === "failed" && value.resultRefs.length > 0) return false;
  return true;
}
