/**
 * S10 (UNIT-031/032 + SH-14 — أمر b56967d8): دورة حساب T01 المحفوظ داخل
 * الحاسبة — حفظ/فتح/تحديث/نسخة/حذف بهوية ثابتة ونسخة مدخلات ونتيجة تاريخية،
 * عبر النواة الواحدة (calculateCostSnapshot) بلا محرك ثانٍ. الحفظ لا ينشئ
 * أي أثر بيع/مصروف/طلب/مخزون، والفتح لا يعيد تسعير التاريخ بأسعار اليوم.
 *
 * ميزانية الحزمة (سابقة purchases/assets/loans نفسها — بروتوكول
 * FIN-001/OPS-003): هذه الوحدة تستهلك دومين التخطيط فتُحمَّل ديناميكيًا
 * بعد الإقلاع من جذر التركيب؛ لا تدخل كومة الإقلاع (سقف gzip المحروس
 * لا يُرفع). جذر التركيب يستورد التنفيذ مباشرةً — الاستثناء الموثق نفسه.
 */
/* M6.1 (المرحلة ٦): النوع من النواة المحايدة `costing` (كان عبر إعادة
 * التصدير التوافقية لمجال محذوف — سابقة M1.1). */
import type { CostSnapshot } from "@micro-domain/costing/index.js";
import {
  calculatePlanningProjection,
  isBlankPlanningGroup,
  perGroupUnitCostBases,
  suggestSellingPrice,
} from "@micro-domain/planning/index.js";
import type {
  PlanningCalculationResult,
  PlanningGroupUnitBasis,
  PricingAim,
} from "@micro-domain/planning/index.js";
import type { CostEstimate, DraftCostTime } from "@/storage/local/types";
import type {
  PlanningPersistCommission,
  PlanningPersistDiscount,
  PlanningPersistExtraRow,
  PlanningPersistGroup,
} from "@/storage/local/planningCalculationTypes";
import type { CostEstimateStore } from "@/storage/local/capabilities/costEstimateStore";
import { estimateAtFilsScale, type CostEstimateResult } from "./costEstimateService";
import { errorMessageOf, storageFailure, validationFailure, STORAGE_STALE } from "@/application/resultCodes";
import { systemClock, type Clock } from "@/application/time/clock";
import { isValidTimestamp } from "@micro-domain/shared/index.js";

/** S10: مدخل حساب التخطيط T01 كما تدخله الحاسبة (بنية التخزين مباشرة). */
export type PlanningSaveInput = {
  title: string;
  groups: readonly PlanningPersistGroup[];
  time: DraftCostTime | null;
  packagingMinor: number;
  wasteMinor: number;
  deliveryMinor: number;
  otherRevenues: readonly PlanningPersistExtraRow[];
  otherExpenses: readonly PlanningPersistExtraRow[];
  discount: PlanningPersistDiscount | null;
  commission: PlanningPersistCommission | null;
};

/** مع1 (أمر المالك 27/12/2026): اقتراح مجموعة واحدة — أساس تكلفة الوحدة
 * بعد حصتها من المشتركة، وسعرها المقترح فوق هدف التسعير. */
export type PlanningGroupPriceSuggestion = PlanningGroupUnitBasis & { priceMinor: number };

/** S10: نسخة مدخلات حساب التخطيط عند الحفظ (تترقى مع تغير النموذج).
 * لا تُصدَّر (M1.11/knip): لا مستورد لها خارج الوحدة — تُستهلك محليًا أدناه. */
const PLANNING_INPUT_SCHEMA_VERSION = 1;
/** S10: نسخة محرك الحساب المسجلة مع النتيجة التاريخية.
 * لا تُصدَّر (M1.11/knip): لا مستورد لها خارج الوحدة — تُستهلك محليًا أدناه. */
const PLANNING_CALCULATION_VERSION = 1;

const id = (prefix: string) =>
  globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** S10: ربط بنية التخزين بمدخل المجال النقي — الربط عند طبقة التطبيق فقط. */
function toDomainPlanningInput(input: PlanningSaveInput, createdAt: string) {
  return {
    title: input.title,
    groups: input.groups.map(group => ({
      id: group.groupId,
      label: group.label,
      offeringType: group.offeringType,
      repeatQuantity: group.repeatQuantity,
      costMode: group.costMode,
      unitComponents: group.unitComponents.map(component => ({
        name: component.name,
        quantity: component.quantity,
        unit: component.unit,
        unitPriceMinor: component.unitPriceMinor,
        confidence: component.confidence,
        ...(component.materialId !== undefined && component.materialId !== null
          ? { materialId: component.materialId }
          : {}),
      })),
      totalCostMinor: group.totalCostMinor,
      sellingPriceMinor: group.sellingPriceMinor,
    })),
    time: input.time ? { ...input.time } : null,
    packagingMinor: input.packagingMinor,
    wasteMinor: input.wasteMinor,
    deliveryMinor: input.deliveryMinor,
    otherRevenues: input.otherRevenues.map(row => ({
      id: row.rowId,
      amountMinor: row.amountMinor,
      description: row.description,
    })),
    otherExpenses: input.otherExpenses.map(row => ({
      id: row.rowId,
      amountMinor: row.amountMinor,
      description: row.description,
    })),
    discount: input.discount,
    commission: input.commission,
    createdAt,
  };
}

/** S10: بناء سجل التقدير الكامل من حساب التخطيط — الحقول القديمة تبقى
 * الإسقاط المسطح المشتق بالنواة الواحدة (المواد الموسعة + الكمية المشتقة)
 * فلا ينكسر أي قارئ قائم، وحقل planning يحمل مصدر التخطيط ونتيجته. */
function planningRecordFrom(
  base: CostEstimate | null,
  input: PlanningSaveInput,
  planningResult: PlanningCalculationResult,
  kernelSnapshot: CostSnapshot,
  operationKey: string | null,
  timestamp: string,
): CostEstimate {
  return {
    ...(base ?? {}),
    id: base?.id ?? id("estimate"),
    title: input.title.trim() || base?.title || "حساب بلا عنوان",
    currency: "JOD",
    materialItems: kernelSnapshot.input.materialItems.map(item => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      unitPriceMinor: item.unitPriceMinor,
      confidence: item.confidence,
      ...(item.materialId !== undefined && item.materialId !== null ? { materialId: item.materialId } : {}),
    })),
    time: input.time ? { ...input.time } : null,
    packagingMinor: input.packagingMinor,
    deliveryMinor: input.deliveryMinor,
    wasteMinor: input.wasteMinor,
    safetyBufferMinor: 0,
    quantity: kernelSnapshot.quantity,
    plannedCostMinor: kernelSnapshot.plannedCostMinor,
    unitCostMinor: kernelSnapshot.unitCostMinor,
    priceFloorMinor: kernelSnapshot.priceFloorMinor,
    knowledgeState: planningResult.knowledgeState,
    note: base?.note ?? null,
    createdAt: base?.createdAt ?? timestamp,
    updatedAt: timestamp,
    /* ق7 (أمر المالك 27/12/2026): كل حفظ تخطيطي بالفلس (×1000) ومعه
     * العلامة — المدخلات من محرر الواجهة بالفلس أصلاً. */
    moneyScale: 1000,
    planning: {
      inputSchemaVersion: PLANNING_INPUT_SCHEMA_VERSION,
      calculationVersion: PLANNING_CALCULATION_VERSION,
      /* R1-F1: سطور المحرر الفارغة «لم تُدخل بعد» لا تُحفظ — تعريف الفارغة
       * مصدره المجال (isBlankPlanningGroup) فيتطابق ما يُحفظ مع ما يُحسب
       * (المجال يحسب الفعالة فقط) ومع ما تقبل بوابة استيراد/استعادة النقل
       * حرفيًا. */
      groups: input.groups
        .filter(group => !isBlankPlanningGroup(group))
        .map(group => ({
          groupId: group.groupId,
          label: group.label,
          offeringType: group.offeringType,
          repeatQuantity: group.repeatQuantity,
          costMode: group.costMode,
          unitComponents: group.unitComponents.map(component => ({ ...component })),
          totalCostMinor: group.totalCostMinor,
          sellingPriceMinor: group.sellingPriceMinor,
        })),
      time: input.time ? { ...input.time } : null,
      packagingMinor: input.packagingMinor,
      wasteMinor: input.wasteMinor,
      deliveryMinor: input.deliveryMinor,
      otherRevenues: input.otherRevenues.map(row => ({ ...row })),
      otherExpenses: input.otherExpenses.map(row => ({ ...row })),
      discount: input.discount,
      commission: input.commission,
      savedResult: {
        productsCostMinor: planningResult.productsCostMinor,
        sellingTotalMinor: planningResult.sellingTotalMinor,
        expectedTotalMinor: planningResult.expectedTotalMinor,
        pricingCostMinor: planningResult.pricingCostMinor,
        expectedProfitMinor: planningResult.expectedProfitMinor,
        marginPercentCenti: planningResult.marginPercentCenti,
        knowledgeState: planningResult.knowledgeState,
      },
    },
    ...(operationKey !== null ? { createdOperationKey: operationKey } : {}),
  };
}

/** S10/R1-F1: الحساب بمرور واحد من المصدر الواحد — النتيجة التخطيطية
 * والإسقاط المسطح للنواة معًا من calculatePlanningProjection: المجموعات
 * الفعالة والتوسيع والكمية المشتقة يعرفها المجال وحده (لا نسخة توسيع
 * عند التطبيق) فيتطابق ما عُرض في المعاينة مع ما يُحفظ حرفيًا؛ الخطأ
 * واحد برسالة المجال العربية. */
function computePlanningPair(
  input: PlanningSaveInput,
  timestamp: string,
  resultId: string,
): { planningResult: PlanningCalculationResult; kernelSnapshot: CostSnapshot } {
  const projection = calculatePlanningProjection(resultId, toDomainPlanningInput(input, timestamp));
  return { planningResult: projection.result, kernelSnapshot: projection.kernelSnapshot };
}

export class PlanningCalculationLifecycleService {
  constructor(
    private readonly store: CostEstimateStore,
    private readonly now: Clock = systemClock,
  ) {}

  /** S10: معاينة حساب التخطيط T01 حية بلا تخزين — النواة الواحدة نفسها. */
  previewPlanning(input: PlanningSaveInput): CostEstimateResult<PlanningCalculationResult> {
    const createdAt = this.now();
    if (!isValidTimestamp(createdAt)) return validationFailure("وقت الحساب غير صالح — أعد المحاولة.");
    try {
      return {
        ok: true,
        value: calculatePlanningProjection("planning-preview", toDomainPlanningInput(input, createdAt))
          .result,
      };
    } catch (error) {
      return validationFailure(errorMessageOf(error, "مدخلات الحساب غير صالحة."));
    }
  }

  /** مع1 (أمر المالك 27/12/2026 — السعر المقترح لكل منتج وحده): اقتراح لكل
   * مجموعة على حدة — الأساس النقي في المجال (perGroupUnitCostBases: تكلفة
   * المجموعة + حصتها من المشتركة) ÷ تكرارها) فوق تحويل المجموعات نفسه
   * الذي تعاينه النتيجة، ثم هدف التسعير فوق كل أساس على حدة. كانت المساعدة
   * تأخذ متوسط كل المنتجات (تكلفة 10 وتكلفة 1 تعطيان أساساً واحداً 5.5).
   * مع2 (السعر المقترح يحسب العمولة): commissionPercentCenti يمر لهدف
   * التسعير — هامش: التكلفة ÷ (1−هـ−ع)، ومبلغ/زيادة: (التكلفة + الربح)
   * ÷ (1−ع)؛ والعمولة الثابتة تُضم للمشتركة (sharedMinor) قبل التوزيع. */
  suggestGroupPrices(
    input: PlanningSaveInput,
    sharedMinor: number,
    aim: PricingAim,
    commissionPercentCenti = 0,
  ): CostEstimateResult<PlanningGroupPriceSuggestion[]> {
    const createdAt = this.now();
    if (!isValidTimestamp(createdAt)) return validationFailure("وقت الحساب غير صالح — أعد المحاولة.");
    try {
      return {
        ok: true,
        value: perGroupUnitCostBases(toDomainPlanningInput(input, createdAt), sharedMinor).map(
          basis => ({
            ...basis,
            priceMinor: suggestSellingPrice(basis.unitCostMinor, aim, commissionPercentCenti),
          }),
        ),
      };
    } catch (error) {
      return validationFailure(errorMessageOf(error, "مدخلات الحساب غير صالحة."));
    }
  }

  /**
   * S10 (UNIT-032): حفظ حساب تخطيط T01 جديد — فعل صريح بهوية جديدة.
   * مفتاح النية نفسه (الضغط المتكرر/إعادة المحاولة) يعيد الحساب المحفوظ
   * نفسه بلا نسخة ثانية (نمط createdOperationKey في الكتالوج S09).
   * صفر أثر أعمال: لا بيع ولا مصروف ولا طلب ولا مخزون.
   *
   * S10-MR-001 (أمر S11 — القسم ٥): العهدة تُحسم داخل حد كتابة المخزن
   * الواحد (commitCostEstimateCreate) لا بقراءة-ثم-كتابة عند التطبيق —
   * نداءان متزامنان بمفتاح النية نفسه لا ينشئان حسابين، ومدخلات مختلفة
   * بمفتاح مقيم تُرفض صادقًا برسالة صريحة بلا كتابة ثانية ولا إرجاع سجل
   * قديم كأنه حفظ للمدخلات الجديدة.
   */
  async savePlanning(
    input: PlanningSaveInput,
    operationKey: string | null = null,
  ): Promise<CostEstimateResult<CostEstimate>> {
    const timestamp = this.now();
    if (!isValidTimestamp(timestamp)) return validationFailure("وقت الحساب غير صالح — أعد المحاولة.");
    /* R3-F1: حفظ حساب بلا أي مجموعة فعالة (كل السطور فارغة) يُرفض عند حد
     * الخدمة — المعاينة الصادقة بالنقص تبقى مشروعة، لكن السجل المحفوظ يجب
     * أن يطابق بوابة النقل حرفيًا (مجموعة واحدة على الأقل) فلا يستطيع
     * التطبيق إنتاج نسخة احتياطية ترفضها بوابته نفسها. */
    if (input.groups.filter(group => !isBlankPlanningGroup(group)).length === 0) {
      return validationFailure("أضف مجموعة واحدة على الأقل قبل الحفظ — السطر الفارغ لا يُحفظ.");
    }
    let pair: ReturnType<typeof computePlanningPair>;
    try {
      pair = computePlanningPair(input, timestamp, "planning-save");
    } catch (error) {
      return validationFailure(errorMessageOf(error, "مدخلات الحساب غير صالحة."));
    }
    const { planningResult, kernelSnapshot } = pair;
    const record = planningRecordFrom(null, input, planningResult, kernelSnapshot, operationKey, timestamp);
    /* الحد الذريّ الواحد: العهدة والتعارض والكتابة معًا داخل المخزن —
     * تعارض النية المقيمة (storage_stale من نواة القرار المشتركة) يصل
     * فشلًا صريحًا بعقد النتيجة القائم: تُصان المدخلات ولا يُنشأ حساب
     * ثانٍ للتحايل على نتيجة غير محسومة. */
    const committed = await this.store.commitCostEstimateCreate(record);
    if (!committed.ok) {
      if (committed.code === STORAGE_STALE) return validationFailure(committed.message);
      return storageFailure("تعذر حفظ الحساب.");
    }
    return committed.value.reused
      ? { ok: true, value: committed.value.estimate, reused: true }
      : { ok: true, value: committed.value.estimate };
  }

  /**
   * S10: تحديث حساب تخطيط محفوظ — يحدث السجل نفسه بهويته وتاريخ إنشائه
   * (لا نسخة جديدة لكل ضغطة)؛ «حفظ نسخة» فعل منفصل عبر savePlanning.
   */
  async updatePlanning(
    existingId: string,
    input: PlanningSaveInput,
  ): Promise<CostEstimateResult<CostEstimate>> {
    const current = await this.store.getCostEstimate(existingId);
    if (!current.ok) return storageFailure("تعذر قراءة الحساب.");
    if (!current.value) return validationFailure("الحساب غير موجود — قد حُذف؛ احفظه كحساب جديد.");
    /* ق7: الأساس القديم يُقرأ بالفلس أولاً (فلا حقل قرش في سجل معلّم). */
    const base = estimateAtFilsScale(current.value);
    const timestamp = this.now();
    if (!isValidTimestamp(timestamp)) return validationFailure("وقت الحساب غير صالح — أعد المحاولة.");
    /* R3-F1: حد الخدمة نفسه للتحديث — لا سجل بلا مجموعة فعالة. */
    if (input.groups.filter(group => !isBlankPlanningGroup(group)).length === 0) {
      return validationFailure("أضف مجموعة واحدة على الأقل قبل الحفظ — السطر الفارغ لا يُحفظ.");
    }
    let pair: ReturnType<typeof computePlanningPair>;
    try {
      pair = computePlanningPair(input, timestamp, "planning-update");
    } catch (error) {
      return validationFailure(errorMessageOf(error, "مدخلات الحساب غير صالحة."));
    }
    const { planningResult, kernelSnapshot } = pair;
    const record = planningRecordFrom(base, input, planningResult, kernelSnapshot, null, timestamp);
    const saved = await this.store.saveCostEstimate(record);
    return saved.ok ? { ok: true, value: saved.value } : storageFailure("تعذر تحديث الحساب.");
  }
}
