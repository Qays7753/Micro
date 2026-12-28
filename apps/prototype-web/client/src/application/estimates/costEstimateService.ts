/**
 * Standalone cost estimates (PA-006 + «أدواتي»): a thinking tool before any commitment.
 * Saving an estimate never creates a financial event, an inventory movement, or an order.
 *
 * S10 (UNIT-031/032 + SH-14 — أمر b56967d8): دورة حساب T01 المحفوظ
 * (previewPlanning/savePlanning/updatePlanning) انتقلت إلى
 * planningCalculationLifecycle.ts — تُحمّل ديناميكيًا بعد الإقلاع فوق
 * المخزن الوحيد (سابقة purchases/assets — بروتوكول FIN-001/OPS-003):
 * دومين التخطيط يخرج من كومة الإقلاع وسقف gzip المحروس لا يُرفع.
 * الحفظ/الفتح/التحديث/الحذف يبقى صفر أثر أعمال، والفتح لا يعيد تسعير
 * التاريخ بأسعار اليوم.
 */
/* M6.1 (المرحلة ٦ — سابقة M1.1 الموثقة): مصدر لقطة التكلفة صار النواة
 * المحايدة `src/domain/costing` مباشرة (كانت عبر إعادة التصدير التوافقية
 * لمجال طلبات الصنعة المحذوف — جرد الحذف). */
import { calculateCostSnapshot } from "@micro-domain/costing/index.js";
import type { CostEstimate, DraftCostMaterial, DraftCostTime } from "@/storage/local/types";
import type { CostEstimateStore } from "@/storage/local/capabilities/costEstimateStore";
import {
  STORAGE_ERROR,
  VALIDATION_ERROR,
  errorMessageOf,
  storageFailure,
  validationFailure,
} from "@/application/resultCodes";
import { systemClock, type Clock } from "@/application/time/clock";
import { isValidTimestamp, localDateInAmman } from "@micro-domain/shared/index.js";

export type CostEstimateResult<T> =
  | { ok: true; value: T; reused?: boolean }
  | { ok: false; code: "validation_error" | "storage_error"; message: string };

export type CostEstimateInput = {
  title: string;
  materialItems: readonly DraftCostMaterial[];
  time: DraftCostTime | null;
  packagingMinor: number;
  deliveryMinor: number;
  wasteMinor: number;
  safetyBufferMinor: number;
  quantity: number;
  note: string | null;
};

const id = (prefix: string) =>
  globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/* ── ق7 (أمر المالك 27/12/2026 — المرحلة 3 المالية): قراءة السجل القديم ──
 * التقديرات المحفوظة قبل ق7 تحمل مبالغ بالقرش (×100)؛ الحساب الجديد
 * والمحفوظ الجديد بالفلس (×1000) كباقي التطبيق. هذه الدالة النقية تضرب
 * كل حقول المال في سجل بلا علامة moneyScale بـ10 مرة واحدة عند القراءة
 * (نسخة ذاكرة — لا إعادة كتابة للمخزن ولا ترحيل بيانات)، فتقدير قديم
 * بسعر 12.50 يفتح 12.500 ونتيجته كما كانت، وفتحه مرتين لا يغيّره،
 * والاستيراد القديم يعطي النتيجة نفسها. النسب (percentCenti) ليست مالاً
 * فلا تُمس. */
const fils10 = (value: number): number => value * 10;
const fils10OrNull = (value: number | null): number | null => (value === null ? null : value * 10);

export function estimateAtFilsScale(estimate: CostEstimate): CostEstimate {
  if (estimate.moneyScale === 1000) return estimate;
  return {
    ...estimate,
    moneyScale: 1000,
    materialItems: estimate.materialItems.map(item => ({
      ...item,
      unitPriceMinor: fils10(item.unitPriceMinor),
    })),
    time:
      estimate.time === null
        ? null
        : { ...estimate.time, hourlyRateMinor: fils10OrNull(estimate.time.hourlyRateMinor) },
    packagingMinor: fils10(estimate.packagingMinor),
    deliveryMinor: fils10(estimate.deliveryMinor),
    wasteMinor: fils10(estimate.wasteMinor),
    safetyBufferMinor: fils10(estimate.safetyBufferMinor),
    plannedCostMinor: fils10(estimate.plannedCostMinor),
    unitCostMinor: fils10(estimate.unitCostMinor),
    priceFloorMinor: fils10(estimate.priceFloorMinor),
    planning: estimate.planning
      ? {
          ...estimate.planning,
          groups: estimate.planning.groups.map(group => ({
            ...group,
            unitComponents: group.unitComponents.map(component => ({
              ...component,
              unitPriceMinor: fils10(component.unitPriceMinor),
            })),
            totalCostMinor: fils10OrNull(group.totalCostMinor),
            sellingPriceMinor: fils10OrNull(group.sellingPriceMinor),
          })),
          time:
            estimate.planning.time === null
              ? null
              : {
                  ...estimate.planning.time,
                  hourlyRateMinor: fils10OrNull(estimate.planning.time.hourlyRateMinor),
                },
          packagingMinor: fils10(estimate.planning.packagingMinor),
          wasteMinor: fils10(estimate.planning.wasteMinor),
          deliveryMinor: fils10(estimate.planning.deliveryMinor),
          otherRevenues: estimate.planning.otherRevenues.map(row => ({
            ...row,
            amountMinor: fils10(row.amountMinor),
          })),
          otherExpenses: estimate.planning.otherExpenses.map(row => ({
            ...row,
            amountMinor: fils10(row.amountMinor),
          })),
          discount:
            estimate.planning.discount === null
              ? null
              : estimate.planning.discount.mode === "amount"
                ? {
                    ...estimate.planning.discount,
                    amountMinor: fils10(estimate.planning.discount.amountMinor),
                  }
                : estimate.planning.discount,
          commission:
            estimate.planning.commission === null
              ? null
              : estimate.planning.commission.mode === "amount"
                ? {
                    ...estimate.planning.commission,
                    amountMinor: fils10(estimate.planning.commission.amountMinor),
                  }
                : estimate.planning.commission,
          savedResult: {
            ...estimate.planning.savedResult,
            productsCostMinor: fils10(estimate.planning.savedResult.productsCostMinor),
            sellingTotalMinor: fils10OrNull(estimate.planning.savedResult.sellingTotalMinor),
            expectedTotalMinor: fils10OrNull(estimate.planning.savedResult.expectedTotalMinor),
            pricingCostMinor: fils10OrNull(estimate.planning.savedResult.pricingCostMinor),
            expectedProfitMinor: fils10OrNull(estimate.planning.savedResult.expectedProfitMinor),
          },
        }
      : estimate.planning,
  };
}

export class CostEstimateService {
  constructor(
    private readonly store: CostEstimateStore,
    private readonly now: Clock = systemClock,
  ) {}

  /** حساب حي بلا تخزين — نفس سياسة calculateCostSnapshot في حماية المالك. */
  preview(input: CostEstimateInput): CostEstimateResult<{
    plannedCostMinor: number;
    unitCostMinor: number;
    priceFloorMinor: number;
    knowledgeState: string;
  }> {
    const createdAt = this.now();
    /* R2 (M-06): تحقق مسبق بالعربية قبل اشتقاق عمّان — كي لا يتسرب
     * «Invalid instant» الإنجليزي إلى رسالة المستخدم عند طابق معطوب. */
    if (!isValidTimestamp(createdAt)) return validationFailure("وقت الحساب غير صالح — أعد المحاولة.");
    try {
      const snapshot = calculateCostSnapshot(id("estimate-preview"), {
        currency: "JOD",
        materialItems: input.materialItems.map(item => ({
          ...item,
          source: "user_input" as const,
          /* R2 (M-06/D6، 2026-10-08): تاريخ سعر تقويمي (تاريخ أعمال عمّان
           * للطابق) بدل الطابع الكامل — يطابق عقد الحداثة نفسه. */
          priceDate: localDateInAmman(createdAt),
        })),
        time: input.time,
        packagingMinor: input.packagingMinor,
        deliveryMinor: input.deliveryMinor,
        wasteMinor: input.wasteMinor,
        safetyBufferMinor: input.safetyBufferMinor,
        quantity: input.quantity,
        createdAt,
        source: "draft",
      });
      return {
        ok: true,
        value: {
          plannedCostMinor: snapshot.plannedCostMinor,
          unitCostMinor: snapshot.unitCostMinor,
          priceFloorMinor: snapshot.priceFloorMinor,
          knowledgeState: snapshot.knowledgeState,
        },
      };
    } catch (error) {
      return validationFailure(errorMessageOf(error, "مدخلات الحساب غير صالحة."));
    }
  }

  async list(): Promise<CostEstimateResult<readonly CostEstimate[]>> {
    const result = await this.store.listCostEstimates();
    /* ق7: السجل بلا علامة يُضرب بـ10 عند القراءة مرة واحدة (نسخة ذاكرة). */
    return result.ok
      ? { ok: true, value: result.value.map(estimateAtFilsScale) }
      : storageFailure("تعذر قراءة التقديرات المحفوظة.");
  }

  async get(idValue: string): Promise<CostEstimateResult<CostEstimate | null>> {
    const result = await this.store.getCostEstimate(idValue);
    /* ق7: السجل بلا علامة يُضرب بـ10 عند القراءة مرة واحدة (نسخة ذاكرة). */
    return result.ok
      ? { ok: true, value: result.value === null ? null : estimateAtFilsScale(result.value) }
      : storageFailure("تعذر قراءة التقدير.");
  }

  /** حفظ التقدير للمراجعة — أثره صفر على الكاش والأرصدة والمخزون والطلبات. */
  async save(input: CostEstimateInput): Promise<CostEstimateResult<CostEstimate>> {
    const preview = this.preview(input);
    if (!preview.ok) return preview;
    const timestamp = this.now();
    const estimate: CostEstimate = {
      id: id("estimate"),
      title: input.title.trim() || "تقدير بلا عنوان",
      currency: "JOD",
      materialItems: input.materialItems,
      time: input.time,
      packagingMinor: input.packagingMinor,
      deliveryMinor: input.deliveryMinor,
      wasteMinor: input.wasteMinor,
      safetyBufferMinor: input.safetyBufferMinor,
      quantity: input.quantity,
      plannedCostMinor: preview.value.plannedCostMinor,
      unitCostMinor: preview.value.unitCostMinor,
      priceFloorMinor: preview.value.priceFloorMinor,
      knowledgeState: preview.value.knowledgeState as CostEstimate["knowledgeState"],
      note: input.note,
      createdAt: timestamp,
      updatedAt: timestamp,
      /* ق7: كل حفظ جديد بالفلس (×1000). */
      moneyScale: 1000,
    };
    const saved = await this.store.saveCostEstimate(estimate);
    return saved.ok ? { ok: true, value: saved.value } : storageFailure("تعذر حفظ التقدير.");
  }

  async update(existingId: string, input: CostEstimateInput): Promise<CostEstimateResult<CostEstimate>> {
    const current = await this.store.getCostEstimate(existingId);
    if (!current.ok) return storageFailure("تعذر قراءة التقدير.");
    if (!current.value) return validationFailure("التقدير غير موجود.");
    /* ق7: الأساس القديم يُقرأ بالفلس أولاً فلا يتسرب حقل planning بقرش
     * إلى سجل جديد معلّم بالفلس. */
    const base = estimateAtFilsScale(current.value);
    const preview = this.preview(input);
    if (!preview.ok) return preview;
    const updated: CostEstimate = {
      ...base,
      title: input.title.trim() || base.title,
      materialItems: input.materialItems,
      time: input.time,
      packagingMinor: input.packagingMinor,
      deliveryMinor: input.deliveryMinor,
      wasteMinor: input.wasteMinor,
      safetyBufferMinor: input.safetyBufferMinor,
      quantity: input.quantity,
      plannedCostMinor: preview.value.plannedCostMinor,
      unitCostMinor: preview.value.unitCostMinor,
      priceFloorMinor: preview.value.priceFloorMinor,
      knowledgeState: preview.value.knowledgeState as CostEstimate["knowledgeState"],
      note: input.note,
      updatedAt: this.now(),
      /* ق7: التحديث يكتب بالفلس ومعه العلامة. */
      moneyScale: 1000,
    };
    const saved = await this.store.saveCostEstimate(updated);
    return saved.ok ? { ok: true, value: saved.value } : storageFailure("تعذر تحديث التقدير.");
  }

  /** حذف حر: أداة تفكير بلا أثر مالي — يحذف بلا تحفظ ولا يغيّر أي رصيد. */
  async remove(existingId: string): Promise<CostEstimateResult<null>> {
    const result = await this.store.deleteCostEstimate(existingId);
    return result.ok ? { ok: true, value: null } : storageFailure("تعذر حذف التقدير.");
  }
}
