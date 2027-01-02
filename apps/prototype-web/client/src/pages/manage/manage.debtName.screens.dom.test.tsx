/** @vitest-environment jsdom */

/*
 * س4 (أمر المالك 29/12/2026 — customer-debt-name): الشاشات الحالية مع دين
 * الزبون والاسم —
 *  - البيع والتسليم: حقل الاسم يظهر حين يبقى مبلغ، والحفظ بلا اسم يعرض
 *    «أدخل الاسم» (E-NAME-REQUIRED) عند الحقل بلا إرسال وكل ما كُتب باقٍ،
 *    ثم النجاح بعد كتابة الاسم بطلب واحد.
 *  - تصحيح السعر وتعديل القبض والإلغاء من السجل: إن رجع
 *    E-NAME-REQUIRED-FOR-DEBT يظهر حقل الاسم في الشاشة نفسها والرسالة
 *    عند الحقل والمدخلات باقية، والتأكيد الثاني يرسل العملية مع الاسم.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpSalePage from "@/pages/manage/OpSalePage";
import OpDeliverPage from "@/pages/manage/OpDeliverPage";
import OpPriceCorrectionPage from "@/pages/manage/OpPriceCorrectionPage";
import OpCancelOperationPage from "@/pages/manage/OpCancelOperationPage";
import OpCollectPage from "@/pages/manage/OpCollectPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type {
  CollectContextResponse,
  DeliverContextResponse,
  ManageFiguresResponse,
  OperationVersion,
  SaleDetailsResponse,
} from "@/application/manage/api";
import { ApiError } from "@/application/network";

const navigate = vi.fn();
let searchValue = "";
let paramsValue: Record<string, string> = {};
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/op/sale", navigate],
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
    fetchLineSuggestions: vi.fn(),
    fetchSaleDraft: vi.fn(),
    fetchOperationDetails: vi.fn(),
    saveDeliveredSale: vi.fn(),
    deliverSale: vi.fn(),
    correctPrice: vi.fn(),
    correctOperation: vi.fn(),
    cancelOperation: vi.fn(),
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
const suggestionsApi = vi.mocked(api.fetchLineSuggestions);
const draftApi = vi.mocked(api.fetchSaleDraft);
const opDetailsApi = vi.mocked(api.fetchOperationDetails);
const saveDeliveredApi = vi.mocked(api.saveDeliveredSale);
const deliverApi = vi.mocked(api.deliverSale);
const priceApi = vi.mocked(api.correctPrice);
const correctOpApi = vi.mocked(api.correctOperation);
const cancelOpApi = vi.mocked(api.cancelOperation);

/** رفض الخادم E-NAME-REQUIRED-FOR-DEBT بمغلّفه الحرفي. */
function debtNameRejection(): ApiError {
  return new ApiError(400, {
    code: "e-name-required-for-debt",
    message: "أدخل اسم الزبون، لأن جزءاً من المبلغ لم يُحصَّل",
    details: { code: "E-NAME-REQUIRED-FOR-DEBT", field: "customerName" },
  });
}

function baseFigures(): ManageFiguresResponse {
  return {
    period: { kind: "month", from: "2026-12-01", to: "2026-12-31", label: "12/2026", labelText: "12/2026" },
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
    ],
    totalBalance: { fils: 300_000, text: "300.000 د", textDashboard: "300 د" },
    receivables: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    payables: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    payablesPrepayments: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    whatYouHave: { fils: 300_000, text: "300.000 د", textDashboard: "300 د" },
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
    netWorth: { fils: 300_000, text: "300.000 د", textDashboard: "300 د" },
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
        counterpartyName: null,
        originOn: "2026-12-20",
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
    /* أرقام اللوحة الجديدة (ق5/ر3-ر8 — 27/12/2026): محاكاة صفرية — لا
     * تعرضها أي شاشة بعد (قاعدة الأمر 10). */
    todaySalesFils: 0,
    yesterdaySalesFils: 0,
    salesLast7Days: [],
    salesPrevious7Days: [],
    periodComparison: null,
    cumulativeProfit: { current: [], previous: null },
    dailyFigures: {
      expense: { totalFils: 0, days: 1, perDayFils: 0 },
      orderAverage: { totalFils: 0, count: 0, averageFils: null },
    },
    standingOrders: { scheduled: 0, overdue: 0, deliveredUnpaid: 0, completed: 0 },
    orderRatios: {
      delivery: { numerator: 0, denominator: 0, ratioPercentCenti: null },
      onTime: { numerator: 0, denominator: 0, ratioPercentCenti: null },
      payment: { numeratorFils: 0, denominatorFils: 0, ratioPercentCenti: null },
      collection: { numeratorFils: 0, denominatorFils: 0, ratioPercentCenti: null },
    },
  } as ManageFiguresResponse;
}

function saleDetails(overrides: Partial<SaleDetailsResponse["sale"]> = {}): SaleDetailsResponse {
  return {
    sale: {
      id: "sale-x",
      orderNo: 1001,
      plannedTimeMinutes: null,
      plannedDurationMinutes: null,
      status: "scheduled",
      customerName: null,
      title: null,
      titleText: "1 × كيك",
      registeredOn: "2026-12-20",
      plannedDeliveryOn: "2026-12-20",
      deliveredOn: null,
      finalPriceFils: 25_000,
      finalPriceText: "25.000 د",
      tracked: false,
      hiddenFromTracker: false,
      note: null,
      prepaymentFils: 0,
      expectedProfitFils: null,
      netSaleRevenueFils: 0,
      fullAmountFils: 25_000,
      paidFils: 0,
      paidOfFils: 25_000,
      customerRefundDueFils: null,
      customerRefundDueText: null,
      lastEditOn: null,
      prepaymentFullFils: 25_000,
      prepaymentFullText: "25.000 د",
      ...overrides,
    },
    boxesCount: 1,
    lines: [],
    deliveryCosts: [],
    history: [],
  } as unknown as SaleDetailsResponse;
}

function deliverContext(overrides: Partial<DeliverContextResponse> = {}): DeliverContextResponse {
  return {
    collectFullFils: 25_000,
    collectFullText: "25.000 د",
    prepaymentsFils: 0,
    prepaymentsText: "0.000 د",
    defaultActualOn: "2026-12-20",
    latestPrepaymentOn: null,
    remainingAfterFils: null,
    remainingAfterText: null,
    ...overrides,
  };
}

function collectContext(): CollectContextResponse {
  return {
    names: [],
    unnamedLines: [],
    locked: { lineId: "line-1", name: null, remainingFils: 30_000, remainingText: "30.000 د" },
    remainingAfterFils: 20_000,
    remainingAfterText: "20.000 د",
  } as CollectContextResponse;
}

function operationVersion(): OperationVersion {
  return {
    operationId: "op-9",
    kind: "OP-COLLECT",
    effectiveOn: "2026-12-20",
    amountText: "10.000 د",
    deliveryCostText: null,
    boxKind: "cash",
    personalMoney: false,
    name: null,
    category: null,
    note: null,
    saleId: "sale-x",
    saleStatus: "delivered_unpaid",
    corrected: false,
    cancelled: false,
    variant: null,
    wentNegative: false,
    createdAtText: "20/12/2026 10:00",
    inputs: null,
  } as unknown as OperationVersion;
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
  suggestionsApi.mockResolvedValue({
    products: [],
    descriptions: [],
    families: [],
  } as unknown as Awaited<ReturnType<typeof api.fetchLineSuggestions>>);
  draftApi.mockResolvedValue({
    suggestedFinalFils: 25_000,
    suggestedFinalText: "25.000",
    expectedProfitFils: 7_000,
    expectedProfitText: "7.000 د",
    lines: [],
  } as unknown as Awaited<ReturnType<typeof api.fetchSaleDraft>>);
  opDetailsApi.mockResolvedValue({
    ...operationVersion(),
    previousVersions: [],
    returnedFromRemainderFils: null,
  });
  saveDeliveredApi.mockResolvedValue({
    outcome: "applied",
    result: {
      saleId: "sale-1",
      orderNo: 1001,
      operations: [{ operationId: "op-1", kind: "OP-SALE-CREATE" }],
      deliver: { status: "delivered_unpaid" },
    },
  });
  deliverApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-2",
      kind: "OP-DELIVER",
      effectiveOn: "2026-12-20",
      amountFils: 25_000,
      entryIds: [],
    },
  });
  priceApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-3",
      kind: "OP-PRICE-CORRECTION",
      effectiveOn: "2026-12-20",
      amountFils: 30_000,
      entryIds: [],
    },
  });
  correctOpApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-4",
      kind: "OP-COLLECT",
      effectiveOn: "2026-12-20",
      amountFils: 10_000,
      entryIds: [],
    },
  });
  cancelOpApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-5",
      kind: "OP-CANCEL-OPERATION",
      effectiveOn: "2026-12-20",
      amountFils: null,
      entryIds: [],
    },
  });
});
afterEach(() => cleanup());

describe("س4 (29/12/2026) — الشاشات الحالية مع دين الزبون والاسم", () => {
  it("البيع والتسليم (P-60): بقي مبلغ بلا اسم → «أدخل الاسم» عند الحقل بلا إرسال، ثم طلب واحد بالاسم", async () => {
    render(<OpSalePage />);
    /* بند نصي مباشر من لوحة P-61. */
    await waitFor(() => expect(screen.getByTestId("manage-picker-search")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-picker-search"), { target: { value: "طلب خاص" } });
    await waitFor(() => expect(screen.getByTestId("manage-picker-free-text")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-picker-free-text"));
    await waitFor(() => expect(screen.getByText("طلب خاص")).toBeTruthy());
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    /* «لا» (يبقى المبلغ كله) → الاسم مطلوب: الكبسة بلا اسم لا ترسل شيئاً. */
    fireEvent.click(screen.getByTestId("manage-sale-money-none"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    await waitFor(() => expect(screen.getByTestId("manage-sale-customer-error")).toBeTruthy());
    expect(screen.getByTestId("manage-sale-customer-error").textContent).toBe(
      MANAGE_STRINGS_AR["E-NAME-REQUIRED"],
    );
    expect(saveDeliveredApi).not.toHaveBeenCalled();
    /* المدخلات باقية — البند والسعر كما كُتبا. */
    expect(screen.getByText("طلب خاص")).toBeTruthy();
    expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000");
    /* كتابة الاسم → طلب واحد يحمله. */
    fireEvent.change(screen.getByTestId("manage-sale-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    await waitFor(() => expect(saveDeliveredApi).toHaveBeenCalledTimes(1));
    expect(saveDeliveredApi).toHaveBeenCalledWith(
      expect.objectContaining({ customerName: "سامي", finalPriceFils: 25_000 }),
    );
    expect(saveDeliveredApi.mock.lastCall?.[0].collection).toBeUndefined();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
  });

  it("التسليم (P-70): رفض الخادم E-NAME-REQUIRED-FOR-DEBT → الحقل والرسالة عنده ثم التأكيد الثاني بالاسم", async () => {
    paramsValue = { saleId: "sale-x" };
    deliverApi.mockRejectedValueOnce(debtNameRejection());
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
    /* «لا جمع» → بقي المبلغ كله: الحقل ظاهر أصلاً (س4). */
    fireEvent.click(screen.getByTestId("manage-deliver-money-none"));
    fireEvent.change(screen.getByTestId("manage-deliver-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.confirm"]));
    /* الخادم يرفض (القرار بعد كل الكتابات — لا شيء حُفظ): الرسالة عند
     * الحقل وكل ما كُتب باقٍ. */
    await waitFor(() => expect(screen.getByTestId("manage-deliver-name-error")).toBeTruthy());
    expect(screen.getByTestId("manage-deliver-name-error").textContent).toBe(
      MANAGE_STRINGS_AR["E-NAME-REQUIRED-FOR-DEBT"],
    );
    expect((screen.getByTestId("manage-deliver-customer") as HTMLInputElement).value).toBe("سامي");
    /* التأكيد الثاني يرسل العملية مع الاسم. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.confirm"]));
    await waitFor(() =>
      expect(deliverApi).toHaveBeenCalledWith(
        expect.objectContaining({ saleId: "sale-x", customerName: "سامي" }),
      ),
    );
  });

  it("تصحيح السعر (P-76): رفض الخادم → الحقل في الشاشة نفسها والسعر باقٍ ثم النجاح بالاسم", async () => {
    paramsValue = { saleId: "sale-x" };
    priceApi.mockRejectedValueOnce(debtNameRejection());
    render(<OpPriceCorrectionPage />);
    await waitFor(() => expect(screen.getByTestId("manage-pcorr-price")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-pcorr-price"), { target: { value: "30.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    /* الرفض: يظهر الحقل والرسالة عنده، والسعر المكتوب باقٍ. */
    await waitFor(() => expect(screen.getByTestId("manage-pcorr-name-error")).toBeTruthy());
    expect(screen.getByTestId("manage-pcorr-name-error").textContent).toBe(
      MANAGE_STRINGS_AR["E-NAME-REQUIRED-FOR-DEBT"],
    );
    expect((screen.getByTestId("manage-pcorr-price") as HTMLInputElement).value).toBe("30.000");
    /* بلا اسم: كبسة التأكيد الثاني لا ترسل («أدخل الاسم» عند الحقل). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    expect(priceApi).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("manage-pcorr-name-error").textContent).toBe(
      MANAGE_STRINGS_AR["E-NAME-REQUIRED"],
    );
    /* الاسم ثم التأكيد: العملية تُرسل معه. */
    fireEvent.change(screen.getByTestId("manage-pcorr-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(priceApi).toHaveBeenCalledWith(
        expect.objectContaining({ saleId: "sale-x", newPriceFils: 30_000, customerName: "سامي" }),
      ),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-x"));
  });

  it("تعديل القبض من السجل (P-63 وضع التصحيح): رفض الخادم → الحقل ثم العملية مع الاسم", async () => {
    searchValue = "?correct=op-9&line=line-1";
    correctOpApi.mockRejectedValueOnce(debtNameRejection());
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-collect-amount"), { target: { value: "5.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    /* الرفض: يظهر الحقل والرسالة عنده والمبلغ باقٍ. */
    await waitFor(() => expect(screen.getByTestId("manage-collect-debt-name-error")).toBeTruthy());
    expect(screen.getByTestId("manage-collect-debt-name-error").textContent).toBe(
      MANAGE_STRINGS_AR["E-NAME-REQUIRED-FOR-DEBT"],
    );
    expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("5.000");
    /* الاسم ثم التأكيد: التصحيح يُرسل معه (س1). */
    fireEvent.change(screen.getByTestId("manage-collect-debt-name"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(correctOpApi).toHaveBeenCalledWith(
        expect.objectContaining({ operationId: "op-9", customerName: "سامي" }),
      ),
    );
  });

  it("الإلغاء من السجل (P-79): رفض الخادم → الحقل ثم الإلغاء مع الاسم", async () => {
    paramsValue = { operationId: "op-9" };
    cancelOpApi.mockRejectedValueOnce(debtNameRejection());
    render(<OpCancelOperationPage />);
    await waitFor(() => expect(screen.getByTestId("manage-cancelop-sentence")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.confirm"]));
    /* الرفض: يظهر الحقل والرسالة عنده. */
    await waitFor(() => expect(screen.getByTestId("manage-cancelop-name-error")).toBeTruthy());
    expect(screen.getByTestId("manage-cancelop-name-error").textContent).toBe(
      MANAGE_STRINGS_AR["E-NAME-REQUIRED-FOR-DEBT"],
    );
    /* الاسم ثم التأكيد: الإلغاء يُرسل معه. */
    fireEvent.change(screen.getByTestId("manage-cancelop-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.confirm"]));
    await waitFor(() =>
      expect(cancelOpApi).toHaveBeenCalledWith(
        expect.objectContaining({ operationId: "op-9", customerName: "سامي" }),
      ),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/activity/op-9"));
  });
});
