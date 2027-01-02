/** @vitest-environment jsdom */

/*
 * M5.9 (UX P-70–P-80 «نوافذ المواقف»): التسليم بتاريخه الافتراضي الخادمي
 * وسعره الإجباري عند غيابه وسؤال التحصيل وP-71/P-72 المدمجتين؛ إلغاء
 * الطلب بمبلغ الاحتفاظ الافتراضي وسؤال الرد؛ المرتجع بسؤال الرد عند
 * تجاوز المتبقي؛ إلغاء التسليم بجملته وصفوف المانعين (P-75)؛ «لن
 * يُحصَّل» بجملتها حسب نوع الخط ومبلغها الافتراضي؛ إلغاء الحركة
 * بجملته وP-80 بصفوفها؛ وT56 في كل كتابة.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpDeliverPage from "@/pages/manage/OpDeliverPage";
import OpCancelSalePage from "@/pages/manage/OpCancelSalePage";
import OpReturnPage from "@/pages/manage/OpReturnPage";
import OpUndoDeliveryPage from "@/pages/manage/OpUndoDeliveryPage";
import OpWriteOffPage from "@/pages/manage/OpWriteOffPage";
import OpCancelOperationPage from "@/pages/manage/OpCancelOperationPage";
import OpPriceCorrectionPage from "@/pages/manage/OpPriceCorrectionPage";
import OpTrackerHidePage from "@/pages/manage/OpTrackerHidePage";
import OpCollectPage from "@/pages/manage/OpCollectPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type {
  CollectContextResponse,
  DeliverContextResponse,
  ManageFiguresResponse,
  SaleDetailsResponse,
} from "@/application/manage/api";
import { ApiError } from "@/application/network";

const navigate = vi.fn();
let searchValue = "";
let paramsValue: Record<string, string> = {};
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/op/deliver/sale-x", navigate],
  useSearch: () => searchValue,
  useParams: () => paramsValue,
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchSaleDetails: vi.fn(),
    fetchDeliverContext: vi.fn(),
    fetchCollectContext: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    fetchOperationDetails: vi.fn(),
    deliverSale: vi.fn(),
    cancelSale: vi.fn(),
    fetchManageEffect: vi.fn(),
    returnSale: vi.fn(),
    undoDelivery: vi.fn(),
    writeOffLine: vi.fn(),
    cancelOperation: vi.fn(),
    collectPayment: vi.fn(),
    correctPrice: vi.fn(),
    hideSaleFromTracker: vi.fn(),
    updateSaleFields: vi.fn(),
    correctOperation: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const detailsApi = vi.mocked(api.fetchSaleDetails);
const deliverCtxApi = vi.mocked(api.fetchDeliverContext);
const collectCtxApi = vi.mocked(api.fetchCollectContext);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const deliverApi = vi.mocked(api.deliverSale);
const cancelSaleApi = vi.mocked(api.cancelSale);
const effectApi = vi.mocked(api.fetchManageEffect);
const returnApi = vi.mocked(api.returnSale);
const undoApi = vi.mocked(api.undoDelivery);
const writeOffApi = vi.mocked(api.writeOffLine);
const cancelOpApi = vi.mocked(api.cancelOperation);
const collectApi = vi.mocked(api.collectPayment);
const priceApi = vi.mocked(api.correctPrice);
const hideApi = vi.mocked(api.hideSaleFromTracker);
const saleFieldsApi = vi.mocked(api.updateSaleFields);
const correctOpApi = vi.mocked(api.correctOperation);
const opDetailsApi = vi.mocked(api.fetchOperationDetails);

function applied(kind: string, data?: Record<string, unknown>) {
  return {
    outcome: "applied" as const,
    result: {
      operationId: `op-${kind}`,
      kind,
      effectiveOn: "2026-11-28",
      amountFils: 10_000,
      entryIds: [],
      ...(data === undefined ? {} : { data }),
    },
  };
}

function baseFigures(overrides: Partial<ManageFiguresResponse> = {}): ManageFiguresResponse {
  return {
    period: { kind: "month", from: "2026-11-01", to: "2026-11-30", label: "11/2026", labelText: "11/2026" },
    boxes: [
      {
        id: "b-cash",
        kind: "cash",
        status: "active",
        openingStatus: "known",
        balanceFils: 300_000,
        text: "300.000 د",
        textDashboard: "300 د",
      },
      {
        id: "b-account",
        kind: "account",
        status: "active",
        openingStatus: "known",
        balanceFils: 50_000,
        text: "50.000 د",
        textDashboard: "50 د",
      },
    ],
    totalBalance: { fils: 350_000, text: "350.000 د", textDashboard: "350 د" },
    receivables: { fils: 30_000, text: "30.000 د", textDashboard: "30 د" },
    payables: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    payablesPrepayments: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    whatYouHave: { fils: 350_000, text: "350.000 د", textDashboard: "350 د" },
    whatYouOwe: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    whatYouOweBreakdown: [],
    sales: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    returnsAndDiscounts: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    netSales: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    netProfit: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    expenses: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    equipment: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    personalWithdrawals: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    ownerDeposits: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    perTenRatio: { kind: "hidden", labelKey: "c.withdrawals_only" },
    biggestExpense: null,
    expensesByCategory: [],
    materialsAlert: false,
    unexplained: { fils: 0, shown: false, text: "0.000 د" },
    netWorth: { fils: 350_000, text: "350.000 د", textDashboard: "350 د" },
    netWorthSources: {
      openingFils: 0,
      openingText: "0.000 د",
      ownerDepositsFils: 0,
      ownerDepositsText: "0.000 د",
      ownerWithdrawalsFils: 0,
      ownerWithdrawalsText: "0.000 د",
      netProfitSinceStartFils: 0,
      netProfitSinceStartText: "0.000 د",
      unexplainedFils: 0,
      unexplainedText: "0.000 د",
      totalFils: 0,
      totalText: "0.000 د",
    },
    overdueReceivables: [],
    balanceLines: [
      {
        id: "line-1",
        direction: "to_me",
        kind: "sale_remainder",
        counterpartyName: "سامي",
        originOn: "2026-11-20",
        outstandingFils: 30_000,
        overdue: false,
        text: "30.000 د",
        saleId: "sale-x",
      },
    ],
    salesList: [],
    openSales: [],
    topSellers: [],
    topProfit: [],
    bars: [],
    flags: { newUser: false, incompletePeriod: false, unknownBalance: false },
    lastBoxKind: "cash",
    ...overrides,
  } as ManageFiguresResponse;
}

function saleDetails(overrides: Partial<SaleDetailsResponse["sale"]> = {}): SaleDetailsResponse {
  return {
    sale: {
      id: "sale-x",
      status: "scheduled",
      customerName: "سامي",
      registeredOn: "2026-11-20",
      plannedDeliveryOn: "2026-11-20",
      deliveredOn: null,
      finalPriceFils: 50_000,
      finalPriceText: "50.000 د",
      tracked: true,
      hiddenFromTracker: false,
      note: null,
      prepaymentFils: 10_000,
      expectedProfitFils: null,
      netSaleRevenueFils: 0,
      fullAmountFils: 50_000,
      paidFils: 10_000,
      paidOfFils: 50_000,
      customerRefundDueFils: null,
      customerRefundDueText: null,
      lastEditOn: null,
      prepaymentFullFils: 40_000,
      prepaymentFullText: "40.000 د",
      deliverDefaultOn: "2026-11-20",
      prepaymentsText: "10.000 د",
      ...overrides,
    },
    boxesCount: 2,
    lines: [],
    deliveryCosts: [],
    history: [],
  } as unknown as SaleDetailsResponse;
}

function deliverContext(overrides: Partial<DeliverContextResponse> = {}): DeliverContextResponse {
  return {
    collectFullFils: 40_000,
    collectFullText: "40.000 د",
    prepaymentsFils: 10_000,
    prepaymentsText: "10.000 د",
    defaultActualOn: "2026-11-20",
    latestPrepaymentOn: "2026-11-20",
    remainingAfterFils: null,
    remainingAfterText: null,
    ...overrides,
  };
}

function collectContext(overrides: Partial<CollectContextResponse> = {}): CollectContextResponse {
  return {
    names: [{ name: "سامي", remainingFils: 30_000, remainingText: "30.000 د", linesCount: 1 }],
    unnamedLines: [],
    locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
    remainingAfterFils: null,
    remainingAfterText: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  searchValue = "";
  paramsValue = {};
  figuresApi.mockResolvedValue(baseFigures());
  detailsApi.mockResolvedValue(saleDetails());
  deliverCtxApi.mockResolvedValue(deliverContext());
  collectCtxApi.mockResolvedValue(collectContext());
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  deliverApi.mockResolvedValue(applied("OP-DELIVER"));
  cancelSaleApi.mockResolvedValue(applied("OP-CANCEL-SALE"));
  effectApi.mockResolvedValue({ boxes: [], people: [], sales: [] });
  returnApi.mockResolvedValue(applied("OP-RETURN"));
  undoApi.mockResolvedValue(applied("OP-UNDO-DELIVERY"));
  writeOffApi.mockResolvedValue(applied("OP-WRITE-OFF"));
  cancelOpApi.mockResolvedValue(applied("OP-CANCEL-OPERATION"));
  collectApi.mockResolvedValue(applied("OP-COLLECT"));
  priceApi.mockResolvedValue(applied("OP-PRICE-CORRECTION"));
  hideApi.mockResolvedValue({ sale: {} });
  saleFieldsApi.mockResolvedValue({ sale: {} });
  correctOpApi.mockResolvedValue(applied("OP-CORRECT"));
});
afterEach(() => cleanup());

describe("M5.9 — P-70 تم التسليم", () => {
  it("G1 (P-70): اختيار «جزء» ينفتح حقل المبلغ جاهزًا للكتابة وحده (autoFocus — بلا لمسة)", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-part")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-deliver-money-part"));
    /* الحقل ينفتح جاهزًا للكتابة لحاله: التركيز فيه دون أي كبسة إضافية. */
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("manage-deliver-part")));
  });

  it("التاريخ الافتراضي الخادمي معبّأ و«المبلغ كاملاً» يتبع السعر المرشَّح", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpDeliverPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-deliver-date-input") as HTMLInputElement).value).toBe("2026-11-20"),
    );
    expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy();
    /* تأكيد بالكامل: OP-DELIVER بتحصيله الفوري (حركة منفصلة بالمعاملة). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() =>
      expect(deliverApi).toHaveBeenCalledWith(
        expect.objectContaining({ saleId: "sale-x", collection: { amountFils: 40_000, box: "cash" } }),
      ),
    );
  });

  it("#54 (المرحلة 2-ج): «المتبقي {amount}» فوق سؤال التحصيل برقم الخادم — 250 مدفوع منه 50 يعرض «المتبقي 200»", async () => {
    paramsValue = { saleId: "sale-x" };
    detailsApi.mockResolvedValue(
      saleDetails({ finalPriceFils: 250_000, prepaymentFils: 50_000, paidFils: 50_000 }),
    );
    deliverCtxApi.mockResolvedValue(
      deliverContext({ collectFullFils: 200_000, collectFullText: "200.000 د", prepaymentsFils: 50_000 }),
    );
    render(<OpDeliverPage />);
    await waitFor(() =>
      expect(screen.getByTestId("manage-deliver-remaining").textContent).toBe("الباقي 200.000 د"),
    );
    /* السؤال تحته كما كان (المبلغ كاملاً بجزء وبلا). */
    expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy();
  });

  it("بلا سعر نهائي: الحقل إجباري بتسمية E-PRICE-REQUIRED والكامل يتبع المرشَّح", async () => {
    paramsValue = { saleId: "sale-x" };
    detailsApi.mockResolvedValue(saleDetails({ finalPriceFils: null, prepaymentFils: 0, paidFils: 0 }));
    deliverCtxApi.mockResolvedValue(
      deliverContext({
        collectFullFils: null,
        collectFullText: null,
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
      }),
    );
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-price")).toBeTruthy());
    /* «الكامل» غائب قبل السعر. */
    expect(screen.queryByTestId("manage-deliver-money-full")).toBeNull();
    /* تأكيد بلا سعر: خطأ الحقل (التسمية والخطأ بالنص نفسه). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() =>
      expect(screen.getAllByText(MANAGE_STRINGS_AR["E-PRICE-REQUIRED"]).length).toBeGreaterThanOrEqual(2),
    );
    /* إدخال السعر يجلب كامله الخادمي (لا طرح في الواجهة). */
    deliverCtxApi.mockResolvedValue(deliverContext({ collectFullFils: 25_000, collectFullText: "25.000 د" }));
    fireEvent.change(screen.getByTestId("manage-deliver-price"), { target: { value: "25.000" } });
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
  });

  it("جزء أقل من المتبقي: P-71 بسؤالها الثلاثي و«لن يُحصَّل» يمرر write_off", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-part")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-deliver-money-part"));
    fireEvent.change(screen.getByTestId("manage-deliver-part"), { target: { value: "30.000" } });
    deliverCtxApi.mockResolvedValue(
      deliverContext({ remainingAfterFils: 10_000, remainingAfterText: "10.000 د" }),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(screen.getByTestId("manage-deliver-shortfall")).toBeTruthy());
    expect(
      screen.getByText(MANAGE_STRINGS_AR["d.short_remaining"].replace("{amount}", "10.000 د")),
    ).toBeTruthy();
    /* مراجعة الـDiff: أثر قرار «لن يُحصَّل» يُطلب بجسمه نفسه (مع قرار النقص)
     * ويُعرض فوق زره، وأثر «الباقي يبقى ديناً» فوق زره. */
    effectApi.mockResolvedValue({
      boxes: [],
      netProfit: { before: 50_000, after: 40_000, beforeText: "50.000 د", afterText: "40.000 د" },
      people: [],
      sales: [],
    });
    await waitFor(
      () =>
        expect(effectApi).toHaveBeenCalledWith(
          "deliver",
          expect.objectContaining({
            saleId: "sale-x",
            collection: { amountFils: 30_000, box: "cash", shortfall: "write_off" },
          }),
        ),
      { timeout: 4_000 },
    );
    const writeOffBody = effectApi.mock.calls.at(-1)![1];
    await waitFor(() =>
      expect(screen.getByTestId("manage-effect-writeoff").textContent).toContain(
        MANAGE_STRINGS_AR["fx.profit"].replace("{amount}", "40.000 د"),
      ),
    );
    expect(screen.getByTestId("manage-effect-writeoff-caption").textContent).toBe(
      MANAGE_STRINGS_AR["s.effect_if"].replace("{action}", MANAGE_STRINGS_AR["f.short_writeoff"]),
    );
    expect(screen.getByTestId("manage-effect-remain-caption").textContent).toBe(
      MANAGE_STRINGS_AR["s.effect_if"].replace("{action}", MANAGE_STRINGS_AR["f.short_remain"]),
    );
    /* «لن يُحصَّل» = التحصيل + Q17 بالباقي في العملية نفسها — بالجسم الذي عُرض أثره. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.short_writeoff"]));
    await waitFor(() =>
      expect(deliverApi).toHaveBeenCalledWith(
        expect.objectContaining({
          saleId: "sale-x",
          collection: { amountFils: 30_000, box: "cash", shortfall: "write_off" },
        }),
      ),
    );
    expect(deliverApi.mock.calls[0]![0]).toEqual(writeOffBody);
  });

  it("س4 (29/12/2026): جزء أقل من المتبقي بلا اسم — «أدخل الاسم» عند الحقل بلا إرسال ثم النجاح به في الطلب الواحد", async () => {
    paramsValue = { saleId: "sale-x" };
    detailsApi.mockResolvedValue(saleDetails({ customerName: null }));
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-part")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-deliver-money-part"));
    /* الاسم ظاهر فور اختيار «جزء» دون مبلغ: التحصيل المكتوب (لا شيء بعد)
     * أقل من «الكامل» الخادمي — مقارنة عرض لا جمع. */
    await waitFor(() => expect(screen.getByTestId("manage-deliver-customer")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-deliver-part"), { target: { value: "30.000" } });
    /* الخادم وحده يجيب: المتبقي بعد المرشَّح 10.000 — سؤال P-71. */
    deliverCtxApi.mockResolvedValue(
      deliverContext({ remainingAfterFils: 10_000, remainingAfterText: "10.000 د" }),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(screen.getByTestId("manage-deliver-shortfall")).toBeTruthy());
    /* عدّل بأمر المالك 29/12/2026 (س4 — كان يثبّت ق1 27/12/2026 أن
     * «يبقى مستحقاً» والاسم فارغ يُحفظ والباقي دين «بدون اسم»): بقي مبلغ
     * بلا اسم → «أدخل الاسم» عند الحقل بلا إرسال وكل المكتوب باقٍ. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.short_remain"]));
    await waitFor(() => expect(screen.getByTestId("manage-deliver-name-error")).toBeTruthy());
    expect(screen.getByTestId("manage-deliver-name-error").textContent).toBe(
      MANAGE_STRINGS_AR["E-NAME-REQUIRED"],
    );
    expect(deliverApi).not.toHaveBeenCalled();
    /* كتابة الاسم ثم التأكيد — الطلب الواحد يحمله (س3: لا طلب تعديل
     * منفصلاً). */
    fireEvent.change(screen.getByTestId("manage-deliver-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(screen.getByTestId("manage-deliver-shortfall")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.short_remain"]));
    await waitFor(() =>
      expect(deliverApi).toHaveBeenCalledWith(
        expect.objectContaining({
          saleId: "sale-x",
          customerName: "سامي",
          collection: { amountFils: 30_000, box: "cash" },
        }),
      ),
    );
  });

  it("P-72: زيادة محصَّلة من نتيجة الرفيق بجملتها ونص مبلغها", async () => {
    paramsValue = { saleId: "sale-x" };
    deliverApi.mockResolvedValue(
      applied("OP-DELIVER", {
        companion: {
          operationId: "op-collect",
          kind: "OP-COLLECT",
          messages: ["S-OVERPAY-KEPT"],
          overpayKeptFils: 5_000,
          overpayKeptText: "5.000 د",
        },
      }),
    );
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(screen.getByTestId("manage-deliver-overpaid")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["S-OVERPAY-KEPT"].replace("{amount}", "5.000 د"))).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-x");
  });
});

describe("#7 (المرحلة 2-ج) — تسليم طلب بدون سعر محفوظ", () => {
  /* القبول: تسليم بدون تحصيل، وكامل، وجزء — السعر المكتوب يُسجَّل على
   * الطلب (R-17) قبل التسليم، و«الكامل» من رد التأكيد الحديث بالسعر
   * المكتوب لا من حالة الفتح الفارغة. */
  function noPriceSale() {
    /* س4 (29/12/2026): الطلب بلا اسم — بقي مبلغ (بدون تحصيل أو جزء) →
     * الاسم مطلوب عند الحقل؛ «كامل» لا يطلبه. */
    detailsApi.mockResolvedValue(
      saleDetails({ finalPriceFils: null, prepaymentFils: 0, paidFils: 0, customerName: null }),
    );
  }

  it("بدون تحصيل: السعر المكتوب يمر مع التسليم في الطلب الواحد — والاسم مطلوب عند الحقل (بقي مبلغ)", async () => {
    paramsValue = { saleId: "sale-x" };
    noPriceSale();
    deliverCtxApi.mockResolvedValueOnce(
      deliverContext({
        collectFullFils: null,
        collectFullText: null,
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
      }),
    );
    deliverCtxApi.mockResolvedValue(
      deliverContext({
        collectFullFils: 25_000,
        collectFullText: "25.000 د",
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
      }),
    );
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-price")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-deliver-price"), { target: { value: "25.000" } });
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-deliver-money-none"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    /* عدّل بأمر المالك 29/12/2026 (س3/س4): كان السعر يُحفظ بطلب تعديل
     * منفصل قبل التسليم؛ الآن الطلب واحد يحمل السعر (والاسم — بقي مبلغ
     * بلا اسم → «أدخل الاسم» عند الحقل بلا إرسال). */
    await waitFor(() => expect(screen.getByTestId("manage-deliver-name-error")).toBeTruthy());
    expect(deliverApi).not.toHaveBeenCalled();
    expect(saleFieldsApi).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("manage-deliver-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() =>
      expect(deliverApi).toHaveBeenCalledWith(
        expect.objectContaining({
          saleId: "sale-x",
          finalPriceFils: 25_000,
          customerName: "سامي",
        }),
      ),
    );
    expect(deliverApi.mock.lastCall?.[0].collection).toBeUndefined();
  });

  it("كامل: قراءة حديثة بالسعر المكتوب عند التأكيد وتحصيل كامل منها", async () => {
    paramsValue = { saleId: "sale-x" };
    noPriceSale();
    deliverCtxApi.mockResolvedValueOnce(
      deliverContext({
        collectFullFils: null,
        collectFullText: null,
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
      }),
    );
    deliverCtxApi.mockResolvedValue(
      deliverContext({
        collectFullFils: 25_000,
        collectFullText: "25.000 د",
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
      }),
    );
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-price")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-deliver-price"), { target: { value: "25.000" } });
    /* «الكامل» يُختار تلقائياً مع ظهوره. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-deliver-money-full") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    /* قراءة التأكيد أُرسلت بالسعر المكتوب، والتحصيل من ردها نفسه.
     * س3 (29/12/2026): طلب واحد — السعر يمر مع التسليم (لا طلب تعديل
     * منفصلاً)، وبقي تحصيل كامل فلا اسم مطلوباً (اختياري). */
    await waitFor(() =>
      expect(deliverCtxApi).toHaveBeenLastCalledWith({ saleId: "sale-x", finalPriceFils: 25_000 }),
    );
    await waitFor(() =>
      expect(deliverApi).toHaveBeenCalledWith(
        expect.objectContaining({
          saleId: "sale-x",
          finalPriceFils: 25_000,
          collection: { amountFils: 25_000, box: "cash" },
        }),
      ),
    );
    expect(saleFieldsApi).not.toHaveBeenCalled();
  });

  it("جزء: سؤال P-71 بمتبقي السعر المكتوب ثم التحصيل الجزئي مع حفظ السعر", async () => {
    paramsValue = { saleId: "sale-x" };
    noPriceSale();
    deliverCtxApi.mockResolvedValueOnce(
      deliverContext({
        collectFullFils: null,
        collectFullText: null,
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
      }),
    );
    deliverCtxApi.mockResolvedValueOnce(
      deliverContext({
        collectFullFils: 25_000,
        collectFullText: "25.000 د",
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
      }),
    );
    deliverCtxApi.mockResolvedValueOnce(
      deliverContext({
        collectFullFils: 25_000,
        collectFullText: "25.000 د",
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
        remainingAfterFils: 15_000,
        remainingAfterText: "15.000 د",
      }),
    );
    /* س4: التأكيد الثاني بعد كتابة الاسم يعيد سؤال P-71 بقراءة حديثة
     * بالمتبقي نفسه. */
    deliverCtxApi.mockResolvedValueOnce(
      deliverContext({
        collectFullFils: 25_000,
        collectFullText: "25.000 د",
        prepaymentsFils: 0,
        prepaymentsText: "0.000 د",
        remainingAfterFils: 15_000,
        remainingAfterText: "15.000 د",
      }),
    );
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-price")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-deliver-price"), { target: { value: "25.000" } });
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-deliver-money-part"));
    fireEvent.change(screen.getByTestId("manage-deliver-part"), { target: { value: "10.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    /* سؤال P-71 ظهر بمتبقي السعر المكتوب (25−10=15). */
    await waitFor(() => expect(screen.getByTestId("manage-deliver-shortfall")).toBeTruthy());
    expect(
      screen.getByText(MANAGE_STRINGS_AR["d.short_remaining"].replace("{amount}", "15.000 د")),
    ).toBeTruthy();
    /* س4 (29/12/2026): «يبقى مستحقاً» بلا اسم → «أدخل الاسم» عند الحقل
     * بلا إرسال؛ ثم الاسم فيمر في الطلب الواحد مع السعر والتحصيل (س3). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.short_remain"]));
    await waitFor(() => expect(screen.getByTestId("manage-deliver-name-error")).toBeTruthy());
    expect(deliverApi).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("manage-deliver-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(screen.getByTestId("manage-deliver-shortfall")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.short_remain"]));
    await waitFor(() =>
      expect(deliverApi).toHaveBeenCalledWith(
        expect.objectContaining({
          saleId: "sale-x",
          finalPriceFils: 25_000,
          customerName: "سامي",
          collection: { amountFils: 10_000, box: "cash" },
        }),
      ),
    );
    expect(saleFieldsApi).not.toHaveBeenCalled();
  });
});

describe("M5.9 — P-73 إلغاء الطلب", () => {
  const main = () => screen.getByTestId("manage-form-main") as HTMLButtonElement;

  it("أمر أساس القالب (7): لا شيء مُختار مسبقاً والإلغاء لا يُرسل قبل اختيار مصير الدفعات", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpCancelSalePage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.cancel_sale"])).toBeTruthy());
    /* سؤال واحد بثلاثة أجوبة، ولا راديو مُختار، ولا مبلغ معبّأ مسبقاً. */
    const group = screen.getByTestId("manage-cancel-prepay");
    expect(group.querySelectorAll("input[type=radio]").length).toBe(3);
    expect(group.querySelectorAll("input[type=radio]:checked").length).toBe(0);
    expect(screen.queryByTestId("manage-cancel-keep")).toBeNull();
    expect(screen.queryByTestId("manage-cancel-refund")).toBeNull();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.cancel_prepay_question"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.prepay_return_all"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.prepay_keep_part"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.prepay_keep_all"])).toBeTruthy();
    /* الزر الرئيسي باسم الفعل لا «تأكيد»، ومعطّل قبل الاختيار. */
    expect(main().textContent).toBe(MANAGE_STRINGS_AR["op.cancel_sale"]);
    expect(main().disabled).toBe(true);
    fireEvent.click(main());
    fireEvent.keyDown(document.body);
    expect(cancelSaleApi).not.toHaveBeenCalled();
    /* الإجراء نهائي يُقال قبل الزر. */
    expect(screen.getByText(MANAGE_STRINGS_AR["d.final"])).toBeTruthy();

    /* «أحتفظ بجزء»: يظهر المبلغ فارغاً، وسؤال الرد بلا اختيار، ولا إرسال بعد. */
    fireEvent.click(screen.getByTestId("manage-cancel-prepay-keep-part"));
    const keep = screen.getByTestId("manage-cancel-keep") as HTMLInputElement;
    expect(keep.value).toBe("");
    expect(main().disabled).toBe(true);
    fireEvent.change(keep, { target: { value: "4.000" } });
    await waitFor(() => expect(screen.getByTestId("manage-cancel-refund")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["f.refund_now"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.refund_later"])).toBeTruthy();
    expect(screen.getAllByTestId("manage-cancel-refund")[0].querySelectorAll("input:checked").length).toBe(0);
    expect(main().disabled).toBe(true);
    fireEvent.click(main());
    expect(cancelSaleApi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.refund_later"]));
    await waitFor(() => expect(main().disabled).toBe(false));
    fireEvent.click(main());
    await waitFor(() =>
      expect(cancelSaleApi).toHaveBeenCalledWith(
        expect.objectContaining({ saleId: "sale-x", keptFils: 4_000, refund: { mode: "later" } }),
      ),
    );
  });

  it("أمر أساس القالب (6): سطر الأثر يُطلب بجسم الإلغاء نفسه بعد الاختيار فقط", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpCancelSalePage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.cancel_sale"])).toBeTruthy());
    await new Promise(resolve => setTimeout(resolve, 500));
    /* قبل الاختيار: لا طلب أثر. */
    expect(effectApi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("manage-cancel-prepay-return-all"));
    /* إرجاع الكل يحتاج جواب الرد قبل أن يكتمل القرار. */
    await waitFor(() => expect(screen.getByTestId("manage-cancel-refund")).toBeTruthy());
    expect(main().disabled).toBe(true);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.refund_now"]));
    await waitFor(() => expect(main().disabled).toBe(false));
    await waitFor(() =>
      expect(effectApi).toHaveBeenCalledWith(
        "cancel-sale",
        expect.objectContaining({ saleId: "sale-x", keptFils: 0, refund: { mode: "now", box: "cash" } }),
      ),
    );
    fireEvent.click(main());
    await waitFor(() => expect(cancelSaleApi).toHaveBeenCalledTimes(1));
    /* الأثر المعلن والحفظ الحقيقي بالجسم نفسه. */
    const effectBody = { ...(effectApi.mock.calls[0]?.[1] as Record<string, unknown>) };
    const saveBody = { ...(cancelSaleApi.mock.calls[0]?.[0] as Record<string, unknown>) };
    expect(effectBody).toEqual(saveBody);
  });

  it("تدقيق M4: C-04 تاريخ الإلغاء يظهر ويُرسل مع الحفظ", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpCancelSalePage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.cancel_sale"])).toBeTruthy());
    expect(screen.getByTestId("manage-cancel-date")).toBeTruthy();
    fireEvent.change(screen.getByTestId("manage-cancel-date-input"), { target: { value: "2026-11-25" } });
    fireEvent.click(screen.getByTestId("manage-cancel-prepay-keep-all"));
    await waitFor(() => expect(main().disabled).toBe(false));
    /* المحتفَظ = الدفعات: لا سؤال رد. */
    expect(screen.queryByTestId("manage-cancel-refund")).toBeNull();
    fireEvent.click(main());
    await waitFor(() =>
      expect(cancelSaleApi).toHaveBeenCalledWith(
        expect.objectContaining({ effectiveOn: "2026-11-25", keptFils: 10_000 }),
      ),
    );
  });

  it("بلا دفعات: حفظ مباشر بلا سؤال", async () => {
    paramsValue = { saleId: "sale-x" };
    detailsApi.mockResolvedValue(saleDetails({ prepaymentFils: 0, prepaymentFullText: "0.000 د" }));
    render(<OpCancelSalePage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.cancel_sale"])).toBeTruthy());
    expect(screen.queryByTestId("manage-cancel-prepay")).toBeNull();
    expect(screen.queryByTestId("manage-cancel-keep")).toBeNull();
    await waitFor(() => expect(main().disabled).toBe(false));
    fireEvent.click(main());
    await waitFor(() =>
      expect(cancelSaleApi).toHaveBeenCalledWith(expect.objectContaining({ saleId: "sale-x", keptFils: 0 })),
    );
  });
});

describe("M5.9 — P-74 المرتجع", () => {
  it("سؤال الرد يظهر عند تجاوز المتبقي ويحمله التأكيد", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpReturnPage />);
    await waitFor(() => expect(screen.getByTestId("manage-return-amount")).toBeTruthy());
    /* أقل من المتبقي (30.000): لا سؤال. */
    fireEvent.change(screen.getByTestId("manage-return-amount"), { target: { value: "5.000" } });
    expect(screen.queryByTestId("manage-return-refund")).toBeNull();
    /* أكبر من المتبقي: سؤال الرد إجباري. */
    fireEvent.change(screen.getByTestId("manage-return-amount"), { target: { value: "35.000" } });
    await waitFor(() => expect(screen.getByTestId("manage-return-refund")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.refund_now"]));
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() =>
      expect(returnApi).toHaveBeenCalledWith(
        expect.objectContaining({
          saleId: "sale-x",
          amountFils: 35_000,
          refund: { mode: "now", box: "cash" },
        }),
      ),
    );
  });
});

describe("M5.9 — P-75 إلغاء التسليم", () => {
  it("الجملة الحرفية؛ والرفض يعرض صفوف الحركات المانعة وكل صف يفتح P-42", async () => {
    paramsValue = { saleId: "sale-x" };
    undoApi.mockRejectedValue(
      new ApiError(400, {
        code: "e-undo-delivery-blocked",
        message: "مرفوض",
        details: {
          code: "E-UNDO-DELIVERY-BLOCKED",
          operations: [{ operationId: "op-ret", kind: "OP-RETURN", effectiveOn: "2026-11-25" }],
        },
      }),
    );
    render(<OpUndoDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("manage-undo-sentence")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["d.undo_delivery"])).toBeTruthy();
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(screen.getByTestId("manage-undo-blockers")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["E-UNDO-DELIVERY-BLOCKED"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.return"])).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.return"]));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-ret");
  });
});

describe("M5.9 — P-77 لن يُحصَّل", () => {
  it("جملة إيراد الطلب للخط البيعي والمبلغ الافتراضي كامل المتبقي", async () => {
    searchValue = "?sale=sale-x";
    render(<OpWriteOffPage />);
    await waitFor(() => expect(screen.getByTestId("manage-woff-sentence")).toBeTruthy());
    /* تدقيق H3: {amount} يُعبَّى من الحقل ويتبعه — لا حرفان خامان. */
    expect(
      screen.getByText(
        MANAGE_STRINGS_AR["d.writeoff_sale"].replace("{amount}", `30.000 ${MANAGE_STRINGS_AR["l.currency"]}`),
      ),
    ).toBeTruthy();
    expect((screen.getByTestId("manage-woff-amount") as HTMLInputElement).value).toBe("30.000");
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() =>
      expect(writeOffApi).toHaveBeenCalledWith(
        expect.objectContaining({ balanceLineId: "line-1", amountFils: 30_000 }),
      ),
    );
  });

  it("جملة السحب الشخصي لخط السلفة", async () => {
    searchValue = "?line=line-2";
    figuresApi.mockResolvedValue(
      baseFigures({
        balanceLines: [
          {
            id: "line-2",
            direction: "to_me",
            kind: "loan_given",
            counterpartyName: "أخي",
            originOn: "2026-11-20",
            outstandingFils: 20_000,
            overdue: false,
            text: "20.000 د",
            saleId: null,
          },
        ],
      }),
    );
    render(<OpWriteOffPage />);
    /* تدقيق H3: جملة السلفة معبَّاة برقم الحقل — لا {amount} خام. */
    await waitFor(() =>
      expect(
        screen.getByText(
          MANAGE_STRINGS_AR["d.writeoff_loan"].replace(
            "{amount}",
            `20.000 ${MANAGE_STRINGS_AR["l.currency"]}`,
          ),
        ),
      ).toBeTruthy(),
    );
    expect((screen.getByTestId("manage-woff-amount") as HTMLInputElement).value).toBe("20.000");
  });
});

describe("#29 (المرحلة 2-ج) — تعديل الشطب: سطر التاريخ بالأصلي والإرسال عند التغيير", () => {
  it("التاريخ ظاهر بالتعديل بالتاريخ الأصلي، وتغييره يُرسل في جسم التصحيح", async () => {
    searchValue = "?correct=op-woff";
    opDetailsApi.mockResolvedValue({
      operationId: "op-woff",
      kind: "OP-WRITE-OFF",
      effectiveOn: "2026-11-10",
      amountText: "5.000 د",
      deliveryCostText: null,
      boxKind: null,
      personalMoney: false,
      name: null,
      category: null,
      note: null,
      saleId: "sale-1",
      saleStatus: "delivered_unpaid",
      corrected: false,
      cancelled: false,
      variant: null,
      wentNegative: false,
      createdAtText: "10/11/2026 12:00",
      inputs: { amountFils: 5_000, effectiveOn: "2026-11-10" },
      returnedFromRemainderFils: null,
      previousVersions: [],
    });
    render(<OpWriteOffPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-woff-amount") as HTMLInputElement).value).toBe("5.000"),
    );
    /* C-04 ظاهر دائماً بالتعديل (P-42) — بالتاريخ الأصلي. */
    expect((screen.getByTestId("manage-woff-date-input") as HTMLInputElement).value).toBe("2026-11-10");
    /* تغيير التاريخ يُرسل مع المبلغ في جسم التصحيح. */
    fireEvent.change(screen.getByTestId("manage-woff-date-input"), { target: { value: "2026-11-15" } });
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(correctOpApi).toHaveBeenCalledTimes(1));
    expect(correctOpApi).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: "op-woff",
        inputs: expect.objectContaining({ amountFils: 5_000, effectiveOn: "2026-11-15" }),
      }),
    );
  });

  it("الشطب الجديد يبقى بلا حقل تاريخ (P-77 كما هو)", async () => {
    searchValue = "?line=line-w";
    figuresApi.mockResolvedValue(
      baseFigures({
        balanceLines: [
          {
            id: "line-w",
            direction: "to_me",
            kind: "sale_remainder",
            counterpartyName: "ليلى",
            originOn: "2026-11-20",
            outstandingFils: 20_000,
            overdue: false,
            text: "20.000 د",
            saleId: "sale-1",
          },
        ],
      }),
    );
    render(<OpWriteOffPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-woff-amount") as HTMLInputElement).value).toBe("20.000"),
    );
    expect(screen.queryByTestId("manage-woff-date-input")).toBeNull();
  });
});

describe("M5.9 — P-79/P-80 إلغاء حركة ورفضه", () => {
  it("الجملة الحرفية؛ والرفض المكسور للتوازن يعرض P-80 بصفوفها", async () => {
    paramsValue = { operationId: "op-x" };
    cancelOpApi.mockRejectedValue(
      new ApiError(400, {
        code: "e-correction-breaks-balances",
        message: "مرفوض",
        details: {
          code: "E-CORRECTION-BREAKS-BALANCES",
          operations: [{ operationId: "op-pay", kind: "OP-PAY", effectiveOn: "2026-11-26" }],
        },
      }),
    );
    render(<OpCancelOperationPage />);
    await waitFor(() => expect(screen.getByTestId("manage-cancelop-sentence")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["d.cancel_op"])).toBeTruthy();
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(screen.getByTestId("manage-cancelop-blockers")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["E-CORRECTION-BREAKS-BALANCES"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["op.pay"])).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    expect(screen.queryByTestId("manage-cancelop-blockers")).toBeNull();
  });
});

describe("M5.9 — P-76 تصحيح السعر", () => {
  it("معبّأ بالسعر الحالي وتلميح الخصم؛ الحفظ بتحديث السعر", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpPriceCorrectionPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-pcorr-price") as HTMLInputElement).value).toBe("50.000"),
    );
    expect(screen.getByText(MANAGE_STRINGS_AR["d.price_hint"])).toBeTruthy();
    fireEvent.change(screen.getByTestId("manage-pcorr-price"), { target: { value: "45.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(priceApi).toHaveBeenCalledWith(
        expect.objectContaining({ saleId: "sale-x", newPriceFils: 45_000 }),
      ),
    );
    expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-x");
  });
});

describe("M5.9 — P-78 حذف من المتتبّع", () => {
  it("الجملة الحرفية والتأكيد بلا أي أثر مالي", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpTrackerHidePage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.hide_tracker"])).toBeTruthy());
    fireEvent.click(
      screen
        .getAllByText(MANAGE_STRINGS_AR["a.hide_tracker"])
        .find(el => el.closest("button") !== null)!
        .closest("button")!,
    );
    await waitFor(() => expect(hideApi).toHaveBeenCalledWith("sale-x"));
    expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-x");
  });
});

describe("M5.9 — P-71 من P-63: تحصيل جزئي على خط مقفول", () => {
  it("المبلغ الأقل من المتبقي يفتح سؤال P-71 قبل التسجيل و«يبقى مستحقاً» يحفظ بلا Q17", async () => {
    searchValue = "?line=line-1";
    collectCtxApi.mockResolvedValue(collectContext());
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("30.000"),
    );
    fireEvent.change(screen.getByTestId("manage-collect-amount"), { target: { value: "20.000" } });
    collectCtxApi.mockResolvedValue(
      collectContext({ remainingAfterFils: 10_000, remainingAfterText: "10.000 د" }),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByTestId("manage-collect-shortfall")).toBeTruthy());
    expect(
      screen.getByText(MANAGE_STRINGS_AR["d.short_remaining"].replace("{amount}", "10.000 د")),
    ).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.short_remain"]));
    await waitFor(() =>
      expect(collectApi).toHaveBeenCalledWith(
        expect.objectContaining({ balanceLineId: "line-1", amountFils: 20_000 }),
      ),
    );
    /* بلا shortfall في الجسم — «يبقى مستحقاً». */
    const call = collectApi.mock.calls[0]![0] as { shortfall?: string };
    expect(call.shortfall).toBeUndefined();
  });
});

describe("M5.9 — T56 حارس الاتصال على النوافذ", () => {
  it("انقطاع الشبكة عند تأكيد إلغاء التسليم: E-OFFLINE ولا يُحفظ شيء", async () => {
    paramsValue = { saleId: "sale-x" };
    undoApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpUndoDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("manage-form-main")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    expect(navigate).not.toHaveBeenCalled();
  });

  it("انقطاع الشبكة عند تأكيد المرتجع: E-OFFLINE ولا يُحفظ شيء", async () => {
    paramsValue = { saleId: "sale-x" };
    returnApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpReturnPage />);
    await waitFor(() => expect(screen.getByTestId("manage-return-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-return-amount"), { target: { value: "5.000" } });
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("#42 (المرحلة 2-ج) — وجهة ما بعد الحفظ من المصدر (تسليم واستثناءا P-75/P-76)", () => {
  it("تسليم من «مشروعي الآن» (from=%2F): الحفظ يعود إلى مشروعي الآن لا إلى صفحة الطلب", async () => {
    paramsValue = { saleId: "sale-x" };
    searchValue = "?from=%2F";
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(deliverApi).toHaveBeenCalled());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
  });

  it("تسليم من الطلبات (from باليوم والوضع): الحفظ يعود إلى الطلبات بمعاملاتها", async () => {
    paramsValue = { saleId: "sale-x" };
    searchValue = "?from=%2Fmanage%2Ftracker%3Fday%3D2026-12-02%26mode%3Dlist";
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(deliverApi).toHaveBeenCalled());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/tracker?day=2026-12-02&mode=list"));
  });

  it("إلغاء التسليم (P-75): الحفظ ← صفحة الطلب دائماً حتى مع from، و«رجوع» ← المصدر", async () => {
    paramsValue = { saleId: "sale-x" };
    searchValue = "?from=%2Fmanage%2Factivity%2Fop-9";
    const back = render(<OpUndoDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("manage-undo-sentence")).toBeTruthy());
    /* «رجوع» يعود إلى المصدر — تفاصيل الحركة التي فتحت منه. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.back"]));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-9");
    back.unmount();
    /* الحفظ ← صفحة الطلب دائماً (P-75) لا المصدر. */
    const view = render(<OpUndoDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("manage-undo-sentence")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(undoApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-x"));
    view.unmount();
  });

  it("تصحيح السعر (P-76): الحفظ ← صفحة الطلب دائماً حتى مع from، و«رجوع» ← المصدر", async () => {
    paramsValue = { saleId: "sale-x" };
    searchValue = "?from=%2Fmanage%2Factivity%2Fop-9";
    const back = render(<OpPriceCorrectionPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-pcorr-price") as HTMLInputElement).value).toBe("50.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.back"]));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-9");
    back.unmount();
    const view = render(<OpPriceCorrectionPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-pcorr-price") as HTMLInputElement).value).toBe("50.000"),
    );
    fireEvent.change(screen.getByTestId("manage-pcorr-price"), { target: { value: "45.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(priceApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-x"));
    view.unmount();
  });
});

describe("أمر أساس القالب 2/1/2027 (البند 6 و8): «تم التسليم» على القالب المشترك", () => {
  it("سؤال واحد برقم الخادم أعلى الصفحة، وسطر الأثر بجسم التسليم نفسه فوق الزر", async () => {
    paramsValue = { saleId: "sale-x" };
    effectApi.mockResolvedValue({
      boxes: [{ kind: "cash", before: 0, after: 40_000, beforeText: "0.000 د", afterText: "40.000 د" }],
      people: [],
      sales: [
        {
          saleId: "sale-x",
          orderNo: 7,
          status: { before: "scheduled", after: "completed" },
          remaining: { before: null, after: 0, beforeText: null, afterText: "0.000 د" },
        },
      ],
    });
    render(<OpDeliverPage />);
    /* ف9: «هل استلمت {amount} الباقية؟» بمبلغ الخادم. */
    await waitFor(() =>
      expect(screen.getByText(MANAGE_STRINGS_AR["q.deliver"].replace("{amount}", "40.000 د"))).toBeTruthy(),
    );
    await waitFor(() => expect(effectApi).toHaveBeenCalledWith("deliver", expect.anything()), {
      timeout: 4_000,
    });
    await waitFor(
      () =>
        expect(screen.getByTestId("manage-effect").textContent).toContain(
          MANAGE_STRINGS_AR["fx.new_order"].length > 0
            ? MANAGE_STRINGS_AR["fx.sale_status"].replace("{status}", MANAGE_STRINGS_AR["st.completed"])
            : "",
        ),
      { timeout: 4_000 },
    );
    const [, body] = effectApi.mock.calls.at(-1)!;
    expect(body).toMatchObject({
      requestId: expect.any(String),
      saleId: "sale-x",
      actualDeliveryOn: "2026-11-20",
      collection: { amountFils: 40_000, box: "cash" },
    });
    expect(screen.getByTestId("manage-form-main").textContent).toBe(MANAGE_STRINGS_AR["op.deliver"]);
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(deliverApi).toHaveBeenCalledTimes(1));
    expect(deliverApi.mock.calls[0]![0]).toEqual(body);
  });

  it("مراجعة الـDiff: طلب بلا سعر محفوظ — لا أثر قبل جواب الخادم عن السعر المكتوب، ثم الأثر بالمبلغ الذي سيُحصَّل فعلاً", async () => {
    paramsValue = { saleId: "sale-x" };
    detailsApi.mockResolvedValue(saleDetails({ finalPriceFils: null, prepaymentFils: 0, paidFils: 0 }));
    deliverCtxApi.mockImplementation(async (query: { finalPriceFils?: number }) =>
      query.finalPriceFils === undefined
        ? deliverContext({
            collectFullFils: null,
            collectFullText: null,
            prepaymentsFils: 0,
            prepaymentsText: "0.000 د",
          })
        : deliverContext({
            collectFullFils: query.finalPriceFils,
            collectFullText: `${query.finalPriceFils / 1000}.000 د`,
            prepaymentsFils: 0,
            prepaymentsText: "0.000 د",
          }),
    );
    effectApi.mockResolvedValue({
      boxes: [{ kind: "cash", before: 0, after: 25_000, beforeText: "0.000 د", afterText: "25.000 د" }],
      people: [],
      sales: [],
    });
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-price")).toBeTruthy());
    /* قبل السعر: لا جسم ولا أثر. */
    expect(effectApi).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("manage-deliver-price"), { target: { value: "25.000" } });
    await waitFor(() =>
      expect(deliverCtxApi).toHaveBeenCalledWith(expect.objectContaining({ finalPriceFils: 25_000 })),
    );
    /* كل طلب أثر حمل المبلغ الكامل للسعر المكتوب — لا طلب بمبلغ سابق ولا بلا تحصيل. */
    await waitFor(
      () =>
        expect(effectApi).toHaveBeenCalledWith(
          "deliver",
          expect.objectContaining({ collection: { amountFils: 25_000, box: "cash" } }),
        ),
      { timeout: 4_000 },
    );
    for (const [, body] of effectApi.mock.calls) {
      expect((body as { collection?: { amountFils: number } }).collection?.amountFils).toBe(25_000);
    }
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(deliverApi).toHaveBeenCalledTimes(1));
    expect(deliverApi.mock.calls[0]![0]).toEqual(effectApi.mock.calls.at(-1)![1]);
  });
});

describe("أمر أساس القالب (البند 8): «هذا الإجراء نهائي» قبل الزر حيث لا يعكس الخادم", () => {
  it("تصحيح السعر: الجملة تسبق الزر الرئيسي مباشرة في شريط الحفظ", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpPriceCorrectionPage />);
    const finalText = await screen.findByText(MANAGE_STRINGS_AR["d.final"]);
    const main = screen.getByTestId("manage-form-main");
    const saveBar = finalText.closest(".micro-manage-sheet__save");
    expect(saveBar).not.toBeNull();
    expect(saveBar!.contains(main)).toBe(true);
    expect(
      (finalText as HTMLElement).compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
