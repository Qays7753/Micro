import { describe, expect, it } from "vitest";
import { CostEstimateService } from "./costEstimateService";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";

/* M6.1 (المرحلة ٦ — جرد الحذف): الخدمة المالية القديمة (readPosition) ودليل
 * الأطراف حُذفا مع مجاليهما — إثبات «صفر أثر أعمال» يتم الآن بلقطة المخزن
 * نفسها: عائلات اللقطة غير التقديرية تبقى كما كانت بعد كل كتابة. */

const now = () => "2026-08-30T09:00:00.000Z";

/* عقد التقدير المستقل (PA-006 + مبدأ «أدواتي» ٥.٤): أداة تفكير بلا أثر مالي إطلاقًا. */
describe("standalone cost estimates", () => {
  const input = {
    title: "كيكة مناسبة",
    materialItems: [
      { name: "دقيق", quantity: 2, unit: "كيلو", unitPriceMinor: 1200, confidence: "known" as const },
      { name: "سكر", quantity: 1, unit: "كيلو", unitPriceMinor: 900, confidence: "estimated" as const },
    ],
    time: { minutes: 90, hourlyRateMinor: 3000, confidence: "known" as const },
    packagingMinor: 500,
    deliveryMinor: 0,
    wasteMinor: 0,
    safetyBufferMinor: 1000,
    quantity: 1,
    note: null,
  };

  it("previews a protection price without touching any store", () => {
    const store = new MemoryLocalStore();
    const estimates = new CostEstimateService(store, now);
    const preview = estimates.preview(input);
    if (!preview.ok) throw new Error(preview.message);
    /* المواد 2×1200 + 1×900 = 3300؛ الوقت 90 دقيقة × 500/دقيقة = 4500؛ تغليف 500. */
    expect(preview.value.plannedCostMinor).toBe(8300);
    expect(preview.value.unitCostMinor).toBe(8300);
    expect(preview.value.priceFloorMinor).toBe(9300);
    expect(preview.value.knowledgeState).toBe("estimated");
  });

  it("saves and lists an estimate while the financial position stays untouched", async () => {
    const store = new MemoryLocalStore();
    const estimates = new CostEstimateService(store, now);
    const before = await store.readSnapshot();
    if (!before.ok) throw new Error(before.message);
    const saved = await estimates.save(input);
    if (!saved.ok) throw new Error(saved.message);
    expect(saved.value.title).toBe("كيكة مناسبة");
    expect(saved.value.priceFloorMinor).toBe(9300);
    const list = await estimates.list();
    if (!list.ok) throw new Error(list.message);
    expect(list.value).toHaveLength(1);
    const after = await store.readSnapshot();
    if (!after.ok) throw new Error(after.message);
    /* الحكم الحاسم: حفظ التقدير لم يمس عائلة قائمة غير التقديرات — الهوية
     * والمالك والتفضيلات كما كانت والعدادات المالية لا وجود لها أصلًا. */
    expect(after.value.profile).toEqual(before.value.profile);
    expect(after.value.ownerProfile).toEqual(before.value.ownerProfile);
    expect(after.value.preferences).toEqual(before.value.preferences);
    expect(after.value.costEstimates).toHaveLength(1);
  });

  it("removes an estimate freely — it is a thinking tool, not a financial record", async () => {
    const store = new MemoryLocalStore();
    const estimates = new CostEstimateService(store, now);
    const saved = await estimates.save(input);
    if (!saved.ok) throw new Error(saved.message);
    const removed = await estimates.remove(saved.value.id);
    if (!removed.ok) throw new Error(removed.message);
    const list = await estimates.list();
    if (!list.ok) throw new Error(list.message);
    expect(list.value).toHaveLength(0);
  });

  /* المجموعة ٣ (Scope B — §8.1): تعديل التقدير — نفس السجل يتجدد ولا يتكرر، ولا أثر مالي. */
  it("updates an existing estimate in place — recalculates totals, keeps id, no duplicate, no financial effect", async () => {
    const store = new MemoryLocalStore();
    const estimates = new CostEstimateService(store, now);
    const saved = await estimates.save(input);
    if (!saved.ok) throw new Error(saved.message);
    const before = await store.readSnapshot();
    if (!before.ok) throw new Error(before.message);

    const updated = await estimates.update(saved.value.id, {
      ...input,
      title: "كيكة مناسبة معدلة",
      materialItems: [
        { name: "دقيق", quantity: 3, unit: "كيلو", unitPriceMinor: 1200, confidence: "known" as const },
      ],
      time: null,
      packagingMinor: 0,
      safetyBufferMinor: 500,
    });
    if (!updated.ok) throw new Error(updated.message);
    /* نفس السجل: المعرف ثابت والعدد لم يتضاعف. */
    expect(updated.value.id).toBe(saved.value.id);
    expect(updated.value.title).toBe("كيكة مناسبة معدلة");
    expect(updated.value.createdAt).toBe(saved.value.createdAt);
    /* المواد 3×1200 = 3600؛ الوقت غير معروف الآن — الحساب يتجدد بصدق. */
    expect(updated.value.plannedCostMinor).toBe(3600);
    expect(updated.value.priceFloorMinor).toBe(3600 + 500);
    const list = await estimates.list();
    if (!list.ok) throw new Error(list.message);
    expect(list.value).toHaveLength(1);
    /* الحكم الحاسم: التعديل لم يمس عائلة قائمة غير التقديرات. */
    const after = await store.readSnapshot();
    if (!after.ok) throw new Error(after.message);
    expect(after.value.profile).toEqual(before.value.profile);
    expect(after.value.ownerProfile).toEqual(before.value.ownerProfile);
    expect(after.value.preferences).toEqual(before.value.preferences);
    expect(after.value.costEstimates).toHaveLength(1);
  });

  it("refuses to update a missing estimate honestly", async () => {
    const store = new MemoryLocalStore();
    const estimates = new CostEstimateService(store, now);
    const missing = await estimates.update("estimate-gone", input);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe("validation_error");
  });
});
