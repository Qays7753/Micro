import { describe, expect, it } from "vitest";
/* M6.1 (المرحلة ٦): نُزعت عينات المجالات المحذوفة (craft-order وfinancial-event
 * وrecurring-margin — جرد الحذف) وبقيت متجهات النواة المشتركة نفسها:
 * التقريب ونصف-الأعلى والكمية milli وحدود التحقق — مصادرها `src/domain/shared`
 * وحده، واللقطة الحرفية نفسها (قيم متجهات 2026-08). */
import {
  addSafe,
  assertId,
  ceilRatio,
  isValidLocalDate,
  quantityMilliExact,
  roundHalfUp,
} from "../../src/domain/shared/index.js";
import { calculateCostSnapshot, type CostSnapshotInput } from "../../src/domain/costing/index.js";

/* M6.1 (المرحلة ٦): حاملات المتجهات في مستوى الوحدة — القيم الحرفية نفسها
 * (2026-08) خارج جسم الاختبار حفاظًا على حد أسطر الدالة الواحدة. */
const lineItemVectorInput: CostSnapshotInput = {
  currency: "JOD",
  materialItems: [
    {
      name: "طلاء",
      quantity: 1.5,
      unit: "ملعقة",
      unitPriceMinor: 300,
      priceDate: "2026-08-21",
      source: "user_input",
      confidence: "known",
    },
  ],
  time: null,
  packagingMinor: 0,
  deliveryMinor: 0,
  wasteMinor: 0,
  safetyBufferMinor: 0,
  quantity: 3,
  createdAt: "2026-08-21T09:00:00Z",
  source: "draft",
};

const ceilingVectorInput: CostSnapshotInput = {
  currency: "JOD",
  materialItems: [
    {
      name: "خامة",
      quantity: 1,
      unit: "قطعة",
      unitPriceMinor: 100,
      priceDate: "2026-08-21",
      source: "user_input",
      confidence: "known",
    },
  ],
  time: null,
  packagingMinor: 0,
  deliveryMinor: 0,
  wasteMinor: 0,
  safetyBufferMinor: 0,
  quantity: 3,
  createdAt: "2026-08-21T09:00:00Z",
  source: "draft",
};

describe("shared Domain policy vectors", () => {
  it("preserves line-item and unit-cost rounding policies", () => {
    const snapshot = calculateCostSnapshot("cost-vector", lineItemVectorInput);

    expect(snapshot.materialCostMinor).toBe(450);
    expect(snapshot.plannedCostMinor).toBe(450);
    expect(snapshot.unitCostMinor).toBe(150);

    const ceilingSnapshot = calculateCostSnapshot("cost-ceiling-vector", ceilingVectorInput);

    expect(ceilingSnapshot.plannedCostMinor).toBe(100);
    expect(ceilingSnapshot.unitCostMinor).toBe(34);
    expect(ceilingSnapshot.unitCostMinor * ceilingSnapshot.quantity).toBe(102);
  });

  it("preserves shared half-up and quantity-milli vectors", () => {
    expect(roundHalfUp(5, 2)).toBe(3);
    expect(roundHalfUp(4, 2)).toBe(2);
    expect(ceilRatio(2_500, 1_000)).toBe(3);
  });

  it("preserves shared overflow and validation guards", () => {
    expect(addSafe(Number.MAX_SAFE_INTEGER, 1)).toBeNull();
    expect(isValidLocalDate("2026-02-30")).toBe(false);
    expect(isValidLocalDate("2026-02-28")).toBe(true);
    expect(() => assertId("", "vectorId")).toThrow("أكمل vectorId قبل الحفظ.");
  });
});

describe("quantityMilliExact (A-04)", () => {
  it("converts milli-representable quantities exactly and rejects the rest", () => {
    expect(quantityMilliExact(1.005)).toBe(1005);
    expect(quantityMilliExact(0.29)).toBe(290);
    expect(quantityMilliExact(2)).toBe(2000);
    expect(quantityMilliExact(1.0005)).toBeNull();
    expect(quantityMilliExact(0)).toBeNull();
    expect(quantityMilliExact(-1)).toBeNull();
    expect(quantityMilliExact(Number.NaN)).toBeNull();
  });
});
