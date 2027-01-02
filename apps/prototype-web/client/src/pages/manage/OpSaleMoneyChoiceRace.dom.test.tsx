/** @vitest-environment jsdom */

/*
 * DOC-064/WS-262 (sale-money-choice-race): سباق «بيع جديد» (OpSalePage) —
 * فحص main فشل مرة واحدة (run 52604644705) في manage.debtName.screens.dom.test.tsx
 * السطر 370: اختير «لا» في سؤال القبض ثم أُرسل البيع بقبض كامل 25 ديناراً.
 * السبب: أثر (useEffect) يضع moneyChoice على «المبلغ كاملاً» عند ظهور
 * السعر ما لم يكن moneyTouched — إن كبس المستخدم «لا» بعد رسم السعر
 * وقبل تنفيذ الأثر عمل الأثر بإغلاقه القديم (moneyTouched=false)
 * فاستبدل اختيار المستخدم عند الإرسال (تقييد CI run 52604644705:
 * كبسة «لا» على الخيار المحدد أصلاً لا تسجّل لأن الراديو محدد؛ ثم
 * يكتب الأثرُ المتأخر «كاملاً» فوقه).
 *
 * يثبّت هذا الملف الترتيب نفسه بشكل ثابت: السباق في نطاق act واحد،
 * والأحداث خام dispatchEvent (بلا act متداخل من fireEvent يغلق نافذة
 * السباق بتنظيم الآثار مبكراً) — الحدث الذي يجدول الأثر (ظهور السعر)
 * ثم كبسة المستخدم قبل تنفيذه، فيفشل الاختبار قبل الإصلاح وينجح بعده،
 * بلا انتظار ولا إعادة محاولة ولا تخفيف.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpSalePage from "@/pages/manage/OpSalePage";
import OpDeliverPage from "@/pages/manage/OpDeliverPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type {
  DeliverContextResponse,
  LineSuggestionsResponse,
  ManageFiguresResponse,
  SaleDraftResponse,
} from "@/application/manage/api";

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
    fetchNameSuggestions: vi.fn(),
    fetchSaleDraft: vi.fn(),
    fetchLineSuggestions: vi.fn(),
    fetchManageProducts: vi.fn(),
    fetchDeliverContext: vi.fn(),
    fetchSaleDetails: vi.fn(),
    createSale: vi.fn(),
    deliverSale: vi.fn(),
    saveDeliveredSale: vi.fn(),
    recordPrepayment: vi.fn(),
    addSaleDeliveryCost: vi.fn(),
    updateSaleFields: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const draftApi = vi.mocked(api.fetchSaleDraft);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const suggestionsApi = vi.mocked(api.fetchLineSuggestions);
const saveDeliveredApi = vi.mocked(api.saveDeliveredSale);
const detailsApi = vi.mocked(api.fetchSaleDetails);
const deliverCtxApi = vi.mocked(api.fetchDeliverContext);
const deliverApi = vi.mocked(api.deliverSale);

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
    balanceLines: [],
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

function suggestions(): LineSuggestionsResponse {
  return {
    products: [],
    descriptions: [{ description: "توصيل لحفلة", usedCount: 1 }],
    exactMatch: false,
  };
}

/** مسودة بسعر مقترح — نص الخادم كما في فحص CI. */
function pricedDraft(): SaleDraftResponse {
  return {
    lines: [],
    suggestedFinalFils: 25_000,
    suggestedFinalText: "25.000",
    expectedProfitFils: 7_000,
    expectedProfitText: "7.000 د",
    remainingAfterCollectFils: null,
    remainingAfterCollectText: null,
  } as unknown as SaleDraftResponse;
}

/** كتابة خام في حقل نصي (حدث input) بلا act متداخل: يقلّد ترتيب
 * المتصفح حيث يرسم React التغيير وتُؤجَّل آثارُه اللاحقة، فتبقى نافذة
 * السباق مفتوحة بين الرسم وتنفيذ الأثر/وصول الجواب. */
function typeRaw(field: HTMLInputElement, text: string): void {
  /* الصفة (لا الخاصية) تعبر مقت React للقيم فيسجَّل التغيير — إسناد
   * الخاصية الخام يحدث المقت فلا يصل onChange أساساً. */
  field.setAttribute("value", text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** كبسة خام على عنصر اختار (radio/checkbox) — بلا act متداخل. */
function clickRaw(field: HTMLElement): void {
  field.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

/** سياق التسليم (P-70): الكامل المتاح 25 د — الافتراضي «كاملاً». */
function deliverCtx(): DeliverContextResponse {
  return {
    collectFullFils: 25_000,
    collectFullText: "25.000 د",
    prepaymentsFils: 0,
    prepaymentsText: "0.000 د",
    defaultActualOn: "2026-12-30",
    latestPrepaymentOn: null,
    remainingAfterFils: null,
    remainingAfterText: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  searchValue = "";
  paramsValue = {};
  figuresApi.mockResolvedValue(baseFigures());
  suggestionsApi.mockResolvedValue(suggestions());
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  draftApi.mockResolvedValue(pricedDraft());
  saveDeliveredApi.mockResolvedValue({
    outcome: "applied",
    result: {
      saleId: "sale-1",
      orderNo: 1001,
      operations: [{ operationId: "op-1", kind: "OP-SALE-CREATE" }],
      deliver: { status: "delivered_unpaid" },
    },
  });
});
afterEach(() => cleanup());

/** بند نصي حر «طلب خاص» — يوصل إلى النموذج بلا سعر معبّأ. */
async function pickFreeTextLine(): Promise<void> {
  await waitFor(() => expect(screen.getByTestId("manage-picker-search")).toBeTruthy());
  fireEvent.change(screen.getByTestId("manage-picker-search"), { target: { value: "طلب خاص" } });
  await waitFor(() => expect(screen.getByTestId("manage-picker-free-text")).toBeTruthy());
  fireEvent.click(screen.getByTestId("manage-picker-free-text"));
  await waitFor(() => expect(screen.getByText("طلب خاص")).toBeTruthy());
}

describe("DOC-064 — سباقات اختيار المستخدم في «بيع جديد» (OpSalePage)", () => {
  it("«لا» بعد ظهور السعر وقبل تنفيذ أثر الافتراضي لا تُستبدل بـ«المبلغ كاملاً» عند الإرسال", async () => {
    render(<OpSalePage />);
    await pickFreeTextLine();
    expect(screen.queryByTestId("manage-sale-money-full")).toBeNull();

    /* الترتيب نفسه الذي ظهر في CI (run 52604644705): السعر يُرسم
     * (تغيّر earlyHasPrice يجدول أثر الافتراضي) ثم يكبس المستخدم «لا»
     * قبل تنفيذ الأثر — الحدثان في نطاق act واحد فلا يُنفَّذ الأثر
     * بينهما بل بعدهما بإغلاقه القديم (moneyTouched=false) فيستبدل
     * اختيار المستخدم عند الإرسال بقبض كامل. */
    await act(async () => {
      typeRaw(screen.getByTestId("manage-sale-final-price") as HTMLInputElement, "25.000");
      clickRaw(screen.getByTestId("manage-sale-money-none"));
    });

    /* اختيار المستخدم باقٍ: «لا» مختارة و«المبلغ كاملاً» ليست. */
    expect((screen.getByTestId("manage-sale-money-none") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(false);

    /* «لا» مع سعر يعني ديناً متبقياً فيلزم الاسم (س4) — نكتبه ثم نرسل.
     * الإرسال يحمل اختيار المستخدم: لا تحصيل في «حفظ وتم التسليم». */
    fireEvent.change(screen.getByTestId("manage-sale-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    await waitFor(() => expect(saveDeliveredApi).toHaveBeenCalledTimes(1));
    expect(saveDeliveredApi.mock.lastCall?.[0].collection).toBeUndefined();
  });
});

describe("DOC-064 — سباق اختيار التحصيل في «التسليم» (OpDeliverPage)", () => {
  it("«لا» بعد كتابة السعر وقبل جواب السياق المتأخر لا تُستبدل بـ«المبلغ كاملاً»", async () => {
    /* بيع بلا سعر محفوظ (needsPrice) — حقل السعر يظهر وسؤال التحصيل
     * معه؛ جواب السياق مؤجَّل تحت سيطرتنا. */
    paramsValue = { saleId: "sale-x" };
    const pending: Array<(value: DeliverContextResponse) => void> = [];
    deliverCtxApi.mockImplementation(
      () =>
        new Promise<DeliverContextResponse>(resolve => {
          pending.push(resolve);
        }),
    );
    detailsApi.mockResolvedValue({
      sale: {
        id: "sale-x",
        orderNo: 1001,
        plannedTimeMinutes: null,
        plannedDurationMinutes: null,
        status: "scheduled",
        customerName: null,
        title: null,
        titleText: "1 × كيك",
        registeredOn: "2026-12-28",
        plannedDeliveryOn: "2026-12-30",
        deliveredOn: null,
        finalPriceFils: null,
        finalPriceText: null,
        tracked: false,
        hiddenFromTracker: false,
        note: null,
        prepaymentFils: 0,
        expectedProfitFils: null,
        netSaleRevenueFils: 0,
        fullAmountFils: null,
        paidFils: 0,
        paidOfFils: null,
        customerRefundDueFils: null,
        customerRefundDueText: null,
        lastEditOn: null,
        prepaymentFullFils: null,
        prepaymentFullText: null,
      },
      boxesCount: 1,
      lines: [],
      deliveryCosts: [],
      history: [],
    } as unknown as Awaited<ReturnType<typeof api.fetchSaleDetails>>);
    deliverApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op-2",
        kind: "OP-DELIVER",
        effectiveOn: "2026-12-30",
        amountFils: null,
        entryIds: [],
      },
    });
    draftApi.mockResolvedValue(pricedDraft());

    render(<OpDeliverPage />);
    /* جواب تحميل السياق (بعد الأرقام والتفاصيل): الكامل متاح 25 د →
     * الافتراضي «كاملاً». */
    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    await act(async () => {
      pending[0](deliverCtx());
    });
    await waitFor(() => expect(screen.getByTestId("manage-deliver-price")).toBeTruthy());
    await waitFor(() =>
      expect((screen.getByTestId("manage-deliver-money-full") as HTMLInputElement).checked).toBe(true),
    );

    /* الترتيب: المستخدم يكتب السعر (يجري fetchDeliverContext فوراً —
     * بلا مهاد ولا حارس) ثم يكبس «لا» قبل وصول جواب السياق — الجواب
     * المتأخر يعمل بإغلاقه (collectFullFils غير معدوم) فيكتب «كاملاً»
     * فوق اختيار المستخدم. */
    await act(async () => {
      typeRaw(screen.getByTestId("manage-deliver-price") as HTMLInputElement, "25.000");
      clickRaw(screen.getByTestId("manage-deliver-money-none"));
      pending[pending.length - 1](deliverCtx());
      await null;
      await null;
    });

    /* اختيار المستخدم باقٍ: «لا» مختارة و«المبلغ كاملاً» ليست. */
    expect((screen.getByTestId("manage-deliver-money-none") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("manage-deliver-money-full") as HTMLInputElement).checked).toBe(false);

    /* «لا» مع كامل متاح يعني ديناً فيلزم الاسم (س4) — نكتبه ثم نؤكد.
     * التسليم يحمل اختيار المستخدم: بلا تحصيل. */
    deliverCtxApi.mockResolvedValue(deliverCtx());
    fireEvent.change(screen.getByTestId("manage-deliver-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.deliver"]));
    await waitFor(() => expect(deliverApi).toHaveBeenCalledTimes(1));
    expect(deliverApi.mock.lastCall?.[0].collection).toBeUndefined();
  });
});
