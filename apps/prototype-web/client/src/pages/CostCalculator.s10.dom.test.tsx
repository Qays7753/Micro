/** @vitest-environment jsdom */
/* S10 (UNIT-031/032 T01 — أمر b56967d8): رحلات DOM لحاسبة التخطيط — سيناريو
 * قبول المرحلة: صندوق بمكونات الوحدة يتكرر 10 بسعر بيع 10 ⇒ ربح متوقع 30
 * وهامش 30٪ من سعر البيع «بحسب التكاليف المدرجة»؛ حفظ/فتح/تحديث/نسخة/حذف
 * بهوية ثابتة وبلا أي أثر أعمال؛ والمجهول لا يصير صفرًا (مكوّن بلا سعر
 * «غير محدد بعد»)؛ وحساب سابق يفتح بنطاقه الأصلي بلا إعادة تفسير. */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { createPlanningCalculatorHarness } from "@/application/estimates/planningCalculatorTestHarness";
import type { CostEstimateService } from "@/application/estimates/costEstimateService";
import { UnsavedChangesProvider } from "@/components/forms/UnsavedChangesGuard";
import CostCalculator from "./CostCalculator";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
}));

const wouterMocks = vi.hoisted(() => ({ navigate: vi.fn(), location: "/tools/calculator" }));
const searchState = vi.hoisted(() => ({ search: "" }));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => searchState.search,
  Redirect: ({ to }: { to: string }) => {
    void to;
    return null;
  },
  Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
}));

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const NOW = "2026-10-31T09:00:00.000Z";

type PlanningCalculatorHarness = ReturnType<typeof createPlanningCalculatorHarness>;

function renderCalculator(harness: PlanningCalculatorHarness): CostEstimateService {
  /* نفس مخزن الجلسة وخدمتيه — الصفحة تقرأ/تكتب ما يتحقق منه الاختبار
   * حرفيًا (رحلة كاملة عبر الحد الحقيقي لا كعبًا منفصلًا). */
  mockedUsePrototypeServices.mockReturnValue({
    costEstimates: harness.costEstimates,
    planningCalculations: harness.planningCalculations,
    dataVersion: 0,
    notifyDataChanged: vi.fn(),
  } as unknown as ReturnType<typeof usePrototypeServices>);
  render(
    <UnsavedChangesProvider navigate={() => undefined}>
      <CostCalculator />
    </UnsavedChangesProvider>,
  );
  return harness.costEstimates;
}

/** كتابة قيمة حقل رقمي داخل صفحة الحاسبة — الإدخال القانوني للأرقام. */
async function typeInto(label: string | RegExp, text: string) {
  const user = userEvent.setup();
  const field = await screen.findByLabelText(label);
  await user.clear(field);
  await user.type(field, text);
  fireEvent.blur(field);
}

describe("S10 T01 planning calculator DOM journeys", () => {
  beforeEach(() => {
    searchState.search = "";
    wouterMocks.location = "/tools/calculator";
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("رحلة المالك: مكونات وحدة ×10 وسعر 10 ⇒ ربح متوقع 30 وهامش 30٪ — بلا أي أثر أعمال", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);

    await typeInto("اسم المنتج أو الخدمة 1", "صندوق هدايا");
    await typeInto("المكوّن 1", "صندوق خشب");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "2");
    const addComponent = screen.getByRole("button", { name: "أضف مكوّنًا للوحدة" });
    await userEvent.click(addComponent);
    await typeInto("المكوّن 2", "شوكولاتة");
    await typeInto("كمية المكوّن 2 للمجموعة 1", "2");
    await typeInto("سعر وحدة المكوّن 2 للمجموعة 1", "0.5");
    await userEvent.click(screen.getByRole("button", { name: "أضف مكوّنًا للوحدة" }));
    await typeInto("المكوّن 3", "لعبة");
    await typeInto("سعر وحدة المكوّن 3 للمجموعة 1", "3");
    await userEvent.click(screen.getByRole("button", { name: "أضف مكوّنًا للوحدة" }));
    await typeInto("المكوّن 4", "وردة");
    await typeInto("سعر وحدة المكوّن 4 للمجموعة 1", "1");
    await typeInto("كمية المجموعة 1", "10");
    await typeInto("سعر بيع الوحدة للمجموعة 1", "10");

    const result = await screen.findByText(/ربح متوقع/);
    expect(result.textContent).toContain("30.000");
    /* الهامش من سعر البيع — النسبة المئوية العربية معزولة bdi داخل النتيجة. */
    expect(result.textContent).toContain("30٪ من سعر البيع");
    /* تكلفة التسعير 70 (7.000 للوحدة) عبر النواة الواحدة. */
    expect(screen.getByText(/تكلفة التسعير:/).textContent).toContain("70.000");

    /* الحكم الحاسم: المعاينة نقية. M6.1 (المرحلة ٦ — جرد الحذف): لا عائلات
     * أعمال في المخزن المحلي أصلًا — اللقطة الباقية (عدا الهوية) فارغة. */
    const estimates = await harness.store.listCostEstimates();
    expect(estimates.ok && estimates.value).toHaveLength(0);
    const snapshot = await harness.store.readSnapshot();
    if (snapshot.ok) {
      expect(snapshot.value.costEstimates ?? []).toHaveLength(0);
      expect(snapshot.value.commandReceipts ?? []).toHaveLength(0);
    }
  });

  it("مكوّن مسمى بلا سعر يظل «غير محدد بعد» مستبعدًا — لا صفر مضلل", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);
    await typeInto("اسم المنتج أو الخدمة 1", "صندوق");
    await typeInto("المكوّن 1", "خشب");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "2");
    const addComponent = screen.getByRole("button", { name: "أضف مكوّنًا للوحدة" });
    await userEvent.click(addComponent);
    await typeInto("المكوّن 2", "شريط ساتان");
    /* لا سعر للمكوّن الثاني — يبقى غير محدد بعد. */
    await screen.findByText(/لعدم تحديد سعره/);
    expect(screen.getByText(/شريط ساتان/).textContent).toContain("شريط ساتان");
  });

  it("حفظ الحساب ثم فتحه من «حساباتي المحفوظة» يعيد مدخلاته — والتحديث يحدث السجل نفسه", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    const service = harness.costEstimates;
    renderCalculator(harness);

    await typeInto(/عنوان الحساب/, "صندوق هدايا");
    await typeInto("اسم المنتج أو الخدمة 1", "صندوق هدايا");
    await typeInto("المكوّن 1", "خشب");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "2");
    await typeInto("سعر بيع الوحدة للمجموعة 1", "10");

    const saveButton = await screen.findByRole("button", { name: "احفظ الحساب" });
    await userEvent.click(saveButton);
    await screen.findByText(/حُفظ الحساب، ويمكنك العودة إليه لاحقاً/);

    /* «حساباتي المحفوظة» تظهر داخل الحاسبة عند وجود محفوظ. */
    const savedRow = await screen.findByTestId("saved-calculation-row");
    expect(savedRow.textContent).toContain("صندوق هدايا");

    /* الفتح من القائمة يعيد المدخلات في المحرر نفسه (لا محرر ثانٍ). */
    await userEvent.click(within(savedRow).getByRole("button", { name: "صندوق هدايا" }));
    await waitFor(() => {
      expect((screen.getByLabelText("اسم المنتج أو الخدمة 1") as HTMLInputElement).value).toBe("صندوق هدايا");
      /* ق7 (27/12/2026): صدى المبلغ بثلاث منازل (فلس). */
      expect((screen.getByLabelText("سعر بيع الوحدة للمجموعة 1") as HTMLInputElement).value).toBe("10.000");
    });
    /* وضع التعديل: الزر «احفظ التعديلات» و«احفظ نسخة جديدة». */
    expect(screen.getByRole("button", { name: /احفظ التعديلات/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /احفظ نسخة جديدة/ })).toBeTruthy();

    /* التحديث يحدث السجل نفسه — لا ثاني. */
    await typeInto("سعر بيع الوحدة للمجموعة 1", "12");
    await userEvent.click(screen.getByRole("button", { name: /احفظ التعديلات/ }));
    await screen.findByText(/حُفظت التعديلات/);
    const list = await service.list();
    if (!list.ok) throw new Error(list.message);
    expect(list.value).toHaveLength(1);
    /* سعر 12 د للوحدة بتكرار 1 ⇒ قيمة البيع 12000 فلس (ق7: ×1000) في
     * السجل نفسه. */
    expect(list.value[0]?.planning?.savedResult.sellingTotalMinor).toBe(12_000);

    /* صفر أثر أعمال بعد الحفظ والتحديث. M6.1 (المرحلة ٦ — جرد الحذف): لا
     * عائلات أعمال في المخزن المحلي أصلًا — الحساب المحفوظ هو الوحيد فوق
     * الهوية، وعائلات اللقطة الأخرى كما كانت. */
    const snapshot = await harness.store.readSnapshot();
    if (snapshot.ok) {
      expect(snapshot.value.costEstimates ?? []).toHaveLength(1);
      expect(snapshot.value.commandReceipts ?? []).toHaveLength(0);
    }
  });

  it("حفظ نسخة صريح ينشئ هوية جديدة ويبقي الأصل", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    const service = harness.costEstimates;
    renderCalculator(harness);
    await typeInto(/عنوان الحساب/, "صندوق");
    await typeInto("اسم المنتج أو الخدمة 1", "صندوق");
    await typeInto("المكوّن 1", "خشب");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "2");
    await typeInto("سعر بيع الوحدة للمجموعة 1", "10");
    await userEvent.click(await screen.findByRole("button", { name: "احفظ الحساب" }));
    await screen.findByText(/حُفظ الحساب، ويمكنك العودة إليه لاحقاً/);
    await userEvent.click(screen.getByRole("button", { name: /احفظ نسخة جديدة/ }));
    await screen.findByText(/حُفظت نسخة جديدة/);
    const list = await service.list();
    if (!list.ok) throw new Error(list.message);
    expect(list.value).toHaveLength(2);
  });

  it("حذف حساب محفوظ بتأكيد يحذفه وحده — ولا يمس طلبًا ولا منتجًا", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    const service = harness.costEstimates;
    renderCalculator(harness);
    await typeInto(/عنوان الحساب/, "صندوق");
    await typeInto("اسم المنتج أو الخدمة 1", "صندوق");
    await typeInto("المكوّن 1", "خشب");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "2");
    await userEvent.click(await screen.findByRole("button", { name: "احفظ الحساب" }));
    await screen.findByText(/حُفظ الحساب، ويمكنك العودة إليه لاحقاً/);

    const row = screen.getByTestId("saved-calculation-row");
    await userEvent.click(within(row).getByRole("button", { name: /حذف حساب/ }));
    const confirmText = await screen.findByText(/احذف «صندوق» نهائيًا؟/);
    expect(confirmText.textContent).toContain("لن تتأثر الطلبات أو المنتجات أو السجلات المالية");
    await userEvent.click(within(row).getByRole("button", { name: "احذفه" }));
    await waitFor(async () => {
      const list = await service.list();
      expect(list.ok && list.value).toHaveLength(0);
    });
    /* حذف آخر محفوظ يخفي مدخل المحفوظات. */
    await waitFor(() => {
      expect(screen.queryByTestId("saved-calculation-row")).toBeNull();
    });
  });

  it("تقدير قديم (بلا حقل تخطيط) يفتح في محرره التوافقي بنطاقه — بلا إعادة تفسير، وق7: القرش يُقرأ فلساً", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    const service = harness.costEstimates;
    /* ق7 (أمر المالك 27/12/2026): سجل ما قبل ق7 يُزرع في المخزن مباشرة —
     * مبالغ بالقرش (×100) وبلا علامة moneyScale — كما خُزن فعلاً قبل
     * التغيير (وحدة سعر 12.50 = 1250 قرشاً). */
    const seeded = await harness.store.saveCostEstimate({
      id: "estimate-legacy-q7",
      title: "تقدير قديم",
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
    });
    if (!seeded.ok) throw new Error(seeded.message);

    /* القبول: تقدير محفوظ قبل التغيير بسعر 12.50 يفتح 12.500 — القراءة
     * تضرب بـ10 مرة واحدة (بلا كتابة للمخزن). */
    const opened = await service.get("estimate-legacy-q7");
    expect(opened.ok && opened.value?.materialItems[0]?.unitPriceMinor).toBe(12_500);
    /* ونتيجته كما كانت: 30.00 قرشاً ← 30.000 فلساً — القيمة نفسها. */
    expect(opened.ok && opened.value?.plannedCostMinor).toBe(30_000);
    /* المخزن نفسه لم يُمس: القيمة الأصلية 1250 كما زُرعت. */
    const raw = await harness.store.getCostEstimate("estimate-legacy-q7");
    expect(raw.ok && raw.value?.materialItems[0]?.unitPriceMinor).toBe(1250);
    expect(raw.ok && raw.value?.moneyScale).toBeUndefined();
    /* وفتحه مرتين لا يغيّره: القراءة الثانية تعطي النتيجة نفسها. */
    const openedAgain = await service.get("estimate-legacy-q7");
    expect(openedAgain.ok && openedAgain.value?.materialItems[0]?.unitPriceMinor).toBe(12_500);

    searchState.search = "?estimate=estimate-legacy-q7";
    renderCalculator(harness);
    /* إشعار الحساب السابق + حقول النموذج الأصلي كما حفظت (مواد الدفعة وعدد القطع). */
    await screen.findByText(/حساب سابق بنموذج ما قبل/);
    expect((screen.getByLabelText("عدد القطع الناتجة") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("كمية المادة 1") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("سعر وحدة المادة 1") as HTMLInputElement).value).toBe("12.500");
    /* لا مدخل «حفظ نسخة» في الوضع القديم — تحديث السجل نفسه فقط. */
    expect(screen.queryByRole("button", { name: /احفظ نسخة جديدة/ })).toBeNull();
  });

  it("رابط حساب محذوف يفتح الحاسبة فارغة برسالة صادقة ولا يغير شيئًا", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    searchState.search = "?estimate=estimate-gone";
    renderCalculator(harness);
    await screen.findByText(/لم يُعثر على الحساب، وقد يكون محذوفاً/);
  });

  it("مساعدة اقتراح السعر: تكلفة 9 وهامش 25٪ ⇒ 12؛ وزيادة 25٪ ⇒ 11.25 (U031-AC11)", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);
    await typeInto("اسم المنتج أو الخدمة 1", "خدمة تنظيم");
    await typeInto("المكوّن 1", "جهد");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "9");

    /* فتح طبقة المساعدة وتجربة الهامش. */
    fireEvent.click(screen.getByText("ساعدني في تحديد السعر"));
    const basisSelect = await screen.findByLabelText("أساس الاقتراح");
    await userEvent.selectOptions(basisSelect, "margin");
    await typeInto("قيمة هدف التسعير", "25");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const marginSuggestion = await screen.findByText(/سعر مقترح/);
    expect(marginSuggestion.textContent).toContain("12.000");
    expect(marginSuggestion.textContent).toContain("هامش 25");

    await userEvent.selectOptions(basisSelect, "markup");
    await typeInto("قيمة هدف التسعير", "25");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const markupSuggestion = await screen.findByText(/سعر مقترح/);
    expect(markupSuggestion.textContent).toContain("11.250");
    expect(markupSuggestion.textContent).toContain("زيادة 25");
  });

  it("R5: اقتراح «مبلغ فوق التكلفة» لقطة لحظته — تعديل المدخلات بعده لا يغيّر أرقامه المعروضة", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);
    await typeInto("اسم المنتج أو الخدمة 1", "خدمة تنظيم");
    await typeInto("المكوّن 1", "جهد");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "9");

    /* أساس المبلغ: تكلفة 9 + مبلغ 3 ⇒ سعر مقترح 12. */
    fireEvent.click(screen.getByText("ساعدني في تحديد السعر"));
    const basisSelect = await screen.findByLabelText("أساس الاقتراح");
    await userEvent.selectOptions(basisSelect, "amount");
    await typeInto("قيمة هدف التسعير", "3");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const suggestion = await screen.findByText(/سعر مقترح/);
    expect(suggestion.textContent).toContain("9.000");
    expect(suggestion.textContent).toContain("3.000");
    expect(suggestion.textContent).toContain("12.000");

    /* تعديل سعر المكون بعد الاقتراح — الرسالة لقطة لحظة حسابها: تبقى
     * تكلفة 9 لا تتبع القراءة الحية 5 (وإلا لصارت 5+3=8≠12 تناقضًا). */
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "5");
    const frozenSuggestion = screen.getByText(/سعر مقترح/);
    expect(frozenSuggestion.textContent).toContain("9.000");
    expect(frozenSuggestion.textContent).toContain("12.000");
    expect(frozenSuggestion.textContent).not.toContain("5.000");
  });

  it("R5: الخدمة الكسولة بعد الإقلاع — حالة «جارٍ تجهيز الحاسبة» الصادقة والحفظ معطل", async () => {
    /* الخدمة null (نمط assets/loans قبل اكتمال التحميل الديناميكي) — لا
     * نتيجة مزيفة ولا حفظ؛ إعلان تجهيز صادق ثم استئناف طبيعي عند جاهزيتها. */
    const harness = createPlanningCalculatorHarness(() => NOW);
    mockedUsePrototypeServices.mockReturnValue({
      costEstimates: harness.costEstimates,
      planningCalculations: null,
      dataVersion: 0,
      notifyDataChanged: vi.fn(),
    } as unknown as ReturnType<typeof usePrototypeServices>);
    render(
      <UnsavedChangesProvider navigate={() => undefined}>
        <CostCalculator />
      </UnsavedChangesProvider>,
    );
    await screen.findByRole("heading", { name: "حاسبة التكلفة والتسعير" });
    expect(await screen.findByText("جارٍ تجهيز الحاسبة…")).toBeTruthy();
    /* زر الحفظ حاضر لكنه معطل — لا حفظ فوق خدمة لم تجهز بعد. */
    const saveButton = screen.getByRole("button", { name: /احفظ الحساب/ });
    expect((saveButton as HTMLButtonElement).disabled).toBe(true);
    /* المخزن لم يُمس — صفر تقديرات. */
    const list = await harness.costEstimates.list();
    expect(list.ok && list.value).toHaveLength(0);
  });

  it("مع1 (أمر المالك 27/12/2026): منتجان 10 و1 بلا مشتركة ⇒ أساسان 10.000 و1.000 — لا متوسط 5.5 يجمعهما", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);

    /* المجموعة الأولى: منتج غالٍ بتكلفة وحدة 10. */
    await typeInto("اسم المنتج أو الخدمة 1", "منتج غالٍ");
    await typeInto("المكوّن 1", "خشب");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "10");

    /* المجموعة الثانية: منتج رخيص بتكلفة وحدة 1. */
    await userEvent.click(screen.getByRole("button", { name: /أضف منتجًا أو خدمة أخرى/ }));
    const secondGroup = screen.getByTestId("planning-group-2");
    await userEvent.clear(within(secondGroup).getByLabelText("اسم المنتج أو الخدمة 2"));
    await userEvent.type(within(secondGroup).getByLabelText("اسم المنتج أو الخدمة 2"), "منتج رخيص");
    const secondName = within(secondGroup).getByLabelText("المكوّن 1");
    await userEvent.clear(secondName);
    await userEvent.type(secondName, "ورق");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 2", "1");

    /* مبلغ 2 فوق التكلفة: أساسان منفصلان وسعران مختلفان. */
    fireEvent.click(screen.getByText("ساعدني في تحديد السعر"));
    const basisSelect = await screen.findByLabelText("أساس الاقتراح");
    await userEvent.selectOptions(basisSelect, "amount");
    await typeInto("قيمة هدف التسعير", "2");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));

    const suggestions = await screen.findAllByText(/سعر مقترح/);
    expect(suggestions).toHaveLength(2);
    const expensive = suggestions.find(line => line.textContent?.includes("منتج غالٍ"));
    const cheap = suggestions.find(line => line.textContent?.includes("منتج رخيص"));
    expect(expensive?.textContent).toContain("10.000");
    expect(expensive?.textContent).toContain("12.000");
    expect(cheap?.textContent).toContain("1.000");
    expect(cheap?.textContent).toContain("3.000");
    /* المتوسط القديم 5.500 اختفى — لا سطر يحمله. */
    for (const line of suggestions) {
      expect(line.textContent).not.toContain("5.500");
    }
  });

  it("مع2 (أمر المالك 27/12/2026): هامش 30% وعمولة 10% من تكلفة 1.250 ⇒ 2.084 — وبلا عمولة 1.786 كما اليوم", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);

    /* مجموعة واحدة بتكلفة وحدة 1.250 و سعر بيع (العمولة النسبية تشترط أساساً
     * معلناً في المعاينة — سعر البيع يفي). */
    await typeInto("اسم المنتج أو الخدمة 1", "خدمة تنظيم");
    await typeInto("المكوّن 1", "جهد");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "1.25");
    await typeInto("سعر بيع الوحدة للمجموعة 1", "2");

    /* تفعيل العمولة النسبية 10%. */
    await userEvent.selectOptions(screen.getByLabelText("هل تريد احتساب عمولة؟"), "yes");
    await userEvent.selectOptions(screen.getByLabelText("طريقة العمولة"), "percent");
    await typeInto("قيمة العمولة", "10");

    /* هامش 30% مع العمولة: 1.250 ÷ (1 − 0.30 − 0.10) = 2.0833 ⇒ 2.084. */
    fireEvent.click(screen.getByText("ساعدني في تحديد السعر"));
    const basisSelect = await screen.findByLabelText("أساس الاقتراح");
    await userEvent.selectOptions(basisSelect, "margin");
    await typeInto("قيمة هدف التسعير", "30");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const withCommission = await screen.findByText(/سعر مقترح/);
    expect(withCommission.textContent).toContain("2.084");
    /* السطر يذكر العمولة وصيغتها. */
    expect(withCommission.textContent).toContain("عمولة 10");
    expect(withCommission.textContent).toContain("الهامش − العمولة");

    /* بلا عمولة: 1.786 كما اليوم — البوابة القديمة نفسها. */
    await userEvent.selectOptions(screen.getByLabelText("هل تريد احتساب عمولة؟"), "no");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const withoutCommission = await screen.findByText(/سعر مقترح/);
    expect(withoutCommission.textContent).toContain("1.786");
    expect(withoutCommission.textContent).not.toContain("عمولة");
  });

  it("نق2 (أمر المالك 28/12/2026 — manage-batch-a): زيادة 200% تعطي 3.000 ومع عمولة 10% تعطي 3.334 — وهامش 100% مرفوض", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);
    /* تكلفة وحدة 1.000 (مكون واحد بسعر 1). */
    await typeInto("اسم المنتج أو الخدمة 1", "خدمة");
    await typeInto("المكوّن 1", "جهد");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "1");

    /* زيادة 200%: 1.000 × 3 = 3.000. */
    fireEvent.click(screen.getByText("ساعدني في تحديد السعر"));
    const basisSelect = await screen.findByLabelText("أساس الاقتراح");
    await userEvent.selectOptions(basisSelect, "markup");
    await typeInto("قيمة هدف التسعير", "200");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const plain = await screen.findByText(/سعر مقترح/);
    expect(plain.textContent).toContain("3.000");

    /* مع عمولة نسبية 10%: (1.000 × 3) ÷ 0.9 = 3.333… ⇒ 3.334 (ceil). */
    await userEvent.selectOptions(screen.getByLabelText("هل تريد احتساب عمولة؟"), "yes");
    await userEvent.selectOptions(screen.getByLabelText("طريقة العمولة"), "percent");
    await typeInto("قيمة العمولة", "10");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const withCommission = await screen.findByText(/سعر مقترح/);
    expect(withCommission.textContent).toContain("3.334");

    /* هامش 100% ما زال مرفوضاً برسالته. */
    await userEvent.selectOptions(basisSelect, "margin");
    await typeInto("قيمة هدف التسعير", "100");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const rejected = await screen.findByText(/لا يمكن حساب سعر/);
    /* العمولة 10% ما زالت مفعلة فيمر الرفض بمجموع الهامش معها (م1 صححت
     * الكلمة إلى «وعمولة») — مقيّد الهامش نفسه لم يُمس. */
    expect(rejected.textContent).toContain("بهامش وعمولة يبلغان معاً 100% أو أكثر");
  });

  it("م2 (أمر المالك 28/12/2026 — live-trial-round1): مجموعتان بالاسم نفسه ⇒ سطرا اقتراح بمفتاحين مختلفين — بلا تحذير مفاتيح من React", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);
    /* مجموعتان بالاسم والتكلفة نفسيهما — الاسم وحده كان مفتاحًا فتصادم. */
    await typeInto("اسم المنتج أو الخدمة 1", "شاي");
    await typeInto("المكوّن 1", "ورق");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 1", "1.6");
    await userEvent.click(screen.getByRole("button", { name: /أضف منتجًا أو خدمة أخرى/ }));
    const secondGroup = screen.getByTestId("planning-group-2");
    await userEvent.clear(within(secondGroup).getByLabelText("اسم المنتج أو الخدمة 2"));
    await userEvent.type(within(secondGroup).getByLabelText("اسم المنتج أو الخدمة 2"), "شاي");
    const secondName = within(secondGroup).getByLabelText("المكوّن 1");
    await userEvent.clear(secondName);
    await userEvent.type(secondName, "ورق");
    await typeInto("سعر وحدة المكوّن 1 للمجموعة 2", "1.6");

    const keyWarnings: string[] = [];
    const errorSpy = vi.spyOn(console, "error").mockImplementation((...args) => {
      /* تحذير تكرار المفاتيح في React 19 بصيغته الحرفية. */
      if (String(args[0]).includes("Encountered two children with the same key")) {
        keyWarnings.push(String(args[0]));
      }
    });
    try {
      fireEvent.click(screen.getByText("ساعدني في تحديد السعر"));
      const basisSelect = await screen.findByLabelText("أساس الاقتراح");
      await userEvent.selectOptions(basisSelect, "amount");
      await typeInto("قيمة هدف التسعير", "1");
      await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
      const suggestions = await screen.findAllByText(/سعر مقترح/);
      expect(suggestions).toHaveLength(2);
      expect(keyWarnings).toEqual([]);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("ت6 (أمر المالك 28/12/2026 — live-trial-round1): عمولة نسبية بلا أسعار — المعاينة باقية بملاحظتها، والاقتراح يعمل، وحقل السعر الفارغ فارغ", async () => {
    const harness = createPlanningCalculatorHarness(() => NOW);
    renderCalculator(harness);

    /* شاي 10 وحدات بتكلفة إجمالية 10.000 وقهوة 5 وحدات بتكلفة 10.000 —
     * مثال تقرير التجربة الحية نفسه (المشتركة 12.000 ⇒ أساسا 1.600 و3.200). */
    await typeInto("اسم المنتج أو الخدمة 1", "شاي");
    await typeInto("كمية المجموعة 1", "10");
    const firstGroup = screen.getByTestId("planning-group-1");
    await userEvent.selectOptions(within(firstGroup).getByLabelText("طريقة التكلفة"), "total");
    await typeInto("تكلفة الكمية الكاملة للمجموعة 1", "10");

    await userEvent.click(screen.getByRole("button", { name: /أضف منتجًا أو خدمة أخرى/ }));
    const secondGroup = screen.getByTestId("planning-group-2");
    await userEvent.clear(within(secondGroup).getByLabelText("اسم المنتج أو الخدمة 2"));
    await userEvent.type(within(secondGroup).getByLabelText("اسم المنتج أو الخدمة 2"), "قهوة");
    await typeInto("كمية المجموعة 2", "5");
    await userEvent.selectOptions(within(secondGroup).getByLabelText("طريقة التكلفة"), "total");
    await typeInto("تكلفة الكمية الكاملة للمجموعة 2", "10");

    /* وقت 60 دقيقة بأجر 10.000/ساعة وتغليف 2.000 ⇒ المشتركة 12.000. */
    await userEvent.selectOptions(screen.getByLabelText("هل تحسب وقت عملك في التسعير؟"), "known");
    await typeInto("دقائق العمل", "60");
    await typeInto("أجر الساعة", "10");
    await typeInto("تكلفة التغليف", "2");

    /* تفعيل العمولة النسبية 10% بلا أسعار بيع. */
    await userEvent.selectOptions(screen.getByLabelText("هل تريد احتساب عمولة؟"), "yes");
    await userEvent.selectOptions(screen.getByLabelText("طريقة العمولة"), "percent");
    await typeInto("قيمة العمولة", "10");

    /* المعاينة باقية: الربح غير معروض وملاحظة العمولة ظاهرة — لا إسقاط
     * للنتيجة كلها كما في التجربة الحية (المشكلة 6). */
    expect(await screen.findByText("أدخل أسعار البيع لرؤية الربح المتوقع")).toBeTruthy();
    expect(screen.getByText("تُحسب العمولة بعد إدخال الأسعار.")).toBeTruthy();
    expect(screen.getByText(/تكلفة الوحدة:/)).toBeTruthy();

    /* حقلا السعر الفارغان يظهران فارغين لا «0.000» كأنهما صفر. */
    const teaPrice = screen.getByLabelText("سعر بيع الوحدة للمجموعة 1") as HTMLInputElement;
    const coffeePrice = screen.getByLabelText("سعر بيع الوحدة للمجموعة 2") as HTMLInputElement;
    expect(teaPrice.value).toBe("");
    expect(coffeePrice.value).toBe("");

    /* الاقتراح يعمل بلا أسعار — صيغته لا تحتاجها: هامش 30% وعمولة 10%
     * ⇒ شاي 1.600÷0.6 = 2.667 وقهوة 3.200÷0.6 = 5.334 (تقريب ceil). */
    fireEvent.click(screen.getByText("ساعدني في تحديد السعر"));
    const basisSelect = await screen.findByLabelText("أساس الاقتراح");
    await userEvent.selectOptions(basisSelect, "margin");
    await typeInto("قيمة هدف التسعير", "30");
    await userEvent.click(screen.getByRole("button", { name: "احسب السعر المقترح" }));
    const suggestions = await screen.findAllByText(/سعر مقترح/);
    const teaLine = suggestions.find(line => line.textContent?.includes("شاي"));
    const coffeeLine = suggestions.find(line => line.textContent?.includes("قهوة"));
    expect(teaLine?.textContent).toContain("2.667");
    expect(coffeeLine?.textContent).toContain("5.334");
    expect(teaLine?.textContent).toContain("عمولة 10");

    /* الصفر الذي يكتبه المستخدم يبقى صفراً — لا يتحول فراغاً ولا يُفقد. */
    await userEvent.clear(teaPrice);
    await userEvent.type(teaPrice, "0");
    fireEvent.blur(teaPrice);
    expect(teaPrice.value).toBe("0.000");
  });
});
