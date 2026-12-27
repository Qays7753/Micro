/**
 * ق7 acceptance (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): أدوات التخطيط
 * تقبل ثلاث منازل (فلس ×1000) — والتقديرات المحفوظة بالقرش (×100) تُقرأ
 * صحيحة بعد التغيير.
 *
 * التغطية (قبول البند حرفياً):
 *  1. 0.355 يُقبل ويُحسب — مثبَّت في englishNumeric.test.ts و
 *     exact-values.characterization.test.ts (التحليل والصدى والتنسيق).
 *  2. حقول النسبة المئوية لا تتغير — مثبَّتة هناك كذلك (percentage ×100).
 *  3. تقدير محفوظ قبل التغيير (قرش، بلا علامة) يُقرأ مضروباً بـ10 مرة
 *     واحدة عند القراءة: 12.50 يفتح 12.500 ونتيجته كما كانت، وفتحه مرتين
 *     لا يغيّره، والمخزن نفسه لا يُمس.
 *  4. استيراد نسخة قديمة يعطي النتيجة نفسها: الاستيراد يضع السجل القديم
 *     في المخزن كما هو — والقراءة تمر بالتحويل نفسه (تُحاكى بالزرع
 *     المباشر في المخزن).
 *  5. الحفظ الجديد يحمل علامة الوحدة 1000 ويُقرأ كما كُتب بلا تحويل.
 */
import { describe, expect, it } from "vitest";
import { CostEstimateService } from "./costEstimateService";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import type { CostEstimate } from "@/storage/local/types";

const NOW = "2026-12-27T10:00:00.000Z";

function legacyEstimate(overrides: Partial<CostEstimate> = {}): CostEstimate {
  return {
    id: "estimate-legacy-q7",
    title: "تقدير قديم قبل ق7",
    currency: "JOD",
    materialItems: [{ name: "دقيق", quantity: 2, unit: "كيلو", unitPriceMinor: 1250, confidence: "known" }],
    time: null,
    packagingMinor: 0,
    deliveryMinor: 0,
    wasteMinor: 0,
    safetyBufferMinor: 500,
    quantity: 2,
    plannedCostMinor: 3000,
    unitCostMinor: 1500,
    priceFloorMinor: 1800,
    knowledgeState: "known",
    note: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("ق7 — التقديرات القديمة (قرش ×100) تُقرأ فلساً (×1000) مرة واحدة", () => {
  it("سجل بلا علامة: كل حقول المال ×10 عند القراءة — والمخزن لا يُمس", async () => {
    const store = new MemoryLocalStore();
    const service = new CostEstimateService(store, () => NOW);
    const seeded = await store.saveCostEstimate(legacyEstimate());
    if (!seeded.ok) throw new Error(seeded.message);

    const opened = await service.get("estimate-legacy-q7");
    expect(opened.ok && opened.value?.materialItems[0]?.unitPriceMinor).toBe(12_500);
    expect(opened.ok && opened.value?.plannedCostMinor).toBe(30_000);
    expect(opened.ok && opened.value?.unitCostMinor).toBe(15_000);
    expect(opened.ok && opened.value?.priceFloorMinor).toBe(18_000);
    expect(opened.ok && opened.value?.safetyBufferMinor).toBe(5_000);

    /* المخزن كما زُرع — لا إعادة كتابة ولا ترحيل. */
    const raw = await store.getCostEstimate("estimate-legacy-q7");
    expect(raw.ok && raw.value?.materialItems[0]?.unitPriceMinor).toBe(1250);
    expect(raw.ok && raw.value?.plannedCostMinor).toBe(3000);
    expect(raw.ok && raw.value?.moneyScale).toBeUndefined();
  });

  it("فتحه مرتين لا يغيّره — والقائمة تعطي النتيجة نفسها (كما في الاستيراد القديم)", async () => {
    const store = new MemoryLocalStore();
    const service = new CostEstimateService(store, () => NOW);
    const seeded = await store.saveCostEstimate(legacyEstimate({ id: "estimate-imported-old" }));
    if (!seeded.ok) throw new Error(seeded.message);

    const first = await service.get("estimate-imported-old");
    const second = await service.get("estimate-imported-old");
    expect(first.ok && first.value?.materialItems[0]?.unitPriceMinor).toBe(12_500);
    expect(second.ok && second.value?.materialItems[0]?.unitPriceMinor).toBe(12_500);
    const list = await service.list();
    expect(list.ok && list.value[0]?.materialItems[0]?.unitPriceMinor).toBe(12_500);

    /* المخزن بعد قراءتين وقائمة: القيمة الأصلية لم تتغير. */
    const raw = await store.getCostEstimate("estimate-imported-old");
    expect(raw.ok && raw.value?.materialItems[0]?.unitPriceMinor).toBe(1250);
  });

  it("حقل تخطيط قديم (planning) داخل سجل قديم يُحوَّل كذلك — النسب لا تُمس", async () => {
    const store = new MemoryLocalStore();
    const service = new CostEstimateService(store, () => NOW);
    const seeded = await store.saveCostEstimate(
      legacyEstimate({
        id: "estimate-legacy-planning",
        planning: {
          inputSchemaVersion: 1,
          calculationVersion: 1,
          groups: [
            {
              groupId: "g1",
              label: "كيك",
              offeringType: "product",
              repeatQuantity: 2,
              costMode: "details",
              unitComponents: [
                { name: "دقيق", quantity: 1, unit: "كيلو", unitPriceMinor: 1250, confidence: "known" },
              ],
              totalCostMinor: null,
              sellingPriceMinor: 2500,
            },
          ],
          time: null,
          packagingMinor: 0,
          wasteMinor: 0,
          deliveryMinor: 100,
          otherRevenues: [{ rowId: "r1", amountMinor: 500, description: null }],
          otherExpenses: [],
          discount: { mode: "percent", percentCenti: 1000 },
          commission: { mode: "amount", amountMinor: 200 },
          savedResult: {
            productsCostMinor: 2500,
            sellingTotalMinor: 5000,
            expectedTotalMinor: 4300,
            pricingCostMinor: 2500,
            expectedProfitMinor: 1800,
            marginPercentCenti: 3600,
            knowledgeState: "known",
          },
        },
      }),
    );
    if (!seeded.ok) throw new Error(seeded.message);

    const opened = await service.get("estimate-legacy-planning");
    if (!opened.ok || !opened.value) throw new Error(opened.ok ? "missing" : opened.message);
    const planning = opened.value.planning;
    if (planning === null || planning === undefined) throw new Error("planning field missing");
    expect(planning?.groups[0]?.unitComponents[0]?.unitPriceMinor).toBe(12_500);
    expect(planning?.groups[0]?.sellingPriceMinor).toBe(25_000);
    expect(planning?.deliveryMinor).toBe(1_000);
    expect(planning?.otherRevenues[0]?.amountMinor).toBe(5_000);
    expect(planning?.commission?.mode === "amount" && planning.commission.amountMinor).toBe(2_000);
    expect(planning?.savedResult.expectedProfitMinor).toBe(18_000);
    /* النسبة المئوية ليست مالاً: percentCenti كما هو بالضبط. */
    expect(planning?.discount?.mode === "percent" && planning.discount.percentCenti).toBe(1000);
    expect(planning?.savedResult.marginPercentCenti).toBe(3600);
  });

  it("الحفظ الجديد يحمل علامة moneyScale: 1000 ويُقرأ كما كُتب بلا تحويل", async () => {
    const store = new MemoryLocalStore();
    const service = new CostEstimateService(store, () => NOW);
    const saved = await service.save({
      title: "تقدير جديد بعد ق7",
      materialItems: [{ name: "سكر", quantity: 1, unit: "كيلو", unitPriceMinor: 355, confidence: "known" }],
      time: null,
      packagingMinor: 0,
      deliveryMinor: 0,
      wasteMinor: 0,
      safetyBufferMinor: 0,
      quantity: 1,
      note: null,
    });
    if (!saved.ok) throw new Error(saved.message);
    /* 0.355 د — فلس حقيقي بلا ضرب. */
    expect(saved.value.materialItems[0]?.unitPriceMinor).toBe(355);
    expect(saved.value.moneyScale).toBe(1000);

    const opened = await service.get(saved.value.id);
    expect(opened.ok && opened.value?.materialItems[0]?.unitPriceMinor).toBe(355);
    const raw = await store.getCostEstimate(saved.value.id);
    expect(raw.ok && raw.value?.materialItems[0]?.unitPriceMinor).toBe(355);
  });
});
