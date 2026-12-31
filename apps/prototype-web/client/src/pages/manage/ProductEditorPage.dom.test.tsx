/** @vitest-environment jsdom */

/*
 * M5.3 (UX P-23 «المنتج» + P-24 «تأكيد الأرشفة»): الحالات الحرفية — الحقول
 * الثلاثة (الاسم إجباري E-NAME-REQUIRED، الوحدة اختياري، السعر إجباري
 * E-UNIT-PRICE-REQUIRED بحقل C-01)، المكوّنات (إضافة وحذف وصف ناقص يُشال
 * عند الحفظ)، «تكلفة الوحدة» تتحدث مع الكتابة (§8.2) أو «غير معروفة»،
 * الحفظ يرجع للقائمة (R-17: بلا عملية)، الأرشفة بتأكيدها الحرفي، وإلغاء
 * الأرشفة فوري، وتحميل منتج موجود بمكوّناته (P-23 معبّأة).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductEditorPage from "@/pages/manage/ProductEditorPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ProductItem } from "@/application/manage/api";
import { jodInputText } from "@/application/manage/presentation";

const navigate = vi.fn();
let routeId = "new";
/* مق2 (27/12/2026 — تعديل مؤرخ): الصفحة صارت تقرأ معاملي التعبئة name
 * وunitPrice عند الإنشاء، فمحاكاة wouter تضيف useSearch. */
let searchValue = "";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/products/new", navigate],
  useParams: () => ({ id: routeId }),
  useSearch: () => searchValue,
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageProducts: vi.fn(),
    fetchProductDraft: vi.fn(),
    saveManageProduct: vi.fn().mockResolvedValue({}),
    archiveManageProduct: vi.fn().mockResolvedValue({}),
    fetchSavedComponents: vi.fn(),
    findOrCreateSavedComponent: vi.fn(),
  };
});

const productsApi = vi.mocked(api.fetchManageProducts);
const draftApi = vi.mocked(api.fetchProductDraft);
const saveApi = vi.mocked(api.saveManageProduct);
const archiveApi = vi.mocked(api.archiveManageProduct);
const savedListApi = vi.mocked(api.fetchSavedComponents);
const findOrCreateApi = vi.mocked(api.findOrCreateSavedComponent);

function product(overrides: Partial<ProductItem> = {}): ProductItem {
  return {
    productId: "p1",
    name: "منسف",
    unitLabel: "صينية",
    unitPriceFils: 25_000,
    unitCostFils: 20_500,
    archived: false,
    components: [
      { name: "لحم", costFils: 18_000, savedComponentId: null, quantityMilli: null, unitCostFils: null },
      { name: "رز", costFils: 2_500, savedComponentId: null, quantityMilli: null, unitCostFils: null },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  routeId = "new";
  searchValue = "";
  vi.clearAllMocks();
  /* تدقيق ما بعد التنفيذ (R-23 V1): «تكلفة الوحدة» رقم خادمي — المحاكاة
   * تلتزم عقد product-draft حرفيًا (Σ الصفوف الكاملة بنص الحقل)؛ وم3:
   * الصف المربوط يسهم بتكلفته الكاملة (عدد × تكلفة الواحد المخزنة). */
  draftApi.mockImplementation(async ({ components }) => {
    const complete = components
      .filter(c => c.name.trim().length > 0 && c.costFils !== null)
      .map(c => (c as { name: string; costFils: number }).costFils);
    const bound = components.filter(
      c => (c as { savedComponentId?: string }).savedComponentId !== undefined,
    ) as Array<{ name: string; savedComponentId: string; quantityMilli?: number }>;
    const total = complete.reduce((sum, fils) => sum + fils, 0) + bound.length * 750;
    if (total === 0) return { unitCostFils: null, unitCostText: null, boundRows: [] };
    return { unitCostFils: total, unitCostText: jodInputText(total), boundRows: [] };
  });
});
afterEach(() => cleanup());

/** سطر «تكلفة الوحدة» (نصه مجزأ بعناصر JSX) — نصه الكامل للفحص. */
function unitCostLineText(): string {
  const lines = [...document.querySelectorAll(".micro-manage-card__line--secondary")];
  return (
    lines.find(node => (node.textContent ?? "").includes(MANAGE_STRINGS_AR["f.unit_cost"]))?.textContent ?? ""
  );
}

describe("M5.3 — P-23 منتج جديد", () => {
  it("الحقول فارغة و«تكلفة الوحدة: غير معروفة» قبل أي مكوّن", async () => {
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    /* تكلفة الوحدة قبل أي مكوّن: «غير معروفة» (النص مجزأ بعنصرين). */
    expect(unitCostLineText()).toContain(MANAGE_STRINGS_AR["l.unit_cost_unknown"]);
    /* لا زر أرشفة لمنتج غير موجود بعد. */
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.archive"])).toBeNull();
  });

  it("E-NAME-REQUIRED تحت الاسم وE-UNIT-PRICE-REQUIRED تحت السعر — لا كتابة عند الخطأ", async () => {
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-NAME-REQUIRED"])).toBeTruthy());
    expect(saveApi).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]), {
      target: { value: "محاشي" },
    });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-UNIT-PRICE-REQUIRED"])).toBeTruthy());
    expect(saveApi).not.toHaveBeenCalled();
  });

  it("الحفظ الصحيح: فلس صحيح من C-01 والرجوع للقائمة؛ الصف الناقص يُشال", async () => {
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.change(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]), { target: { value: "محاشي" } });
    fireEvent.change(screen.getByLabelText(MANAGE_STRINGS_AR["f.unit_label"]), {
      target: { value: "صحن" },
    });
    fireEvent.change(screen.getByTestId("manage-product-price"), { target: { value: "15" } });
    /* مكوّنان: كامل وناقص (اسم بلا تكلفة — يُشال عند الحفظ). */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.add_component"] }));
    const nameInputs = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"]);
    const costInputs = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_cost"]);
    fireEvent.change(nameInputs[0]!, { target: { value: "ورق عنب" } });
    fireEvent.change(costInputs[0]!, { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.add_component"] }));
    const nameInputs2 = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"]);
    fireEvent.change(nameInputs2[1]!, { target: { value: "ناقص" } });
    /* تكلفة الوحدة تتحدث مع الكتابة: 6.000 د وحدها (الصف الناقص لا يدخل) —
     * رقم الخادم عبر product-draft (R-23: لا Σ في الواجهة). */
    await waitFor(() => expect(unitCostLineText()).toContain("6.000 د"));
    const sent = draftApi.mock.calls.at(-1)![0]!.components;
    expect(sent[0]).toEqual({ name: "ورق عنب", costFils: 6_000 });
    expect(sent[1]).toEqual({ name: "ناقص", costFils: null });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(saveApi).toHaveBeenCalledTimes(1));
    const call = saveApi.mock.calls[0]![0];
    expect(call.name).toBe("محاشي");
    expect(call.unitPriceFils).toBe(15_000);
    expect(call.components).toEqual([{ name: "ورق عنب", costFils: 6_000 }]);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/products"));
  });

  it("ت5 (أمر المالك 28/12/2026 — live-trial-round1): «١٢٫٥» في تكلفة المكوّن تصير 12.5 فوراً وتُرسل فلساً صحيحاً", async () => {
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.change(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]), { target: { value: "قلاية" } });
    fireEvent.change(screen.getByTestId("manage-product-price"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.add_component"] }));
    const nameInputs = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"]);
    const costInputs = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_cost"]);
    fireEvent.change(nameInputs[0]!, { target: { value: "زيت" } });
    fireEvent.change(costInputs[0]!, { target: { value: "١٢٫٥" } });
    /* الحقل يعرض الإنجليزية فوراً — لا رسالة «أكبر من صفر» مضللة. */
    expect((costInputs[0] as HTMLInputElement).value).toBe("12.5");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(saveApi).toHaveBeenCalledTimes(1));
    const call = saveApi.mock.calls[0]![0];
    expect(call.components).toEqual([{ name: "زيت", costFils: 12_500 }]);
  });

  it("حذف صف مكوّن بأيقونته؛ والخطأ من الخادم يظهر أعلى الورقة", async () => {
    saveApi.mockRejectedValueOnce(
      Object.assign(new Error("conflict"), { statusCode: 409, code: "E-AMOUNT", body: { code: "E-AMOUNT" } }),
    );
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.change(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]), { target: { value: "منسف" } });
    fireEvent.change(screen.getByTestId("manage-product-price"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.add_component"] }));
    const nameInputs = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"]);
    fireEvent.change(nameInputs[0]!, { target: { value: "لحم" } });
    /* حذف الصف. */
    fireEvent.click(screen.getAllByLabelText(MANAGE_STRINGS_AR["a.delete_line"])[0]!);
    expect(screen.queryByLabelText(MANAGE_STRINGS_AR["f.component_name"])).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    /* الخادم رفض — رسالة الخطأ ظاهرة ولا رجوع. */
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(navigate).not.toHaveBeenCalledWith("/manage/products");
  });
});

describe("M5.3 — P-23 معبّأة + P-24 تأكيد الأرشفة", () => {
  it("منتج موجود: الحقول معبّأة بمكوّناته وتكلفته تتحدث مع الكتابة", async () => {
    routeId = "p1";
    productsApi.mockResolvedValue({ active: [product()], archived: [] });
    render(<ProductEditorPage />);
    await waitFor(() =>
      expect((screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]) as HTMLInputElement).value).toBe("منسف"),
    );
    expect((screen.getByLabelText(MANAGE_STRINGS_AR["f.unit_label"]) as HTMLInputElement).value).toBe(
      "صينية",
    );
    expect((screen.getByTestId("manage-product-price") as HTMLInputElement).value).toBe("25.000");
    /* المكوّنان المخزنان معبّآن. */
    expect(
      (screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"])[0]! as HTMLInputElement).value,
    ).toBe("لحم");
    /* التحميل يزرع تكلفة الخادم المخزنة، ثم تحدّثها قراءة المسودة الحية —
     * قيمتهما واحدة (18.000 + 2.500). */
    await waitFor(() => expect(draftApi).toHaveBeenCalled());
    expect(unitCostLineText()).toContain("20.500 د");
    expect(draftApi.mock.calls.at(-1)![0]!.components).toEqual([
      { name: "لحم", costFils: 18_000 },
      { name: "رز", costFils: 2_500 },
    ]);
  });

  it("الأرشفة: بطاقة التأكيد الحرفية ثم الأرشفة ترجع للقائمة", async () => {
    routeId = "p1";
    productsApi.mockResolvedValue({ active: [product()], archived: [] });
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.archive"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.archive"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.archive_product"])).toBeTruthy());
    /* «رجوع» بطاقة التأكيد يلغيها (لا يغلق الورقة — رجوعها داخل البطاقة). */
    const confirmCard = screen.getByText(MANAGE_STRINGS_AR["d.archive_product"]).closest("section")!;
    fireEvent.click(within(confirmCard).getByRole("button", { name: MANAGE_STRINGS_AR["a.back"] }));
    await waitFor(() => expect(screen.queryByText(MANAGE_STRINGS_AR["d.archive_product"])).toBeNull());
    /* «تأكيد» يؤرشف ويرجع. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.archive"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.confirm"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.confirm"]));
    await waitFor(() => expect(archiveApi).toHaveBeenCalledWith("p1", true));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/products"));
  });

  it("منتج مؤرشف: «إلغاء الأرشفة» فوري بلا تأكيد", async () => {
    routeId = "p1";
    productsApi.mockResolvedValue({
      active: [],
      archived: [product({ archived: true })],
    });
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.unarchive"])).toBeTruthy());
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.archive"])).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.unarchive"]));
    await waitFor(() => expect(archiveApi).toHaveBeenCalledWith("p1", false));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/products"));
  });

  it("معرّف غير موجود: فراغ صادق مع زر رجوع (R-24)", async () => {
    routeId = "no-such-product";
    productsApi.mockResolvedValue({ active: [product()], archived: [] });
    render(<ProductEditorPage />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.back"] })).toBeTruthy(),
    );
  });
});

describe("مق2 (المرحلة 3 المالية) — تعبئة الإنشاء من «احفظه كمنتج»", () => {
  it("الاسم وسعر الوحدة من الرابط: كيكة بـ15 تفتح الحقلين معبأين وبلا أي حفظ تلقائي", async () => {
    searchValue = "?name=" + encodeURIComponent("كيكة شوكولاتة") + "&unitPrice=15000";
    render(<ProductEditorPage />);
    await waitFor(() =>
      expect((screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]) as HTMLInputElement).value).toBe(
        "كيكة شوكولاتة",
      ),
    );
    expect((screen.getByTestId("manage-product-price") as HTMLInputElement).value).toBe("15.000");
    /* لا إنشاء تلقائي: لا حفظ إلا بكبسة المستخدم (البيع القديم لا يتغير). */
    expect(saveApi).not.toHaveBeenCalled();
    expect(productsApi).not.toHaveBeenCalled();
  });

  it("سعر غير صحيح أو غائب: الحقل يبقى فارغاً والاسم يُعبّأ وحده", async () => {
    searchValue = "?name=" + encodeURIComponent("كيكة") + "&unitPrice=abc";
    render(<ProductEditorPage />);
    await waitFor(() =>
      expect((screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]) as HTMLInputElement).value).toBe("كيكة"),
    );
    expect((screen.getByTestId("manage-product-price") as HTMLInputElement).value).toBe("");
  });

  it("بلا معاملات: النموذج فارغ كما كان", async () => {
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    expect((screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]) as HTMLInputElement).value).toBe("");
    expect((screen.getByTestId("manage-product-price") as HTMLInputElement).value).toBe("");
  });
});

describe("م3 — اختيار المكوّن داخل المنتج (أمر المكونات المحفوظة 31/12/2026)", () => {
  const savedComponent = (
    overrides: Partial<import("@/application/manage/api").SavedComponentItem> = {},
  ) => ({
    savedComponentId: "sc-box",
    name: "علبة",
    unitLabel: "كرتون",
    costFils: 250,
    archived: false,
    usageCount: 0,
    updatedAt: "2026-12-31T10:00:00.000Z",
    ...overrides,
  });

  it("«اختر من مكوناتي» بجانب «أضف مكوّن»: الاختيار يضيف صفًا مربوطًا بعدد 1، واختياره ثانية يزيد العدد", async () => {
    savedListApi.mockResolvedValue({ active: [savedComponent()], archived: [] });
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-product-name"), { target: { value: "قالب" } });
    fireEvent.change(screen.getByTestId("manage-product-price"), { target: { value: "9.000" } });

    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.choose_from_saved_components"]));
    await waitFor(() => expect(screen.getByTestId("saved-components-picker")).toBeTruthy());
    fireEvent.click(screen.getByText("علبة"));
    /* صف مربوط: العدد الافتراضي 1 وحقل العدد موجود. */
    const quantityField = (await screen.findByTestId("manage-component-quantity")) as HTMLInputElement;
    expect(quantityField.value).toBe("1");
    /* الاختيار يبقي القائمة مفتوحة — اختيار المكوّن نفسه ثانية يزيد العدد
     * في الصف الموجود (لا صف ثانياً). */
    fireEvent.click(within(screen.getByTestId("saved-components-picker")).getByText("علبة"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-component-quantity") as HTMLInputElement).value).toBe("2"),
    );
    expect(screen.getAllByTestId("manage-component-quantity")).toHaveLength(1);
  });

  it("حفظ الصف المربوط يرسل المعرّف والعدد فقط — بلا تكلفة من العميل (تكلفة مزيّفة تُهمل لأنها لا تُرسل)", async () => {
    savedListApi.mockResolvedValue({ active: [savedComponent()], archived: [] });
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-product-name"), { target: { value: "قالب" } });
    fireEvent.change(screen.getByTestId("manage-product-price"), { target: { value: "9.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.choose_from_saved_components"]));
    await waitFor(() => expect(screen.getByTestId("saved-components-picker")).toBeTruthy());
    fireEvent.click(screen.getByText("علبة"));
    /* العدد 3 — القبول الرقمي: علبة 0.250 بعدد 3 = صف 0.750. */
    fireEvent.change(screen.getByTestId("manage-component-quantity"), { target: { value: "3" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(saveApi).toHaveBeenCalledWith(
        expect.objectContaining({
          /* ت1 (تصحيحات مراجعة PR #501): الصف المختار حديثاً يحمل علامته مع
           * المعرّف والعدد — بلا أي مبلغ في كل حال (الاختبار ثبّت الشكل
           * قبلها؛ عدّل بسبب التصحيح الموثق). */
          components: [{ savedComponentId: "sc-box", quantityMilli: 3000, newlyChosen: true }],
        }),
      ),
    );
  });

  it("«احفظه في مكوناتي» على الصف الحر الكامل: يربط الصف بعدد 1 بالموجود ولا ينشئ ثانياً", async () => {
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.add_component"]));
    const nameInput = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"])[0] as HTMLInputElement;
    const costInput = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_cost"])[0] as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "علبة" } });
    fireEvent.change(costInput, { target: { value: "0.250" } });
    findOrCreateApi.mockResolvedValue({ savedComponent: savedComponent() });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_to_saved_components"]));
    await waitFor(() =>
      expect(findOrCreateApi).toHaveBeenCalledWith(expect.objectContaining({ name: "علبة", costFils: 250 })),
    );
    /* الصف صار مربوطاً: حقل العدد بقيمة 1. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-component-quantity") as HTMLInputElement).value).toBe("1"),
    );
  });

  it("عدد غير صحيح لصف مربوط يمنع الحفظ برسالة واضحة (لا إسقاط بصمت)", async () => {
    savedListApi.mockResolvedValue({ active: [savedComponent()], archived: [] });
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-product-name"), { target: { value: "قالب" } });
    fireEvent.change(screen.getByTestId("manage-product-price"), { target: { value: "9.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.choose_from_saved_components"]));
    await waitFor(() => expect(screen.getByTestId("saved-components-picker")).toBeTruthy());
    fireEvent.click(screen.getByText("علبة"));
    fireEvent.change(screen.getByTestId("manage-component-quantity"), { target: { value: "أبجد" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain(MANAGE_STRINGS_AR["E-AMOUNT"]);
    expect(saveApi).not.toHaveBeenCalled();
  });
});

describe("ت1 — تكلفة المسودة تطابق المحفوظ (تصحيحات مراجعة PR #501)", () => {
  const savedComponent = (
    overrides: Partial<import("@/application/manage/api").SavedComponentItem> = {},
  ) => ({
    savedComponentId: "sc-box",
    name: "علبة",
    unitLabel: "كرتون",
    costFils: 250,
    archived: false,
    usageCount: 0,
    updatedAt: "2026-12-31T10:00:00.000Z",
    ...overrides,
  });

  it("منتج موجود بصف مربط قائم: المسودة ترسل productId والصف القائم بلا علامة، واختيار مكوّن من القائمة يرسل علامة الاختيار الحديث", async () => {
    routeId = "p1";
    productsApi.mockResolvedValue({
      active: [
        product({
          components: [
            {
              name: "علبة",
              costFils: 750,
              savedComponentId: "sc-old",
              quantityMilli: 3000,
              unitCostFils: 250,
            },
          ],
        }),
      ],
      archived: [],
    });
    render(<ProductEditorPage />);
    await waitFor(() =>
      expect((screen.getByLabelText(MANAGE_STRINGS_AR["f.name"]) as HTMLInputElement).value).toBe("منسف"),
    );
    /* الصف القائم: المسودة تحمل معرّف المنتج المُحرَّر (ت1) والصف بلا علامة
     * الاختيار الحديث — تكلفته المخزنة. */
    await waitFor(() =>
      expect(draftApi).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: "p1",
          components: [expect.objectContaining({ savedComponentId: "sc-old" })],
        }),
      ),
    );
    expect(draftApi.mock.calls.at(-1)![0]!.components[0]).not.toHaveProperty("newlyChosen");
    /* اختيار مكوّن من القائمة: الصف الجديد يحمل العلامة (النقر داخل القائمة
     * تحديداً — الصف القائم يحمل الاسم نفسه). */
    savedListApi.mockResolvedValue({ active: [savedComponent()], archived: [] });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.choose_from_saved_components"]));
    await waitFor(() => expect(screen.getByTestId("saved-components-picker")).toBeTruthy());
    fireEvent.click(within(screen.getByTestId("saved-components-picker")).getByText("علبة"));
    /* المسودة تحمل الصفين: القديم بلا علامة والجديد المختار حديثاً بها. */
    await waitFor(() =>
      expect(draftApi).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: "p1",
          components: [
            expect.objectContaining({ savedComponentId: "sc-old" }),
            expect.objectContaining({ savedComponentId: "sc-box", newlyChosen: true }),
          ],
        }),
      ),
    );
  });

  it("تكلفة الواحد المعروضة في الصف المربط من جواب الخادم نفسه (unitCostText)، لا من نص التحميل", async () => {
    routeId = "p1";
    productsApi.mockResolvedValue({
      active: [
        product({
          components: [
            {
              name: "علبة",
              costFils: 750,
              savedComponentId: "sc-old",
              quantityMilli: 3000,
              unitCostFils: 250,
            },
          ],
        }),
      ],
      archived: [],
    });
    /* جواب الخادم هو المصدر: unitCostText «0.250» مختلف عن نص التحميل
     * المخزّن (750 فلس تكلفة الصف) — المعروض نص الخادم حصراً. */
    draftApi.mockResolvedValue({
      unitCostFils: 750,
      unitCostText: "0.750",
      boundRows: [
        {
          savedComponentId: "sc-old",
          name: "علبة",
          unitCostFils: 250,
          rowCostFils: 750,
          unitCostText: "0.250",
          rowCostText: "0.750",
        },
      ],
    });
    render(<ProductEditorPage />);
    const rowMeta = await waitFor(() => {
      const nodes = [...document.querySelectorAll(".micro-manage-row__meta")];
      const node = nodes.find(n => (n.textContent ?? "").includes(MANAGE_STRINGS_AR["f.component_cost"]));
      expect(node).toBeTruthy();
      return node!;
    });
    /* المعروض نص الخادم (0.250) — لا نص التحميل المخزّن للصف (0.750). */
    expect(rowMeta.textContent).toContain(`0.250 ${MANAGE_STRINGS_AR["l.currency"]}`);
    expect(rowMeta.textContent).not.toContain("0.750");
  });
});

describe("ت3 — فشل تحميل قائمة الاختيار (تصحيحات مراجعة PR #501)", () => {
  it("فشل تحميل «اختر من مكوناتي»: رسالة خطأ مع زر إعادة المحاولة — لا قائمة فارغة كاذبة، والمحاولة تنجح", async () => {
    savedListApi.mockRejectedValueOnce(new TypeError("network"));
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.choose_from_saved_components"]));
    /* الخطأ ظاهر برسالة الانقطاع وزر إعادة المحاولة — لا «لا مكوّنات محفوظة بعد». */
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain(MANAGE_STRINGS_AR["E-OFFLINE"]);
    expect(screen.getByText(MANAGE_STRINGS_AR["a.retry"])).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["l.saved_components_empty_short"])).toBeNull();
    /* إعادة المحاولة تنجح: القائمة تظهر. */
    savedListApi.mockResolvedValueOnce({
      active: [
        {
          savedComponentId: "sc-box",
          name: "علبة",
          unitLabel: "كرتون",
          costFils: 250,
          archived: false,
          usageCount: 0,
          updatedAt: "2026-12-31T10:00:00.000Z",
        },
      ],
      archived: [],
    });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.retry"]));
    await waitFor(() => expect(screen.getByTestId("saved-components-picker")).toBeTruthy());
    await waitFor(() => expect(screen.getByText("علبة")).toBeTruthy());
  });
});

describe("ت4 — «احفظه في مكوناتي» والاسم موجود بسعر آخر (تصحيحات مراجعة PR #501)", () => {
  const savedComponent = (
    overrides: Partial<import("@/application/manage/api").SavedComponentItem> = {},
  ) => ({
    savedComponentId: "sc-box",
    name: "علبة",
    unitLabel: "كرتون",
    costFils: 300,
    archived: false,
    usageCount: 0,
    updatedAt: "2026-12-31T10:00:00.000Z",
    ...overrides,
  });

  /** جملة السؤال بعد تعويض {المبلغ} بتكلفة الموجود (نص الصفحة المعروض). */
  function sameNameMessage(costFils: number): string {
    return MANAGE_STRINGS_AR["d.saved_component_same_name"].replace("{المبلغ}", jodInputText(costFils));
  }

  /** صف حر كامل «علبة» بتكلفة 0.250 في محرر جديد. */
  async function freeRowEditor() {
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.add_component"]));
    const nameInput = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"])[0] as HTMLInputElement;
    const costInput = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_cost"])[0] as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "علبة" } });
    fireEvent.change(costInput, { target: { value: "0.250" } });
  }

  it("سعر مختلف: سؤال قبل الربط بالزرين — «استخدم المكوّن المحفوظ» يربط الصف بالموجود", async () => {
    await freeRowEditor();
    findOrCreateApi.mockResolvedValue({ savedComponent: savedComponent({ costFils: 300 }) });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_to_saved_components"]));
    await waitFor(() => expect(screen.getByText(sameNameMessage(300))).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_use_existing"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_keep_row"])).toBeTruthy();
    /* الصف لم يُربط بعد (لا حقل عدد) — الربط بعد الجواب وحده. */
    expect(screen.queryByTestId("manage-component-quantity")).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_use_existing"]));
    await waitFor(() =>
      expect((screen.getByTestId("manage-component-quantity") as HTMLInputElement).value).toBe("1"),
    );
    expect(screen.queryByText(MANAGE_STRINGS_AR["d.saved_component_same_name"])).toBeNull();
  });

  it("«أبقِ الصف كما هو»: الصف الحر يبقى حراً بقيمه بلا ربط", async () => {
    await freeRowEditor();
    findOrCreateApi.mockResolvedValue({ savedComponent: savedComponent({ costFils: 300 }) });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_to_saved_components"]));
    await waitFor(() => expect(screen.getByText(sameNameMessage(300))).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_keep_row"]));
    await waitFor(() => expect(screen.queryByText(sameNameMessage(300))).toBeNull());
    /* الصف باقٍ حراً: مدخل التكلفة بقيمته ولا حقل عدد. */
    const costInput = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_cost"])[0] as HTMLInputElement;
    expect(costInput.value).toBe("0.250");
    expect(screen.queryByTestId("manage-component-quantity")).toBeNull();
  });

  it("تساوى السعر: الربط مباشر بلا سؤال", async () => {
    await freeRowEditor();
    findOrCreateApi.mockResolvedValue({ savedComponent: savedComponent({ costFils: 250 }) });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_to_saved_components"]));
    await waitFor(() =>
      expect((screen.getByTestId("manage-component-quantity") as HTMLInputElement).value).toBe("1"),
    );
    expect(screen.queryByText(sameNameMessage(250))).toBeNull();
  });
});

describe("بطاقة «يوجد مكوّن محفوظ بالاسم نفسه» تُغلق حين يصير رقم الصف لا يُوثق به (أمر الجمع 31/12/2026)", () => {
  /* البطاقة تحفظ رقم الصف (index) وقت السؤال؛ حذف صف قبله يزيح الصفوف
   * فيصير الرقم يشير إلى صف آخر، وتعديل اسم الصف المقصود أو تكلفته يغيّر
   * ما سأل عنه السؤال أصلاً — في الحالتين تُغلق البطاقة بلا ربط. */
  const savedBox = {
    savedComponentId: "sc-box",
    name: "علبة",
    unitLabel: "كرتون",
    costFils: 300,
    archived: false,
    usageCount: 0,
    updatedAt: "2026-12-31T10:00:00.000Z",
  };
  function sameNameMessage(): string {
    return MANAGE_STRINGS_AR["d.saved_component_same_name"].replace("{المبلغ}", jodInputText(300));
  }
  /** محرر جديد بصفين حرّين كاملين: «كرتون» 1.000 ثم «علبة» 0.250. */
  async function twoRowsEditor() {
    render(<ProductEditorPage />);
    await waitFor(() => expect(screen.getByLabelText(MANAGE_STRINGS_AR["f.name"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.add_component"]));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.add_component"]));
    const names = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"]);
    const costs = screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_cost"]);
    fireEvent.change(names[0], { target: { value: "كرتون" } });
    fireEvent.change(costs[0], { target: { value: "1.000" } });
    fireEvent.change(names[1], { target: { value: "علبة" } });
    fireEvent.change(costs[1], { target: { value: "0.250" } });
    /* «احفظه في مكوناتي» على الصف الثاني (علبة) والموجود بسعر آخر → السؤال. */
    findOrCreateApi.mockResolvedValue({ savedComponent: savedBox });
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["a.save_to_saved_components"])[1]);
    await waitFor(() => expect(screen.getByText(sameNameMessage())).toBeTruthy());
  }

  it("حذف الصف الذي قبله والبطاقة مفتوحة: البطاقة تُغلق ولا يُربط أي صف آخر", async () => {
    await twoRowsEditor();
    /* تعديل صف آخر غير المقصود لا يغلق البطاقة: السؤال ما زال عن الصف نفسه. */
    fireEvent.change(screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"])[0], {
      target: { value: "كرتون كبير" },
    });
    expect(screen.getByText(sameNameMessage())).toBeTruthy();
    fireEvent.click(screen.getAllByLabelText(MANAGE_STRINGS_AR["a.delete_line"])[0]);
    await waitFor(() => expect(screen.queryByText(sameNameMessage())).toBeNull());
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.saved_component_use_existing"])).toBeNull();
    /* لم يُربط شيء: الصف الباقي («علبة») حرّ بلا حقل عدد، ولم يُنشأ صف ثانٍ. */
    expect(screen.queryByTestId("manage-component-quantity")).toBeNull();
    expect(screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"])).toHaveLength(1);
    expect((screen.getByLabelText(MANAGE_STRINGS_AR["f.component_name"]) as HTMLInputElement).value).toBe(
      "علبة",
    );
  });

  it("تعديل اسم الصف المقصود والبطاقة مفتوحة: البطاقة تُغلق", async () => {
    await twoRowsEditor();
    fireEvent.change(screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_name"])[1], {
      target: { value: "علبة كبيرة" },
    });
    await waitFor(() => expect(screen.queryByText(sameNameMessage())).toBeNull());
    expect(screen.queryByTestId("manage-component-quantity")).toBeNull();
  });

  it("تعديل تكلفة الصف المقصود والبطاقة مفتوحة: البطاقة تُغلق", async () => {
    await twoRowsEditor();
    fireEvent.change(screen.getAllByLabelText(MANAGE_STRINGS_AR["f.component_cost"])[1], {
      target: { value: "0.300" },
    });
    await waitFor(() => expect(screen.queryByText(sameNameMessage())).toBeNull());
    expect(screen.queryByTestId("manage-component-quantity")).toBeNull();
  });
});
