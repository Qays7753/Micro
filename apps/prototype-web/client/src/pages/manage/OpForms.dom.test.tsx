/** @vitest-environment jsdom */

/*
 * M5.8 (UX P-63…P-68): نماذج العمليات — التحصيل/السداد بأقفاله (خط/طلب/
 * مطابقة) ومجاميع الأسماء من الخادم، والمصروف بتصنيفه الإجباري (G-08)
 * ووضع مطابقته (G-21)، وإيداع/سحب المالك بأقفال أسئلته، والتحويل برصيدي
 * الخادم، وتوصيل الطلب، والدفعة المقدمة بمبلغها الكامل من الخادم (لا
 * طرح في الواجهة)، وT56 في كل نموذج: انقطاع الشبكة = E-OFFLINE بلا حفظ.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpCollectPage from "@/pages/manage/OpCollectPage";
import OpExpensePage from "@/pages/manage/OpExpensePage";
import OpOwnerPage from "@/pages/manage/OpOwnerPage";
import OpTransferPage from "@/pages/manage/OpTransferPage";
import OpSaleDeliveryPage from "@/pages/manage/OpSaleDeliveryPage";
import OpPrepaymentPage from "@/pages/manage/OpPrepaymentPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type {
  CollectContextResponse,
  ManageFiguresResponse,
  SaleDetailsResponse,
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
    fetchCollectContext: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    fetchSaleDetails: vi.fn(),
    fetchOperationDetails: vi.fn(),
    collectPayment: vi.fn(),
    payDebt: vi.fn(),
    recordExpense: vi.fn(),
    ownerDeposit: vi.fn(),
    ownerWithdrawal: vi.fn(),
    transferBetweenBoxes: vi.fn(),
    addSaleDeliveryCost: vi.fn(),
    recordPrepayment: vi.fn(),
    correctOperation: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
const contextApi = vi.mocked(api.fetchCollectContext);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const detailsApi = vi.mocked(api.fetchSaleDetails);
const collectApi = vi.mocked(api.collectPayment);
const payApi = vi.mocked(api.payDebt);
const expenseApi = vi.mocked(api.recordExpense);
const depositApi = vi.mocked(api.ownerDeposit);
const withdrawApi = vi.mocked(api.ownerWithdrawal);
const transferApi = vi.mocked(api.transferBetweenBoxes);
const deliveryCostApi = vi.mocked(api.addSaleDeliveryCost);
const prepayApi = vi.mocked(api.recordPrepayment);

function applied(kind: string) {
  return {
    outcome: "applied" as const,
    result: { operationId: `op-${kind}`, kind, effectiveOn: "2026-11-28", amountFils: 10_000, entryIds: [] },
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
        saleId: "sale-1",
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

function context(overrides: Partial<CollectContextResponse> = {}): CollectContextResponse {
  return {
    names: [{ name: "سامي", remainingFils: 30_000, remainingText: "30.000 د", linesCount: 1 }],
    locked: null,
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
  contextApi.mockResolvedValue(context());
  /* C-05 (تدقيق H2): الأسماء السابقة — الافتراض بلا سابقة. */
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  collectApi.mockResolvedValue(applied("OP-COLLECT"));
  payApi.mockResolvedValue(applied("OP-PAY"));
  expenseApi.mockResolvedValue(applied("OP-EXPENSE"));
  depositApi.mockResolvedValue(applied("OP-OWNER-DEPOSIT"));
  withdrawApi.mockResolvedValue(applied("OP-OWNER-WITHDRAWAL"));
  transferApi.mockResolvedValue(applied("OP-TRANSFER"));
  deliveryCostApi.mockResolvedValue(applied("OP-SALE-DELIVERY-COST"));
  prepayApi.mockResolvedValue(applied("OP-PREPAYMENT"));
});
afterEach(() => cleanup());

describe("M5.8 — P-63 تحصيل أو سداد", () => {
  it("حر: اقتراحات الأسماء بمجاميعها من الخادم والاختيار يعبّئ المبلغ — OP-COLLECT", async () => {
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name")).toBeTruthy());
    /* «بقي 30.000 د» من قراءة السياق. */
    expect(
      screen.getByText(MANAGE_STRINGS_AR["d.short_remaining"].replace("{amount}", "30.000 د")),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("سامي"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("30.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(collectApi).toHaveBeenCalledWith(
        expect.objectContaining({ amountFils: 30_000, counterpartyName: "سامي", box: "cash" }),
      ),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
  });

  it("تدقيق C-05/M13: الكتابة تُرشّح بعد حذف المسافات وتُظهر السابقة — «مح» تُرشّح «محمد»", async () => {
    contextApi.mockResolvedValue(
      context({
        names: [
          { name: "محمد", remainingFils: 30_000, remainingText: "30.000 د", linesCount: 1 },
          { name: "أم خالد", remainingFils: 18_000, remainingText: "18.000 د", linesCount: 2 },
        ],
      }),
    );
    nameSuggestionsApi.mockResolvedValue({ names: ["مطبعة النور"] });
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name")).toBeTruthy());
    /* الفارغ: الخطوط المفتوحة أولًا ثم السابقة (بلا ميتا). */
    expect(screen.getByText("محمد")).toBeTruthy();
    expect(screen.getByText("أم خالد")).toBeTruthy();
    expect(screen.getByText("مطبعة النور")).toBeTruthy();
    /* «مح» بعد حذف المسافات: «محمد» فقط — الفلترة أثناء الكتابة. */
    fireEvent.change(screen.getByTestId("manage-collect-name"), { target: { value: "مح" } });
    expect(screen.getByText("محمد")).toBeTruthy();
    expect(screen.queryByText("أم خالد")).toBeNull();
    expect(screen.queryByText("مطبعة النور")).toBeNull();
    /* اختيار «محمد» يعبّئ الاسم والمبلغ من نص الخادم. */
    fireEvent.click(screen.getByText("محمد"));
    expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("30.000");
  });

  it("مقفول على خط (?line=): الاسم للقراءة والمبلغ كامل المتبقي والمفتاح مخفي", async () => {
    searchValue = "?line=line-1";
    contextApi.mockResolvedValue(
      context({
        locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    expect(screen.getByText("سامي")).toBeTruthy();
    expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("30.000");
    /* المفتاح مخفي عند القفل. */
    expect(screen.queryByTestId("manage-collect-direction")).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(collectApi).toHaveBeenCalledWith(expect.objectContaining({ balanceLineId: "line-1" })),
    );
  });

  it("مطابقة (?recon=1): المبلغ |Δ| مقفلًا والصندوق صندوق الفرق ولا تاريخ", async () => {
    searchValue = "?recon=1&box=account&amount=40.000%20%D8%AF";
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("40.000"),
    );
    expect(screen.queryByTestId("manage-collect-box")).toBeNull();
    expect(screen.queryByTestId("manage-collect-date")).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(collectApi).toHaveBeenCalledWith(
        expect.objectContaining({ amountFils: 40_000, box: "account" }),
      ),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/reconcile"));
  });
});

describe("M5.8 — P-64 مصروف أو شراء", () => {
  it("الحفظ معطّل حتى يُختار تصنيف (G-08) والاسم إجباري مع الآجل", async () => {
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "12.500" } });
    const save = screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button")!;
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("manage-expense-category-materials_packaging"));
    await waitFor(() =>
      expect(
        (screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button") as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    /* آجل: المورد إجباري. */
    fireEvent.click(screen.getByTestId("manage-expense-payment-credit"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-NAME-REQUIRED"])).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-supplier"), { target: { value: "محل الأدوات" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(expenseApi).toHaveBeenCalledWith(
        expect.objectContaining({
          amountFils: 12_500,
          category: "materials_packaging",
          payment: { type: "credit" },
          supplierName: "محل الأدوات",
        }),
      ),
    );
  });

  it("مطابقة: مدفوع بالكامل من صندوق الفرق والدفع والتاريخ مخفيان (G-21)", async () => {
    searchValue = "?recon=1&box=account&amount=25.000%20%D8%AF";
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("25.000"),
    );
    expect(screen.queryByTestId("manage-expense-payment")).toBeNull();
    expect(screen.queryByTestId("manage-expense-date")).toBeNull();
    fireEvent.click(screen.getByTestId("manage-expense-category-transport"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(expenseApi).toHaveBeenCalledWith(
        expect.objectContaining({ amountFils: 25_000, payment: { type: "full" }, source: "account" }),
      ),
    );
  });
});

describe("M5.8 — P-65 إيداع أو سحب شخصي", () => {
  it("سحب بسلفة: الاسم إجباري ثم OP-OWNER-WITHDRAWAL بنوعه", async () => {
    render(<OpOwnerPage />);
    await waitFor(() => expect(screen.getByTestId("manage-owner-amount")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.withdraw"]));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.withdraw_loan"]));
    fireEvent.change(screen.getByTestId("manage-owner-amount"), { target: { value: "20.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-NAME-REQUIRED"])).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-owner-name"), { target: { value: "أخي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(withdrawApi).toHaveBeenCalledWith(
        expect.objectContaining({
          amountFils: 20_000,
          type: { type: "loan_given", name: "أخي" },
          box: "cash",
        }),
      ),
    );
  });

  it("سؤال مطابقة مقفول (سحب شخصي): النوع مقفول والزر الوحيد يحفظ Q12", async () => {
    searchValue = "?recon=1&mode=withdraw&box=account&amount=15.000%20%D8%AF";
    render(<OpOwnerPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-owner-amount") as HTMLInputElement).value).toBe("15.000"),
    );
    /* المفتاح والنوع مقفولان حسب السؤال — لا أزرار تبديل. */
    expect(screen.queryByTestId("manage-owner-side")).toBeNull();
    expect(screen.queryByTestId("manage-owner-kind")).toBeNull();
    expect(screen.queryByTestId("manage-owner-date")).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(withdrawApi).toHaveBeenCalledWith(
        expect.objectContaining({ amountFils: 15_000, type: { type: "personal" }, box: "account" }),
      ),
    );
  });
});

describe("M5.8 — P-66 تحويل", () => {
  it("سطر الاتجاه بأرصدة الخادم والتبديل يعكسه ثم OP-TRANSFER", async () => {
    render(<OpTransferPage />);
    await waitFor(() => expect(screen.getByTestId("manage-transfer-direction")).toBeTruthy());
    expect(
      screen.getByText(
        MANAGE_STRINGS_AR["t.from_to"].replace("{from}", "نقد: 300 د").replace("{to}", "حساب: 50 د"),
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId("manage-transfer-swap"));
    await waitFor(() =>
      expect(
        screen.getByText(
          MANAGE_STRINGS_AR["t.from_to"].replace("{from}", "حساب: 50 د").replace("{to}", "نقد: 300 د"),
        ),
      ).toBeTruthy(),
    );
    fireEvent.change(screen.getByTestId("manage-transfer-amount"), { target: { value: "10.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(transferApi).toHaveBeenCalledWith(
        expect.objectContaining({ fromBox: "account", toBox: "cash", amountFils: 10_000 }),
      ),
    );
  });
});

describe("M5.8 — P-67 تكلفة التوصيل التي دفعتها", () => {
  it("المبلغ والمصدر ثم OP-SALE-DELIVERY-COST على طلبه", async () => {
    paramsValue = { saleId: "sale-7" };
    render(<OpSaleDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("manage-sdelivery-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-sdelivery-amount"), { target: { value: "3.000" } });
    /* صندوقان: ثلاثة خيارات — المال الشخصي. */
    fireEvent.click(screen.getByTestId("manage-sdelivery-source-personal"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(deliveryCostApi).toHaveBeenCalledWith(
        expect.objectContaining({ saleId: "sale-7", amountFils: 3_000, source: "personal" }),
      ),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-7"));
  });
});

describe("M5.8 — P-68 دفعة مقدمة", () => {
  it("«المبلغ كاملاً» برقم الخادم (السعر − الدفعات) ولا طرح في الواجهة", async () => {
    paramsValue = { saleId: "sale-8" };
    detailsApi.mockResolvedValue({
      sale: {
        id: "sale-8",
        status: "scheduled",
        customerName: "سامي",
        registeredOn: "2026-11-28",
        plannedDeliveryOn: "2026-11-30",
        deliveredOn: null,
        finalPriceFils: 25_000,
        finalPriceText: "25.000 د",
        tracked: true,
        hiddenFromTracker: false,
        note: null,
        prepaymentFils: 5_000,
        expectedProfitFils: null,
        netSaleRevenueFils: 0,
        fullAmountFils: 25_000,
        paidFils: 5_000,
        paidOfFils: 25_000,
        customerRefundDueFils: null,
        customerRefundDueText: null,
        lastEditOn: null,
        prepaymentFullFils: 20_000,
        prepaymentFullText: "20.000 د",
      },
      boxesCount: 2,
      lines: [],
      deliveryCosts: [],
      history: [],
    } as unknown as SaleDetailsResponse);
    render(<OpPrepaymentPage />);
    await waitFor(() => expect(screen.getByTestId("manage-prepay-full")).toBeTruthy());
    expect(screen.getByText(`${MANAGE_STRINGS_AR["f.prepayment_full"]} (20.000 د)`)).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(prepayApi).toHaveBeenCalledWith(
        expect.objectContaining({ saleId: "sale-8", amountFils: 20_000, box: "cash" }),
      ),
    );
  });
});

describe("M5.8 — T56 حارس الاتصال على كل نموذج", () => {
  it("انقطاع الشبكة عند حفظ المصروف: E-OFFLINE ولا يُكتب شيء والمسودة باقية", async () => {
    expenseApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "9.000" } });
    fireEvent.click(screen.getByTestId("manage-expense-category-other"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-OFFLINE"])).toBeTruthy());
    expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("9.000");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("انقطاع الشبكة عند حفظ التحويل: E-OFFLINE ولا يُكتب شيء", async () => {
    transferApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpTransferPage />);
    await waitFor(() => expect(screen.getByTestId("manage-transfer-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-transfer-amount"), { target: { value: "5.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-OFFLINE"])).toBeTruthy());
    expect(navigate).not.toHaveBeenCalled();
  });
});
