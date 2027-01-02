/** @vitest-environment jsdom */

/*
 * M5.3 (UX P-21 «تفاصيل الطلب» + §6): الحالات الحرفية — الرأس (الاسم أو
 * «بدون اسم» + الحالة + تعديل + ⋯)، الدفع بصيغتيه وخط الرد المفتوح
 * S-REFUND-DUE، الربح المتوقع مخفيًا عند فراغه، التواريخ الأربعة مع
 * «آخر تعديل»، البنود بوصفها وكميتها وسعر وحدتها، السعر النهائي، قسم
 * التوصيل (بلا ملغى) مع زر «+»، الملاحظة بعنوانها، السجل المالي (نوعه
 * ومبلغه وصندوقه مع صندوقين)، المتتبّع بحذفه وإضافته، وشريط الإجراءات:
 * الأساسي حسب الحالة والباقي بقائمة ⋯، و404 الخادم.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SaleDetailPage from "@/pages/manage/SaleDetailPage";
import { ApiError } from "@/application/network";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { SaleDetailsResponse } from "@/application/manage/api";

const navigate = vi.fn();
let routeId = "s1";
let searchValue = "";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/sale/s1", navigate],
  useParams: () => ({ id: routeId }),
  useSearch: () => searchValue,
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
    fetchSaleDetails: vi.fn(),
    hideSaleFromTracker: vi.fn().mockResolvedValue({}),
    addSaleToTracker: vi.fn().mockResolvedValue({}),
    /* و3 (أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026): الصفحة تقرأ
     * اسم المشروع لسطر «ملخص طلبك من …». */
    fetchManageProject: vi.fn(),
  };
});

const detailsApi = vi.mocked(api.fetchSaleDetails);
const projectApi = vi.mocked(api.fetchManageProject);
const hideApi = vi.mocked(api.hideSaleFromTracker);
const addApi = vi.mocked(api.addSaleToTracker);

function details(
  saleOverrides: Partial<SaleDetailsResponse["sale"]> = {},
  responseOverrides: Partial<SaleDetailsResponse> = {},
): SaleDetailsResponse {
  return {
    sale: {
      id: "s1",
      orderNo: 1001,
      plannedTimeMinutes: null,
      plannedDurationMinutes: null,
      status: "scheduled",
      customerName: "أبو أحمد",
      title: null,
      titleText: "2 × مقلوبة",
      registeredOn: "2026-11-25",
      plannedDeliveryOn: "2026-11-29",
      deliveredOn: null,
      finalPriceFils: 36_000,
      finalPriceText: "36.000 د",
      tracked: true,
      hiddenFromTracker: false,
      note: null,
      prepaymentFils: 0,
      expectedProfitFils: 12_000,
      netSaleRevenueFils: 0,
      fullAmountFils: 36_000,
      paidFils: 10_000,
      paidOfFils: 36_000,
      customerRefundDueFils: null,
      customerRefundDueText: null,
      lastEditOn: null,
      prepaymentFullFils: null,
      prepaymentFullText: null,
      /* و3: الباقي من الخادم — null في الأصل (لا باقٍ). */
      remainingFils: null,
      remainingText: null,
      ...saleOverrides,
    },
    boxesCount: 1,
    lines: [
      {
        id: "l1",
        productId: "p1",
        description: "مقلوبة",
        quantityMilli: 2000,
        unitPriceFils: 18_000,
        unitLabel: "صينية",
        unitCostFils: null,
        components: [],
      },
    ],
    deliveryCosts: [
      {
        operationId: "o-dc",
        amountFils: 2_000,
        amountText: "2.000 د",
        source: "cash",
        effectiveOn: "2026-11-27",
      },
    ],
    history: [
      {
        operationId: "o-deliver",
        kind: "OP-DELIVER",
        effectiveOn: "2026-11-27",
        amountFils: 36_000,
        amountText: "36.000 د",
        status: "active",
        corrected: false,
        boxKind: "cash",
        category: null,
      },
    ],
    ...responseOverrides,
  };
}

beforeEach(() => {
  searchValue = "";
  routeId = "s1";
  vi.clearAllMocks();
  projectApi.mockResolvedValue({ projectId: "p1", name: "مطبخ أم ليث", openAbsence: null });
});
afterEach(() => cleanup());

describe("نق12 (أمر المالك 28/12/2026 — manage-batch-a) — رقم الطلب في صفحة التفاصيل", () => {
  it("يظهر «طلب رقم 1001» تحت الاسم — ولا يظهر إن كان بلا رقم (طلب قديم)", async () => {
    detailsApi.mockResolvedValue(details());
    const { unmount } = render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    /* الرقم ظاهر نصاً تحت الاسم. */
    expect(screen.getByText("طلب رقم 1001")).toBeTruthy();
    unmount();

    /* طلب قديم بلا رقم — السطر كله لا يظهر. */
    vi.mocked(api.fetchSaleDetails).mockResolvedValueOnce(details({ orderNo: null }));
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    expect(screen.queryByText(/طلب رقم/)).toBeNull();
  });
});

describe("M5.3 — P-21 تفاصيل الطلب: القراءة", () => {
  it("قادم: الرأس والدفع «المدفوع X من Y» والربح المتوقع والتواريخ والبنود والسعر النهائي", async () => {
    detailsApi.mockResolvedValue(details());
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    /* الحالة شارة بجوار الاسم. */
    expect(screen.getByText(MANAGE_STRINGS_AR["st.scheduled"])).toBeTruthy();
    /* المدفوع X من Y بصيغة الدخول (R-21 للوحة الحقلية). */
    expect(screen.getByText(/المدفوع 10\.000 د من 36\.000 د/)).toBeTruthy();
    /* الربح المتوقع. */
    expect(screen.getByText(new RegExp(MANAGE_STRINGS_AR["l.expected_profit"]))).toBeTruthy();
    /* التواريخ: المخطط والتسجيل؛ الفعلي غائب قبل التسليم؛ آخر تعديل غائب
     * إذا لم يُعدّل قط. */
    expect(screen.getByText(`${MANAGE_STRINGS_AR["f.planned_date"]}: 29/11/2026`)).toBeTruthy();
    expect(screen.getByText(`${MANAGE_STRINGS_AR["f.registered"]}: 25/11/2026`)).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["f.actual_date"])).toBeNull();
    expect(screen.queryByText(new RegExp("آخر تعديل"))).toBeNull();
    /* البنود: الوصف والكمية بالوحدة وسعر الوحدة. */
    expect(screen.getByText("مقلوبة")).toBeTruthy();
    expect(screen.getByText(`${MANAGE_STRINGS_AR["f.quantity"]}: 2.000 صينية`)).toBeTruthy();
    /* السعر النهائي. */
    expect(screen.getByText(`${MANAGE_STRINGS_AR["f.final_price"]}: 36.000 د`)).toBeTruthy();
  });

  it("#21 (المرحلة 2-ج): الربح المتوقع السالب يظهر بإشارته؛ والموجب والصفر كما اليوم", async () => {
    /* سالب 2.500 — كان يظهر فارغاً (jodInputText يرفض السالب). */
    detailsApi.mockResolvedValue(details({ expectedProfitFils: -2_500 }));
    const view = render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    expect(
      screen.getAllByText((_, element) => (element?.textContent ?? "").includes("-2.500")).length,
    ).toBeGreaterThan(0);
    view.unmount();
    /* الصفر كما اليوم: ثلاث منازل. */
    detailsApi.mockResolvedValue(details({ expectedProfitFils: 0 }));
    const zero = render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    expect(
      screen.getAllByText((_, element) => (element?.textContent ?? "").includes("0.000")).length,
    ).toBeGreaterThan(0);
    zero.unmount();
  });

  it("«آخر تعديل» يظهر بتاريخه بعد تعديل حقول (R-17/D-14)", async () => {
    detailsApi.mockResolvedValue(details({ lastEditOn: "2026-11-27" }));
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getByText(MANAGE_STRINGS_AR["l.last_edit"].replace("{date}", "27/11/2026"))).toBeTruthy(),
    );
  });

  it("قبل التسليم بلا سعر نهائي: «المدفوع {X}» فقط؛ والربح المتوقع يسقط عند فراغه", async () => {
    detailsApi.mockResolvedValue(
      details({
        finalPriceFils: null,
        finalPriceText: null,
        paidOfFils: null,
        expectedProfitFils: null,
        fullAmountFils: null,
      }),
    );
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(/المدفوع 10\.000 د/)).toBeTruthy());
    expect(screen.queryByText(/من 36/)).toBeNull();
    expect(screen.queryByText(new RegExp(MANAGE_STRINGS_AR["l.expected_profit"]))).toBeNull();
    expect(screen.queryByText(new RegExp(MANAGE_STRINGS_AR["f.final_price"]))).toBeNull();
  });

  it("خط رد لعميل مفتوح: جملة S-REFUND-DUE بمبلغ الخادم؛ والملاحظة بعنوانها", async () => {
    detailsApi.mockResolvedValue(
      details({
        note: "يفضّل التسليم مساءً",
        customerRefundDueFils: 8_000,
        customerRefundDueText: "8.000 د",
      }),
    );
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getByText(MANAGE_STRINGS_AR["S-REFUND-DUE"].replace("{amount}", "8.000 د"))).toBeTruthy(),
    );
    expect(screen.getByText(MANAGE_STRINGS_AR["f.note"])).toBeTruthy();
    expect(screen.getByText("يفضّل التسليم مساءً")).toBeTruthy();
  });

  it("قسم التوصيل مع زر «+» حتى بلا حركات (غير الملغى)؛ ويسقط كله للملغى", async () => {
    detailsApi.mockResolvedValue(details({}, { deliveryCosts: [] }));
    const { unmount } = render(<SaleDetailPage />);
    /* العنوان وزر «+» بنص القسم نفسه — حتى بلا حركات. */
    await waitFor(() =>
      expect(screen.getAllByText(MANAGE_STRINGS_AR["f.sale_delivery"]).length).toBeGreaterThanOrEqual(2),
    );
    expect(screen.queryByText("2.000 د")).toBeNull();
    unmount();

    /* الملغى: القسم كله يسقط (بلا إجراءات مالية) — تركيب جديد لا إعادة رسم. */
    detailsApi.mockResolvedValue(details({ status: "cancelled" }));
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["st.cancelled"])).toBeTruthy());
    expect(screen.queryByText(MANAGE_STRINGS_AR["f.sale_delivery"])).toBeNull();
  });

  it("السجل المالي: النوع والمبلغ والتاريخ؛ والصندوق مع صندوقين فقط", async () => {
    detailsApi.mockResolvedValue(details());
    const { unmount } = render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.sale_history"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["op.deliver"])).toBeTruthy();
    expect(screen.getByText("36.000 د")).toBeTruthy();
    /* صندوق واحد: التاريخان (صف التوصيل وصف السجل) بلا الصندوق إطلاقًا. */
    expect(screen.getAllByText("27/11/2026").length).toBe(2);
    expect(screen.queryByText(`27/11/2026 · ${MANAGE_STRINGS_AR["f.cash"]}`)).toBeNull();
    unmount();

    /* صندوقان: الصندوق يظهر بصف السجل. */
    detailsApi.mockResolvedValue(details({}, { boxesCount: 2 }));
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.sale_history"])).toBeTruthy());
    expect(screen.getByText(`27/11/2026 · ${MANAGE_STRINGS_AR["f.cash"]}`)).toBeTruthy();
  });
});

describe("M5.3 — P-21 تفاصيل الطلب: الإجراءات والمتتبّع", () => {
  it("قادم: «تم التسليم» أساسي والباقي بقائمة ⋯", async () => {
    detailsApi.mockResolvedValue(details());
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    /* الأساسي ظاهر مباشرة. */
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.deliver"] })).toBeTruthy();
    /* الثانوي مخفي قبل فتح ⋯. */
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.prepayment"])).toBeNull();
    fireEvent.click(screen.getByLabelText("⋯"));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.prepayment"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.cancel"])).toBeTruthy();
  });

  it("مُسلَّم بانتظار الدفع: «تحصيل» أساسي و«لن يُحصَّل» و«مرتجع» بالقائمة", async () => {
    detailsApi.mockResolvedValue(details({ status: "delivered_unpaid", deliveredOn: "2026-11-28" }));
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["st.delivered_unpaid"])).toBeTruthy());
    /* #42 (المرحلة 2-ج): «تحصيل» يحمل from = صفحة الطلب فبعد الحفظ
     * يعود إليها لا إلى المستحقات. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.collect_now"] }));
    expect(navigate).toHaveBeenCalledWith("/manage/op/collect?sale=s1&from=%2Fmanage%2Fsale%2Fs1");
    fireEvent.click(screen.getByLabelText("⋯"));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["f.short_writeoff"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.return"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.undo_delivery"])).toBeTruthy();
  });

  it("مكتمل بخط رد مفتوح: «سداد» هو الأساسي؛ وبلا خط رد لا أساسي", async () => {
    detailsApi.mockResolvedValue(
      details({
        status: "completed",
        deliveredOn: "2026-11-28",
        customerRefundDueFils: 8_000,
        customerRefundDueText: "8.000 د",
      }),
    );
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["st.completed"])).toBeTruthy());
    /* #42 (المرحلة 2-ج): «سداد» يحمل from = صفحة الطلب فبعد الحفظ
     * يعود إليها لا إلى قائمة المستحقات. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["op.pay"] }));
    expect(navigate).toHaveBeenCalledWith("/manage/op/collect?refund=s1&from=%2Fmanage%2Fsale%2Fs1");

    /* بلا خط رد: مكتمل بلا زر أساسي. */
    detailsApi.mockResolvedValue(details({ status: "completed", deliveredOn: "2026-11-28" }));
    cleanup();
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["st.completed"])).toBeTruthy());
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["op.pay"] })).toBeNull();
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["a.deliver"] })).toBeNull();
  });

  it("المتتبّع: «حذف من المتتبّع» للمتتبَّع و«إضافة إلى متتبّع الطلبات» لغيره (بلا أثر مالي)", async () => {
    detailsApi.mockResolvedValue(details());
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(screen.getAllByText(MANAGE_STRINGS_AR["a.hide_tracker"]).length).toBeGreaterThan(0),
    );
    /* M5.9 (P-78): الحذف عبر نافذة التأكيد لا فعلاً مباشرًا. */
    fireEvent.click(
      screen
        .getAllByText(MANAGE_STRINGS_AR["a.hide_tracker"])
        .find(el => el.closest("button") !== null)!
        .closest("button")!,
    );
    /* #42 (المرحلة 2-ج): نافذة الحذف تحمل from = صفحة الطلب فزر
     * «رجوع» فيها يعود إليها. */
    expect(navigate).toHaveBeenCalledWith("/manage/op/tracker-hide/s1?from=%2Fmanage%2Fsale%2Fs1");
    expect(hideApi).not.toHaveBeenCalled();

    /* مخفي: زر الإضافة. */
    detailsApi.mockResolvedValue(details({ hiddenFromTracker: true }));
    cleanup();
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.add_to_tracker"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.add_to_tracker"]));
    await waitFor(() => expect(addApi).toHaveBeenCalledWith("s1"));
  });

  it("طلب غير موجود (404 الخادم): فراغ صادق مع زر رجوع", async () => {
    /* #26/#27 (المرحلة 2-أ): المحاكاة صارت مغلّف الخادم الحقيقي — 404
     * بـdetails.surface = manage_v2_sale (طلب غير موجود فعلاً). السلوك
     * المثبّت نفسه باقٍ: 404 طلب/منتج ← الفراغ الصادق، لا خطأً مؤقتاً. */
    detailsApi.mockRejectedValue(
      new ApiError(404, {
        code: "not_found",
        message: "العنصر غير موجود أو غير متاح لحسابك.",
        details: { surface: "manage_v2_sale" },
      }),
    );
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeTruthy());
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.back"] })).toBeTruthy();
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("#46 (المرحلة 2-أ): بعد فشل خطوة لاحقة للإنشاء — النص المعتمد مع سبب الخطأ، والخطوة المنفذة بانقطاع الرد معروضة منفّذة", async () => {
    /* فشل التسليم بعد الإنشاء: صفحة الطلب تعرض النص المعتمد مع السبب. */
    searchValue = "?incomplete=deliver&error=" + encodeURIComponent(MANAGE_STRINGS_AR["E-OFFLINE"]);
    detailsApi.mockResolvedValue(details());
    render(<SaleDetailPage />);
    await waitFor(() =>
      expect(
        screen.getByText(
          MANAGE_STRINGS_AR["S-SALE-INCOMPLETE"].replace("{step}", MANAGE_STRINGS_AR["s.incomplete_deliver"]),
        ),
      ).toBeTruthy(),
    );
    expect(screen.getByText(MANAGE_STRINGS_AR["E-OFFLINE"])).toBeTruthy();
    cleanup();

    /* الخطوة نُفذت على الخادم وانقطع الرد: الصفحة تعرضها منفّذة («مُسلَّم –
     * بانتظار الدفع») من قراءة الخادم — ولا تعرض فعل تسليم مرة ثانية. */
    searchValue = "?incomplete=deliver&error=" + encodeURIComponent(MANAGE_STRINGS_AR["E-OFFLINE"]);
    detailsApi.mockResolvedValue(details({ status: "delivered_unpaid", deliveredOn: "2026-11-28" }));
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["st.delivered_unpaid"])).toBeTruthy());
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.deliver"])).toBeNull();
  });
});

describe("#26/#27 (المرحلة 2-أ) — أخطاء التحميل في صفحة الطلب", () => {
  it("انقطاع النت: E-OFFLINE مع زر إعادة المحاولة — لا «لا نتائج»", async () => {
    detailsApi.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<SaleDetailPage />);
    expect(await screen.findByText(MANAGE_STRINGS_AR["E-OFFLINE"])).toBeTruthy();
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.retry"] })).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeNull();
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("خطأ 500: رسالة خطأ بلا انتقال", async () => {
    detailsApi.mockRejectedValueOnce(
      new ApiError(500, { code: "internal_error", message: "حدث خطأ غير متوقع. حاول مرة أخرى." }),
    );
    render(<SaleDetailPage />);
    expect(await screen.findByText("حدث خطأ غير متوقع. حاول مرة أخرى.")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("401: استدعاء refresh (شاشة الدخول الموجودة) — لا انتقال إلى البداية", async () => {
    detailsApi.mockRejectedValueOnce(
      new ApiError(401, { code: "unauthorized", message: "يتطلب هذا القسم تسجيل الدخول." }),
    );
    render(<SaleDetailPage />);
    await waitFor(() => expect(refreshSession).toHaveBeenCalled());
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("404 manage_v2_project: صفحة البداية (لا «لا نتائج»)", async () => {
    detailsApi.mockRejectedValueOnce(
      new ApiError(404, {
        code: "not_found",
        message: "العنصر غير موجود أو غير متاح لحسابك.",
        details: { surface: "manage_v2_project" },
      }),
    );
    render(<SaleDetailPage />);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/start"));
  });
});

/* ── و3 (أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026): «شارك الملخص» ── */

describe("و3 — «شارك الملخص» في قائمة ⋯", () => {
  async function openSummarySheet(
    sale: Partial<SaleDetailsResponse["sale"]>,
    response: Partial<SaleDetailsResponse> = {},
  ) {
    detailsApi.mockResolvedValue(details(sale, response));
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("⋯"));
    const item = await screen.findByRole("button", { name: MANAGE_STRINGS_AR["w.share_summary"] });
    item.focus();
    fireEvent.click(item);
    await screen.findByTestId("manage-message-sheet");
    return (screen.getByTestId("manage-message-text") as HTMLTextAreaElement).value;
  }

  it("لكل طلب غير ملغى: القائمة تظهر حتى لو كان «شارك الملخص» الإجراء الوحيد، والورقة تفتح بملخص من الحقول المسموحة وحدها", async () => {
    /* قيم مميزة للمحظورات: ربح 12.000 وملاحظة وتكلفة توصيل 2.000 وصندوق وسجل وتكلفة وحدة. */
    const text = await openSummarySheet(
      {
        expectedProfitFils: 12_000,
        note: "ملاحظة سرية 777",
        plannedTimeMinutes: 14 * 60 + 30,
        remainingFils: 26_000,
        remainingText: "26.000 د",
      },
      {
        lines: [
          {
            id: "l1",
            productId: "p1",
            description: "مقلوبة",
            quantityMilli: 2000,
            unitPriceFils: 18_000,
            unitLabel: "صينية",
            unitCostFils: 9_000,
            components: [{ name: "مكون سري 555", costFils: 5_000 }],
          },
        ],
      },
    );
    expect(text).toBe(
      [
        "ملخص طلبك من مطبخ أم ليث",
        "رقم الطلب: 1001",
        "- مقلوبة: 2.000 صينية",
        "السعر: 36.000 د",
        "المدفوع: 10.000 د",
        "الباقي: 26.000 د",
        "موعد التسليم: 29/11/2026، 14:30",
      ].join("\n"),
    );
    for (const forbidden of [
      "12.000",
      "سرية",
      "555",
      "9.000",
      "2.000 د",
      "cash",
      "OP-",
      "o-dc",
      "s1",
      "p1",
      "l1",
      "http",
      "فاتورة",
    ]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it("الباقي نص الخادم: طلب مُسلَّم بدين — «تم التسليم» بدل الموعد والباقي من الخادم", async () => {
    const text = await openSummarySheet({
      status: "delivered_unpaid",
      deliveredOn: "2026-11-28",
      paidFils: 20_000,
      remainingFils: 16_000,
      remainingText: "16.000 د",
    });
    expect(text).toContain("تم التسليم: 28/11/2026");
    expect(text).not.toContain("موعد التسليم");
    expect(text).toContain("الباقي: 16.000 د");
    expect(text).toContain("المدفوع: 20.000 د");
  });

  it("طلب بلا سعر: لا سطر «السعر» ولا «الباقي» ولا «0»؛ والمدفوع صفر يُحذف سطره", async () => {
    const text = await openSummarySheet({
      finalPriceFils: null,
      finalPriceText: null,
      paidFils: 0,
      paidOfFils: null,
    });
    expect(text).not.toContain("السعر:");
    expect(text).not.toContain("الباقي:");
    expect(text).not.toContain("المدفوع:");
    expect(text).not.toContain("0.000");
  });

  it("طلب ملغى: لا إجراء «شارك الملخص»", async () => {
    detailsApi.mockResolvedValue(details({ status: "cancelled" }));
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["st.cancelled"])).toBeTruthy());
    fireEvent.click(screen.getByLabelText("⋯"));
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["w.share_summary"] })).toBeNull();
  });

  it("الورقة: Escape يغلقها ويعود التركيز إلى «شارك الملخص» في القائمة", async () => {
    await openSummarySheet({});
    const sheet = screen.getByTestId("manage-message-sheet");
    expect(document.activeElement).toBe(sheet);
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByTestId("manage-message-sheet")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: MANAGE_STRINGS_AR["w.share_summary"] }),
    );
  });
});

/* ── أمر أساس القالب 2/1/2027 (البند 8): الخطوة التالية بعد حفظ البيع ── */

describe("البند 8 — القدوم من «شارك الملخص» في رسالة الحفظ (?share=1)", () => {
  it("ورقة الملخص تنفتح مباشرة بلا كبسة ثانية، ومرة واحدة بعد اكتمال القراءة", async () => {
    searchValue = "?share=1";
    detailsApi.mockResolvedValue(details({ customerName: "أبو أحمد" }));
    render(<SaleDetailPage />);
    const sheet = await screen.findByTestId("manage-message-sheet");
    expect(sheet).toBeTruthy();
    const text = (screen.getByTestId("manage-message-text") as HTMLTextAreaElement).value;
    expect(text).toContain("ملخص طلبك من مطبخ أم ليث");
    /* إغلاقها يلغي ولا تعاد للفتح من جديد. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["w.close"] }));
    await waitFor(() => expect(screen.queryByTestId("manage-message-sheet")).toBeNull());
    expect(screen.queryByTestId("manage-message-sheet")).toBeNull();
  });

  it("بلا ?share=1 لا تفتح الورقة من تلقاء نفسها", async () => {
    detailsApi.mockResolvedValue(details({ customerName: "أبو أحمد" }));
    render(<SaleDetailPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    expect(screen.queryByTestId("manage-message-sheet")).toBeNull();
  });
});
