/** @vitest-environment jsdom */

/*
 * مق2 (أمر المالك 27/12/2026 — «حفظ البند النصي كمنتج»، DOC-055): زر
 * «احفظه كمنتج» في تفاصيل الطلب للبند النصي وحده (بلا productId)؛ يفتح
 * المنتج الموجود بالاسم نفسه بدل نسخة ثانية، وإلا محرر منتج جديد معبأ
 * بالاسم والسعر (سعر الوحدة، وإلا بند واحد: السعر النهائي ÷ الكمية بلا
 * كسر فلس) — لا إنشاء تلقائي ولا أي كتابة (البيع القديم لا يتغير)،
 * وفشل قراءة المنتجات رسالة بلا انتقال. ومعها قبول البند كاملاً: بعد
 * حفظ «كيكة» بـ15 منتجاً يقترحها لوحة اختيار البند بسعرها.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SaleDetailPage from "@/pages/manage/SaleDetailPage";
import { LinePickerStep } from "@/components/manage/OpSaleLineSteps";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ProductItem, SaleDetailsResponse } from "@/application/manage/api";

const navigate = vi.fn();
let routeId = "s1";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/sale/s1", navigate],
  useParams: () => ({ id: routeId }),
  useSearch: () => "",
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
    fetchSaleDetails: vi.fn(),
    fetchManageProducts: vi.fn(),
    fetchLineSuggestions: vi.fn(),
    saveManageProduct: vi.fn().mockResolvedValue({}),
    addSaleToTracker: vi.fn().mockResolvedValue({}),
  };
});

const detailsApi = vi.mocked(api.fetchSaleDetails);
const productsApi = vi.mocked(api.fetchManageProducts);
const saveApi = vi.mocked(api.saveManageProduct);

/** طلب «كيكة شوكولاتة» النصي بجانب بند منتج — حالات البند عبر التجاوزات. */
function details(
  lineOverrides: Partial<SaleDetailsResponse["lines"][number]> = {},
  saleOverrides: Partial<SaleDetailsResponse["sale"]> = {},
  responseOverrides: Partial<SaleDetailsResponse> = {},
): SaleDetailsResponse {
  return {
    sale: {
      id: "s1",
      orderNo: null,
      plannedTimeMinutes: null,
      plannedDurationMinutes: null,
      status: "completed",
      customerName: "أبو أحمد",
      title: null,
      titleText: "كيكة شوكولاتة",
      registeredOn: "2026-12-20",
      plannedDeliveryOn: "2026-12-20",
      deliveredOn: "2026-12-20",
      finalPriceFils: 15_000,
      finalPriceText: "15.000 د",
      tracked: false,
      hiddenFromTracker: false,
      note: null,
      prepaymentFils: 0,
      expectedProfitFils: 5_000,
      netSaleRevenueFils: 15_000,
      fullAmountFils: 15_000,
      paidFils: 15_000,
      paidOfFils: 15_000,
      customerRefundDueFils: null,
      customerRefundDueText: null,
      lastEditOn: null,
      prepaymentFullFils: null,
      prepaymentFullText: null,
      remainingFils: null,
      remainingText: null,
      ...saleOverrides,
    },
    boxesCount: 1,
    lines: [
      {
        id: "l-text",
        productId: null,
        description: "كيكة شوكولاتة",
        quantityMilli: 1_000,
        unitPriceFils: null,
        unitLabel: null,
        unitCostFils: null,
        components: [],
        ...lineOverrides,
      },
    ],
    deliveryCosts: [],
    history: [],
    ...responseOverrides,
  };
}

/** رابط التعبئة المتوقع — ببناء URLSearchParams نفسه (ترميز المسافات +). */
function expectedLink(name: string, unitPriceFils: number | null): string {
  const params = new URLSearchParams();
  params.set("name", name);
  if (unitPriceFils !== null) params.set("unitPrice", String(unitPriceFils));
  return `/manage/products/new?${params.toString()}`;
}

beforeEach(() => {
  routeId = "s1";
  vi.clearAllMocks();
  productsApi.mockResolvedValue({ active: [], archived: [] });
});
afterEach(() => cleanup());

describe("مق2 — زر «احفظه كمنتج» في تفاصيل الطلب", () => {
  it("للبند النصي وحده: بلا productId يظهر الزر، وبند المنتج لا يظهر له", async () => {
    detailsApi.mockResolvedValue(
      details(
        {},
        {},
        {
          lines: [
            {
              id: "l-prod",
              productId: "p-1",
              description: "منسف",
              quantityMilli: 1_000,
              unitPriceFils: 25_000,
              unitLabel: "صحن",
              unitCostFils: null,
              components: [],
            },
            {
              id: "l-text",
              productId: null,
              description: "كيكة شوكولاتة",
              quantityMilli: 1_000,
              unitPriceFils: null,
              unitLabel: null,
              unitCostFils: null,
              components: [],
            },
          ],
        },
      ),
    );
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] })).toBeTruthy(),
    );
    /* زر واحد بالنص المعتمد — للبند النصي وحده. */
    const button = screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] });
    expect(button.getAttribute("data-testid")).toBe("manage-save-as-product-l-text");
    expect(screen.queryByTestId("manage-save-as-product-l-prod")).toBeNull();
  });

  it("بلا منتج بالاسم نفسه: يفتح المحرر معبأ بالاسم وسعر الوحدة (كيكة بـ15)", async () => {
    detailsApi.mockResolvedValue(details({ unitPriceFils: 15_000 }));
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith(expectedLink("كيكة شوكولاتة", 15_000));
    /* لا إنشاء تلقائي: لا كتابة إطلاقاً — البيع القديم لا يتغير. */
    expect(saveApi).not.toHaveBeenCalled();
  });

  it("منتج بالاسم نفسه (حتى المؤرشف): يُفتح هو — لا نسخة ثانية", async () => {
    const cake: ProductItem = {
      productId: "p-cake",
      name: "كيكة شوكولاتة",
      unitLabel: null,
      unitPriceFils: 14_000,
      unitCostFils: null,
      archived: true,
      components: [],
    };
    productsApi.mockResolvedValue({ active: [], archived: [cake] });
    detailsApi.mockResolvedValue(details());
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/products/p-cake"));
    expect(saveApi).not.toHaveBeenCalled();
  });

  it("بلا سعر وحدة وبند واحد: السعر النهائي ÷ الكمية — بلا كسر فقط، وإلا الحقل فارغ", async () => {
    /* كمية 2 وسعر نهائي 15: سعر الوحدة 7.500 — قسمة بلا كسر فلس. */
    detailsApi.mockResolvedValue(
      details(
        { quantityMilli: 2_000 },
        { finalPriceFils: 15_000, finalPriceText: "15.000 د", fullAmountFils: 15_000, paidOfFils: 15_000 },
      ),
    );
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith(expectedLink("كيكة شوكولاتة", 7_500));
    cleanup();
    navigate.mockClear();

    /* كمية 3 وسعر نهائي 10: كسر فلس — بلا معامل سعر إطلاقاً. */
    detailsApi.mockResolvedValue(
      details(
        { quantityMilli: 3_000 },
        {
          finalPriceFils: 10_000,
          finalPriceText: "10.000 د",
          fullAmountFils: 10_000,
          paidOfFils: 10_000,
          paidFils: 10_000,
        },
      ),
    );
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith(expectedLink("كيكة شوكولاتة", null));
  });

  it("أكثر من بند بلا سعر وحدة: لا معامل سعر (لا تخمين من سعر مشترك)", async () => {
    const textLine = details().lines[0]!;
    detailsApi.mockResolvedValue(
      details({}, {}, { lines: [textLine, { ...textLine, id: "l-2", description: "بوكس صغير" }] }),
    );
    render(<SaleDetailPage />);
    const button = await screen.findByTestId("manage-save-as-product-l-text");
    fireEvent.click(button);
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith(expectedLink("كيكة شوكولاتة", null));
  });

  it("فشل قراءة المنتجات: رسالة الخطأ بلا انتقال ولا حفظ", async () => {
    productsApi.mockRejectedValue(new TypeError("Failed to fetch"));
    detailsApi.mockResolvedValue(details());
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save_as_product"] }));
    await waitFor(() =>
      expect(screen.getByTestId("manage-save-as-product-error").textContent).toBe(
        MANAGE_STRINGS_AR["E-OFFLINE"],
      ),
    );
    expect(navigate).not.toHaveBeenCalled();
    expect(saveApi).not.toHaveBeenCalled();
  });
});

describe("مق2 — القبول: البيع التالي يقترحها بسعر 15", () => {
  it("بعد حفظ «كيكة شوكولاتة» منتجاً: لوحة اختيار البند تقترحها بسعرها", async () => {
    /* الخادم يقترح المنتج المحفوظ في products — بيانات الاقتراح كما ترجعها
     * قراءة line-suggestions بعد الحفظ (productId وسعر الوحدة). */
    const suggestionsApi = vi.mocked(api.fetchLineSuggestions);
    suggestionsApi.mockResolvedValue({
      products: [
        {
          productId: "p-cake",
          name: "كيكة شوكولاتة",
          unitLabel: null,
          unitPriceFils: 15_000,
          unitPriceText: "15.000",
          usedCount: 1,
        },
      ],
      descriptions: [{ description: "كيكة شوكولاتة", usedCount: 1 }],
      exactMatch: false,
    });
    render(<LinePickerStep onPick={vi.fn()} onBack={vi.fn()} />);
    const row = await screen.findByTestId("manage-picker-product-كيكة شوكولاتة");
    /* الصف يعرض السعر بثلاث منازل مع العملة — الاقتراح بالسعر لا «وصف نصي». */
    expect(row.textContent).toContain("كيكة شوكولاتة");
    expect(row.textContent).toContain(`15.000 ${MANAGE_STRINGS_AR["l.currency"]}`);
  });
});
