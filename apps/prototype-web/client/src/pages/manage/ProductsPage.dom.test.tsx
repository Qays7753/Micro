/** @vitest-environment jsdom */

/*
 * M5.3 (UX P-22 «منتجاتي»): الحالات الحرفية — قائمة النشطة (الاسم والوحدة
 * وسعر البيع وتكلفة الوحدة أو «غير معروفة»)، قسم مطوي للمؤرشفة بنفس
 * الصفوف مع «مؤرشفة»، الفراغ الحرفي مع زر «إضافة منتج»، وكبسة الصف تفتح
 * المحرر P-23 معبّأ.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductsPage from "@/pages/manage/ProductsPage";
import { ApiError } from "@/application/network";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ProductItem } from "@/application/manage/api";

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/products", navigate],
}));

/* #26/#27 (المرحلة 2-أ): الصفحة تستدعي refresh عند 401 فتظهر بوابة الدخول
 * الموجودة — مقبوض هنا للتوكيد على الاستدعاء في اختبارات 401. */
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
    fetchManageProducts: vi.fn(),
  };
});

const productsApi = vi.mocked(api.fetchManageProducts);

function product(overrides: Partial<ProductItem> = {}): ProductItem {
  return {
    productId: "p1",
    name: "منسف",
    unitLabel: "صينية",
    unitPriceFils: 25_000,
    unitCostFils: 18_000,
    archived: false,
    components: [
      { name: "لحم", costFils: 18_000, savedComponentId: null, quantityMilli: null, unitCostFils: null },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe("M5.3 — P-22 منتجاتي", () => {
  it("قائمة النشطة: الاسم والوحدة وسعر البيع وتكلفة الوحدة من الخادم (D-5)", async () => {
    productsApi.mockResolvedValue({
      active: [
        product(),
        product({
          productId: "p2",
          name: "شاي",
          unitLabel: null,
          unitPriceFils: 500,
          unitCostFils: null,
          components: [],
        }),
      ],
      archived: [],
    });
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText("منسف")).toBeTruthy());
    /* #54 (المرحلة 2-ج): سعر البيع هو المبلغ البارز، والتكلفة بالسطر
     * الثاني مع اسمها (كانت التكلفة بارزة بلا تسمية). */
    expect(screen.getByText("25.000 د")).toBeTruthy();
    expect(screen.getByText(/صينية · تكلفة الوحدة: 18\.000 د/)).toBeTruthy();
    /* بلا مكوّنات: «غير معروفة» — لا صفر أبدًا (§3.3)؛ بالسطر الثاني
     * مع الوحدة الفارغة (#54). */
    expect(
      screen.getAllByText(
        (_, element) =>
          element?.className === "micro-manage-row__meta" &&
          (element.textContent ?? "").includes(MANAGE_STRINGS_AR["l.unit_cost_unknown"]),
      ).length,
    ).toBeGreaterThan(0);
    /* كبسة الصف ← المحرر معبّأ. */
    fireEvent.click(screen.getByText("منسف"));
    expect(navigate).toHaveBeenCalledWith("/manage/products/p1");
  });

  it("قسم مطوي للمؤرشفة: نفس الصفوف مع «مؤرشفة» ويفتح ويغلق", async () => {
    productsApi.mockResolvedValue({
      active: [product()],
      archived: [product({ productId: "p3", name: "كنافة", archived: true })],
    });
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["t.archived_section"])).toBeTruthy());
    /* مطوي افتراضيًا. */
    expect(screen.queryByText(/كنافة/)).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["t.archived_section"]));
    await waitFor(() => expect(screen.getByText(`كنافة · ${MANAGE_STRINGS_AR["l.archived"]}`)).toBeTruthy());
    /* كبسة صف المؤرشفة تفتح المحرر كذلك (P-23 معبّأة). */
    fireEvent.click(screen.getByText(`كنافة · ${MANAGE_STRINGS_AR["l.archived"]}`));
    expect(navigate).toHaveBeenCalledWith("/manage/products/p3");
  });

  it("الفراغ الحرفي مع زر «إضافة منتج»؛ وزر الرأس يفتح المحرر الفارغ", async () => {
    productsApi.mockResolvedValue({ active: [], archived: [] });
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_products"])).toBeTruthy());
    const addButtons = screen.getAllByText(MANAGE_STRINGS_AR["a.add_product"]);
    expect(addButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(addButtons[0]!);
    expect(navigate).toHaveBeenCalledWith("/manage/products/new");
  });

  /* #26/#27 (المرحلة 2-أ — أمر المالك 26/12/2026): عُدّل هذا الاختبار لأن
   * الأمر يعدّل السلوك نفسه الذي كان يثبّته: «فشل التحميل ليس ‹لا يوجد›» —
   * الانقطاع صار E-OFFLINE مع إعادة محاولة، لا قائمة منتجات فارغة كاذبة.
   * توكيدات الفراغ الحقيقي (استجابة فارغة من الخادم) باقية في الاختبار
   * أعلاه بلا أي تخفيف. */
  it("فشل الشبكة (T56): E-OFFLINE مع إعادة المحاولة — لا فراغاً كاذباً", async () => {
    productsApi.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<ProductsPage />);
    expect(await screen.findByText(MANAGE_STRINGS_AR["E-OFFLINE"])).toBeTruthy();
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.retry"] })).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["e.empty_products"])).toBeNull();
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("#26/#27: خطأ 500 — رسالة خطأ بلا انتقال", async () => {
    productsApi.mockRejectedValueOnce(
      new ApiError(500, { code: "internal_error", message: "حدث خطأ غير متوقع — سُجل بلا أي بيانات خاصة." }),
    );
    render(<ProductsPage />);
    expect(await screen.findByText("حدث خطأ غير متوقع — سُجل بلا أي بيانات خاصة.")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("#26/#27: 401 — استدعاء refresh (شاشة الدخول الموجودة) لا الانتقال إلى البداية", async () => {
    productsApi.mockRejectedValueOnce(
      new ApiError(401, { code: "unauthorized", message: "هذا الجزء يحتاج تسجيل الدخول." }),
    );
    render(<ProductsPage />);
    await waitFor(() => expect(refreshSession).toHaveBeenCalled());
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("#26/#27: 404 manage_v2_project — صفحة البداية", async () => {
    productsApi.mockRejectedValueOnce(
      new ApiError(404, {
        code: "not_found",
        message: "العنصر غير موجود أو غير متاح لحسابك.",
        details: { surface: "manage_v2_project" },
      }),
    );
    render(<ProductsPage />);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/start"));
  });
});

describe("أمر «البحث داخل الصفحات» ش3 — بحث «منتجاتي»", () => {
  const SEARCH = "manage-products-search";

  function typeSearch(text: string): void {
    fireEvent.change(screen.getByTestId(SEARCH), { target: { value: text } });
  }

  it("البحث بالاسم بعد تطبيع العربية؛ والمؤرشف المطابق يظهر في قسمه الذي يُفتح وحده أثناء البحث ويعود كما كان بعد المسح", async () => {
    productsApi.mockResolvedValue({
      active: [product(), product({ productId: "p2", name: "شاي" })],
      archived: [product({ productId: "p3", name: "كنافة", archived: true })],
    });
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText("منسف")).toBeTruthy());
    /* القسم مطوي كما كان. */
    expect(screen.queryByText(/كنافة/)).toBeNull();
    /* «كنافه» تجد «كنافة» المؤرشفة: قسمه يُفتح وحده أثناء البحث. */
    typeSearch("كنافه");
    expect(screen.getByText(`كنافة · ${MANAGE_STRINGS_AR["l.archived"]}`)).toBeTruthy();
    expect(screen.queryByText("منسف")).toBeNull();
    expect(screen.queryByText("شاي")).toBeNull();
    /* ليس «لا توجد نتائج»: للمؤرشف تطابق. */
    expect(screen.queryByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeNull();
    /* المسح: العرض كما كان — النشطة ظاهرة والقسم مطوي. */
    typeSearch("");
    expect(screen.getByText("منسف")).toBeTruthy();
    expect(screen.getByText("شاي")).toBeTruthy();
    expect(screen.queryByText(/كنافة/)).toBeNull();
    /* بحث بالنشطة فقط: القسم المطوي لا يُفتح (لا تطابق فيه). */
    typeSearch("شاي");
    expect(screen.getByText("شاي")).toBeTruthy();
    expect(screen.queryByText("منسف")).toBeNull();
    expect(screen.queryByText(/كنافة/)).toBeNull();
  });

  it("بلا نتائج: «لا توجد نتائج»؛ والحقل مخفي حين لا يوجد أي منتج", async () => {
    productsApi.mockResolvedValue({ active: [product()], archived: [] });
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText("منسف")).toBeTruthy());
    typeSearch("كباب");
    expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeTruthy();
    expect(screen.queryByText("منسف")).toBeNull();

    cleanup();
    productsApi.mockResolvedValue({ active: [], archived: [] });
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_products"])).toBeTruthy());
    expect(screen.queryByTestId(SEARCH)).toBeNull();
  });

  it("ش4: role=status يعلن عدد نتائج النشط والمؤرشف معاً، وزر «امسح البحث» يعيد العرض", async () => {
    productsApi.mockResolvedValue({
      active: [product()],
      archived: [product({ productId: "p3", name: "كنافة", archived: true })],
    });
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText("منسف")).toBeTruthy());
    typeSearch("ك");
    /* «ك» تطابق «كنافة» وحدها (مؤرشف). */
    expect(screen.getByRole("status").textContent).toBe("عدد النتائج: 1");
    typeSearch(" ");
    expect(screen.queryByRole("status")).toBeNull();
    typeSearch("كنافه");
    expect(screen.getByRole("status").textContent).toBe("عدد النتائج: 1");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.clear_search"] }));
    expect((screen.getByTestId(SEARCH) as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/كنافة/)).toBeNull();
    expect(screen.getByText("منسف")).toBeTruthy();
  });
});
