/**
 * S10 (UNIT-030/031/032 + SH-14 — أمر b56967d8): اختبارات عائلة التخطيط النقية.
 *
 * تغطي أمثلة القبول المعتمدة حرفيًا:
 *  - مثال المالك (10 صناديق بمكونات 7 وسعر 10): CP 70 / SP 100 / G 30 / هامش 30%
 *    «بحسب التكاليف المدرجة» (U031-AC03)؛
 *  - المثال الشامل (بيع 100 وتكلفة 70 وإيراد 5 ومصروف 2 وتوصيل 3):
 *    T 105 / CT 75 / G 30 / هامش 28.57% (U031-AC17)؛
 *  - المنتج الثاني (2×8 و2×12): T 129 / CT 91 / G 38 / هامش 29.46% بلا متوسط
 *    نسب (U031-AC18)؛
 *  - SDF-002: إجمالي 10.00 لكمية 3 يبقى 1000 minor — حصة الوحدة عرض لا يعاد
 *    ضربه؛
 *  - هامش البيع ≠ زيادة التكلفة: تكلفة 9 → هامش 25% يعطي 12 وزيادة 25% تعطي
 *    11.25 (U031-AC11)؛
 *  - T02: 300 ÷ (20×5) = 3 (U030-AC03) وحالات الصفر/غير الصالح (U030-AC04)؛
 *  - T03: 10/6/200 ⇒ 50 وهدف 100 ⇒ 75 (U030-AC05)؛ 50.1 ⇒ 51 (U030-AC06)؛
 *    السعر ≤ التكلفة غير قابل للتغطية (U030-AC07)؛ الثابت 0 (U030-AC08)؛
 *  - T04: 80×25% = 20 و2/8 من 80 = 20 و0/100/>100/إجمالي 0 (U030-AC10..12)؛
 *  - T05: ثلاثة أقسام بلا درجة والإجابات الفارغة دعوة لسؤال أول (U030-AC14/15).
 */
import { describe, expect, it } from "vitest";
import {
  calculateHourValue,
  calculateInvoiceShare,
  calculatePlanningResult,
  calculateSalesQuantity,
  perGroupUnitCostBases,
  reviewIdea,
  suggestSellingPrice,
  type PlanningCalculationInput,
  type PlanningGroup,
} from "../../src/domain/planning/index.js";

const CREATED_AT = "2026-10-31T09:00:00.000Z";

function detailsGroup(overrides: Partial<PlanningGroup> = {}): PlanningGroup {
  return {
    id: "g-1",
    label: "صندوق هدايا",
    offeringType: "product",
    repeatQuantity: 10,
    costMode: "details",
    unitComponents: [
      { name: "صندوق خشب", quantity: 1, unit: "قطعة", unitPriceMinor: 200, confidence: "known" },
      { name: "شوكولاتة", quantity: 2, unit: "حبة", unitPriceMinor: 50, confidence: "known" },
      { name: "لعبة", quantity: 1, unit: "قطعة", unitPriceMinor: 300, confidence: "known" },
      { name: "وردة", quantity: 1, unit: "قطعة", unitPriceMinor: 100, confidence: "known" },
    ],
    totalCostMinor: null,
    sellingPriceMinor: 1000,
    ...overrides,
  };
}

function baseInput(
  groups: readonly PlanningGroup[],
  overrides: Partial<PlanningCalculationInput> = {},
): PlanningCalculationInput {
  return {
    title: "صناديق المناسبة",
    groups,
    time: null,
    packagingMinor: 0,
    wasteMinor: 0,
    deliveryMinor: 0,
    otherRevenues: [],
    otherExpenses: [],
    discount: null,
    commission: null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

/* ت6 (أمر المالك 28/12/2026 — live-trial-round1): مثال تقرير التجربة الحية —
 * شاي 10 وحدات بتكلفة 10.000 وقهوة 5 وحدات بتكلفة 10.000 ووقت 60 دقيقة بأجر
 * 10.000/ساعة وتغليف 2.000 ⇒ المشتركة 12.000 (أساسا الوحدة 1.600 و3.200). */
function teaCoffeeInput(overrides: Partial<PlanningCalculationInput> = {}): PlanningCalculationInput {
  return baseInput([totalGroup("g-tea", "شاي", 10_000, 10), totalGroup("g-coffee", "قهوة", 10_000, 5)], {
    time: { minutes: 60, hourlyRateMinor: 10_000, confidence: "known" },
    packagingMinor: 2_000,
    ...overrides,
  });
}

/* مع1 (أمر المالك 27/12/2026): مجموعة نمطية بوضع الإجمالي لاختبارات الأسس. */
function totalGroup(id: string, label: string, totalCostMinor: number, repeatQuantity = 1): PlanningGroup {
  return {
    id,
    label,
    offeringType: "product",
    repeatQuantity,
    costMode: "total",
    unitComponents: [],
    totalCostMinor,
    sellingPriceMinor: null,
  };
}

describe("S10 T01 — حساب التخطيط عبر النواة الواحدة", () => {
  it("مثال المالك: 10 صناديق بمكونات 7 وسعر 10 ⇒ CP 7000 وSP 10000 وربح 3000 وهامش 30% (U031-AC03)", () => {
    const result = calculatePlanningResult("planning-1", baseInput([detailsGroup()]));
    expect(result.productsCostMinor).toBe(7000);
    expect(result.sellingTotalMinor).toBe(10000);
    expect(result.expectedTotalMinor).toBe(10000);
    expect(result.pricingCostMinor).toBe(7000);
    expect(result.expectedProfitMinor).toBe(3000);
    expect(result.marginPercentCenti).toBe(3000);
    /* الوقت غير مُدخل ⇒ معرفة النواة «ناقصة» بصدق (وقتك غير مشمول) — الأرقام
     * صحيحة «بحسب التكاليف المدرجة» كما في عقد 031. */
    expect(result.knowledgeState).toBe("incomplete");
    expect(result.knowledgeGaps.some(gap => gap.id === "time_incomplete" && gap.mandatory)).toBe(true);
    expect(result.unitCostMinor).toBe(700);
  });

  it("مع وقت كامل معلوم ⇒ معرفة «معروفة» كاملة عبر النواة نفسها", () => {
    const result = calculatePlanningResult(
      "planning-1b",
      baseInput([detailsGroup()], {
        time: { minutes: 120, hourlyRateMinor: 3000, confidence: "known" },
      }),
    );
    expect(result.knowledgeState).toBe("known");
    expect(result.pricingCostMinor).toBe(7000 + 6000);
  });
});

describe("S10 T01 — الأمثلة الشاملة والمستويات", () => {
  it("المثال الشامل: توصيل 3 وإيراد 5 ومصروف 2 ⇒ T 10500 وCT 7500 وربح 3000 وهامش 28.57% (U031-AC17)", () => {
    const result = calculatePlanningResult(
      "planning-2",
      baseInput([detailsGroup()], {
        deliveryMinor: 300,
        otherRevenues: [{ id: "r-1", amountMinor: 500, description: "خدمة إضافية" }],
        otherExpenses: [{ id: "e-1", amountMinor: 200, description: " تغليف خاص" }],
      }),
    );
    expect(result.expectedTotalMinor).toBe(10500);
    expect(result.pricingCostMinor).toBe(7500);
    expect(result.expectedProfitMinor).toBe(3000);
    expect(result.marginPercentCenti).toBe(2857);
  });
});

describe("S10 T01 — مثال المنتج الثاني", () => {
  it("المنتج الثاني 2×8 و2×12 ⇒ T 12900 وCT 9100 وربح 3800 وهامش 29.46% بلا متوسط نسب (U031-AC18)", () => {
    const second: PlanningGroup = {
      id: "g-2",
      label: "صندوق فخم",
      offeringType: "product",
      repeatQuantity: 2,
      costMode: "total",
      unitComponents: [],
      totalCostMinor: 1600,
      sellingPriceMinor: 1200,
    };
    const result = calculatePlanningResult(
      "planning-3",
      baseInput([detailsGroup(), second], {
        deliveryMinor: 300,
        otherRevenues: [{ id: "r-1", amountMinor: 500, description: null }],
        otherExpenses: [{ id: "e-1", amountMinor: 200, description: null }],
      }),
    );
    expect(result.productsCostMinor).toBe(8600);
    expect(result.sellingTotalMinor).toBe(12400);
    expect(result.expectedTotalMinor).toBe(12900);
    expect(result.pricingCostMinor).toBe(9100);
    expect(result.expectedProfitMinor).toBe(3800);
    expect(result.marginPercentCenti).toBe(2946);
    /* لا متوسط لنسب المجموعتين: النسبة من الإجماليين لا (30%+50%)/2 */
    expect(result.groupResults.map(group => group.groupCostMinor)).toEqual([7000, 1600]);
    expect(result.groupResults.map(group => group.groupSellingMinor)).toEqual([10000, 2400]);
  });

  it("SDF-002: إجمالي 10.00 لكمية 3 يبقى 1000 minor — حصة الوحدة عرض لا يعاد ضربه", () => {
    const totalGroup: PlanningGroup = {
      id: "g-1",
      label: "دفعات عجينة",
      offeringType: "product",
      repeatQuantity: 3,
      costMode: "total",
      unitComponents: [],
      totalCostMinor: 1000,
      sellingPriceMinor: null,
    };
    const result = calculatePlanningResult("planning-sdf002", baseInput([totalGroup]));
    expect(result.productsCostMinor).toBe(1000);
    expect(result.pricingCostMinor).toBe(1000);
    /* حصة الوحدة 1000/3 = 3.34 بحد السقف — عرض فقط؛ الأصل 1000 لا 1002 */
    expect(result.unitCostMinor).toBe(334);
    expect(result.groupResults[0]?.groupCostMinor).toBe(1000);
    /* السعر غير محدد ⇒ لا إجمالي متوقع ولا ربح ولا هامش — لا صفر مضلل */
    expect(result.sellingTotalMinor).toBeNull();
    expect(result.expectedTotalMinor).toBeNull();
    expect(result.expectedProfitMinor).toBeNull();
    expect(result.marginPercentCenti).toBeNull();
  });
});

describe("S10 T01 — سلوك المجموعات والمعرفة", () => {
  it("تكرار المجموعة يطبق مرة واحدة: 2 شوكولاتة ×0.50 للوحدة ×10 صناديق ⇒ 1000 minor للشوكولاتة (U031-AC06)", () => {
    const result = calculatePlanningResult("planning-4", baseInput([detailsGroup()]));
    /* المكونات: خشب 10×200=2000 + شوكولاتة 20×50=1000 + لعبة 10×300=3000 + وردة 10×100=1000 = 7000 */
    expect(result.productsCostMinor).toBe(7000);
  });

  it("تغيير العدد لا يضرب مستويات الحساب: توصيل 3 يبقى 3 عند أي تكرار (U031-AC05)", () => {
    const result = calculatePlanningResult(
      "planning-5",
      baseInput([detailsGroup({ repeatQuantity: 100 })], {
        deliveryMinor: 300,
      }),
    );
    expect(result.deliveryMinor).toBe(300);
    expect(result.pricingCostMinor).toBe(70000 + 300);
  });
});

describe("S10 T01 — اقتراح السعر والخصم والعمولة", () => {
  it("هامش البيع ≠ زيادة التكلفة: تكلفة 900 مع هدف مبلغ 300 ⇒ 1200؛ هامش 25% ⇒ 1200؛ زيادة 25% ⇒ 1125 (U031-AC11)", () => {
    expect(suggestSellingPrice(900, { kind: "amount", amountMinor: 300 })).toBe(1200);
    expect(suggestSellingPrice(900, { kind: "margin", marginPercentCenti: 2500 })).toBe(1200);
    expect(suggestSellingPrice(900, { kind: "markup", markupPercentCenti: 2500 })).toBe(1125);
  });

  it("هامش 100% أو أكثر يرفض بلا قسمة صفر — يطلب التصحيح (U031-AC12)", () => {
    expect(() => suggestSellingPrice(900, { kind: "margin", marginPercentCenti: 10000 })).toThrow(
      "لا يمكن حساب سعر بهامش 100% أو أكثر",
    );
  });

  it("مع2 (أمر المالك 27/12/2026): هامش 30% وعمولة 10% من تكلفة 1.250 ⇒ 2.084 — وبلا عمولة 1.786 كما اليوم", () => {
    expect(suggestSellingPrice(1250, { kind: "margin", marginPercentCenti: 3000 }, 1000)).toBe(2084);
    /* البوابة القديمة نفسها بلا تغيير (التقريب roundHalfUp كما كان). */
    expect(suggestSellingPrice(1250, { kind: "margin", marginPercentCenti: 3000 })).toBe(1786);
    expect(suggestSellingPrice(1250, { kind: "margin", marginPercentCenti: 3000 }, 0)).toBe(1786);
  });

  it("مع2: الربح كمبلغ مع عمولة 10% ⇒ (التكلفة + المبلغ) ÷ (1 − العمولة) بأعلى — والزيادة كذلك", () => {
    /* (900+300)÷0.9 = 1333.33 ⇒ 1334. */
    expect(suggestSellingPrice(900, { kind: "amount", amountMinor: 300 }, 1000)).toBe(1334);
    /* 900×1.25 = 1125 ÷ 0.9 = 1250 بالضبط. */
    expect(suggestSellingPrice(900, { kind: "markup", markupPercentCenti: 2500 }, 1000)).toBe(1250);
  });

  it("مع2: هامش + عمولة يبلغان 100% يرفض — والعمولة وحدها 100% ترفض — بلا قسمة صفر ولا سعر ملفق", () => {
    /* م1 (أمر المالك 28/12/2026 — live-trial-round1): «وعملة» صُححت إلى
     * «وعمولة» — التوكيد كان يثبّت الخطأ المطبعي نفسه الذي جاء م1
     * لتصحيحه. */
    expect(() => suggestSellingPrice(1250, { kind: "margin", marginPercentCenti: 3000 }, 7000)).toThrow(
      "لا يمكن حساب سعر بهامش وعمولة يبلغان معاً 100% أو أكثر",
    );
    expect(() => suggestSellingPrice(1250, { kind: "margin", marginPercentCenti: 3000 }, 10000)).toThrow(
      "لا يمكن حساب سعر بعمولة 100% أو أكثر",
    );
    expect(() => suggestSellingPrice(1250, { kind: "amount", amountMinor: 300 }, 10000)).toThrow(
      "لا يمكن حساب سعر بعمولة 100% أو أكثر",
    );
  });

  it("الخصم على قيمة المنتجات قبل الإضافات: خصم 10% على بيع 100 وإيراد 5 ⇒ منتجات 90 وإجمالي 95 (U031-AC24)", () => {
    const result = calculatePlanningResult(
      "planning-6",
      baseInput([detailsGroup()], {
        otherRevenues: [{ id: "r-1", amountMinor: 500, description: null }],
        discount: { mode: "percent", percentCenti: 1000 },
      }),
    );
    expect(result.discountMinor).toBe(1000);
    expect(result.productsSellingMinor).toBe(9000);
    expect(result.expectedTotalMinor).toBe(9500);
  });
});

describe("S10 T01 — تجربة السعر والحدود الصادقة", () => {
  it("خصم أكبر من قيمة المنتجات يُرفض — لا مبلغ أكبر من الأصل", () => {
    expect(() =>
      calculatePlanningResult(
        "planning-7",
        baseInput([detailsGroup()], {
          discount: { mode: "amount", amountMinor: 10001 },
        }),
      ),
    ).toThrow("أكبر من قيمة المنتجات");
  });

  it("العمولة بأساس معلن: 5% على أساس المنتجات 100 ⇒ 5 وعلى أساس الإجمالي 105 ⇒ 5.25 — ولا تتكرر ضمن E (U031-AC25)", () => {
    const products = calculatePlanningResult(
      "planning-8",
      baseInput([detailsGroup()], {
        otherRevenues: [{ id: "r-1", amountMinor: 500, description: null }],
        commission: { mode: "percent", percentCenti: 500, basis: "products_after_discount" },
      }),
    );
    expect(products.commissionMinor).toBe(500);
    /* CT = 7000 تكلفة + 500 عمولة (مرة واحدة) — لا مصاريف إضافية */
    expect(products.pricingCostMinor).toBe(7500);

    const orderTotal = calculatePlanningResult(
      "planning-9",
      baseInput([detailsGroup()], {
        otherRevenues: [{ id: "r-1", amountMinor: 500, description: null }],
        commission: { mode: "percent", percentCenti: 500, basis: "order_total" },
      }),
    );
    expect(orderTotal.commissionMinor).toBe(525);
    expect(orderTotal.pricingCostMinor).toBe(7525);
  });

  it("T = 0 لا يعطي نسبة: بيع 0 مع تكلفة معلومة ⇒ ربح سالب معلون وهامش null (U031-AC23)", () => {
    const result = calculatePlanningResult(
      "planning-10",
      baseInput([detailsGroup({ sellingPriceMinor: 0 })]),
    );
    expect(result.expectedTotalMinor).toBe(0);
    expect(result.expectedProfitMinor).toBe(-7000);
    expect(result.marginPercentCenti).toBeNull();
  });
});

describe("S10 T01 — المعرفة الصادقة والمدخلات الناقصة", () => {
  it("مكوّن مسمى بلا سعر يظل «غير محدد بعد» مستبعدًا — لا صفر ولا إسقاط صامت (B1)", () => {
    const group = detailsGroup({
      unitComponents: [
        ...detailsGroup().unitComponents,
        { name: "شريط ساتان", quantity: 1, unit: "متر", unitPriceMinor: 0, confidence: "known" },
      ],
    });
    const result = calculatePlanningResult("planning-11", baseInput([group]));
    expect(result.productsCostMinor).toBe(7000);
    expect(result.excludedComponentNames).toEqual(["شريط ساتان"]);
  });

  it("R2-F3: مجموعة موسومة بوضع الإجمالي بلا إجمالي مُدخل تستبعد بصدق — لا صفرًا صامتًا", () => {
    const priced = detailsGroup();
    const unpricedTotal = detailsGroup({
      id: "g-total-unpriced",
      label: "تغليف فخم",
      costMode: "total",
      unitComponents: [],
      totalCostMinor: null,
    });
    const result = calculatePlanningResult("planning-total-unpriced", baseInput([priced, unpricedTotal]));
    /* تكلفة المجموعة المسعّرة وحدها تدخل؛ و«تغليف فخم» علامته في قناة
     * الاستبعاد نفسها (إجمالي غير محدد بعد) لا صفر يعلم المعرفة «مؤكد». */
    expect(result.productsCostMinor).toBe(7000);
    expect(result.excludedComponentNames).toEqual(["تغليف فخم (إجمالي غير محدد بعد)"]);
  });

  it("لا مجموعات ⇒ خطأ صريح؛ ومجموعات بلا أي تكلفة معلومة ⇒ معرفة ناقصة صادقة", () => {
    expect(() => calculatePlanningResult("planning-12", baseInput([]))).toThrow("مجموعة واحدة على الأقل");
    const empty = calculatePlanningResult(
      "planning-13",
      baseInput([detailsGroup({ unitComponents: [], sellingPriceMinor: null })]),
    );
    expect(empty.knowledgeState).toBe("incomplete");
    expect(empty.knowledgeGaps.some(gap => gap.id === "no_cost_components")).toBe(true);
  });

  it("هوية مجموعة مكررة ترفض — لا تكرار صامت للمعرف", () => {
    expect(() => calculatePlanningResult("planning-14", baseInput([detailsGroup(), detailsGroup()]))).toThrow(
      "مكررة",
    );
  });

  it("وقت المالك تقدير تسعيري فقط: 30 دقيقة بأجر 400 ⇒ 200 ضمن CT ولا أي أثر آخر (U031-AC07)", () => {
    const result = calculatePlanningResult(
      "planning-15",
      baseInput([detailsGroup()], {
        time: { minutes: 30, hourlyRateMinor: 400, confidence: "estimated" },
      }),
    );
    expect(result.pricingCostMinor).toBe(7200);
    expect(result.knowledgeState).toBe("estimated");
  });
});

describe("S10 T02 — قيمة ساعة العمل", () => {
  it("300 ÷ (20×5) = 3 د للساعة (U030-AC03)", () => {
    /* R2-F5: مقياس النقود الكنوني 1/100 — 300 د = 30000 minor،
     * والنتيجة 3.00 د = 300 minor. */
    const result = calculateHourValue({
      monthlyCompensationMinor: 30000,
      workDaysPerMonth: 20,
      productiveHoursPerDay: 5,
    });
    expect(result.monthlyHours).toBe(100);
    expect(result.hourValueMinor).toBe(300);
  });

  it("المقابل 0 يعطي 0 مع بقاء الحساب صالحًا — لا مجهولًا", () => {
    const result = calculateHourValue({
      monthlyCompensationMinor: 0,
      workDaysPerMonth: 20,
      productiveHoursPerDay: 5,
    });
    expect(result.hourValueMinor).toBe(0);
  });

  it("أيام 0 أو ساعات 0 أو مدخلات سالبة ترفض — لا قسمة صفر ولا تحويل الفراغ لصفر (U030-AC04)", () => {
    expect(() =>
      calculateHourValue({ monthlyCompensationMinor: 300000, workDaysPerMonth: 0, productiveHoursPerDay: 5 }),
    ).toThrow();
    expect(() =>
      calculateHourValue({
        monthlyCompensationMinor: 300000,
        workDaysPerMonth: 20,
        productiveHoursPerDay: 0,
      }),
    ).toThrow();
    expect(() =>
      calculateHourValue({ monthlyCompensationMinor: -1, workDaysPerMonth: 20, productiveHoursPerDay: 5 }),
    ).toThrow();
    expect(() =>
      calculateHourValue({
        monthlyCompensationMinor: 300000,
        workDaysPerMonth: 20,
        productiveHoursPerDay: 25,
      }),
    ).toThrow();
  });
});

describe("S10 T02 — حالات حدود قيمة الساعة", () => {
  it("ساعات كسرية مدعومة بدقة أجزاء الألف: 300 على (15×4.5=67.5) ⇒ 4.44", () => {
    /* R2-F5: 300 د = 30000 minor على مقياس 1/100 الكنوني؛
     * 30000×1000/67500 = 444.4 ⇒ 444 minor = 4.44 د (نصف-لأعلى). */
    const result = calculateHourValue({
      monthlyCompensationMinor: 30000,
      workDaysPerMonth: 15,
      productiveHoursPerDay: 4.5,
    });
    expect(result.monthlyHours).toBe(67.5);
    expect(result.hourValueMinor).toBe(444);
  });
});

describe("S10 T03 — كمية البيع المطلوبة", () => {
  it("سعر 10 وتكلفة 6 وثابت 200 ⇒ 50 وحدة؛ هدف 100 ⇒ 75 وحدة (U030-AC05)", () => {
    const result = calculateSalesQuantity({
      periodLabel: "شهر",
      unitSellingPriceMinor: 1000,
      unitVariableCostMinor: 600,
      fixedExpensesMinor: 20000,
      targetProfitMinor: 10000,
    });
    expect(result.computable).toBe(true);
    if (!result.computable) return;
    expect(result.unitContributionMinor).toBe(400);
    expect(result.coverageQuantity).toBe(50);
    expect(result.targetQuantity).toBe(75);
    expect(result.coverageRoundedUp).toBe(false);
  });

  it("نتيجة كسرية 50.1 ⇒ 51 وحدة مع بيان التقريب لأعلى (U030-AC06)", () => {
    const result = calculateSalesQuantity({
      periodLabel: "شهر",
      unitSellingPriceMinor: 1000,
      unitVariableCostMinor: 600,
      fixedExpensesMinor: 20040,
      targetProfitMinor: null,
    });
    expect(result.computable).toBe(true);
    if (!result.computable) return;
    expect(result.coverageQuantity).toBe(51);
    expect(result.coverageRoundedUp).toBe(true);
  });

  it("السعر ≤ تكلفة الوحدة ⇒ غير قابل للتغطية بهذه المدخلات — لا عدد مضلل (U030-AC07)", () => {
    const equal = calculateSalesQuantity({
      periodLabel: "شهر",
      unitSellingPriceMinor: 600,
      unitVariableCostMinor: 600,
      fixedExpensesMinor: 2000,
      targetProfitMinor: null,
    });
    expect(equal).toEqual({ computable: false, reason: "non_positive_contribution" });
    const below = calculateSalesQuantity({
      periodLabel: "شهر",
      unitSellingPriceMinor: 500,
      unitVariableCostMinor: 600,
      fixedExpensesMinor: 2000,
      targetProfitMinor: null,
    });
    expect(below).toEqual({ computable: false, reason: "non_positive_contribution" });
  });
});

describe("S10 T03 — حالات حدود الكمية", () => {
  it("ثابت 0 ومساهمة موجبة ⇒ تغطية 0 والهدف يحسب مستقلًا (U030-AC08)", () => {
    const result = calculateSalesQuantity({
      periodLabel: "شهر",
      unitSellingPriceMinor: 1000,
      unitVariableCostMinor: 600,
      fixedExpensesMinor: 0,
      targetProfitMinor: 12000,
    });
    expect(result.computable).toBe(true);
    if (!result.computable) return;
    expect(result.coverageQuantity).toBe(0);
    expect(result.targetQuantity).toBe(30);
  });

  it("سعر 0 أو سالب يرفض — لا قسمة على صفر", () => {
    expect(() =>
      calculateSalesQuantity({
        periodLabel: "شهر",
        unitSellingPriceMinor: 0,
        unitVariableCostMinor: 600,
        fixedExpensesMinor: 2000,
        targetProfitMinor: null,
      }),
    ).toThrow("أكبر من صفر");
  });
});

describe("S10 T04 — نصيب المشروع من فاتورة مشتركة", () => {
  it("فاتورة 80 ونسبة 25% ⇒ نصيب 20 ومتبقي 60 بأساس ظاهر (U030-AC10)", () => {
    const result = calculateInvoiceShare({ method: "percent", billTotalMinor: 8000, percentCenti: 2500 });
    expect(result.shareMinor).toBe(2000);
    expect(result.remainingMinor).toBe(6000);
    expect(result.basis).toEqual({ kind: "percent", billTotalMinor: 8000, percentCenti: 2500 });
  });

  it("جزء 2 من إجمالي 8 لفاتورة 80 ⇒ 20 (U030-AC11)", () => {
    const result = calculateInvoiceShare({
      method: "usage",
      billTotalMinor: 8000,
      projectUsage: 2,
      totalUsage: 8,
    });
    expect(result.shareMinor).toBe(2000);
    expect(result.basis).toEqual({ kind: "usage", billTotalMinor: 8000, projectUsage: 2, totalUsage: 8 });
  });

  it("نسبة 0 تعطي 0 ونسبة 100 تعطي كامل الفاتورة (U030-AC12)", () => {
    expect(
      calculateInvoiceShare({ method: "percent", billTotalMinor: 8000, percentCenti: 0 }).shareMinor,
    ).toBe(0);
    expect(
      calculateInvoiceShare({ method: "percent", billTotalMinor: 8000, percentCenti: 10000 }).shareMinor,
    ).toBe(8000);
  });

  it("نسبة فوق 100 أو إجمالي استخدام 0 أو مشروع أكبر من الإجمالي ترفض (U030-AC12)", () => {
    expect(() =>
      calculateInvoiceShare({ method: "percent", billTotalMinor: 8000, percentCenti: 10001 }),
    ).toThrow();
    expect(() =>
      calculateInvoiceShare({ method: "usage", billTotalMinor: 8000, projectUsage: 2, totalUsage: 0 }),
    ).toThrow();
    expect(() =>
      calculateInvoiceShare({ method: "usage", billTotalMinor: 8000, projectUsage: 9, totalUsage: 8 }),
    ).toThrow();
  });
});

describe("S10 T05 — فحص الفكرة الأولي", () => {
  it("إجابات ناقصة: تعرض المحدد والناقص وخطوة تحقق — بلا تقييم نجاح (U030-AC14)", () => {
    const result = reviewIdea({
      whatToSell: "صناديق هدايا مخصصة",
      whoBuys: null,
      costAndPrice: null,
      firstCustomerReach: "إنستغرام",
      whatToVerify: null,
    });
    expect(result.defined).toEqual([
      { question: "ماذا ستبيع أو تقدم؟", answer: "صناديق هدايا مخصصة" },
      { question: "كيف ستصل إلى أول زبون؟", answer: "إنستغرام" },
    ]);
    expect(result.needsClarification).toEqual([
      "من سيشتري؟",
      "كم تتوقع تكلفة الوحدة وسعرها؟",
      "ما الذي يجب التحقق منه قبل البدء؟",
    ]);
    /* خطوة التحقق وفق الناقص: سؤال عميل محتمل */
    expect(result.nextStep).toContain("زبون");
  });

  it("كل الإجابات فارغة ⇒ دعوة لسؤال أول لا ملخص مصطنع (U030-AC15)", () => {
    const result = reviewIdea({
      whatToSell: null,
      whoBuys: null,
      costAndPrice: null,
      firstCustomerReach: null,
      whatToVerify: null,
    });
    expect(result.defined).toEqual([]);
    expect(result.needsClarification).toHaveLength(5);
    expect(result.nextStep).toContain("ماذا ستبيع أو تقدم؟");
  });

  it("الإجابات الكاملة تعطي خطوة تحقق تالية وليس حكم جدوى", () => {
    const result = reviewIdea({
      whatToSell: "صناديق هدايا",
      whoBuys: "أهالي المدرسة",
      costAndPrice: "تكلفة 7 وسعر 10",
      firstCustomerReach: "إنستغرام",
      whatToVerify: "تكلفة التغليف الفعلية",
    });
    expect(result.defined).toHaveLength(5);
    expect(result.needsClarification).toEqual([]);
    expect(result.nextStep).toContain("أول نسخة فعلية");
    /* لا درجة ولا نسبة نجاح في البنية */
    expect("score" in result || "feasibility" in result).toBe(false);
  });
});

describe("مع1 (أمر المالك 27/12/2026) — أساس تكلفة الوحدة لكل مجموعة وحدها", () => {
  it("منتجان 10 و1 بلا مشتركة: أساسان 10 و1 — لا متوسط 5.5 يجمعهما", () => {
    const bases = perGroupUnitCostBases(
      baseInput([totalGroup("g-1", "منتج غالٍ", 10_000), totalGroup("g-2", "منتج رخيص", 1_000)]),
      0,
    );
    /* م2 (أمر المالك 28/12/2026): الأساس يحمل معرّف المجموعة الآن. */
    expect(bases).toEqual([
      { groupId: "g-1", label: "منتج غالٍ", unitCostMinor: 10_000 },
      { groupId: "g-2", label: "منتج رخيص", unitCostMinor: 1_000 },
    ]);
  });

  it("منتج واحد: النتيجة كما اليوم — الأساس نفسه الذي تعرضه النتيجة للوحدة", () => {
    /* المثال المُعتمد نفسه: 10 صناديق بتكلفة 7000 ⇒ تكلفة الوحدة 700. */
    const result = calculatePlanningResult("planning-mo1a", baseInput([detailsGroup()]));
    const bases = perGroupUnitCostBases(baseInput([detailsGroup()]), 0);
    expect(bases).toEqual([{ groupId: "g-1", label: "صندوق هدايا", unitCostMinor: result.unitCostMinor }]);
    expect(bases[0]?.unitCostMinor).toBe(700);
  });

  it("المشتركة توزع بنسبة تكلفة المجموعة — ومجموع الحصص يساوي المشتركة حرفياً", () => {
    /* مجموعتان 600 و300 (أوزان 2:1) ومشتركة 90 ⇒ حصتا 60 و30، والأساسان
     * (600+60)÷1 و(300+30)÷1. */
    const bases = perGroupUnitCostBases(
      baseInput([totalGroup("g-1", "غالٍ", 600), totalGroup("g-2", "رخيص", 300)]),
      90,
    );
    expect(bases).toEqual([
      { groupId: "g-1", label: "غالٍ", unitCostMinor: 660 },
      { groupId: "g-2", label: "رخيص", unitCostMinor: 330 },
    ]);
  });

  it("كل التكاليف صفر ⇒ المشتركة توزع بحسب التكرار، والقسمة على التكرار تقرب لأعلى", () => {
    /* مجموعتان بلا تكلفة (تكرار 2 و1) ومشتركة 300 ⇒ حصتا 200 و100. */
    const byRepeat = perGroupUnitCostBases(
      baseInput([totalGroup("g-1", "أ", 0, 2), totalGroup("g-2", "ب", 0, 1)]),
      300,
    );
    expect(byRepeat).toEqual([
      { groupId: "g-1", label: "أ", unitCostMinor: 100 },
      { groupId: "g-2", label: "ب", unitCostMinor: 100 },
    ]);
    /* 301 على تكرارين 2 و1: حصتا floor(301×2÷3)=200 والباقي 101 (فرق التقريب
     * على الأخيرة) — وأساس الأولى ceil(200÷2)=100. */
    const odd = perGroupUnitCostBases(
      baseInput([totalGroup("g-1", "أ", 0, 2), totalGroup("g-2", "ب", 0, 1)]),
      301,
    );
    expect(odd).toEqual([
      { groupId: "g-1", label: "أ", unitCostMinor: 100 },
      { groupId: "g-2", label: "ب", unitCostMinor: 101 },
    ]);
  });
});

describe("مع1 (أمر المالك 27/12/2026) — المشتركة والحدود في الأسس", () => {
  it("فرق التقريب المتسلسل: ثلاث مجموعات ومشتركة لا تنقسم — المجموع يطابق المشتركة", () => {
    /* ثلاث مجموعات تكلفة 1 و1 و1 ومشتركة 100 ⇒ أوزان متساوية: 33/33/34. */
    const bases = perGroupUnitCostBases(
      baseInput([totalGroup("g-1", "أ", 1), totalGroup("g-2", "ب", 1), totalGroup("g-3", "ج", 1)]),
      100,
    );
    expect(bases).toEqual([
      { groupId: "g-1", label: "أ", unitCostMinor: 34 },
      { groupId: "g-2", label: "ب", unitCostMinor: 34 },
      { groupId: "g-3", label: "ج", unitCostMinor: 35 },
    ]);
  });

  it("sharedCostsMinor في النتيجة: الوقت والتغليف والهدر والتوصيل من لقطة النواة", () => {
    const result = calculatePlanningResult(
      "planning-mo1b",
      baseInput([detailsGroup()], {
        time: { minutes: 120, hourlyRateMinor: 3000, confidence: "known" },
        packagingMinor: 100,
        wasteMinor: 50,
        deliveryMinor: 300,
      }),
    );
    expect(result.sharedCostsMinor).toBe(6000 + 100 + 50 + 300);
  });

  it("المجموعات الفارغة كلياً «لم تُدخل بعد» — لا تدخل الأسس", () => {
    const bases = perGroupUnitCostBases(
      baseInput([
        totalGroup("g-1", "غالٍ", 600),
        {
          id: "g-blank",
          label: "",
          offeringType: "product",
          repeatQuantity: 1,
          costMode: "details",
          unitComponents: [],
          totalCostMinor: null,
          sellingPriceMinor: null,
        },
      ]),
      90,
    );
    expect(bases).toEqual([{ groupId: "g-1", label: "غالٍ", unitCostMinor: 690 }]);
  });
});

describe("م2 (أمر المالك 28/12/2026 — live-trial-round1) — معرّف المجموعة في أساس الاقتراح", () => {
  it("مجموعتان بالاسم نفسه: أساسان بمفتاحين مختلفين — الاسم وحده لا يميز", () => {
    const bases = perGroupUnitCostBases(
      baseInput([totalGroup("g-a", "شاي", 10_000, 10), totalGroup("g-b", "شاي", 10_000, 5)]),
      0,
    );
    expect(bases).toHaveLength(2);
    expect(bases[0]!.groupId).not.toBe(bases[1]!.groupId);
    expect(bases.map(b => b.groupId)).toEqual(["g-a", "g-b"]);
    /* الاسم نفسه يظهر في السطرين — التمييز بالمعرّف وحده. */
    expect(bases.every(b => b.label === "شاي")).toBe(true);
  });
});

describe("ت6 (أمر المالك 28/12/2026 — live-trial-round1) — العمولة قبل الأسعار", () => {
  it("عمولة نسبية بلا أسعار: لا رمي — العمولة null والربح والهامش null وتكلفة الوحدة والمشتركة ظاهرة وتكلفة التسعير null", () => {
    const result = calculatePlanningResult("planning-t6a", {
      ...teaCoffeeInput(),
      commission: { mode: "percent", percentCenti: 1_000, basis: "products_after_discount" },
    });
    expect(result.commissionMinor).toBeNull();
    expect(result.discountMinor).toBe(0);
    expect(result.expectedProfitMinor).toBeNull();
    expect(result.marginPercentCenti).toBeNull();
    expect(result.expectedTotalMinor).toBeNull();
    /* تكلفة التسعير مجهولة — لا رقم يدّعي اكتمال العمولة الناقصة. */
    expect(result.pricingCostMinor).toBeNull();
    /* التكلفة تبقى ظاهرة: المشتركة كاملة وأساسا الوحدة للاقتراح. */
    expect(result.sharedCostsMinor).toBe(12_000);
    const bases = perGroupUnitCostBases(teaCoffeeInput(), 12_000);
    expect(bases).toEqual([
      { groupId: "g-tea", label: "شاي", unitCostMinor: 1_600 },
      { groupId: "g-coffee", label: "قهوة", unitCostMinor: 3_200 },
    ]);
  });
});

describe("ت6 (أمر المالك 28/12/2026 — live-trial-round1) — الخصم قبل الأسعار وبعدها", () => {
  it("خصم نسبي أو بمبلغ بلا أسعار: null — والعمولة بمبلغ تُحسب رقمًا بلا أساس", () => {
    const withPercentDiscount = calculatePlanningResult("planning-t6b", {
      ...teaCoffeeInput(),
      discount: { mode: "percent", percentCenti: 1_000 },
    });
    expect(withPercentDiscount.discountMinor).toBeNull();
    const withAmountDiscount = calculatePlanningResult("planning-t6c", {
      ...teaCoffeeInput(),
      discount: { mode: "amount", amountMinor: 1_000 },
    });
    expect(withAmountDiscount.discountMinor).toBeNull();
    /* العمولة الثابتة لا تحتاج أساساً — رقم معلن بلا أسعار. */
    const withAmountCommission = calculatePlanningResult("planning-t6d", {
      ...teaCoffeeInput(),
      commission: { mode: "amount", amountMinor: 500 },
    });
    expect(withAmountCommission.commissionMinor).toBe(500);
    expect(withAmountCommission.pricingCostMinor).toBe(32_500);
  });

  it("بعد إدخال الأسعار لا يتغير أي رقم عن اليوم — العمولة والخصم كما كانا", () => {
    /* أسعار البيع: شاي 2.286 وقهوة 4.571 ⇒ SP = 10×2.286 + 5×4.571 =
     * 45.715؛ الخصم 10% = 4.572 (roundHalfUp)، والعمولة 10% على أساس
     * الإجمالي من (45.715 − 4.572) = 4.114 ⇒ CT = 32.000 + 4.114 =
     * 36.114 والربح = 41.143 − 36.114 = 5.029. */
    const withPrices = calculatePlanningResult("planning-t6f", {
      ...teaCoffeeInput(),
      groups: [
        { ...totalGroup("g-tea", "شاي", 10_000, 10), sellingPriceMinor: 2_286 },
        { ...totalGroup("g-coffee", "قهوة", 10_000, 5), sellingPriceMinor: 4_571 },
      ],
      discount: { mode: "percent", percentCenti: 1_000 },
      commission: { mode: "percent", percentCenti: 1_000, basis: "order_total" },
    });
    expect(withPrices.sellingTotalMinor).toBe(45_715);
    expect(withPrices.discountMinor).toBe(4_572);
    expect(withPrices.commissionMinor).toBe(4_114);
    expect(withPrices.pricingCostMinor).toBe(36_114);
    expect(withPrices.expectedProfitMinor).toBe(5_029);
  });
});

describe("نق2 (أمر المالك 28/12/2026 — manage-batch-a) — الزيادة على التكلفة فوق 100%", () => {
  it("تكلفة 1.000 وزيادة 200% تعطي 3.000 — ومع عمولة 10% تعطي 3.334 (المساران)", () => {
    expect(suggestSellingPrice(1_000, { kind: "markup", markupPercentCenti: 20_000 })).toBe(3_000);
    expect(suggestSellingPrice(1_000, { kind: "markup", markupPercentCenti: 20_000 }, 1_000)).toBe(3_334);
    /* القيم العادية كما كانت: زيادة 25% من 900 ⇒ 1.125. */
    expect(suggestSellingPrice(900, { kind: "markup", markupPercentCenti: 2_500 })).toBe(1_125);
  });

  it("هامش 100% ما زال مرفوضاً — والنسبة السالبة مرفوضة في الزيادة", () => {
    expect(() => suggestSellingPrice(1_000, { kind: "margin", marginPercentCenti: 10_000 })).toThrow(
      "لا يمكن حساب سعر بهامش 100% أو أكثر",
    );
    expect(() => suggestSellingPrice(1_000, { kind: "markup", markupPercentCenti: -1 })).toThrow(
      "نسبة غير سالبة",
    );
  });

  it("نسبة ضخمة جداً تعطي رسالة الدقة لا خطأ خام — والمقيّد المشترك للخصم والعمولة كما هو", () => {
    /* الناتج يتجاوز الدقة الآمنة — رسالة الدقة الموجودة (منتج النسبة
     * بالتكلفة يفوق الدقة الآمنة فيرجع المحلل null برسالة الدقة). */
    expect(() =>
      suggestSellingPrice(1_000, { kind: "markup", markupPercentCenti: 10_000_000_000_000 }),
    ).toThrow("أكبر من الحد المسموح");
    /* العمولة تبقى على حدها (مقيّد 0–100% لم يُمس — الخصم النسبي مع
     * الأسعار الناقصة صار null بت6 فلا يختبر هنا). */
    expect(() => suggestSellingPrice(1_000, { kind: "markup", markupPercentCenti: 2_500 }, 10_000)).toThrow(
      "لا يمكن حساب سعر بعمولة 100% أو أكثر",
    );
    /* الهامش + العمولة فوق 100% معاً: مقيّد الهامش يرفض أولاً (10_500 ≥
     * 10000 يعطي رفض العمولة قبل الوصول لمجموع الهامش — نستخدم عمولة
     * أقل مع هامش يكملان). */
    expect(() => suggestSellingPrice(1_000, { kind: "margin", marginPercentCenti: 9_000 }, 1_500)).toThrow(
      "لا يمكن حساب سعر بهامش وعمولة يبلغان معاً 100% أو أكثر",
    );
  });
});
