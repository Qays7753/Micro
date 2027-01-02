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
import OpReturnPage from "@/pages/manage/OpReturnPage";
import OpWriteOffPage from "@/pages/manage/OpWriteOffPage";
import AddPriorPage from "@/pages/manage/AddPriorPage";
import BoxAddPage from "@/pages/manage/BoxAddPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import { clearFormDrafts, markSessionExpired } from "@/application/manage/formDraft";
import * as api from "@/application/manage/api";
import { ApiError } from "@/application/network";
import type {
  CollectContextResponse,
  ManageFiguresResponse,
  OperationVersion,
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
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchCollectContext: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    fetchSaleDetails: vi.fn(),
    fetchOperationDetails: vi.fn(),
    fetchExpenseOccurrenceSuggestion: vi.fn(),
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
    addManageBox: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const contextApi = vi.mocked(api.fetchCollectContext);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const detailsApi = vi.mocked(api.fetchSaleDetails);
const collectApi = vi.mocked(api.collectPayment);
const returnApi = vi.mocked(api.returnSale);
const payApi = vi.mocked(api.payDebt);
const expenseApi = vi.mocked(api.recordExpense);
const depositApi = vi.mocked(api.ownerDeposit);
const withdrawApi = vi.mocked(api.ownerWithdrawal);
const transferApi = vi.mocked(api.transferBetweenBoxes);
const deliveryCostApi = vi.mocked(api.addSaleDeliveryCost);
const prepayApi = vi.mocked(api.recordPrepayment);
const operationDetailsApi = vi.mocked(api.fetchOperationDetails);
const suggestionApi = vi.mocked(api.fetchExpenseOccurrenceSuggestion);
const correctApi = vi.mocked(api.correctOperation);
const priorApi = vi.mocked(api.addPriorBalance);
const boxAddApi = vi.mocked(api.addManageBox);

/** #37 (المرحلة 2-أ): تفاصيل حركة بوضع التعديل — inputs المحفوظة هي
 * مصدر التعبئة، والأعمدة للعرض فقط. */
function operationDetails(
  overrides: Partial<OperationVersion> = {},
  inputs: Record<string, unknown> | null = null,
): OperationVersion & { previousVersions: OperationVersion[]; returnedFromRemainderFils: number | null } {
  return {
    operationId: "op-correct",
    kind: "OP-EXPENSE",
    effectiveOn: "2026-12-20",
    amountText: "10.000 د",
    deliveryCostText: null,
    boxKind: null,
    personalMoney: false,
    name: null,
    category: null,
    note: null,
    saleId: null,
    saleStatus: null,
    corrected: false,
    cancelled: false,
    variant: null,
    wentNegative: false,
    createdAtText: "20/12/2026 10:00",
    inputs,
    returnedFromRemainderFils: null,
    ...overrides,
    previousVersions: [],
  };
}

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
    unnamedLines: [],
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
  suggestionApi.mockResolvedValue({ occurrence: null });
  collectApi.mockResolvedValue(applied("OP-COLLECT"));
  returnApi.mockResolvedValue(applied("OP-RETURN"));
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
  it("ن2 (المرحلة 2-أ): التصنيف الناقص — رسالة عند الحقل وتركيز لا زر معطّل (G-08: بلا افتراض) والاسم إجباري مع الآجل", async () => {
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "12.500" } });
    /* ن2: الزر لم يعد يُعطَّل لنقص التصنيف — الضغطة تصل الحفظ فتظهر
     * E-CATEGORY عند الحقل نفسه وينتقل التركيز إليه ولا يُرسل طلب. */
    const save = screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button")!;
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-CATEGORY"])).toBeTruthy());
    /* الرسالة عند الحقل نفسه — داخل حقل التصنيف لا آخر الصفحة. */
    expect(
      screen
        .getByTestId("manage-expense-category-error")
        .closest(".micro-manage-field")
        ?.querySelector('[data-testid="manage-expense-category"]'),
    ).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("manage-expense-category-materials_packaging"));
    expect(expenseApi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("manage-expense-category-materials_packaging"));
    await waitFor(() => expect(screen.queryByTestId("manage-expense-category-error")).toBeNull());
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

  it("#9/#36 (المرحلة 2-أ): تعديل مصروف جزئي بمال شخصي وتوصيل وتصنيف ومورد وملاحظة — كل الحقول من inputs والحفظ بلا تغيير يعيد ما قرأه", async () => {
    searchValue = "?correct=op-exp";
    /* آخر حركة من الحساب — المصدر في وضع التعديل من inputs لا من آخر صندوق (#10). */
    figuresApi.mockResolvedValue(baseFigures({ lastBoxKind: "account" }));
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        {
          amountText: "12.000 د",
          deliveryCostText: "2.000 د",
          personalMoney: true,
          name: "أحمد",
          category: "gas",
          note: "ملاحظة المصروف",
        },
        {
          amountFils: 10_000,
          deliveryCostFils: 2_000,
          category: "gas",
          payment: { type: "partial", paidFils: 5_000 },
          source: "personal",
          supplierName: "أحمد",
          effectiveOn: "2026-12-20",
          note: "ملاحظة المصروف",
        },
      ),
    );
    render(<OpExpensePage />);
    /* #36: المبلغ 10 لا الإجمالي 12، والتوصيل 2 وحده. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("10.000"),
    );
    expect((screen.getByTestId("manage-expense-delivery") as HTMLInputElement).value).toBe("2.000");
    /* #9: التصنيف مفتاحاً لا نصاً معروضاً. */
    expect((screen.getByTestId("manage-expense-category-gas") as HTMLInputElement).checked).toBe(true);
    /* #9: نوع الدفع والمدفوع. */
    expect((screen.getByTestId("manage-expense-payment-partial") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("manage-expense-paid") as HTMLInputElement).value).toBe("5.000");
    /* #9/#10: المصدر من inputs (المال الشخصي) لا من آخر صندوق (الحساب). */
    expect((screen.getByTestId("manage-expense-source-personal") as HTMLInputElement).checked).toBe(true);
    /* #9: المورد من اسمه المحفوظ. */
    expect((screen.getByTestId("manage-expense-supplier") as HTMLInputElement).value).toBe("أحمد");
    /* الملاحظة والتاريخ كما حُفظا. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.show_more"]));
    expect((screen.getByTestId("manage-expense-note") as HTMLInputElement).value).toBe("ملاحظة المصروف");
    expect(screen.getByDisplayValue("2026-12-20")).toBeTruthy();
    /* الحفظ بلا تغيير يعيد ما قرأه بالضبط. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(correctApi).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: "op-exp",
        inputs: expect.objectContaining({
          amountFils: 10_000,
          deliveryCostFils: 2_000,
          category: "gas",
          payment: { type: "partial", paidFils: 5_000 },
          source: "personal",
          supplierName: "أحمد",
          effectiveOn: "2026-12-20",
          note: "ملاحظة المصروف",
        }),
      }),
    );
  });

  it("أمر أساس القالب (مراجعة الـDiff): في وضع التعديل يُطلب الأثر بجسم التصحيح نفسه الذي يُرسل", async () => {
    searchValue = "?correct=op-exp";
    figuresApi.mockResolvedValue(baseFigures({ lastBoxKind: "account" }));
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { amountText: "12.000 د", name: "أحمد", category: "gas" },
        { amountFils: 10_000, category: "gas", payment: { type: "full" }, source: "cash" },
      ),
    );
    const effectApi = vi
      .spyOn(api, "fetchManageEffect")
      .mockResolvedValue({ boxes: [], people: [], sales: [] } as never);
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("10.000"),
    );
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "15.000" } });
    await waitFor(
      () =>
        expect(effectApi).toHaveBeenCalledWith(
          "correct",
          expect.objectContaining({
            operationId: "op-exp",
            inputs: expect.objectContaining({ amountFils: 15_000 }),
          }),
        ),
      { timeout: 4_000 },
    );
    expect(screen.queryByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    /* الجسم نفسه حرفياً: ما حُفظ هو ما عُرض أثره. */
    expect(correctApi.mock.calls[0]?.[0]).toEqual(effectApi.mock.calls.at(-1)?.[1]);
    effectApi.mockRestore();
  });

  it("#9 (المرحلة 2-أ): تعديل مصروف كامل وآجل (كل نوع دفع) — نوع الدفع من inputs", async () => {
    for (const [payment, checked, supplier] of [
      ["full", "manage-expense-payment-full", null],
      ["credit", "manage-expense-payment-credit", "مؤسسة النقل"],
    ] as const) {
      searchValue = "?correct=op-exp";
      figuresApi.mockResolvedValue(baseFigures({ lastBoxKind: "account" }));
      operationDetailsApi.mockResolvedValue(
        operationDetails(
          { name: supplier, category: "transport" },
          {
            amountFils: 7_000,
            category: "transport",
            payment: payment === "full" ? { type: "full" } : { type: "credit" },
            ...(payment === "credit" ? { supplierName: supplier } : { source: "cash" }),
            effectiveOn: "2026-12-20",
          },
        ),
      );
      render(<OpExpensePage />);
      await waitFor(() => expect((screen.getByTestId(checked) as HTMLInputElement).checked).toBe(true));
      expect((screen.getByTestId("manage-expense-category-transport") as HTMLInputElement).checked).toBe(
        true,
      );
      if (supplier !== null) {
        expect((screen.getByTestId("manage-expense-supplier") as HTMLInputElement).value).toBe(supplier);
      }
      fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
      await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
      expect(correctApi).toHaveBeenCalledWith(
        expect.objectContaining({
          operationId: "op-exp",
          inputs: expect.objectContaining({
            amountFils: 7_000,
            category: "transport",
            payment: payment === "full" ? { type: "full" } : { type: "credit" },
            ...(payment === "credit" ? { supplierName: supplier } : { source: "cash" }),
          }),
        }),
      );
      cleanup();
      vi.clearAllMocks();
      figuresApi.mockResolvedValue(baseFigures());
      contextApi.mockResolvedValue(context());
      nameSuggestionsApi.mockResolvedValue({ names: [] });
    }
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

  it("أمر أساس القالب (البند 6): سؤال واحد، وسطر الأثر بجسم الحفظ نفسه من الخادم", async () => {
    paramsValue = { saleId: "sale-7" };
    const effectApi = vi.spyOn(api, "fetchManageEffect").mockResolvedValue({
      boxes: [
        { kind: "cash", before: 100_000, after: 97_000, beforeText: "100.000 د", afterText: "97.000 د" },
      ],
      people: [],
      sales: [],
    } as never);
    render(<OpSaleDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("manage-sdelivery-amount")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["q.delivery_cost"])).toBeTruthy();
    fireEvent.change(screen.getByTestId("manage-sdelivery-amount"), { target: { value: "3.000" } });
    await waitFor(
      () => {
        expect(effectApi).toHaveBeenCalledWith(
          "sale-delivery-cost",
          expect.objectContaining({ saleId: "sale-7", amountFils: 3_000, source: "cash" }),
        );
        expect(screen.getByTestId("manage-effect").textContent).toContain(
          MANAGE_STRINGS_AR["fx.box"]
            .replace("{box}", MANAGE_STRINGS_AR["f.cash"])
            .replace("{amount}", "97.000 د"),
        );
      },
      { timeout: 4_000 },
    );
    effectApi.mockRestore();
  });
});

describe("M5.8 — P-68 دفعة مقدمة", () => {
  it("«المبلغ كاملاً» برقم الخادم (السعر − الدفعات) ولا طرح في الواجهة", async () => {
    paramsValue = { saleId: "sale-8" };
    detailsApi.mockResolvedValue({
      sale: {
        id: "sale-8",
        orderNo: null,
        plannedTimeMinutes: null,
        plannedDurationMinutes: null,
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

describe("#38 (المرحلة 2-أ) — تعديل تحويل يفتح بالاتجاه المحفوظ من inputs", () => {
  /* القبول: تحويل من الحساب إلى النقد — التعديل يفتح بالاتجاه نفسه،
   * والحفظ بلا تغيير يبقي الاتجاه (رصيد الصندوقين يثبته اختبار العامل
   * في manage.phase2a.correctInputs.test.ts للاتجاهين). */
  for (const [from, to] of [
    ["account", "cash"],
    ["cash", "account"],
  ] as const) {
    it(`تحويل ${from === "account" ? "من الحساب إلى النقد" : "من النقد إلى الحساب"}: الاتجاه والحفظ بلا تغيير`, async () => {
      searchValue = "?correct=op-transfer";
      figuresApi.mockResolvedValue(baseFigures());
      /* boxKind العمودي قد يعكس الاتجاه (LIMIT 1 على قيدين) — الاتجاه
       * من inputs فقط. */
      operationDetailsApi.mockResolvedValue(
        operationDetails(
          { kind: "OP-TRANSFER", boxKind: to },
          { amountFils: 15_000, fromBox: from, toBox: to, effectiveOn: "2026-12-20" },
        ),
      );
      render(<OpTransferPage />);
      await waitFor(() =>
        expect((screen.getByTestId("manage-transfer-amount") as HTMLInputElement).value).toBe("15.000"),
      );
      /* سطر الاتجاه يعرض «من <الصندوق المحفوظ> إلى <الآخر>». */
      const direction = screen.getByTestId("manage-transfer-direction").textContent ?? "";
      expect(direction).toContain(`من ${from === "account" ? "حساب" : "نقد"}`);
      expect(direction).toContain(`إلى ${to === "account" ? "حساب" : "نقد"}`);
      /* الحفظ بلا تغيير يعيد الاتجاه نفسه. */
      fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
      await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
      expect(correctApi).toHaveBeenCalledWith(
        expect.objectContaining({
          operationId: "op-transfer",
          inputs: expect.objectContaining({ fromBox: from, toBox: to, amountFils: 15_000 }),
        }),
      );
    });
  }
});

describe("#10 (المرحلة 2-أ) — الصندوق بالتعديل من inputs لا آخر صندوق", () => {
  /* القبول الحرفي: حركة من صندوق النقد، وآخر حركة كانت من الحساب —
   * التعديل يفتح على النقد. لكل شاشة من الشاشات الخمس. */
  it("تحصيل (?correct=): الصندوق من inputs.box", async () => {
    searchValue = "?correct=op-collect";
    figuresApi.mockResolvedValue(baseFigures({ lastBoxKind: "account" }));
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-COLLECT", name: "سامي" },
        { amountFils: 40_000, box: "cash", counterpartyName: "سامي", effectiveOn: "2026-12-20" },
      ),
    );
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-box-cash") as HTMLInputElement).checked).toBe(true),
    );
    expect((screen.getByTestId("manage-collect-box-account") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("40.000");
    expect((screen.getByTestId("manage-collect-name") as HTMLInputElement).value).toBe("سامي");
  });

  it("إيداع (?correct=): الصندوق من inputs.box والنوع والاسم من inputs", async () => {
    searchValue = "?correct=op-dep";
    figuresApi.mockResolvedValue(baseFigures({ lastBoxKind: "account" }));
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-OWNER-DEPOSIT", variant: "borrowed" },
        {
          amountFils: 30_000,
          box: "cash",
          source: { type: "borrowed", name: "خالد" },
          effectiveOn: "2026-12-20",
          note: "قرض من خالد",
        },
      ),
    );
    render(<OpOwnerPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-owner-box-cash") as HTMLInputElement).checked).toBe(true),
    );
    expect((screen.getByTestId("manage-owner-box-account") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("manage-owner-amount") as HTMLInputElement).value).toBe("30.000");
    expect((screen.getByTestId("manage-owner-name") as HTMLInputElement).value).toBe("خالد");
    /* #29 (المرحلة 2-ج): الملاحظة معبّأة من inputs وتُرسل في جسم التصحيح —
     * كانت تُعبّى ولا تُحفظ. */
    fireEvent.click(screen.getByTestId("manage-owner-more"));
    expect((screen.getByTestId("manage-owner-note") as HTMLInputElement).value).toBe("قرض من خالد");
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(correctApi).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: "op-dep",
        inputs: expect.objectContaining({ amountFils: 30_000, box: "cash", note: "قرض من خالد" }),
      }),
    );
  });

  it("دفعة مقدمة (من رابطها المباشر مع رقم الطلب): الصندوق من inputs.box", async () => {
    paramsValue = { saleId: "sale-8" };
    searchValue = "?correct=op-prepay";
    figuresApi.mockResolvedValue(baseFigures({ lastBoxKind: "account" }));
    detailsApi.mockResolvedValue({
      sale: {
        id: "sale-8",
        orderNo: null,
        plannedTimeMinutes: null,
        plannedDurationMinutes: null,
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
    } as unknown as Awaited<ReturnType<typeof api.fetchSaleDetails>>);
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-PREPAYMENT", saleId: "sale-8" },
        { saleId: "sale-8", amountFils: 20_000, box: "cash", effectiveOn: "2026-12-20" },
      ),
    );
    render(<OpPrepaymentPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-prepay-box-cash") as HTMLInputElement).checked).toBe(true),
    );
    expect((screen.getByTestId("manage-prepay-box-account") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("manage-prepay-amount") as HTMLInputElement).value).toBe("20.000");
  });

  it("توصيل طلب (من رابطه المباشر مع رقم الطلب): المصدر من inputs.source", async () => {
    paramsValue = { saleId: "sale-7" };
    searchValue = "?correct=op-sdcost";
    figuresApi.mockResolvedValue(baseFigures({ lastBoxKind: "account" }));
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-SALE-DELIVERY-COST", saleId: "sale-7" },
        { saleId: "sale-7", amountFils: 3_000, source: "cash", effectiveOn: "2026-12-20" },
      ),
    );
    render(<OpSaleDeliveryPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-sdelivery-source-cash") as HTMLInputElement).checked).toBe(true),
    );
    expect((screen.getByTestId("manage-sdelivery-source-account") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("manage-sdelivery-amount") as HTMLInputElement).value).toBe("3.000");
  });

  it("مرتجع (من رابطه المباشر مع رقم الطلب): طريقة الرد وصندوقها من inputs.refund", async () => {
    paramsValue = { saleId: "sale-1" };
    searchValue = "?correct=op-return";
    figuresApi.mockResolvedValue(baseFigures({ lastBoxKind: "account" }));
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-RETURN", saleId: "sale-1" },
        {
          saleId: "sale-1",
          amountFils: 40_000,
          refund: { mode: "now", box: "cash" },
          effectiveOn: "2026-12-20",
        },
      ),
    );
    render(<OpReturnPage />);
    /* المبلغ 40 أكثر من متبقي sale-1 (30) — سؤال الرد ظاهر بصندوقه. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-return-box-cash") as HTMLInputElement).checked).toBe(true),
    );
    expect((screen.getByTestId("manage-return-box-account") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("manage-return-amount") as HTMLInputElement).value).toBe("40.000");
    expect(
      (
        screen
          .getByText(MANAGE_STRINGS_AR["f.refund_now"])
          .closest("label")!
          .querySelector("input") as HTMLInputElement
      ).checked,
    ).toBe(true);
  });

  it("#30 (المرحلة 2-ج): رفض تصحيح التحصيل يعرض P-80 بالمكوّن المشترك", async () => {
    searchValue = "?correct=op-collect";
    figuresApi.mockResolvedValue(baseFigures());
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-COLLECT", name: "سامي" },
        { amountFils: 40_000, box: "cash", counterpartyName: "سامي", effectiveOn: "2026-12-20" },
      ),
    );
    correctApi.mockRejectedValue(
      new ApiError(409, {
        code: "E-CORRECTION-BREAKS-BALANCES",
        message: MANAGE_STRINGS_AR["E-CORRECTION-BREAKS-BALANCES"],
        details: {
          operations: [{ operationId: "op-pay", kind: "OP-PAY", effectiveOn: "2026-11-26" }],
        },
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("40.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    /* P-80: الجملة + صف الحركة المعتمِدة — نفس قائمة شاشة الإلغاء. */
    await waitFor(() => expect(screen.getByTestId("manage-collect-refused")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["E-CORRECTION-BREAKS-BALANCES"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["op.pay"])).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.pay"]));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-pay");
    /* «حسناً» يعيد إلى النموذج بمدخلاته. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("40.000"),
    );
  });

  it("#12 (المرحلة 2-ج): تعديل مرتجع بكامل المتبقي — لا سؤال رد خاطئ (استثناء الأصل برقم الخادم)", async () => {
    paramsValue = { saleId: "sale-1" };
    searchValue = "?correct=op-return";
    /* الأصل أخذ كامل المتبقي (20) فمتبقي sale-1 صفر الآن — بدون الاستثناء
     * يظهر سؤال الرد خطأً لأي مبلغ. */
    figuresApi.mockResolvedValue(
      baseFigures({
        balanceLines: [
          {
            id: "line-1",
            direction: "to_me",
            kind: "sale_remainder",
            counterpartyName: "سامي",
            originOn: "2026-11-20",
            outstandingFils: 0,
            overdue: false,
            text: "0.000 د",
            saleId: "sale-1",
          },
        ],
      }),
    );
    operationDetailsApi.mockResolvedValue({
      ...operationDetails(
        { kind: "OP-RETURN", saleId: "sale-1" },
        {
          saleId: "sale-1",
          amountFils: 20_000,
          refund: { mode: "now", box: "cash" },
          effectiveOn: "2026-12-20",
        },
      ),
      returnedFromRemainderFils: 20_000,
    });
    render(<OpReturnPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-return-amount") as HTMLInputElement).value).toBe("20.000"),
    );
    /* 20 ليس أكبر من المتبقي بعد استثناء الأصل (0+20) — لا سؤال رد. */
    expect(screen.queryByTestId("manage-return-refund")).toBeNull();
    /* 25 أكبر من 20 — السؤال يظهر. */
    fireEvent.change(screen.getByTestId("manage-return-amount"), { target: { value: "25.000" } });
    await waitFor(() => expect(screen.getByTestId("manage-return-refund")).toBeTruthy());
  });
});

describe("#5 (المرحلة 2-ج) — تعديل مستحق/التزام سابق", () => {
  it("مستحق: يفتح معبأ (الاتجاه والاسم والمبلغ والتاريخ) والحفظ OP-CORRECT بالتغييرات", async () => {
    searchValue = "?correct=op-prior&from=%2Fmanage%2Factivity%2Fop-prior";
    operationDetailsApi.mockResolvedValue({
      ...operationDetails(
        { kind: "OP-ADD-PRIOR-BALANCE", variant: "to_me", name: "سامي", operationId: "op-prior" },
        { direction: "to_me", counterpartyName: "سامي", amountFils: 10_000, originOn: "2026-11-10" },
      ),
    });
    render(<AddPriorPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-prior-amount") as HTMLInputElement).value).toBe("10.000"),
    );
    expect((screen.getByTestId("manage-prior-name") as HTMLInputElement).value).toBe("سامي");
    /* سطر التاريخ ظاهر بالتاريخ الأصلي. */
    expect((screen.getByTestId("manage-prior-date-input") as HTMLInputElement).value).toBe("2026-11-10");
    /* العنوان باتجاه الأصل (مستحق). */
    expect(screen.getByText(MANAGE_STRINGS_AR["a.add_prior"])).toBeTruthy();
    /* تغيير المبلغ والتاريخ ثم الحفظ تصحيحاً. */
    fireEvent.change(screen.getByTestId("manage-prior-amount"), { target: { value: "15.000" } });
    fireEvent.change(screen.getByTestId("manage-prior-date-input"), { target: { value: "2026-11-15" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(correctApi).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: "op-prior",
        inputs: expect.objectContaining({
          direction: "to_me",
          counterpartyName: "سامي",
          amountFils: 15_000,
          originOn: "2026-11-15",
        }),
      }),
    );
    expect(priorApi).not.toHaveBeenCalled();
  });

  it("التزام: يفتح بعنوانه واتجاهه والحفظ يمرره", async () => {
    searchValue = "?correct=op-prior2";
    operationDetailsApi.mockResolvedValue({
      ...operationDetails(
        { kind: "OP-ADD-PRIOR-BALANCE", variant: "by_me", name: "محل الأدوات", operationId: "op-prior2" },
        { direction: "by_me", counterpartyName: "محل الأدوات", amountFils: 8_000, originOn: "2026-11-05" },
      ),
    });
    render(<AddPriorPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-prior-amount") as HTMLInputElement).value).toBe("8.000"),
    );
    expect(screen.getByText(MANAGE_STRINGS_AR["a.add_prior_payable"])).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(correctApi).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: "op-prior2",
        inputs: expect.objectContaining({
          direction: "by_me",
          counterpartyName: "محل الأدوات",
          amountFils: 8_000,
        }),
      }),
    );
  });
});

describe("#12 (المرحلة 2-ج) — تعديل دفعة على طلب مسلّم يعرض P-80", () => {
  it("رفض E-CORRECTION-BREAKS-BALANCES بقائمة الحركات — صف لكل حركة يفتح تفاصيلها و«حسناً» يعيد للنموذج", async () => {
    paramsValue = { saleId: "sale-8" };
    searchValue = "?correct=op-prepay&from=%2Fmanage%2Factivity%2Fop-prepay";
    detailsApi.mockResolvedValue({
      sale: {
        id: "sale-8",
        orderNo: null,
        plannedTimeMinutes: null,
        plannedDurationMinutes: null,
        status: "completed",
        customerName: "سامي",
        registeredOn: "2026-11-28",
        plannedDeliveryOn: "2026-11-30",
        deliveredOn: "2026-11-30",
        finalPriceFils: 25_000,
        finalPriceText: "25.000 د",
        tracked: true,
        hiddenFromTracker: false,
        note: null,
        prepaymentFils: 5_000,
        expectedProfitFils: null,
        netSaleRevenueFils: 25_000,
        fullAmountFils: 25_000,
        paidFils: 25_000,
        paidOfFils: 25_000,
        customerRefundDueFils: null,
        customerRefundDueText: null,
        lastEditOn: null,
        prepaymentFullFils: null,
        prepaymentFullText: null,
      },
      boxesCount: 2,
      lines: [],
      deliveryCosts: [],
      history: [],
    } as unknown as SaleDetailsResponse);
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-PREPAYMENT", saleId: "sale-8" },
        { saleId: "sale-8", amountFils: 10_000, box: "cash", effectiveOn: "2026-12-20" },
      ),
    );
    /* T35: الخادم يرفض تصحيح دفعة على طلب مسلّم — بالحركات المعتمِدة. */
    correctApi.mockRejectedValue(
      new ApiError(409, {
        code: "E-CORRECTION-BREAKS-BALANCES",
        message: MANAGE_STRINGS_AR["E-CORRECTION-BREAKS-BALANCES"],
        details: {
          operations: [{ operationId: "op-deliver", kind: "OP-DELIVER", effectiveOn: "2026-11-30" }],
        },
      }),
    );
    render(<OpPrepaymentPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-prepay-amount") as HTMLInputElement).value).toBe("10.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    /* P-80: الجملة + قائمة الحركات المعتمِدة. */
    await waitFor(() => expect(screen.getByTestId("manage-prepay-refused")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["E-CORRECTION-BREAKS-BALANCES"])).toBeTruthy();
    fireEvent.click(screen.getByText("تسليم"));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-deliver");
    /* «حسناً» يعيد إلى النموذج بمدخلاته. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    await waitFor(() =>
      expect((screen.getByTestId("manage-prepay-amount") as HTMLInputElement).value).toBe("10.000"),
    );
  });
});

describe("#28 (المرحلة 2-أ) — المصروف: توصيل غير صالح يوقف الحفظ", () => {
  it("مصروف بتوصيل غير صالح ← E-AMOUNT ولا يُرسل طلب", async () => {
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "12.500" } });
    fireEvent.click(screen.getByTestId("manage-expense-category-gas"));
    fireEvent.change(screen.getByTestId("manage-expense-delivery"), { target: { value: "1.2.3" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeTruthy());
    expect(expenseApi).not.toHaveBeenCalled();
    expect(correctApi).not.toHaveBeenCalled();
    /* القيم المكتوبة باقية (لا تُمسح). */
    expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("12.500");
  });
});

describe("ن2/#51 (المرحلة 2-أ) — رسالة الحقل الناقص ورسالة الفشل فوق زر الحفظ", () => {
  it("#51: فشل حفظ المصروف — الرسالة داخل شريط الحفظ فوق الزر الأساسي (role=alert) والقيم باقية", async () => {
    /* عُدّل بأمر أساس القالب (البند 2): ضاع الرد فالفحص بالطلب نفسه ثم
     * «لم نتأكد بعد» — لا E-OFFLINE حيث لا يُعرف. */
    expenseApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "12.500" } });
    fireEvent.click(screen.getByTestId("manage-expense-category-gas"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    /* بنية #51: الإشارة داخل شريط الحفظ الثابت نفسه (فلا تختفي تحت الشريط
     * عند 390×844 و320×640) وتسبق زر الحفظ الأساسي. */
    const alert = screen.getByRole("alert");
    const saveBar = alert.closest(".micro-manage-sheet__save");
    expect(saveBar).not.toBeNull();
    const commitButton = saveBar!.querySelector("button");
    expect(commitButton).not.toBeNull();
    expect(
      (alert as HTMLElement).compareDocumentPosition(commitButton!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    /* القيم المكتوبة باقية والمسودة لم تُمسح. */
    expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("12.500");
    /* «تحقّق الآن» يعيد الطلب نفسه فينجح، فتختفي الرسالة ويُنتقل. */
    expenseApi.mockResolvedValue(applied("OP-EXPENSE"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.check_now"]));
    await waitFor(() => expect(screen.queryByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeNull());
    expect(expenseApi).toHaveBeenCalledTimes(3);
  });

  it("ن2: «مستحق سابق» بلا اسم ولا مبلغ — رسالة عند الحقل الأول الناقص وتركيز عليه ولا يُرسل طلب", async () => {
    render(<AddPriorPage />);
    await waitFor(() => expect(screen.getByTestId("manage-prior-name")).toBeTruthy());
    const save = screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button") as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-NAME-REQUIRED"])).toBeTruthy());
    expect(document.activeElement).toBe(screen.getByTestId("manage-prior-name"));
    fireEvent.change(screen.getByTestId("manage-prior-name"), { target: { value: "سامي" } });
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeTruthy());
    expect(document.activeElement).toBe(screen.getByTestId("manage-prior-amount"));
    expect(priorApi).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("manage-prior-amount"), { target: { value: "10.000" } });
    fireEvent.click(save);
    await waitFor(() => expect(priorApi).toHaveBeenCalledTimes(1));
  });

  it("ن2: «إضافة صندوق» بلا مبلغ — E-AMOUNT عند الحقل وتركيز عليه ولا يُرسل طلب", async () => {
    render(<BoxAddPage />);
    await waitFor(() => expect(screen.getByTestId("manage-box-add-amount")).toBeTruthy());
    const save = screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button") as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeTruthy());
    expect(document.activeElement).toBe(screen.getByTestId("manage-box-add-amount"));
    expect(boxAddApi).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("manage-box-add-amount"), { target: { value: "50.000" } });
    fireEvent.click(save);
    await waitFor(() => expect(boxAddApi).toHaveBeenCalledTimes(1));
  });
});

describe("#50 (المرحلة 2-أ) — بعد التعديل تظهر العملية الجديدة لا الأصل الملغى", () => {
  /* القبول: لكل نموذج من الخمسة: بعد الحفظ تظهر القيمة الجديدة غير
   * ملغاة (صفحة تفاصيل العملية الجديدة)، والرجوع لا يعيد نموذج التعديل
   * (replace). قيمة الرصيد الصحيحة يثبتها اختبار العامل في
   * manage.phase2a.correctionRow.test.ts. */
  const appliedNew = {
    outcome: "applied" as const,
    result: {
      operationId: "op-new-current",
      kind: "OP-EXPENSE",
      effectiveOn: "2026-12-26",
      amountFils: 10_000,
      entryIds: [],
    },
  };

  it("مصروف: الحفظ في وضع التعديل يذهب لتفاصيل العملية الجديدة بلا رجوع للنموذج", async () => {
    searchValue = "?correct=op-exp&from=/manage/activity";
    figuresApi.mockResolvedValue(baseFigures());
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { category: "gas" },
        { amountFils: 10_000, category: "gas", payment: { type: "full" }, source: "cash" },
      ),
    );
    correctApi.mockResolvedValue(appliedNew);
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("10.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-new-current", { replace: true });
    /* لا رجوع إلى صفحة الأصل (from) ولا إلى نموذج التعديل. */
    expect(navigate).not.toHaveBeenCalledWith("/manage/activity");
  });

  it("إيداع/سحب: الحفظ في وضع التعديل يذهب لتفاصيل العملية الجديدة", async () => {
    searchValue = "?correct=op-owner";
    figuresApi.mockResolvedValue(baseFigures());
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-OWNER-DEPOSIT" },
        { amountFils: 30_000, box: "cash", source: { type: "personal" }, effectiveOn: "2026-12-20" },
      ),
    );
    correctApi.mockResolvedValue(appliedNew);
    render(<OpOwnerPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-owner-amount") as HTMLInputElement).value).toBe("30.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-new-current", { replace: true });
  });

  it("تحصيل: الحفظ في وضع التعديل يذهب لتفاصيل العملية الجديدة", async () => {
    searchValue = "?correct=op-collect";
    figuresApi.mockResolvedValue(baseFigures());
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-COLLECT", name: "سامي" },
        { amountFils: 40_000, box: "cash", counterpartyName: "سامي", effectiveOn: "2026-12-20" },
      ),
    );
    correctApi.mockResolvedValue(appliedNew);
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("40.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-new-current", { replace: true });
  });

  it("تحويل: الحفظ في وضع التعديل يذهب لتفاصيل العملية الجديدة", async () => {
    searchValue = "?correct=op-transfer";
    figuresApi.mockResolvedValue(baseFigures());
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-TRANSFER" },
        { amountFils: 15_000, fromBox: "account", toBox: "cash", effectiveOn: "2026-12-20" },
      ),
    );
    correctApi.mockResolvedValue(appliedNew);
    render(<OpTransferPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-transfer-amount") as HTMLInputElement).value).toBe("15.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-new-current", { replace: true });
  });

  it("إعدام: الحفظ في وضع التعديل يذهب لتفاصيل العملية الجديدة", async () => {
    searchValue = "?correct=op-wo";
    figuresApi.mockResolvedValue(baseFigures());
    operationDetailsApi.mockResolvedValue(
      operationDetails({ kind: "OP-WRITE-OFF" }, { amountFils: 5_000, effectiveOn: "2026-12-20" }),
    );
    correctApi.mockResolvedValue(appliedNew);
    render(<OpWriteOffPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-woff-amount") as HTMLInputElement).value).toBe("5.000"),
    );
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-new-current", { replace: true });
  });
});

describe("M5.8 — T56 حارس الاتصال على كل نموذج", () => {
  it("انقطاع الشبكة عند حفظ المصروف: «لم نتأكد بعد» بلا انتقال والمسودة باقية", async () => {
    /* عُدّل بأمر أساس القالب (البند 2): نص الحقيقة الجديد بدل E-OFFLINE. */
    expenseApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "9.000" } });
    fireEvent.click(screen.getByTestId("manage-expense-category-other"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("9.000");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("انقطاع الشبكة عند حفظ التحويل: E-OFFLINE ولا يُكتب شيء", async () => {
    transferApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpTransferPage />);
    await waitFor(() => expect(screen.getByTestId("manage-transfer-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-transfer-amount"), { target: { value: "5.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    /* أمر أساس القالب (البند 2): المتصفح يقول «متصل» والطلب ضاع — لا يجوز
     * القول «لم يُحفظ» بيقين. يظهر «لم نتأكد بعد»، والمحاولة الثانية بالطلب
     * نفسه (نفس requestId) فلا يُحفظ مرتين، والمكتوب باقٍ. */
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    expect(screen.getByTestId("manage-transfer-amount")).toHaveProperty("value", "5.000");
    await waitFor(() => expect(transferApi).toHaveBeenCalledTimes(2));
    const first = transferApi.mock.calls[0]?.[0] as { requestId?: string };
    const second = transferApi.mock.calls[1]?.[0] as { requestId?: string };
    expect(first.requestId).toBe(second.requestId);
    expect(screen.getByText(MANAGE_STRINGS_AR["a.check_now"])).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("#42 (المرحلة 2-ج) — العودة إلى المصدر بعد الحفظ (from)", () => {
  it("تحصيل من صفحة الطلب (?sale=): الحفظ يعود إلى صفحة الطلب لا إلى المستحقات", async () => {
    searchValue = "?sale=sale-1&from=%2Fmanage%2Fsale%2Fsale-1";
    contextApi.mockResolvedValue(
      context({
        locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(collectApi).toHaveBeenCalledWith(expect.objectContaining({ balanceLineId: "line-1" })),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-1"));
  });

  it("سداد من صفحة الطلب (?refund=): الحفظ يعود إلى صفحة الطلب", async () => {
    searchValue = "?refund=sale-1&from=%2Fmanage%2Fsale%2Fsale-1";
    figuresApi.mockResolvedValue(
      baseFigures({
        balanceLines: [
          {
            id: "line-ref",
            direction: "by_me",
            kind: "customer_refund",
            counterpartyName: "سامي",
            originOn: "2026-11-20",
            outstandingFils: 8_000,
            overdue: false,
            text: "8.000 د",
            saleId: "sale-1",
          },
        ],
      }),
    );
    contextApi.mockResolvedValue(
      context({
        locked: { lineId: "line-ref", name: "سامي", remainingFils: 8_000, remainingText: "8.000 د" },
      }),
    );
    payApi.mockResolvedValue(applied("OP-PAY"));
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(payApi).toHaveBeenCalledWith(expect.objectContaining({ balanceLineId: "line-ref" })),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-1"));
  });

  it("تحصيل وسداد من تفاصيل المستحق (?line=): الحفظ يعود إلى تفاصيل المستحق", async () => {
    contextApi.mockResolvedValue(
      context({
        locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
      }),
    );
    searchValue = "?line=line-1&from=%2Fmanage%2Fbalances%2Fline-1";
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(collectApi).toHaveBeenCalledWith(expect.objectContaining({ balanceLineId: "line-1" })),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/balances/line-1"));
  });

  it("تحصيل حر من الأزرار السريعة بالمالية: الحفظ يعود إلى المالية لا إلى مشروعي الآن", async () => {
    searchValue = "?from=%2Fmanage%2Ffinance";
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name")).toBeTruthy());
    fireEvent.click(screen.getByText("سامي"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("30.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(collectApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/finance"));
  });

  it("مصروف من الأزرار السريعة بالمالية: الحفظ يعود إلى المالية لا إلى سجل الحركات", async () => {
    searchValue = "?from=%2Fmanage%2Ffinance";
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "12.500" } });
    fireEvent.click(screen.getByTestId("manage-expense-category-other"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(expenseApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/finance"));
  });

  /* ص4 (تصحيحات «مواعيد الدفع» 30/12/2026): قبول «بعد حفظ المصروف أو السداد من
   * شاشة المواعيد يعود المستخدم إليها» — الشاشة ترسل from=/manage/payment-dates
   * (اختبارات PaymentDatesPage) وهنا يثبت النموذج أن الحفظ يعود إليها. */
  it("ص4: «دفعت» موعداً من شاشة المواعيد — حفظ المصروف يعود إلى شاشة المواعيد لا إلى الرئيسية", async () => {
    searchValue =
      "?review=1&schedule=sch1&dueOn=2026-12-05&amountFils=45000&category=utilities&from=%2Fmanage%2Fpayment-dates";
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("45.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(expenseApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/payment-dates"));
  });

  it("ص4: «دفعت» ديناً من شاشة المواعيد — حفظ السداد يعود إلى شاشة المواعيد لا إلى الرئيسية", async () => {
    contextApi.mockResolvedValue(
      context({
        locked: { lineId: "line-1", name: "مطبعة النور", remainingFils: 205_000, remainingText: "205.000 د" },
      }),
    );
    searchValue = "?review=1&pay=1&line=line-1&amountFils=205000&from=%2Fmanage%2Fpayment-dates";
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    /* pay=1 سداد (عليك) — مسار payDebt لا collectPayment. */
    await waitFor(() =>
      expect(payApi).toHaveBeenCalledWith(expect.objectContaining({ balanceLineId: "line-1" })),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/payment-dates"));
  });

  it("إيداع من الأزرار السريعة بالمالية: الحفظ يعود إلى المالية", async () => {
    searchValue = "?from=%2Fmanage%2Ffinance";
    render(<OpOwnerPage />);
    await waitFor(() => expect(screen.getByTestId("manage-owner-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-owner-amount"), { target: { value: "10.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(depositApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/finance"));
  });

  it("إضافة مستحق سابق من قائمة المستحقات: الحفظ يعود إلى القائمة بتبويبها", async () => {
    searchValue = "?direction=to_me&from=%2Fmanage%2Fbalances%3Ftab%3Dto_me";
    priorApi.mockResolvedValue(applied("OP-ADD-PRIOR-BALANCE"));
    render(<AddPriorPage />);
    await waitFor(() => expect(screen.getByTestId("manage-prior-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-prior-name"), { target: { value: "أبو محمد" } });
    fireEvent.change(screen.getByTestId("manage-prior-amount"), { target: { value: "20.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(priorApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/balances?tab=to_me"));
  });
});

describe("M-29 (المرحلة 2-ج — القرار 12) — تاريخ قبل يوم التسليم: تنبيه لا منع", () => {
  function saleListFigures(): ManageFiguresResponse {
    return baseFigures({
      salesList: [
        {
          id: "sale-1",
          orderNo: null,
          plannedTimeMinutes: null,
          plannedDurationMinutes: null,
          status: "delivered_unpaid",
          customerName: "سامي",
          title: null,
          titleText: "1 × كيك",
          registeredOn: "2026-11-18",
          plannedDeliveryOn: "2026-11-20",
          deliveredOn: "2026-11-20",
          tracked: false,
          hiddenFromTracker: false,
          finalPriceFils: 30_000,
          prepaymentFils: 0,
          netSaleRevenueFils: 30_000,
          expectedProfitFils: 10_000,
          fullAmountFils: 30_000,
          paid: { paidFils: 0, ofFils: 30_000 },
        },
      ],
    });
  }

  it("تحصيل باقي طلب بتاريخ قبل التسليم: السؤال، و«نعم، احفظ» يرسل بتاريخه، و«غيّر التاريخ» يعيد بلا إرسال", async () => {
    searchValue = "?sale=sale-1";
    figuresApi.mockResolvedValue(saleListFigures());
    contextApi.mockResolvedValue(
      context({
        locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    /* تاريخ قبل يوم التسليم (2026-11-20). */
    fireEvent.change(screen.getByTestId("manage-collect-date-input"), { target: { value: "2026-11-15" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    const question = await waitFor(() =>
      expect(screen.getByTestId("manage-collect-before-delivery")).toBeTruthy(),
    );
    expect(question).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.save_anyway"])).toBeTruthy();
    /* «غيّر التاريخ»: العودة للنموذج بلا أي إرسال. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.change_date"]));
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    expect(screen.queryByTestId("manage-collect-before-delivery")).toBeNull();
    expect(collectApi).not.toHaveBeenCalled();
    /* ثانية: «نعم، احفظ» يرسل بالتاريخ نفسه. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByTestId("manage-collect-before-delivery")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_anyway"]));
    await waitFor(() =>
      expect(collectApi).toHaveBeenCalledWith(expect.objectContaining({ effectiveOn: "2026-11-15" })),
    );
  });

  it("ملاحظة المراجعة 1: رفض التعديل من خطوة التاريخ — قائمة P-80 تظهر فوق السؤال (قبل كل خطوات step)", async () => {
    searchValue = "?correct=op-collect";
    figuresApi.mockResolvedValue(saleListFigures());
    operationDetailsApi.mockResolvedValue(
      operationDetails(
        { kind: "OP-COLLECT", name: "سامي", effectiveOn: "2026-11-25" },
        { amountFils: 30_000, box: "cash", counterpartyName: "سامي", effectiveOn: "2026-11-25" },
      ),
    );
    contextApi.mockResolvedValue(
      context({
        locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
      }),
    );
    correctApi.mockRejectedValue(
      new ApiError(409, {
        code: "E-CORRECTION-BREAKS-BALANCES",
        message: MANAGE_STRINGS_AR["E-CORRECTION-BREAKS-BALANCES"],
        details: {
          operations: [{ operationId: "op-pay", kind: "OP-PAY", effectiveOn: "2026-11-26" }],
        },
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("30.000"),
    );
    /* تاريخ قبل يوم التسليم (2026-11-20) — سؤال القرار 12 يظهر. */
    fireEvent.change(screen.getByTestId("manage-collect-date-input"), { target: { value: "2026-11-15" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByTestId("manage-collect-before-delivery")).toBeTruthy());
    /* «نعم، احفظ» يرسل فيرفضه الخادم (P-80) — القائمة تظهر رغم أن الخطوة
     * لا تزال before_delivery: كان شرط step يسبق فقائمة الحركات المانعة
     * لا تظهر أبداً. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_anyway"]));
    await waitFor(() => expect(screen.getByTestId("manage-collect-refused")).toBeTruthy());
    expect(screen.queryByTestId("manage-collect-before-delivery")).toBeNull();
    expect(screen.getByText(MANAGE_STRINGS_AR["E-CORRECTION-BREAKS-BALANCES"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["op.pay"])).toBeTruthy();
    /* «حسناً» يطفئ القائمة — سؤال التاريخ يبقى مكانه (لم يُحفظ شيء). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    await waitFor(() => expect(screen.getByTestId("manage-collect-before-delivery")).toBeTruthy());
    expect(screen.queryByTestId("manage-collect-refused")).toBeNull();
  });

  it("تحصيل بيوم التسليم أو بعده: بلا سؤال — الحفظ مباشر", async () => {
    searchValue = "?sale=sale-1";
    figuresApi.mockResolvedValue(saleListFigures());
    contextApi.mockResolvedValue(
      context({
        locked: { lineId: "line-1", name: "سامي", remainingFils: 30_000, remainingText: "30.000 د" },
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    /* يوم التسليم نفسه: بلا سؤال. */
    fireEvent.change(screen.getByTestId("manage-collect-date-input"), { target: { value: "2026-11-20" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(collectApi).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("manage-collect-before-delivery")).toBeNull();
  });

  it("مرتجع بتاريخ قبل التسليم: السؤال، و«نعم، احفظ» يرسل بتاريخه، و«غيّر التاريخ» يعيد بلا إرسال", async () => {
    figuresApi.mockResolvedValue(saleListFigures());
    paramsValue = { saleId: "sale-1" };
    render(<OpReturnPage />);
    await waitFor(() => expect(screen.getByTestId("manage-return-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-return-amount"), { target: { value: "5.000" } });
    fireEvent.change(screen.getByTestId("manage-return-date-input"), { target: { value: "2026-11-15" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByTestId("manage-return-before-delivery")).toBeTruthy());
    /* «غيّر التاريخ»: زر التأكيد يعود لصيغته والسؤال يسقط بلا إرسال. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.change_date"]));
    await waitFor(() => expect(screen.queryByTestId("manage-return-before-delivery")).toBeNull());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.save"])).toBeTruthy();
    /* «نعم، احفظ» (بعد إعادة إطلاق السؤال) يرسل بالتاريخ نفسه. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByTestId("manage-return-before-delivery")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_anyway"]));
    await waitFor(() =>
      expect(returnApi).toHaveBeenCalledWith(expect.objectContaining({ effectiveOn: "2026-11-15" })),
    );
  });
});

describe("د4 (أمر «مواعيد الدفع» 30/12/2026) — PS-11: اقتراح الموعد في نموذج المصروف", () => {
  /** دفعة كهرباء مفتوحة بالتصنيف نفسه خلال 10 أيام — نص الخيار بصيغة R-21. */
  function occurrenceOf(overrides: Record<string, string> = {}) {
    return {
      scheduleId: overrides.scheduleId ?? "sch1",
      name: overrides.name ?? "كهرباء",
      dueOn: overrides.dueOn ?? "2026-12-24",
      amountFils: 45_000,
      amountText: "45.000 د",
    };
  }

  async function openFreshExpense() {
    searchValue = "";
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
  }

  it("بعد اختيار التصنيف يظهر خيار غير محدد «هذا هو موعد: {الاسم} {التاريخ}»", async () => {
    await openFreshExpense();
    suggestionApi.mockResolvedValueOnce({ occurrence: occurrenceOf() });
    fireEvent.click(screen.getByTestId("manage-expense-category-utilities"));
    await waitFor(() => expect(suggestionApi).toHaveBeenCalledWith("utilities"));
    const option = await screen.findByTestId("manage-expense-occurrence");
    expect(option.textContent).toBe("هذا هو موعد: كهرباء 24/12/2026");
    expect((option.querySelector("input") as HTMLInputElement).checked).toBe(false);
  });

  it("دون تحديد الخيار: الحفظ بلا ربط — الدفعة تبقى مفتوحة (L11/PS-11)", async () => {
    await openFreshExpense();
    suggestionApi.mockResolvedValueOnce({ occurrence: occurrenceOf() });
    fireEvent.click(screen.getByTestId("manage-expense-category-utilities"));
    await screen.findByTestId("manage-expense-occurrence");
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "45" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(expenseApi).toHaveBeenCalledTimes(1));
    expect(expenseApi.mock.calls[0]?.[0]?.paymentOccurrence).toBeUndefined();
  });

  it("تحديد الخيار يرسل paymentOccurrence مع الحفظ نفسه", async () => {
    await openFreshExpense();
    suggestionApi.mockResolvedValueOnce({ occurrence: occurrenceOf() });
    fireEvent.click(screen.getByTestId("manage-expense-category-utilities"));
    await screen.findByTestId("manage-expense-occurrence");
    fireEvent.click(
      screen.getByTestId("manage-expense-occurrence").querySelector("input") as HTMLInputElement,
    );
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "45" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(expenseApi).toHaveBeenCalledTimes(1));
    expect(expenseApi.mock.calls[0]?.[0]?.paymentOccurrence).toEqual({
      scheduleId: "sch1",
      dueOn: "2026-12-24",
    });
  });

  it("تغيير التصنيف يلغي التحديد ويطلب اقتراح التصنيف الجديد", async () => {
    await openFreshExpense();
    suggestionApi.mockResolvedValueOnce({ occurrence: occurrenceOf() });
    fireEvent.click(screen.getByTestId("manage-expense-category-utilities"));
    await screen.findByTestId("manage-expense-occurrence");
    fireEvent.click(
      screen.getByTestId("manage-expense-occurrence").querySelector("input") as HTMLInputElement,
    );
    expect(
      (screen.getByTestId("manage-expense-occurrence").querySelector("input") as HTMLInputElement).checked,
    ).toBe(true);
    /* تصنيف جديد: التحديد يسقط والاقتراح يُطلب له. */
    suggestionApi.mockResolvedValueOnce({
      occurrence: occurrenceOf({ scheduleId: "sch2", name: "إيجار المحل", dueOn: "2027-01-02" }),
    });
    fireEvent.click(screen.getByTestId("manage-expense-category-rent"));
    await waitFor(() => expect(suggestionApi).toHaveBeenLastCalledWith("rent"));
    const option = await screen.findByTestId("manage-expense-occurrence");
    expect(option.textContent).toBe("هذا هو موعد: إيجار المحل 02/01/2027");
    expect((option.querySelector("input") as HTMLInputElement).checked).toBe(false);
  });

  it("جواب متأخر لتصنيف قديم يُهمل — الاقتراح من آخر تصنيف وحده", async () => {
    await openFreshExpense();
    /* تصنيف أول بطيء، وتصنيف ثانٍ سريع يسبقه. */
    let lateResolve: (value: { occurrence: ReturnType<typeof occurrenceOf> | null }) => void = () =>
      undefined;
    suggestionApi.mockImplementationOnce(
      category =>
        new Promise(resolve => {
          if (category === "utilities") lateResolve = resolve;
          else resolve({ occurrence: null });
        }),
    );
    fireEvent.click(screen.getByTestId("manage-expense-category-utilities"));
    suggestionApi.mockResolvedValueOnce({
      occurrence: occurrenceOf({ scheduleId: "sch2", name: "إيجار المحل", dueOn: "2027-01-02" }),
    });
    fireEvent.click(screen.getByTestId("manage-expense-category-rent"));
    const option = await screen.findByTestId("manage-expense-occurrence");
    expect(option.textContent).toBe("هذا هو موعد: إيجار المحل 02/01/2027");
    /* الجواب المتأخر للتصنيف القديم يصل الآن — يُهمل. */
    lateResolve({ occurrence: occurrenceOf({ name: "كهرباء قديمة" }) });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(screen.getByTestId("manage-expense-occurrence").textContent).toBe(
      "هذا هو موعد: إيجار المحل 02/01/2027",
    );
  });

  it("لا يظهر في المطابقة ولا التعديل ولا حين يأتي النموذج من دفعة محددة", async () => {
    /* المطابقة (recon). */
    searchValue = "?recon=1&box=account&amount=25.000%20%D8%AF";
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-expense-category-transport"));
    expect(suggestionApi).not.toHaveBeenCalled();
    expect(screen.queryByTestId("manage-expense-occurrence")).toBeNull();
    cleanup();
    suggestionApi.mockClear();
    /* التعديل (correct). */
    searchValue = "?correct=op-exp";
    operationDetailsApi.mockResolvedValue(operationDetails({}, { category: "gas", amountFils: 10_000 }));
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("10.000"),
    );
    fireEvent.click(screen.getByTestId("manage-expense-category-rent"));
    expect(suggestionApi).not.toHaveBeenCalled();
    cleanup();
    suggestionApi.mockClear();
    /* وضع المراجعة من دفعة محددة (د4 «دفعت») — مربوط بدفعته أصلاً. */
    searchValue = "?review=1&schedule=sch9&dueOn=2026-12-05&amountFils=45000&category=utilities";
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("45.000"),
    );
    fireEvent.click(screen.getByTestId("manage-expense-category-gas"));
    expect(suggestionApi).not.toHaveBeenCalled();
    expect(screen.queryByTestId("manage-expense-occurrence")).toBeNull();
  });

  it("فشل القراءة لا يمنع الحفظ — لا خيار ولا خطأ", async () => {
    await openFreshExpense();
    suggestionApi.mockRejectedValueOnce(new Error("E-NO"));
    fireEvent.click(screen.getByTestId("manage-expense-category-utilities"));
    await waitFor(() => expect(suggestionApi).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(screen.queryByTestId("manage-expense-occurrence")).toBeNull();
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "45" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(expenseApi).toHaveBeenCalledTimes(1));
    expect(expenseApi.mock.calls[0]?.[0]?.paymentOccurrence).toBeUndefined();
  });
});

describe("أمر أساس القالب (البند 4) — انتهاء الجلسة أثناء كتابة المصروف", () => {
  beforeEach(() => clearFormDrafts());
  afterEach(() => clearFormDrafts());

  it("ما كُتب في المصروف يبقى في الذاكرة ويُستعاد بعد الدخول مجدداً", async () => {
    const first = render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "12.500" } });
    fireEvent.click(screen.getByTestId("manage-expense-category-utilities"));
    /* انتهت الجلسة: البوابة تفكّ الصفحة وتضع العلامة. */
    first.unmount();
    markSessionExpired();
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    await waitFor(() => {
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("12.500");
      expect((screen.getByTestId("manage-expense-category-utilities") as HTMLInputElement).checked).toBe(
        true,
      );
    });
  });

  it("المغادرة العادية بلا انتهاء جلسة: العودة إلى المصروف تجده فارغاً", async () => {
    const first = render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "12.500" } });
    first.unmount();
    render(<OpExpensePage />);
    await waitFor(() => expect(screen.getByTestId("manage-expense-amount")).toBeTruthy());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe("");
  });
});
