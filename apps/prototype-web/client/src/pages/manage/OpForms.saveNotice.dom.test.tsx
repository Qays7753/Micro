/** @vitest-environment jsdom */
/* أمر «تم الحفظ» مع «تراجع» 30/12/2026 (ت2): اختبار DOM لكل صف في جدول
 * الرسائل — النموذج يسلّم نتيجة الحفظ قبل الانتقال، فتُفحص الرسالة التي
 * وصلت المخزن مباشرة بعد الحفظ الناجح:
 *  - الصف الأول (ت1): مصروف وتحصيل وسداد وإيداع وسحب وتحويل ودفعة مقدمة
 *    وتسليم ← «تم الحفظ»/«تم التسليم» مع «تراجع» عن العملية المفردة.
 *  - الصف الثاني (ت3): بيع أو طلب جديد ← «تراجع» عن البيع كاملاً بمعرّفات
 *    طلبات الحفظ (حتى 3 في «حفظ فقط»).
 *  - الصف الثالث: مرتجع وشطب وتصحيح سعر وإلغاء طلب أو عملية وتراجع تسليم
 *    وتكلفة توصيل ومستحق سابق وأي تعديل ← «تم الحفظ» وحدها بلا تراجع.
 * والنجاح يحفظ بلا استثناء، وreplay يُعامل كالنجاح العادي (نص الأمر). */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpCollectPage from "@/pages/manage/OpCollectPage";
import OpExpensePage from "@/pages/manage/OpExpensePage";
import OpOwnerPage from "@/pages/manage/OpOwnerPage";
import OpTransferPage from "@/pages/manage/OpTransferPage";
import OpSaleDeliveryPage from "@/pages/manage/OpSaleDeliveryPage";
import OpPrepaymentPage from "@/pages/manage/OpPrepaymentPage";
import OpDeliverPage from "@/pages/manage/OpDeliverPage";
import OpSalePage from "@/pages/manage/OpSalePage";
import OpReturnPage from "@/pages/manage/OpReturnPage";
import OpWriteOffPage from "@/pages/manage/OpWriteOffPage";
import OpPriceCorrectionPage from "@/pages/manage/OpPriceCorrectionPage";
import OpCancelSalePage from "@/pages/manage/OpCancelSalePage";
import OpCancelOperationPage from "@/pages/manage/OpCancelOperationPage";
import OpUndoDeliveryPage from "@/pages/manage/OpUndoDeliveryPage";
import AddPriorPage from "@/pages/manage/AddPriorPage";
import OpTrackerHidePage from "@/pages/manage/OpTrackerHidePage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import { clearSaveNotice, readSaveNotice } from "@/application/manage";
import * as api from "@/application/manage/api";
import type {
  CollectContextResponse,
  DeliverContextResponse,
  LineSuggestionsResponse,
  ManageFiguresResponse,
  SaleDetailsResponse,
  SaleDraftResponse,
} from "@/application/manage/api";

const navigate = vi.fn();
let searchValue = "";
let paramsValue: Record<string, string> = {};
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/op/collect", navigate],
  useSearch: () => searchValue,
  useParams: () => paramsValue,
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchCollectContext: vi.fn(),
    fetchDeliverContext: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    fetchSaleDetails: vi.fn(),
    fetchOperationDetails: vi.fn(),
    fetchManageEffect: vi.fn(),
    fetchSaleDraft: vi.fn(),
    fetchLineSuggestions: vi.fn(),
    collectPayment: vi.fn(),
    payDebt: vi.fn(),
    returnSale: vi.fn(),
    recordExpense: vi.fn(),
    ownerDeposit: vi.fn(),
    ownerWithdrawal: vi.fn(),
    transferBetweenBoxes: vi.fn(),
    addSaleDeliveryCost: vi.fn(),
    recordPrepayment: vi.fn(),
    correctOperation: vi.fn(),
    addPriorBalance: vi.fn(),
    createSale: vi.fn(),
    deliverSale: vi.fn(),
    saveDeliveredSale: vi.fn(),
    cancelSale: vi.fn(),
    undoDelivery: vi.fn(),
    writeOffLine: vi.fn(),
    cancelOperation: vi.fn(),
    correctPrice: vi.fn(),
    hideSaleFromTracker: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const collectCtxApi = vi.mocked(api.fetchCollectContext);
const deliverCtxApi = vi.mocked(api.fetchDeliverContext);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const detailsApi = vi.mocked(api.fetchSaleDetails);
const opDetailsApi = vi.mocked(api.fetchOperationDetails);
const draftApi = vi.mocked(api.fetchSaleDraft);
const suggestionsApi = vi.mocked(api.fetchLineSuggestions);
const collectApi = vi.mocked(api.collectPayment);
const payApi = vi.mocked(api.payDebt);
const returnApi = vi.mocked(api.returnSale);
const expenseApi = vi.mocked(api.recordExpense);
/* أمر أساس القالب (البند 8): «الرصيد الجديد» بعد الحفظ يُقرأ من أثر الخادم. */
const effectApi = vi.mocked(api.fetchManageEffect);
const depositApi = vi.mocked(api.ownerDeposit);
const withdrawApi = vi.mocked(api.ownerWithdrawal);
const transferApi = vi.mocked(api.transferBetweenBoxes);
const deliveryCostApi = vi.mocked(api.addSaleDeliveryCost);
const prepayApi = vi.mocked(api.recordPrepayment);
const correctApi = vi.mocked(api.correctOperation);
const priorApi = vi.mocked(api.addPriorBalance);
const createApi = vi.mocked(api.createSale);
const saveDeliveredApi = vi.mocked(api.saveDeliveredSale);
const cancelSaleApi = vi.mocked(api.cancelSale);
const undoDeliveryApi = vi.mocked(api.undoDelivery);
const writeOffApi = vi.mocked(api.writeOffLine);
const cancelOpApi = vi.mocked(api.cancelOperation);
const priceApi = vi.mocked(api.correctPrice);
const hideApi = vi.mocked(api.hideSaleFromTracker);
const deliverApi = vi.mocked(api.deliverSale);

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

function baseFigures(): ManageFiguresResponse {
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

function saleDetails(): SaleDetailsResponse {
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
    },
    boxesCount: 2,
    lines: [],
    deliveryCosts: [],
    history: [],
  } as unknown as SaleDetailsResponse;
}

function collectContext(): CollectContextResponse {
  return {
    names: [{ name: "سامي", remainingFils: 30_000, remainingText: "30.000 د", linesCount: 1 }],
    unnamedLines: [],
    locked: null,
    remainingAfterFils: null,
    remainingAfterText: null,
  };
}

function deliverContext(): DeliverContextResponse {
  return {
    collectFullFils: 40_000,
    collectFullText: "40.000 د",
    prepaymentsFils: 10_000,
    prepaymentsText: "10.000 د",
    defaultActualOn: "2026-11-20",
    latestPrepaymentOn: "2026-11-20",
    remainingAfterFils: null,
    remainingAfterText: null,
  };
}

function saleDraft(): SaleDraftResponse {
  return {
    lines: [{ unitCostFils: 18_000, unitCostText: "18.000" }],
    suggestedFinalFils: 25_000,
    suggestedFinalText: "25.000",
    expectedProfitFils: 7_000,
    expectedProfitText: "7.000 د",
    remainingAfterCollectFils: null,
    remainingAfterCollectText: null,
  };
}

function lineSuggestions(): LineSuggestionsResponse {
  return {
    products: [
      {
        productId: "p-1",
        name: "منسف",
        unitLabel: "صحن",
        unitPriceFils: 25_000,
        unitPriceText: "25.000",
        usedCount: 3,
      },
    ],
    descriptions: [{ description: "توصيل لحفلة", usedCount: 1 }],
    exactMatch: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  effectApi.mockResolvedValue({ boxes: [], people: [], sales: [] });
  clearSaveNotice();
  searchValue = "";
  paramsValue = {};
  figuresApi.mockResolvedValue(baseFigures());
  collectCtxApi.mockResolvedValue(collectContext());
  deliverCtxApi.mockResolvedValue(deliverContext());
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  detailsApi.mockResolvedValue(saleDetails());
  draftApi.mockResolvedValue(saleDraft());
  suggestionsApi.mockResolvedValue(lineSuggestions());
  collectApi.mockResolvedValue(applied("OP-COLLECT"));
  payApi.mockResolvedValue(applied("OP-PAY"));
  returnApi.mockResolvedValue(applied("OP-RETURN"));
  expenseApi.mockResolvedValue(applied("OP-EXPENSE"));
  depositApi.mockResolvedValue(applied("OP-OWNER-DEPOSIT"));
  withdrawApi.mockResolvedValue(applied("OP-OWNER-WITHDRAWAL"));
  transferApi.mockResolvedValue(applied("OP-TRANSFER"));
  deliveryCostApi.mockResolvedValue(applied("OP-SALE-DELIVERY-COST"));
  prepayApi.mockResolvedValue(applied("OP-PREPAYMENT"));
  correctApi.mockResolvedValue(applied("OP-CORRECT"));
  priorApi.mockResolvedValue(applied("OP-ADD-PRIOR-BALANCE"));
  createApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-create",
      kind: "OP-SALE-CREATE",
      effectiveOn: "2026-11-28",
      amountFils: 25_000,
      entryIds: [],
      data: { saleId: "sale-1" },
    },
  });
  saveDeliveredApi.mockResolvedValue({
    outcome: "applied",
    result: {
      saleId: "sale-1",
      orderNo: 1001,
      operations: [
        { operationId: "op-create", kind: "OP-SALE-CREATE" },
        { operationId: "op-deliver", kind: "OP-DELIVER" },
      ],
      deliver: { status: "completed" },
    },
  });
  deliverApi.mockResolvedValue(applied("OP-DELIVER"));
  cancelSaleApi.mockResolvedValue(applied("OP-CANCEL-SALE"));
  undoDeliveryApi.mockResolvedValue(applied("OP-UNDO-DELIVERY"));
  writeOffApi.mockResolvedValue(applied("OP-WRITE-OFF"));
  cancelOpApi.mockResolvedValue(applied("OP-CANCEL-OPERATION"));
  priceApi.mockResolvedValue(applied("OP-PRICE-CORRECTION"));
  hideApi.mockResolvedValue({ sale: {} });
});
afterEach(() => {
  cleanup();
  clearSaveNotice();
});

function expectSingleOperationUndo(operationId: string, text: "saved" | "delivered" = "saved") {
  const notice = readSaveNotice();
  expect(notice).not.toBeNull();
  expect(notice!.text).toBe(text);
  expect(notice!.undo).toEqual({ type: "operations", operationIds: [operationId] });
}

function expectSavedOnly() {
  const notice = readSaveNotice();
  expect(notice).not.toBeNull();
  expect(notice!.text).toBe("saved");
  expect(notice!.undo).toBeNull();
}

async function pickFirstProduct(): Promise<void> {
  await waitFor(() => expect(screen.getByTestId("manage-picker-product-منسف")).toBeTruthy());
  fireEvent.click(screen.getByTestId("manage-picker-product-منسف"));
  await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["f.lines"])).toBeTruthy());
}

describe("ت2 — الصف الأول: «تم الحفظ» مع «تراجع» (ت1) للعمليات المفردة", () => {
  it("مصروف: «تم الحفظ» مع «تراجع» عن العملية، ومعها الرصيد الجديد (ف18)", async () => {
    /* أمر أساس القالب (البند 8): «الرصيد الجديد» نص الخادم من أثر الحفظ نفسه. */
    effectApi.mockResolvedValue({
      boxes: [
        { kind: "cash", before: 300_000, after: 290_000, beforeText: "300.000 د", afterText: "290.000 د" },
      ],
      people: [],
      sales: [],
    });
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "10.000" } });
    fireEvent.click(screen.getByText("إيجار"));
    await waitFor(() => expect(screen.getByTestId("manage-effect").textContent).toContain("290.000 د"), {
      timeout: 4_000,
    });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(expenseApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-EXPENSE");
    expect(readSaveNotice()!.detail).toBe(
      MANAGE_STRINGS_AR["s.box_now"]
        .replace("{box}", MANAGE_STRINGS_AR["f.cash"])
        .replace("{amount}", "290.000 د"),
    );
  });

  it("تحصيل: «تم الحفظ» مع «تراجع» عن العملية", async () => {
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name")).toBeTruthy());
    fireEvent.click(screen.getByText("سامي"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("30.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(collectApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-COLLECT");
  });

  it("سداد: «تم الحفظ» مع «تراجع» عن العملية", async () => {
    searchValue = "?pay=1&line=line-1";
    collectCtxApi.mockResolvedValue({
      ...collectContext(),
      locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
    });
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(payApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-PAY");
  });

  it("إيداع: «تم الحفظ» مع «تراجع» عن العملية", async () => {
    render(<OpOwnerPage />);
    await waitFor(() => expect(screen.getByTestId("manage-owner-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-owner-amount"), { target: { value: "20.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(depositApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-OWNER-DEPOSIT");
  });

  it("سحب: «تم الحفظ» مع «تراجع» عن العملية", async () => {
    render(<OpOwnerPage />);
    await waitFor(() => expect(screen.getByTestId("manage-owner-amount")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.withdraw"]));
    fireEvent.change(screen.getByTestId("manage-owner-amount"), { target: { value: "15.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(withdrawApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-OWNER-WITHDRAWAL");
  });

  it("تحويل: «تم الحفظ» مع «تراجع» عن العملية", async () => {
    render(<OpTransferPage />);
    await waitFor(() => expect(screen.getByTestId("manage-transfer-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-transfer-amount"), { target: { value: "10.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(transferApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-TRANSFER");
  });

  it("دفعة مقدمة: «تم الحفظ» مع «تراجع» عن العملية", async () => {
    paramsValue = { saleId: "sale-x" };
    detailsApi.mockResolvedValue({
      ...saleDetails(),
      sale: { ...saleDetails().sale, prepaymentFullFils: 40_000 },
    } as unknown as SaleDetailsResponse);
    render(<OpPrepaymentPage />);
    await waitFor(() => expect(screen.getByTestId("manage-prepay-full")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(prepayApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-PREPAYMENT");
  });

  it("تسليم: «تم التسليم» مع «تراجع» عن التسليم", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(deliverApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-DELIVER", "delivered");
  });
});

describe("ت2 — الصف الثاني: «تراجع» عن بيع أو طلب كامل (ت3)", () => {
  it("«حفظ فقط»: «تم الحفظ» مع «تراجع» عن البيع بمعرّف طلب الإنشاء", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-sale-money-none"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_only"]));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(1));
    const notice = readSaveNotice();
    expect(notice!.text).toBe("saved");
    expect(notice!.undo).toEqual({
      type: "sale",
      saleId: "sale-1",
      requestIds: [createApi.mock.calls[0]![0].requestId],
    });
    /* أمر أساس القالب (البند 8): الخطوة التالية الواحدة بعد حفظ البيع هي
     * «شارك الملخص» (موجودة اليوم في صفحة الطلب). */
    expect(notice!.next).toEqual({
      label: MANAGE_STRINGS_AR["w.share_summary"],
      to: "/manage/sale/sale-1?share=1",
    });
  });

  it("«حفظ وتم التسليم»: «تم التسليم» مع «تراجع» عن البيع بمعرّف الطلب الواحد", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    await waitFor(() => expect(saveDeliveredApi).toHaveBeenCalledTimes(1));
    const notice = readSaveNotice();
    expect(notice!.text).toBe("delivered");
    expect(notice!.undo).toEqual({
      type: "sale",
      saleId: "sale-1",
      requestIds: [saveDeliveredApi.mock.calls[0]![0].requestId],
    });
    expect(notice!.next).toEqual({
      label: MANAGE_STRINGS_AR["w.share_summary"],
      to: "/manage/sale/sale-1?share=1",
    });
  });
});

describe("تصحيح المالك — السداد المفتوح من موعد دفع نصه «سُجّل الدفع»", () => {
  it("OpCollectPage بـreview=1 وpay=1: الرسالة «سُجّل الدفع» لا «تم الحفظ»", async () => {
    searchValue = "?review=1&pay=1&line=line-1&amountFils=30000&from=%2Fmanage%2Fbalances";
    collectCtxApi.mockResolvedValue({
      ...collectContext(),
      locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
    });
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(payApi).toHaveBeenCalledTimes(1));
    const notice = readSaveNotice();
    expect(notice!.text).toBe("payment");
    expect(notice!.undo).toEqual({ type: "operations", operationIds: ["op-OP-PAY"] });
  });
});

describe("تصحيح المالك — شاشة «زيادة محصَّلة» تعلن الرسالة عند الإغلاق", () => {
  it("OpSalePage: «حفظ وتم التسليم» بزيادة محصَّلة — لا رسالة قبل الإغلاق ثم «تم التسليم» مع «تراجع» البيع", async () => {
    saveDeliveredApi.mockResolvedValue({
      outcome: "applied",
      result: {
        saleId: "sale-1",
        orderNo: 1001,
        operations: [{ operationId: "op-create", kind: "OP-SALE-CREATE" }],
        deliver: { status: "completed" },
        messages: ["S-OVERPAY-KEPT"],
        overpayKeptText: "بقي 5.000 د",
      },
    });
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    await waitFor(() => expect(screen.getByTestId("manage-sale-overpaid")).toBeTruthy());
    /* قبل الإغلاق لا رسالة — الشاشة نفسها هي الإشارة. */
    expect(readSaveNotice()).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    const notice = readSaveNotice();
    expect(notice!.text).toBe("delivered");
    expect(notice!.undo).toEqual({
      type: "sale",
      saleId: "sale-1",
      requestIds: [saveDeliveredApi.mock.calls[0]![0].requestId],
    });
  });

  it("OpDeliverPage: تسليم بزيادة محصَّلة — «تم التسليم» مع «تراجع» عند الإغلاق", async () => {
    paramsValue = { saleId: "sale-x" };
    deliverApi.mockResolvedValue(
      applied("OP-DELIVER", {
        companion: {
          operationId: "op-companion",
          messages: ["S-OVERPAY-KEPT"],
          overpayKeptText: "بقي 3.000 د",
        },
      }),
    );
    render(<OpDeliverPage />);
    await waitFor(() => expect(screen.getByTestId("manage-deliver-money-full")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(screen.getByTestId("manage-deliver-overpaid")).toBeTruthy());
    expect(readSaveNotice()).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    const notice = readSaveNotice();
    expect(notice!.text).toBe("delivered");
    expect(notice!.undo).toEqual({ type: "operations", operationIds: ["op-OP-DELIVER", "op-companion"] });
  });

  it("OpCollectPage: تحصيل بزيادة محصَّلة — «تم الحفظ» مع «تراجع» عند الإغلاق", async () => {
    collectApi.mockResolvedValue(
      applied("OP-COLLECT", {
        messages: ["S-OVERPAY-KEPT"],
        overpayKeptText: "بقي 2.000 د",
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name")).toBeTruthy());
    fireEvent.click(screen.getByText("سامي"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("30.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByTestId("manage-collect-overpaid")).toBeTruthy());
    expect(readSaveNotice()).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    const notice = readSaveNotice();
    expect(notice!.text).toBe("saved");
    expect(notice!.undo).toEqual({ type: "operations", operationIds: ["op-OP-COLLECT"] });
  });
});

describe("ت2 — الصف الثالث: «تم الحفظ» وحدها بلا تراجع", () => {
  it("مرتجع: «تم الحفظ» مع «تراجع»", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpReturnPage />);
    await waitFor(() => expect(screen.getByTestId("manage-return-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-return-amount"), { target: { value: "5.000" } });
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(returnApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-RETURN");
  });

  it("شطب: «تم الحفظ» مع «تراجع»", async () => {
    searchValue = "?line=line-1";
    render(<OpWriteOffPage />);
    await waitFor(() => expect(screen.getByTestId("manage-woff-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-woff-amount"), { target: { value: "5.000" } });
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(writeOffApi).toHaveBeenCalledTimes(1));
    expectSingleOperationUndo("op-OP-WRITE-OFF");
  });

  it("تصحيح سعر: «تم الحفظ» وحدها", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpPriceCorrectionPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.save"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(priceApi).toHaveBeenCalledTimes(1));
    expectSavedOnly();
  });

  it("إلغاء طلب: «تم الحفظ» وحدها", async () => {
    paramsValue = { saleId: "sale-x" };
    detailsApi.mockResolvedValue({
      ...saleDetails(),
      sale: { ...saleDetails().sale, prepaymentFils: 0, paidFils: 0, prepaymentsText: "0.000 د" },
    } as unknown as SaleDetailsResponse);
    render(<OpCancelSalePage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.cancel_sale"])).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(cancelSaleApi).toHaveBeenCalledTimes(1));
    expectSavedOnly();
  });

  it("إلغاء عملية: «تم الحفظ» وحدها", async () => {
    paramsValue = { operationId: "op-1" };
    render(<OpCancelOperationPage />);
    await waitFor(() => expect(screen.getByTestId("manage-form-main")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(cancelOpApi).toHaveBeenCalledTimes(1));
    expectSavedOnly();
  });

  it("تراجع عن تسليم: «تم الحفظ» وحدها", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpUndoDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("manage-form-main")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(undoDeliveryApi).toHaveBeenCalledTimes(1));
    expectSavedOnly();
  });

  it("تكلفة توصيل: «تم الحفظ» وحدها", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpSaleDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("manage-sdelivery-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-sdelivery-amount"), { target: { value: "3.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(deliveryCostApi).toHaveBeenCalledTimes(1));
    expectSavedOnly();
  });

  it("مستحق سابق: «تم الحفظ» وحدها", async () => {
    render(<AddPriorPage />);
    await waitFor(() => expect(screen.getByTestId("manage-prior-name")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-prior-name"), { target: { value: "سامي" } });
    fireEvent.change(screen.getByTestId("manage-prior-amount"), { target: { value: "10.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(priorApi).toHaveBeenCalledTimes(1));
    expectSavedOnly();
  });

  it("أي تعديل (تصحيح مصروف): «تم الحفظ» وحدها بلا تراجع", async () => {
    searchValue = "?correct=op-expense&from=%2Fmanage%2Factivity%2Fop-expense";
    opDetailsApi.mockResolvedValue({
      operationId: "op-expense",
      kind: "OP-EXPENSE",
      effectiveOn: "2026-11-20",
      amountText: "10.000 د",
      deliveryCostText: null,
      boxKind: null,
      personalMoney: false,
      name: null,
      category: "rent",
      note: null,
      saleId: null,
      saleStatus: null,
      corrected: false,
      cancelled: false,
      variant: null,
      wentNegative: false,
      createdAtText: "20/11/2026 10:00",
      inputs: { amountFils: 10_000, category: "rent", payment: { type: "full" }, source: "cash" },
      returnedFromRemainderFils: null,
      previousVersions: [],
    });
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("10.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expectSavedOnly();
  });

  it("تعديل المتتبّع: «تم الحفظ» وحدها", async () => {
    paramsValue = { saleId: "sale-x" };
    render(<OpTrackerHidePage />);
    await waitFor(() =>
      expect(screen.getAllByText(MANAGE_STRINGS_AR["a.hide_tracker"]).length).toBeGreaterThan(0),
    );
    fireEvent.click(
      screen
        .getAllByText(MANAGE_STRINGS_AR["a.hide_tracker"])
        .find(el => el.closest("button") !== null)!
        .closest("button")!,
    );
    await waitFor(() => expect(hideApi).toHaveBeenCalledTimes(1));
    expectSavedOnly();
  });
});
