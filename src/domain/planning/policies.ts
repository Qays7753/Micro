/**
 * S10 (UNIT-030/031/032 + SH-14 — أمر b56967d8): حسابات التخطيط النقية.
 *
 * العلاقة الحاكمة بالنواة الواحدة (لا محرك ثانٍ — ACD015/DUP-015):
 *  - جانب التكلفة في T01 يمر كلهًا بالنواة الواحدة `calculateCostSnapshot`
 *    (نواة S09/SH-13) بعد توسيع أساس المجموعات: مكونات الوحدة × تكرارها
 *    مرة واحدة قبل تقريب النواة للبند (SDF-034)، والمستويات على نطاق
 *    الحساب كله مرة واحدة (وقت/تغليف/هدر/توصيل المشروع).
 *  - وضع «الإجمالي للكمية كاملة» يمثل ببند واحد كمية 1 بسعر الإجمالي
 *    الدقيق فيدخل النواة بالمجموع الدقيق نفسه (SDF-002: إجمالي 10.00
 *    لكمية 3 يبقى 1000 minor — حصة الوحدة عرض مشتق لا يعاد ضربه).
 *  - الجوانب التخطيطية (سعر البيع الحر، الخصم/العمولة بأساس معلن،
 *    الإيرادات/المصاريف الإضافية، الربح المتوقع وهامشه) حسابات نقية هنا
 *    فوق ناتج النواة — لا تمس لقطة طلب ولا دفترًا ولا تعاد كتابة تاريخ.
 *  - T02–T05 نقية بالكامل؛ المجهول يظل مجهولًا والمقام الصفري أو المساهمة
 *    غير الموجبة نتيجة غير قابلة للحساب بصدق (لا صفر ولا نسبة ملفقة).
 */
import { calculateCostSnapshot, type CostSnapshot, type MaterialCostItem } from "../costing/index.js";
import { ceilRatio, floorRatio, localDateInAmman, quantityMilliExact, roundHalfUp } from "../shared/index.js";
import type {
  HourValueInput,
  HourValueResult,
  IdeaReviewAnswers,
  IdeaReviewResult,
  InvoiceShareInput,
  InvoiceShareResult,
  PlanningCalculationInput,
  PlanningCalculationResult,
  PlanningGroup,
  PlanningGroupResult,
  PlanningGroupUnitBasis,
  PricingAim,
  SalesQuantityInput,
  SalesQuantityResult,
} from "./types.js";

const JOD_CURRENCY = "JOD" as const;

function assertMinor(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`أدخل ${label} مبلغًا غير سالب.`);
  }
}

function assertPercentCenti(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10000) {
    throw new Error(`أدخل ${label} نسبة بين 0 و100.`);
  }
}

/** نق2 (أمر المالك 28/12/2026 — manage-batch-a): نسبة الزيادة على
 * التكلفة وحدها تُقبل بأي قيمة غير سالبة — الناتج يحرسه حد الدقة
 * الآمنة في المقترح نفسه (النص الحالي برسالته). */
function assertMarkupPercentCenti(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`أدخل ${label} نسبة غير سالبة.`);
  }
}

/** تقريب الكمية الصحيحة لأعلى للوحدة غير القابلة للتجزئة — عبر ceilRatio المشتركة (D-02/A-07). */
function ceilDivPositive(numerator: number, denominator: number): number {
  const ceiling = ceilRatio(numerator, denominator);
  if (ceiling === null) throw new Error("الكمية المطلوبة تتجاوز الدقة الآمنة؛ راجع المدخلات.");
  return ceiling;
}

function validateComponentShape(component: PlanningGroup["unitComponents"][number]): void {
  if (component.quantity !== undefined && (!Number.isFinite(component.quantity) || component.quantity < 0)) {
    throw new Error(`أدخل كمية ${component.name || "المكوّن"} رقمًا غير سالب.`);
  }
  if (component.unitPriceMinor !== undefined) {
    assertMinor(component.unitPriceMinor, `سعر وحدة ${component.name || "المكوّن"}`);
  }
}

function validateGroupIdentity(group: PlanningGroup): void {
  if (!group.id.trim()) throw new Error("أكمل هوية المجموعة قبل الحساب.");
  if (!group.label.trim()) throw new Error("أدخل اسمًا للمجموعة قبل الحساب.");
  if (!Number.isSafeInteger(group.repeatQuantity) || group.repeatQuantity < 1) {
    throw new Error("أدخل تكرار المجموعة رقمًا صحيحًا 1 أو أكثر.");
  }
  if (group.offeringType !== "product" && group.offeringType !== "service") {
    throw new Error("حدد نوع المجموعة: منتج أو خدمة.");
  }
  if (group.costMode !== "details" && group.costMode !== "total") {
    throw new Error("اختر طريقة تكلفة واحدة للمجموعة: تفصيل أو إجمالي.");
  }
}

function validateGroupShape(group: PlanningGroup): void {
  validateGroupIdentity(group);
  if (group.costMode === "total") {
    if (group.totalCostMinor !== null) assertMinor(group.totalCostMinor, "تكلفة الكمية الكاملة");
  } else {
    for (const component of group.unitComponents) validateComponentShape(component);
  }
  if (group.sellingPriceMinor !== null) assertMinor(group.sellingPriceMinor, "سعر بيع الوحدة");
}

/** تكلفة مجموعة واحدة الدقيقة — التفصيل يضرب قبل التقريب لكل بند، والإجمالي أصله المحفوظ.
 *
 * R1-N1 (مراجعة S10): هذا التفصيل *عرضي* لمجموعة واحدة (groupResults) —
 * البدائيّات المشتركة quantityMilliExact/roundHalfUp (من ../shared) هي مالكة
 * التقريب نفسه الذي تستخدمه النواة (materialItemCostMinor في costing)،
 * فالتقريب لا يمكن أن يتباعد؛ والفارق المقصود أن النواة ترفض البند غير
 * الصالح وهنا يُستبعد «غير المحدد بعد» بمعرفة ناقصة. المجاميع الكلية
 * (productsCostMinor وكل ما يُحفظ) من لقطة النواة وحدها لا من هنا. */
function groupCostMinorOf(group: PlanningGroup): number {
  if (group.costMode === "total") {
    /* الإجمالي المعروف هو المصدر نفسه — لا يعاد بناؤه من حصة وحدة معروضة. */
    return group.totalCostMinor ?? 0;
  }
  let total = 0;
  for (const component of group.unitComponents) {
    const name = component.name.trim();
    if (!name || !(component.unitPriceMinor > 0)) continue; /* مسمى بلا سعر: غير محدد بعد — مستبعد لا صفر */
    if (!component.unit.trim()) throw new Error(`أكمل وحدة المكوّن ${name} قبل الحساب.`);
    if (!Number.isFinite(component.quantity) || component.quantity <= 0) {
      throw new Error(`أدخل كمية المكوّن ${name} رقمًا أكبر من صفر.`);
    }
    const expandedMilli = quantityMilliExact(component.quantity * group.repeatQuantity);
    if (expandedMilli === null) {
      throw new Error(`كمية المكوّن ${name} بعد التكرار تتجاوز الدقة الآمنة؛ قلّل الكمية أو التكرار.`);
    }
    const itemCost = roundHalfUp(expandedMilli * component.unitPriceMinor, 1000);
    if (itemCost === null) {
      throw new Error(`تكلفة المكوّن ${name} تتجاوز الدقة الآمنة للأرقام الصحيحة.`);
    }
    total += itemCost;
  }
  return total;
}

/** توسيع المجموعات الفعالة إلى مدخل النواة: تفصيل → مكونات موسعة
 * (الضرب قبل التقريب للبند)، وإجمالي → بند واحد كمية 1 بسعر الإجمالي
 * الدقيق (يحفظ SDF-002 حرفيًا). المسمى بلا سعر يظل «غير محدد بعد» مستبعدًا. */
function expandPlanningGroups(
  activeGroups: readonly PlanningGroup[],
  priceDate: string,
): { materialItems: MaterialCostItem[]; excludedComponentNames: string[]; derivedQuantity: number } {
  const materialItems: MaterialCostItem[] = [];
  const excludedComponentNames: string[] = [];
  let derivedQuantity = 0;
  for (const group of activeGroups) {
    derivedQuantity += group.repeatQuantity;
    if (group.costMode === "total") {
      pushTotalModeItem(group, priceDate, materialItems, excludedComponentNames);
      continue;
    }
    pushExpandedComponents(group, priceDate, materialItems, excludedComponentNames);
  }

  return { materialItems, excludedComponentNames, derivedQuantity };
}

/** وضع الإجمالي: بند واحد كمية 1 بسعر الإجمالي الدقيق — الأصل نفسه (SDF-002). */
function pushTotalModeItem(
  group: PlanningGroup,
  priceDate: string,
  materialItems: MaterialCostItem[],
  excludedComponentNames: string[],
): void {
  /* R2-F3: مجموعة موسومة بوضع الإجمالي بلا إجمالي مُدخل = تكلفتها كلها
   * «غير محدد بعد» — تستبعد بقناة الصدق نفسها (لا صفرًا صامتًا يعلم
   * knowledgeState «مؤكد») مثل المكوّن المسمى بلا سعر حرفيًا. */
  if (group.totalCostMinor === null || group.totalCostMinor <= 0) {
    excludedComponentNames.push(`${group.label.trim()} (إجمالي غير محدد بعد)`);
    return;
  }
  materialItems.push({
    name: group.label.trim(),
    quantity: 1,
    unit: "الكمية الكاملة",
    unitPriceMinor: group.totalCostMinor,
    priceDate,
    source: "user_input",
    confidence: "known",
  });
}

/** وضع التفصيل: مكونات الوحدة تضرب في التكرار قبل التقريب للبند؛
 * والمسمى بلا سعر يظل «غير محدد بعد» مستبعدًا لا صفرًا. */
function pushExpandedComponents(
  group: PlanningGroup,
  priceDate: string,
  materialItems: MaterialCostItem[],
  excludedComponentNames: string[],
): void {
  for (const component of group.unitComponents) {
    const name = component.name.trim();
    if (!name) continue;
    if (!(component.unitPriceMinor > 0)) {
      excludedComponentNames.push(name);
      continue;
    }
    if (!component.unit.trim()) throw new Error(`أكمل وحدة المكوّن ${name} قبل الحساب.`);
    const expanded = component.quantity * group.repeatQuantity;
    if (!Number.isFinite(expanded) || expanded <= 0) {
      throw new Error(`كمية المكوّن ${name} بعد التكرار تتجاوز الدقة الآمنة؛ قلّل الكمية أو التكرار.`);
    }
    materialItems.push({
      name,
      quantity: expanded,
      unit: component.unit.trim(),
      unitPriceMinor: component.unitPriceMinor,
      priceDate,
      source: "user_input",
      confidence: component.confidence,
      ...(component.materialId !== undefined && component.materialId !== null
        ? { materialId: component.materialId }
        : {}),
    });
  }
}

/** خصم واحد اختياري على قيمة المنتجات — مبلغ لا يتجاوز الأصل أو نسبة معلنة.
 *
 * ت6 (أمر المالك 28/12/2026 — live-trial-round1): الأسعار الناقصة لا ترمي
 * — الخصم «غير محسوب بعد» (null) والنسبة والمبلغ سواء (المبلغ يحتاج الأصل
 * لفحص «لا أكبر من الأصل» فلا يتحقق بدونه)؛ لا يُعرض الخصم الناقص صفراً. */
function discountMinorOf(
  discount: NonNullable<PlanningCalculationInput["discount"]>,
  sellingTotal: number | null,
): number | null {
  if (sellingTotal === null) return null;
  if (discount.mode === "amount") {
    assertMinor(discount.amountMinor, "الخصم");
    if (discount.amountMinor > sellingTotal) {
      throw new Error("الخصم أكبر من قيمة المنتجات — لا مبلغ أكبر من الأصل.");
    }
    return discount.amountMinor;
  }
  assertPercentCenti(discount.percentCenti, "الخصم");
  /* R2-F2: فيض الدقة يُغلق بصدق لا صفرًا صامتًا (سياسة القيم الدقيقة). */
  const discountMinor = roundHalfUp(sellingTotal * discount.percentCenti, 10000);
  if (discountMinor === null) throw new Error("نسبة الخصم على هذه القيمة تتجاوز الدقة الآمنة؛ قلّل القيمة.");
  return discountMinor;
}

/** عمولة اختيارية بأساس صريح يختاره المستخدم — تكلفة مرة واحدة.
 *
 * ت6 (أمر المالك 28/12/2026 — live-trial-round1): العمولة النسبية بلا أسعار
 * لا ترمي — «غير محسوبة بعد» (null) فتبقى المعاينة حية وتكلفة الوحدة
 * والمشتركة ظاهرتين؛ العمولة بمبلغ ثابت لا تحتاج أساساً فتُحسب رقمًا. */
function commissionMinorOf(
  commission: NonNullable<PlanningCalculationInput["commission"]>,
  sellingTotal: number | null,
  discountMinor: number | null,
  extrasRevenueMinor: number,
): number | null {
  if (commission.mode === "amount") {
    assertMinor(commission.amountMinor, "العمولة");
    return commission.amountMinor;
  }
  assertPercentCenti(commission.percentCenti, "العمولة");
  /* الخصم null لا يقع إلا مع sellingTotal null (قيد discountMinorOf) —
   * فالوصول هنا مع أسعار يعني خصماً محسوباً؛ الاحتياط صفر لا يكذب. */
  const productsAfterDiscount = sellingTotal === null ? null : sellingTotal - (discountMinor ?? 0);
  const basis =
    commission.basis === "products_after_discount"
      ? productsAfterDiscount
      : productsAfterDiscount === null
        ? null
        : productsAfterDiscount + extrasRevenueMinor;
  if (basis === null) {
    return null;
  }
  /* R2-F2: فيض الدقة يُغلق بصدق لا صفرًا صامتًا. */
  const commissionMinor = roundHalfUp(basis * commission.percentCenti, 10000);
  if (commissionMinor === null)
    throw new Error("نسبة العمولة على هذا الأساس تتجاوز الدقة الآمنة؛ قلّل القيمة.");
  return commissionMinor;
}

/** نتائج المجموعات وقيمة البيع الكاملة — السعر غير المحدد يبقيها null لا صفرًا. */
function planningSellingOf(activeGroups: readonly PlanningGroup[]): {
  groupResults: PlanningGroupResult[];
  sellingTotal: number | null;
} {
  const groupResults: PlanningGroupResult[] = activeGroups.map(group => {
    const groupCost = groupCostMinorOf(group);
    const groupSelling =
      group.sellingPriceMinor === null ? null : group.sellingPriceMinor * group.repeatQuantity;
    return {
      groupId: group.id,
      repeatQuantity: group.repeatQuantity,
      groupCostMinor: groupCost,
      groupSellingMinor: groupSelling,
      groupProfitMinor: groupSelling === null ? null : groupSelling - groupCost,
    };
  });
  const pricesComplete =
    activeGroups.length > 0 && activeGroups.every(group => group.sellingPriceMinor !== null);
  const sellingTotal = pricesComplete
    ? activeGroups.reduce((total, group) => total + (group.sellingPriceMinor ?? 0) * group.repeatQuantity, 0)
    : null;
  return { groupResults, sellingTotal };
}

/** المجاميع النهائية: T = (SP − الخصم) + الإيرادات؛ CT = النواة + العمولة +
 * المصاريف؛ G = T − CT؛ الهامش = G÷T من سعر البيع (null عند T غير المحدد أو ≤0).
 *
 * ت6 (أمر المالك 28/12/2026 — live-trial-round1): العمولة غير المحسوبة
 * (null) تجعل CT مجهولة (null) لا منقوصة منها — لا رقم يدّعي اكتمالها. */
function planningTotalsOf(
  sellingTotal: number | null,
  discountMinor: number | null,
  extrasRevenueMinor: number,
  extrasExpenseMinor: number,
  commissionMinor: number | null,
  snapshot: CostSnapshot,
): {
  productsSelling: number | null;
  expectedTotal: number | null;
  pricingCost: number | null;
  expectedProfit: number | null;
  marginPercentCenti: number | null;
} {
  const productsSelling = sellingTotal === null ? null : sellingTotal - (discountMinor ?? 0);
  const expectedTotal = productsSelling === null ? null : productsSelling + extrasRevenueMinor;
  const pricingCost =
    commissionMinor === null ? null : snapshot.plannedCostMinor + commissionMinor + extrasExpenseMinor;
  const expectedProfit = expectedTotal === null || pricingCost === null ? null : expectedTotal - pricingCost;
  const marginPercentCenti =
    expectedTotal === null || expectedTotal <= 0 || expectedProfit === null
      ? null
      : (roundHalfUp(expectedProfit * 10000, expectedTotal) as number);
  return { productsSelling, expectedTotal, pricingCost, expectedProfit, marginPercentCenti };
}

/** المجموعات الفعالة: الفارغة تمامًا «لم تُدخل بعد» فتُتخطى بمعرفة ناقصة
 * صادقة (B6: «أدخل التكلفة لحساب الربح») لا خطأ تحقق؛ التحقق الكامل يلزم
 * المجموعة ذات المحتوى فقط.
 *
 * R1-F1 (مراجعة S10): تعريف «المجموعة الفارغة» الواحد مصدره هنا حصرًا —
 * * بنية صغرى* يقبلها النوعان (المجال والتخزين) فتستهلكه الواجهة عند حد
 * الحفظ بلا نسخة ثانية: ما يُعرض حسابه = ما يُحفظ = ما يقبل بوابة الاستيراد
 * (التسمية غير الفارغة والتكرار ≥1 لكل مجموعة محفوظة). */
export function isBlankPlanningGroup(group: {
  label: string;
  totalCostMinor: number | null;
  sellingPriceMinor: number | null;
  unitComponents: readonly { name: string }[];
}): boolean {
  return (
    !group.label.trim() &&
    !(group.totalCostMinor !== null && group.totalCostMinor > 0) &&
    !group.sellingPriceMinor &&
    group.unitComponents.every(component => !component.name.trim())
  );
}

function activePlanningGroups(groups: readonly PlanningGroup[]): readonly PlanningGroup[] {
  const active = groups.filter(group => !isBlankPlanningGroup(group));
  const seenGroupIds = new Set<string>();
  for (const group of active) {
    validateGroupShape(group);
    if (seenGroupIds.has(group.id)) throw new Error("هوية المجموعة مكررة — راجع المجموعات.");
    seenGroupIds.add(group.id);
  }
  return active;
}

function validatePlanningLevels(input: PlanningCalculationInput): void {
  assertMinor(input.packagingMinor, "التغليف");
  assertMinor(input.wasteMinor, "الهدر المتوقع");
  assertMinor(input.deliveryMinor, "توصيل المشروع");
  if (input.time === null) return;
  if (input.time.minutes !== null && (!Number.isFinite(input.time.minutes) || input.time.minutes < 0)) {
    throw new Error("أدخل دقائق الوقت رقمًا غير سالب.");
  }
  if (input.time.hourlyRateMinor !== null) {
    assertMinor(input.time.hourlyRateMinor, "أجر الساعة");
  }
}

/** النواة الواحدة — كل جانب التكلفة يمر بها حصرًا (لا محرك ثانٍ). */
function planningKernelSnapshot(
  id: string,
  input: PlanningCalculationInput,
  activeGroups: readonly PlanningGroup[],
  expansion: ReturnType<typeof expandPlanningGroups>,
): CostSnapshot {
  try {
    return calculateCostSnapshot(id, {
      currency: JOD_CURRENCY,
      materialItems: expansion.materialItems,
      time: input.time
        ? {
            minutes: input.time.minutes,
            hourlyRateMinor: input.time.hourlyRateMinor,
            confidence: input.time.confidence,
          }
        : null,
      packagingMinor: input.packagingMinor,
      deliveryMinor: input.deliveryMinor,
      wasteMinor: input.wasteMinor,
      safetyBufferMinor: 0,
      /* لا مجموعات فعالة ⇒ كمية محايدة 1 للعرض (معرفة ناقصة لا خطأ). */
      quantity: Math.max(1, expansion.derivedQuantity),
      createdAt: input.createdAt,
      source: "draft",
    });
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "مدخلات الحساب غير صالحة.");
  }
}

/**
 * T01 — حساب التخطيط الكامل عبر النواة الواحدة.
 *
 * المجاميع: T = (SP − الخصم) + الإيرادات الإضافية؛
 * CT = plannedCost(النواة: مواد+وقت+تغليف+توصيل+هدر) + العمولة + المصاريف الإضافية؛
 * G = T − CT؛ الهامش = G÷T من سعر البيع (percentCenti؛ null عند T غير المحدد أو ≤0).
 */
/** إسقاط T01 الكامل بمرور واحد — النتيجة التخطيطية ولقطة النواة المسطحة
 * من المجموعات الفعالة والتوسيع نفسهما (R1-F1: الإسقاط المسطح للمحفوظ
 * مشتق هنا لا يعاد توسيعه عند التطبيق — مصدر واحد للتوسيع والكمية:
 * ما عُرض حسابه هو ما يُحفظ حرفيًا). */
export function calculatePlanningProjection(
  id: string,
  input: PlanningCalculationInput,
): { result: PlanningCalculationResult; kernelSnapshot: CostSnapshot } {
  if (!id.trim()) throw new Error("أكمل معرّف الحساب قبل التنفيذ.");
  if (input.groups.length === 0) {
    throw new Error("أضف مجموعة واحدة على الأقل قبل الحساب.");
  }
  const activeGroups = activePlanningGroups(input.groups);
  validatePlanningLevels(input);
  const expansion = expandPlanningGroups(activeGroups, localDateInAmman(input.createdAt));
  const snapshot = planningKernelSnapshot(id, input, activeGroups, expansion);
  const { excludedComponentNames } = expansion;

  /* الجوانب التخطيطية فوق ناتج النواة. */
  const { groupResults, sellingTotal } = planningSellingOf(activeGroups);
  const extrasRevenueMinor = sumExtras(input.otherRevenues);
  const extrasExpenseMinor = sumExtras(input.otherExpenses);

  const discountMinor = input.discount === null ? 0 : discountMinorOf(input.discount, sellingTotal);
  const commissionMinor =
    input.commission === null
      ? 0
      : commissionMinorOf(input.commission, sellingTotal, discountMinor, extrasRevenueMinor);

  const { productsSelling, expectedTotal, pricingCost, expectedProfit, marginPercentCenti } =
    planningTotalsOf(
      sellingTotal,
      discountMinor,
      extrasRevenueMinor,
      extrasExpenseMinor,
      commissionMinor,
      snapshot,
    );

  return {
    result: {
      productsCostMinor: snapshot.materialCostMinor,
      productsSellingMinor: productsSelling,
      sellingTotalMinor: sellingTotal,
      discountMinor,
      commissionMinor,
      extrasRevenueMinor,
      extrasExpenseMinor,
      deliveryMinor: input.deliveryMinor,
      expectedTotalMinor: expectedTotal,
      pricingCostMinor: pricingCost,
      expectedProfitMinor: expectedProfit,
      marginPercentCenti,
      unitCostMinor: snapshot.unitCostMinor,
      /* مع1 (أمر المالك 27/12/2026): المشتركة الجاهزة للتوزيع — من لقطة
       * النواة نفسها (الوقت والتغليف والهدر والتوصيل) بلا محرك ثانٍ. */
      sharedCostsMinor:
        snapshot.timeCostMinor + snapshot.packagingMinor + snapshot.deliveryMinor + snapshot.wasteMinor,
      knowledgeState: snapshot.knowledgeState,
      knowledgeGaps: snapshot.knowledgeGaps ?? [],
      excludedComponentNames,
      groupResults,
    },
    kernelSnapshot: snapshot,
  };
}

export function calculatePlanningResult(
  id: string,
  input: PlanningCalculationInput,
): PlanningCalculationResult {
  return calculatePlanningProjection(id, input).result;
}

function sumExtras(rows: readonly { amountMinor: number }[]): number {
  let total = 0;
  for (const row of rows) {
    assertMinor(row.amountMinor, "مبلغ الصف الإضافي");
    total += row.amountMinor;
  }
  return total;
}

/**
 * اقتراح سعر الوحدة الاختياري (مساعدة تسعير بأساس ظاهر لا توليد آلي):
 * مبلغ فوق التكلفة، أو هامش من سعر البيع (cost ÷ (1−m))، أو زيادة على
 * التكلفة (cost × (1+u)) — المقامان مختلفان ولا يخلطان (U031-AC11/AC12).
 *
 * مع2 (أمر المالك 27/12/2026 — السعر المقترح يحسب العمولة): بعمولة نسبية ع
 * من السعر يُطرح مقامها مع مقام الهدف — هامش هـ: السعر = التكلفة ÷ (1−هـ−ع)،
 * وربح كمبلغ أو زيادة: السعر = (التكلفة + الربح المطلوب) ÷ (1−ع)؛ هامش 30%
 * وعمولة 10% من تكلفة 1.250 ⇒ 2.084 (بلا عمولة تبقى كما هي 1.786 — مسار
 * ع=0 لم يُمس). إن كان هـ+ع = 100% أو أكثر، أو ع وحدها 100% أو أكثر: خطأ
 * عربي صريح بلا سعر. التقريب لأعلى في مسارات العمولة (ceilRatio المشتركة).
 */
export function suggestSellingPrice(
  unitCostMinor: number,
  aim: PricingAim,
  commissionPercentCenti = 0,
): number {
  assertMinor(unitCostMinor, "تكلفة الوحدة");
  if (!Number.isSafeInteger(commissionPercentCenti) || commissionPercentCenti < 0) {
    throw new Error("أدخل العمولة نسبة غير سالبة.");
  }
  if (commissionPercentCenti >= 10000) {
    throw new Error("لا يمكن حساب سعر بعمولة 100% أو أكثر — راجع النسبة.");
  }
  if (commissionPercentCenti === 0) {
    return suggestSellingPricePlain(unitCostMinor, aim);
  }
  /* مسارات العمولة النسبية — التقريب لأعلى فلا يأكل العمولةُ الربحَ المطلوب. */
  return suggestSellingPriceCommissioned(
    unitCostMinor,
    aim,
    10000 - commissionPercentCenti,
    commissionPercentCenti,
  );
}

/** مع2: مسار بلا عمولة (ع=0) — التقريب نصف-الأعلى كما كان (لم يُمس). */
function suggestSellingPricePlain(unitCostMinor: number, aim: PricingAim): number {
  switch (aim.kind) {
    case "amount": {
      assertMinor(aim.amountMinor, "المبلغ فوق التكلفة");
      return unitCostMinor + aim.amountMinor;
    }
    case "margin": {
      assertPercentCenti(aim.marginPercentCenti, "هامش الربح من السعر");
      if (aim.marginPercentCenti >= 10000) {
        throw new Error("لا يمكن حساب سعر بهامش 100% أو أكثر — راجع النسبة.");
      }
      const denominator = 10000 - aim.marginPercentCenti;
      const suggested = roundHalfUp(unitCostMinor * 10000, denominator);
      if (suggested === null) {
        throw new Error("السعر المقترح يتجاوز الدقة الآمنة؛ قلّل النسبة.");
      }
      return suggested;
    }
    case "markup": {
      /* نق2 (أمر المالك 28/12/2026 — manage-batch-a): أي نسبة زيادة غير
       * سالبة مقبولة ما دام الناتج ضمن الدقة الآمنة — والمقيّد المشترك
       * (assertPercentCenti) يبقى حارساً للهامش والعمولة والخصم ونسبة
       * المشروع كما هو. */
      assertMarkupPercentCenti(aim.markupPercentCenti, "الزيادة على التكلفة");
      const suggested = roundHalfUp(unitCostMinor * (10000 + aim.markupPercentCenti), 10000);
      if (suggested === null) {
        throw new Error("السعر المقترح يتجاوز الدقة الآمنة؛ قلّل النسبة.");
      }
      return suggested;
    }
  }
}

/** مع2: مسارات العمولة النسبية — المقامات تُطرح منها العمولة والتقريب لأعلى. */
function suggestSellingPriceCommissioned(
  unitCostMinor: number,
  aim: PricingAim,
  netDenominator: number,
  commissionPercentCenti: number,
): number {
  switch (aim.kind) {
    case "amount": {
      assertMinor(aim.amountMinor, "المبلغ فوق التكلفة");
      const suggested = ceilRatio((unitCostMinor + aim.amountMinor) * 10000, netDenominator);
      if (suggested === null) {
        throw new Error("السعر المقترح يتجاوز الدقة الآمنة؛ قلّل النسب.");
      }
      return suggested;
    }
    case "margin": {
      assertPercentCenti(aim.marginPercentCenti, "هامش الربح من السعر");
      if (aim.marginPercentCenti + commissionPercentCenti >= 10000) {
        throw new Error("لا يمكن حساب سعر بهامش وعمولة يبلغان معاً 100% أو أكثر — راجع النسب.");
      }
      const denominator = 10000 - aim.marginPercentCenti - commissionPercentCenti;
      const suggested = ceilRatio(unitCostMinor * 10000, denominator);
      if (suggested === null) {
        throw new Error("السعر المقترح يتجاوز الدقة الآمنة؛ قلّل النسب.");
      }
      return suggested;
    }
    case "markup": {
      /* نق2: نفس التوسيع في مسار العمولة. */
      assertMarkupPercentCenti(aim.markupPercentCenti, "الزيادة على التكلفة");
      const suggested = ceilRatio(unitCostMinor * (10000 + aim.markupPercentCenti), netDenominator);
      if (suggested === null) {
        throw new Error("السعر المقترح يتجاوز الدقة الآمنة؛ قلّل النسب.");
      }
      return suggested;
    }
  }
}

/** مع1 (أمر المالك 27/12/2026 — السعر المقترح لكل منتج وحده): أساس تكلفة
 * الوحدة لكل مجموعة فعالة (لها اسم وتكلفة) على حدة — كانت المساعدة تأخذ
 * متوسط كل المنتجات (تكلفة 10 وتكلفة 1 تعطيان أساساً واحداً 5.5).
 *
 * التوزيع: تكلفة الوحدة = (تكلفة المجموعة + حصتها من المشتركة) ÷ تكرارها،
 * والمشتركة (الوقت والتغليف والهدر والتوصيل — تُمرر مجمعة من لقطة النواة)
 * توزع بنسبة تكلفة المجموعة، وإن كانت كل التكاليف صفراً فبحسب التكرار.
 * مجموع الحصص يساوي المشتركة حرفياً — تخصيص الفرق الأرضي المتسلسل: حصة i
 * = أرضية(س·م_تراكمي(≤i)/م) − أرضية(س·م_تراكمي(<i)/م) فالمجموع يتطابق
 * بالتسلسل، والفرق التقريب على آخر مجموعة. القسمة على التكرار تقرب لأعلى
 * (ceilRatio المشتركة — D-02/A-07). */
export function perGroupUnitCostBases(
  input: PlanningCalculationInput,
  sharedMinor: number,
): PlanningGroupUnitBasis[] {
  if (!Number.isSafeInteger(sharedMinor) || sharedMinor < 0) {
    throw new Error("أدخل التكاليف المشتركة مبلغًا غير سالب.");
  }
  const activeGroups = activePlanningGroups(input.groups);
  if (activeGroups.length === 0) return [];
  const costs = activeGroups.map(group => groupCostMinorOf(group));
  const totalCost = costs.reduce((total, cost) => total + cost, 0);
  /* كل التكاليف صفر ⇒ الأوزان تكرارات المجموعات (وإلا فتكاليفها). */
  const weights = totalCost === 0 ? activeGroups.map(group => group.repeatQuantity) : costs;
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  const shares = new Array<number>(activeGroups.length).fill(0);
  if (sharedMinor > 0 && totalWeight > 0) {
    let cumulative = 0;
    let floorBefore = 0;
    for (let index = 0; index < activeGroups.length - 1; index++) {
      cumulative += weights[index] ?? 0;
      /* D-02/A-07: الأرضية عبر floorRatio المشتركة لا Math.floor خام —
       * وفيض الدقة يُغلق بصدق لا بنتيجة عائمة صامتة (R2-F2). */
      const floorNow = floorRatio(sharedMinor * cumulative, totalWeight);
      if (floorNow === null) {
        throw new Error("توزيع التكاليف المشتركة يتجاوز الدقة الآمنة؛ قلّل القيم.");
      }
      shares[index] = floorNow - floorBefore;
      floorBefore = floorNow;
    }
    /* آخر مجموعة تحمل فرق التقريب — المجموع يساوي المشتركة حرفياً. */
    shares[activeGroups.length - 1] = sharedMinor - floorBefore;
  }
  return activeGroups.map((group, index) => ({
    /* م2 (أمر المالك 28/12/2026 — live-trial-round1): المعرّف مع الاسم —
     * مجموعتان بالاسم نفسه سطران بمفتاحين مختلفين. */
    groupId: group.id,
    label: group.label.trim(),
    unitCostMinor: ceilDivPositive((costs[index] ?? 0) + (shares[index] ?? 0), group.repeatQuantity),
  }));
}

/** T02 — قيمة ساعة العمل التقديرية: المقابل ÷ (الأيام × ساعات اليوم المنتجة). */
export function calculateHourValue(input: HourValueInput): HourValueResult {
  assertMinor(input.monthlyCompensationMinor, "مقابل عملك في الشهر");
  if (
    !Number.isSafeInteger(input.workDaysPerMonth) ||
    input.workDaysPerMonth < 1 ||
    input.workDaysPerMonth > 31
  ) {
    throw new Error("أدخل أيام العمل في الشهر رقمًا صحيحًا بين 1 و31.");
  }
  const hoursMilli = quantityMilliExact(input.productiveHoursPerDay);
  if (hoursMilli === null || hoursMilli <= 0 || input.productiveHoursPerDay > 24) {
    throw new Error("أدخل ساعات العمل المنتج اليومية رقمًا أكبر من صفر وحتى 24.");
  }
  const monthlyHoursMilli = hoursMilli * input.workDaysPerMonth;
  const hourValueMinor = roundHalfUp(input.monthlyCompensationMinor * 1000, monthlyHoursMilli);
  if (hourValueMinor === null) {
    throw new Error("قيمة الساعة تتجاوز الدقة الآمنة؛ راجع المدخلات.");
  }
  return {
    monthlyHours: input.workDaysPerMonth * input.productiveHoursPerDay,
    hourValueMinor,
  };
}

/** T03 — كمية البيع المطلوبة: مساهمة موجبة تقسم المصاريف الثابتة (+ الهدف) وتقرب لأعلى. */
export function calculateSalesQuantity(input: SalesQuantityInput): SalesQuantityResult {
  if (!input.periodLabel.trim()) throw new Error("حدد الفترة التي تخصها الأرقام.");
  if (!Number.isSafeInteger(input.unitSellingPriceMinor) || input.unitSellingPriceMinor <= 0) {
    throw new Error("أدخل سعر بيع الوحدة مبلغًا أكبر من صفر.");
  }
  assertMinor(input.unitVariableCostMinor, "تكلفة كل وحدة");
  assertMinor(input.fixedExpensesMinor, "مصاريف الفترة الثابتة");
  if (input.targetProfitMinor !== null) assertMinor(input.targetProfitMinor, "الربح الإضافي المستهدف");

  const contribution = input.unitSellingPriceMinor - input.unitVariableCostMinor;
  if (contribution <= 0) {
    return { computable: false, reason: "non_positive_contribution" };
  }
  const coverageQuantity =
    input.fixedExpensesMinor === 0 ? 0 : ceilDivPositive(input.fixedExpensesMinor, contribution);
  /* التقريب لأعلى فعلًا = القيمة المقربة تجاوزت الأصل (قسمة غير معدومة). */
  const coverageRoundedUp =
    input.fixedExpensesMinor > 0 && coverageQuantity * contribution > input.fixedExpensesMinor;
  let targetQuantity: number | null = null;
  let targetRoundedUp = false;
  if (input.targetProfitMinor !== null) {
    const goal = input.fixedExpensesMinor + input.targetProfitMinor;
    targetQuantity = goal === 0 ? 0 : ceilDivPositive(goal, contribution);
    targetRoundedUp = goal > 0 && targetQuantity * contribution > goal;
  }
  return {
    computable: true,
    unitContributionMinor: contribution,
    coverageQuantity,
    targetQuantity,
    coverageRoundedUp,
    targetRoundedUp,
  };
}

/** T04 — نصيب المشروع التقديري من فاتورة مشتركة بأساس صريح يختاره المستخدم. */
export function calculateInvoiceShare(input: InvoiceShareInput): InvoiceShareResult {
  assertMinor(input.billTotalMinor, "قيمة الفاتورة");
  if (input.method === "percent") {
    assertPercentCenti(input.percentCenti, "نسبة المشروع");
    /* R2-F2: فيض الدقة يُغلق بصدق لا صفرًا صامتًا. */
    const percentShare = roundHalfUp(input.billTotalMinor * input.percentCenti, 10000);
    if (percentShare === null) throw new Error("النسبة على هذه الفاتورة تتجاوز الدقة الآمنة؛ قلّل القيمة.");
    const shareMinor = percentShare;
    return {
      shareMinor,
      remainingMinor: input.billTotalMinor - shareMinor,
      basis: { kind: "percent", billTotalMinor: input.billTotalMinor, percentCenti: input.percentCenti },
    };
  }
  const totalUsageMilli = quantityMilliExact(input.totalUsage);
  if (totalUsageMilli === null || totalUsageMilli <= 0) {
    throw new Error("أدخل إجمالي الاستخدام رقمًا أكبر من صفر.");
  }
  const projectUsageMilli = quantityMilliExact(input.projectUsage);
  if (projectUsageMilli === null || projectUsageMilli < 0 || projectUsageMilli > totalUsageMilli) {
    throw new Error("أدخل استخدام المشروع بين صفر وإجمالي الاستخدام وبالوحدة نفسها.");
  }
  /* R2-F2: فيض الدقة يُغلق بصدق لا صفرًا صامتًا. */
  const usageShare = roundHalfUp(input.billTotalMinor * projectUsageMilli, totalUsageMilli);
  if (usageShare === null)
    throw new Error("حصة الاستخدام على هذه الفاتورة تتجاوز الدقة الآمنة؛ قلّل القيمة.");
  const shareMinor = usageShare;
  return {
    shareMinor,
    remainingMinor: input.billTotalMinor - shareMinor,
    basis: {
      kind: "usage",
      billTotalMinor: input.billTotalMinor,
      projectUsage: input.projectUsage,
      totalUsage: input.totalUsage,
    },
  };
}

/** T05 — أسئلة فحص الفكرة الخمسة بالترتيب المعتمد. */
export const IDEA_REVIEW_QUESTIONS = {
  whatToSell: "ماذا ستبيع أو تقدم؟",
  whoBuys: "من سيشتري؟",
  costAndPrice: "كم تتوقع تكلفة الوحدة وسعرها؟",
  firstCustomerReach: "كيف ستصل لأول عميل؟",
  whatToVerify: "ما الذي تحتاج التأكد منه قبل البدء؟",
} as const;

/** T05 — مراجعة أولية بثلاثة أقسام: ما حددته / ما يحتاج توضيحًا / خطوتك التالية — بلا درجة ولا حكم جدوى. */
export function reviewIdea(answers: IdeaReviewAnswers): IdeaReviewResult {
  const entries: { key: keyof typeof IDEA_REVIEW_QUESTIONS; question: string; answer: string | null }[] = [
    { key: "whatToSell", question: IDEA_REVIEW_QUESTIONS.whatToSell, answer: answers.whatToSell },
    { key: "whoBuys", question: IDEA_REVIEW_QUESTIONS.whoBuys, answer: answers.whoBuys },
    { key: "costAndPrice", question: IDEA_REVIEW_QUESTIONS.costAndPrice, answer: answers.costAndPrice },
    {
      key: "firstCustomerReach",
      question: IDEA_REVIEW_QUESTIONS.firstCustomerReach,
      answer: answers.firstCustomerReach,
    },
    { key: "whatToVerify", question: IDEA_REVIEW_QUESTIONS.whatToVerify, answer: answers.whatToVerify },
  ];
  const defined = entries
    .filter(entry => typeof entry.answer === "string" && entry.answer.trim().length > 0)
    .map(entry => ({ question: entry.question, answer: (entry.answer as string).trim() }));
  const needsClarification = entries
    .filter(entry => !(typeof entry.answer === "string" && entry.answer.trim().length > 0))
    .map(entry => entry.question);

  let nextStep: string;
  if (defined.length === 0) {
    nextStep = `أجب عن سؤال واحد الآن — ابدأ بـ«${IDEA_REVIEW_QUESTIONS.whatToSell}»`;
  } else if (answers.whoBuys === null || answers.firstCustomerReach === null) {
    nextStep = "اسأل عميلًا محتملًا عن رأيه في ما تخطط لتقديمه";
  } else if (answers.costAndPrice === null) {
    nextStep = "احسب تكلفة أول نموذج بالأرقام في حاسبة التكلفة والتسعير";
  } else if (answers.whatToVerify === null) {
    nextStep = "حدد أصغر معلومة تحتاج التأكد منها قبل أول التزام مالي";
  } else {
    nextStep = "جرّب حساب تكلفة أول نسخة فعلية وقارنها بتقديرك الحالي";
  }
  return { defined, needsClarification, nextStep };
}
