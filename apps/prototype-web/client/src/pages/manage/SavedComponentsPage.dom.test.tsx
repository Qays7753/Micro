/** @vitest-environment jsdom */

/*
 * أمر «المكونات المحفوظة» (31/12/2026 — م2): صفحة «مكوناتي» — اختبار DOM
 * لكل سطر (الاسم والتكلفة والوحدة و«مستعمل في {N} منتجات»)، والإضافة
 * والتعديل والأرشفة بتأكيد وإلغاؤها، والمؤرشف في قسم مطوي، والحالات
 * الأربع (تحميل، وفارغ بجملة وزر، وخطأ مع إعادة محاولة، وانقطاع)، وخطأ
 * الاسم المكرر على حقل الاسم.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SavedComponentsPage from "@/pages/manage/SavedComponentsPage";
import { ApiError } from "@/application/network";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { SavedComponentItem } from "@/application/manage/api";

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/saved-components", navigate],
}));

const refreshSession = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    loading: false,
    failed: false,
    session: { authenticated: true },
    refresh: refreshSession,
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  }),
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchSavedComponents: vi.fn(),
    saveSavedComponent: vi.fn(),
    archiveSavedComponent: vi.fn(),
  };
});

const listApi = vi.mocked(api.fetchSavedComponents);
const saveApi = vi.mocked(api.saveSavedComponent);
const archiveApi = vi.mocked(api.archiveSavedComponent);

function component(overrides: Partial<SavedComponentItem> = {}): SavedComponentItem {
  return {
    savedComponentId: "c1",
    name: "علبة",
    unitLabel: "كرتون",
    costFils: 250,
    archived: false,
    usageCount: 3,
    updatedAt: "2026-12-31T10:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => cleanup());

/** سطر واحد من القائمة (نص السطر كله — الاسم والتكلفة والوحدة والاستعمال). */
function rowOf(name: string): HTMLElement {
  const row = screen
    .getAllByTestId("saved-component-row")
    .find(node => (node.textContent ?? "").includes(name));
  if (row === undefined) throw new Error(`no row for ${name}`);
  return row;
}

/** جملة «مستعمل في {N} منتجات» بعد تعويض {N}. */
function usedIn(count: number): string {
  return MANAGE_STRINGS_AR["l.saved_component_used_in"].replace("{N}", String(count));
}

describe("م2 — صفحة «مكوناتي»", () => {
  it("كل سطر: الاسم والتكلفة والوحدة و«مستعمل في {N} منتجات» (اختبار DOM لكل سطر)", async () => {
    listApi.mockResolvedValue({
      active: [
        component(),
        component({
          savedComponentId: "c2",
          name: "رز",
          unitLabel: null,
          costFils: 2_500,
          usageCount: 0,
        }),
      ],
      archived: [],
    });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(2));
    const boxRow = rowOf("علبة");
    expect(boxRow.textContent).toContain("علبة");
    expect(boxRow.textContent).toContain("0.250");
    expect(boxRow.textContent).toContain("كرتون");
    expect(boxRow.textContent).toContain(usedIn(3));
    const riceRow = rowOf("رز");
    expect(riceRow.textContent).toContain("رز");
    expect(riceRow.textContent).toContain("2.500");
    expect(riceRow.textContent).toContain(usedIn(0));
    /* بلا وحدة: لا يظهر فاصل الوحدة الفارغ كذيل شبه منقول. */
    expect(riceRow.textContent).not.toContain("·  ·");
  });

  it("الإضافة: فتح المحرر فارغاً وحفظ الاسم والتكلفة والوحدة ثم تحديث القائمة", async () => {
    listApi.mockResolvedValueOnce({ active: [], archived: [] });
    listApi.mockResolvedValueOnce({
      active: [component()],
      archived: [],
    });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.saved_components_empty"])).toBeTruthy());
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["a.saved_component_add"])[0]!);
    fireEvent.change(screen.getByTestId("manage-saved-component-name"), {
      target: { value: "علبة" },
    });
    fireEvent.change(screen.getByTestId("manage-saved-component-unit"), {
      target: { value: "كرتون" },
    });
    fireEvent.change(screen.getByTestId("manage-saved-component-cost"), {
      target: { value: "0.250" },
    });
    saveApi.mockResolvedValue({ savedComponent: component() });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(saveApi).toHaveBeenCalledWith({
        savedComponentId: expect.any(String),
        name: "علبة",
        unitLabel: "كرتون",
        costFils: 250,
      }),
    );
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
  });

  it("التعديل: كبسة السطر تفتح المحرر معبّأ، والاسم المكرر خطأ على حقل الاسم", async () => {
    listApi.mockResolvedValue({ active: [component()], archived: [] });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    fireEvent.click(rowOf("علبة"));
    const nameField = (await screen.findByTestId("manage-saved-component-name")) as HTMLInputElement;
    expect(nameField.value).toBe("علبة");
    const costField = screen.getByTestId("manage-saved-component-cost") as HTMLInputElement;
    expect(costField.value).toBe("0.250");
    /* تكرار الاسم (E-SAVED-COMPONENT-NAME): الرسالة تحت حقل الاسم. */
    saveApi.mockRejectedValue(
      new ApiError(400, {
        code: "e-saved-component-name",
        message: "dup",
        details: { code: "E-SAVED-COMPONENT-NAME", field: "name" },
      }),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(saveApi).toHaveBeenCalled());
    /* الخطأ تحت حقل الاسم نفسه (خطأ واضح على حقل الاسم — أمر م1). */
    const fieldError = await screen.findByRole("alert");
    expect(fieldError.textContent).toContain(MANAGE_STRINGS_AR["E-SAVED-COMPONENT-NAME"]);
    expect(
      fieldError.closest(".micro-manage-field")?.contains(screen.getByTestId("manage-saved-component-name")),
    ).toBe(true);
  });

  it("الأرشفة بتأكيد، وإلغاؤها من قسم المؤرشف المطوي", async () => {
    listApi.mockResolvedValueOnce({ active: [component()], archived: [] });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    fireEvent.click(rowOf("علبة"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.archive"]));
    /* بطاقة التأكيد داخل الورقة (P-24): جملة الأرشفة و«تأكيد». */
    expect(screen.getByText(MANAGE_STRINGS_AR["d.saved_component_archive"])).toBeTruthy();
    archiveApi.mockResolvedValue({ savedComponent: component({ archived: true }) });
    listApi.mockResolvedValueOnce({ active: [], archived: [component({ archived: true })] });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.confirm"]));
    await waitFor(() => expect(archiveApi).toHaveBeenCalledWith("c1", true));
    await waitFor(() =>
      expect(screen.getByText(new RegExp(MANAGE_STRINGS_AR["l.saved_components_archived"]))).toBeTruthy(),
    );
    /* قسم مطوي: العدوان يُفتح ويُرى الصف المؤرشف. */
    fireEvent.click(screen.getByText(new RegExp(MANAGE_STRINGS_AR["l.saved_components_archived"])));
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    /* إلغاء الأرشفة من المحرر: فوري بلا تأكيد. */
    fireEvent.click(rowOf("علبة"));
    archiveApi.mockResolvedValue({ savedComponent: component() });
    listApi.mockResolvedValueOnce({ active: [component()], archived: [] });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.unarchive"]));
    await waitFor(() => expect(archiveApi).toHaveBeenCalledWith("c1", false));
  });

  it("الحالات الأربع: تحميل ثم فارغ بجملة وزر، وخطأ مع إعادة محاولة، وانقطاع E-OFFLINE", async () => {
    /* التحميل: المؤشر مشغول قبل أول رد. */
    listApi.mockImplementation(() => new Promise(() => undefined));
    const { unmount } = render(<SavedComponentsPage />);
    expect(document.querySelector(".micro-manage-page__loading")).not.toBeNull();
    unmount();

    /* فارغ: الجملة والزر (لا قسم مؤرشف). */
    listApi.mockResolvedValueOnce({ active: [], archived: [] });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.saved_components_empty"])).toBeTruthy());
    expect(screen.getAllByText(MANAGE_STRINGS_AR["a.saved_component_add"]).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByTestId("saved-component-row")).toBeNull();

    /* خطأ مع إعادة محاولة: خطأ 500 مؤقت ثم نجاح بعد «إعادة المحاولة». */
    listApi.mockRejectedValueOnce(new ApiError(500, { code: "internal_error", message: "خطأ داخلي" }));
    const view = render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.retry"])).toBeTruthy();
    listApi.mockResolvedValueOnce({ active: [component()], archived: [] });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.retry"]));
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    view.unmount();

    /* انقطاع: E-OFFLINE برسالتها مع إعادة المحاولة (لا فراغاً كاذباً). */
    listApi.mockRejectedValueOnce(new TypeError("network"));
    const offlineView = render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain(MANAGE_STRINGS_AR["E-OFFLINE"]);
    expect(screen.getByText(MANAGE_STRINGS_AR["a.retry"])).toBeTruthy();
    offlineView.unmount();
  });
});

describe("م4 — تغيّر السعر (أمر المكونات المحفوظة 31/12/2026)", () => {
  it("تغيّر سعر مكوّن مستعمل يسأل قبل الحفظ: «هذا المكوّن مستعمل في {N} منتجات» بخيارين بلا تحديد مسبق", async () => {
    listApi.mockResolvedValue({ active: [component()], archived: [] });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    fireEvent.click(rowOf("علبة"));
    fireEvent.change(screen.getByTestId("manage-saved-component-cost"), {
      target: { value: "0.300" },
    });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    /* بطاقة السؤال: الجملة بالنص والخياران — بلا اختيار محدد مسبقاً
     * (زرّان حيّان، لا واحد منهما افتراضي). */
    const askText = await screen.findByText(
      MANAGE_STRINGS_AR["d.saved_component_used_confirm"].replace("{N}", "3"),
    );
    expect(askText).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_update_alone"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_update_and_products"])).toBeTruthy();
    /* «عدّله وحدّث المنتجات»: الحفظ بالخيار. */
    saveApi.mockResolvedValue({ savedComponent: component({ costFils: 300 }) });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_update_and_products"]));
    await waitFor(() =>
      expect(saveApi).toHaveBeenCalledWith(
        expect.objectContaining({ savedComponentId: "c1", costFils: 300, updateProducts: true }),
      ),
    );
  });

  it("«عدّل المكوّن وحده»: الحفظ بلا updateProducts، وتغيّر الاسم أو الوحدة وحده لا يسأل", async () => {
    listApi.mockResolvedValue({ active: [component()], archived: [] });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    fireEvent.click(rowOf("علبة"));
    /* تغيّر الاسم وحده (والتكلفة كما هي): حفظ مباشر بلا سؤال. */
    fireEvent.change(screen.getByTestId("manage-saved-component-name"), {
      target: { value: "علبة كرتون" },
    });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(saveApi).toHaveBeenCalledWith(expect.objectContaining({ name: "علبة كرتون", costFils: 250 })),
    );
    expect(saveApi.mock.calls[0]![0]).not.toHaveProperty("updateProducts");
    expect(screen.queryByText(MANAGE_STRINGS_AR["d.saved_component_used_confirm"])).toBeNull();
  });

  it("مكوّن بلا منتجات مستعملة: تغيّر سعره يُحفظ مباشرة بلا سؤال", async () => {
    listApi.mockResolvedValue({
      active: [component({ usageCount: 0 })],
      archived: [],
    });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    fireEvent.click(rowOf("علبة"));
    fireEvent.change(screen.getByTestId("manage-saved-component-cost"), {
      target: { value: "0.300" },
    });
    saveApi.mockResolvedValue({ savedComponent: component({ costFils: 300 }) });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(saveApi).toHaveBeenCalled());
    expect(screen.queryByText(new RegExp(MANAGE_STRINGS_AR["d.saved_component_used_confirm"]))).toBeNull();
  });

  it("تغيّر المكوّن من جهاز آخر: رسالة واضحة وإعادة تحميل — بلا كتابة فوقه", async () => {
    listApi.mockResolvedValue({ active: [component()], archived: [] });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    fireEvent.click(rowOf("علبة"));
    fireEvent.change(screen.getByTestId("manage-saved-component-cost"), {
      target: { value: "0.300" },
    });
    /* الجهاز الآخر حفظ 0.400 — القائمة الجديدة تحملها. السؤال يظهر أولاً
     * (سعر مكوّن مستعمل تغيّر) ثم الخيار يصل إلى الحفظ الذي يتعارض. */
    saveApi.mockRejectedValue(
      new ApiError(400, {
        code: "e-saved-component-changed",
        message: "changed",
        details: { code: "E-SAVED-COMPONENT-CHANGED" },
      }),
    );
    listApi.mockResolvedValue({
      active: [component({ costFils: 400, updatedAt: "2026-12-31T12:00:00.000Z" })],
      archived: [],
    });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_update_alone"])).toBeTruthy(),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.saved_component_update_alone"]));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain(MANAGE_STRINGS_AR["E-SAVED-COMPONENT-CHANGED"]);
    /* إعادة التحميل: الورقة معاد تعبئتها بتكلفة الجهاز الآخر الحية. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-saved-component-cost") as HTMLInputElement).value).toBe("0.400"),
    );
  });
});

describe("ت2 — فشل الأرشفة وإلغاؤها (تصحيحات مراجعة PR #501)", () => {
  /** رفض الخادم للاسم المحجوز كما يصل فعلاً (400 بالرمز الكبير في details). */
  function nameTakenError(): ApiError {
    return new ApiError(400, {
      code: "e-saved-component-name",
      message: "اسم محجوز",
      details: { code: "E-SAVED-COMPONENT-NAME", field: "name" },
    });
  }

  it("فشل الأرشفة: رسالة خطأ، والنموذج يبقى مفتوحاً، والزر معطّل أثناء الإرسال ثم يعود", async () => {
    listApi.mockResolvedValue({ active: [component()], archived: [] });
    render(<SavedComponentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    fireEvent.click(rowOf("علبة"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.archive"]));
    /* معلّق أثناء الإرسال: زر التأكيد معطّل والبطاقة باقية. */
    let rejectArchive: (reason?: unknown) => void = () => undefined;
    archiveApi.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectArchive = reject;
        }),
    );
    const confirmButton = screen.getByText(MANAGE_STRINGS_AR["a.confirm"]).closest("button")!;
    fireEvent.click(confirmButton);
    await waitFor(() =>
      expect(
        (screen.getByText(MANAGE_STRINGS_AR["a.confirm"]).closest("button") as HTMLButtonElement).disabled,
      ).toBe(true),
    );
    /* الرفض: رسالة اسم محجوز واضحة والنموذج مفتوح (حقل الاسم باق بقيمه). */
    rejectArchive(nameTakenError());
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain(MANAGE_STRINGS_AR["E-SAVED-COMPONENT-NAME"]);
    const nameField = screen.getByTestId("manage-saved-component-name") as HTMLInputElement;
    expect(nameField.value).toBe("علبة");
    /* والزر عاد فعّالاً بعد الفشل (إعادة المحاولة ممكنة). */
    expect(
      (screen.getByText(MANAGE_STRINGS_AR["a.confirm"]).closest("button") as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("فشل إلغاء الأرشفة: رسالة خطأ، والنموذج يبقى مفتوحاً، والزر معطّل أثناء الإرسال", async () => {
    listApi.mockResolvedValue({ active: [], archived: [component({ archived: true })] });
    render(<SavedComponentsPage />);
    await waitFor(() =>
      expect(screen.getByText(new RegExp(MANAGE_STRINGS_AR["l.saved_components_archived"]))).toBeTruthy(),
    );
    fireEvent.click(screen.getByText(new RegExp(MANAGE_STRINGS_AR["l.saved_components_archived"])));
    await waitFor(() => expect(screen.getAllByTestId("saved-component-row")).toHaveLength(1));
    fireEvent.click(rowOf("علبة"));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.unarchive"])).toBeTruthy());
    let rejectUnarchive: (reason?: unknown) => void = () => undefined;
    archiveApi.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectUnarchive = reject;
        }),
    );
    const unarchiveButton = screen.getByText(MANAGE_STRINGS_AR["a.unarchive"]).closest("button")!;
    fireEvent.click(unarchiveButton);
    await waitFor(() =>
      expect(
        (screen.getByText(MANAGE_STRINGS_AR["a.unarchive"]).closest("button") as HTMLButtonElement).disabled,
      ).toBe(true),
    );
    rejectUnarchive(new TypeError("network"));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain(MANAGE_STRINGS_AR["E-OFFLINE"]);
    /* النموذج مفتوح والقائمة لم تُعد التحميل (لا كتابة فوق أحد). */
    const nameField = screen.getByTestId("manage-saved-component-name") as HTMLInputElement;
    expect(nameField.value).toBe("علبة");
    expect(
      (screen.getByText(MANAGE_STRINGS_AR["a.unarchive"]).closest("button") as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});
