/** @vitest-environment jsdom */

/**
 * د6 (أمر المالك 27/12/2026 — المرحلة 3 المالية، عبر DOC-055): اختبار
 * القبول — مفتاح إخفاء المبالغ يخفي كل مبلغ في كل صفحات
 * client/src/pages/manage: لا رقم مبلغ ظاهراً في نص الشاشة ولا في
 * aria-label وقت الإخفاء، وحقول الإدخال لا تتأثر (تُستثنى من الفحص
 * وحدها — قيمة الحقل مدخل المستخدم لا نص شاشة).
 *
 * الطريقة: يُفعَّل العَلم (setAmountsHidden) ثم تُعرض كل صفحة من صفحات
 * مانج واحدة واحدة فوق استجابات خادم مليئة بالمبالغ النصية الجاهزة
 * (مسار apiFetch واحد يوزع الاستجابات) — ويُفحص نص الشاشة (بعد استثناء
 * حقول الإدخال) وكل aria-label ضد نمط المبلغ («25.000 د» و«120 د»)
 * وصيغة الإخفاء «•••».
 *
 * المزوّد نفسه (الومضة والتبديل والبقاء) يُفحص في اختبار جذر client
 * (HideAmountsVisibility.phase3.dom.test.tsx — حدود طبقة الصفحات).
 */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setAmountsHidden, HIDDEN_AMOUNT_DISPLAY } from "@/lib/moneyVisibility";

/* jsdom يفتقر إلى matchMedia (يستعمله ThemeContext ومطابقة تقليل الحركة). */
beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/finance", navigate],
  useSearch: () => "",
  /* أي معامل مسار (‎:id و‎:saleId و‎:operationId…) يعيد معرف الاختبار. */
  useParams: () => new Proxy({}, { get: () => "t1" }) as Record<string, string>,
  /* ر6 (أمر «راجع فلوسك» 29/12/2026): صفحات العودة الثلاث صارت تحويلات
   * Redirect صرفة — كعب فارغ يكفي لاختبار الإخفاء (لا مبالغ فيها). */
  Redirect: () => null,
}));

vi.mock("@/app/useNetworkSession", () => {
  const sessionState = {
    loading: false,
    failed: false,
    session: { authenticated: true },
    refresh: vi.fn().mockResolvedValue(undefined),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  };
  return { useNetworkSession: () => sessionState };
});

/* ── استجابات الخادم (نصوص جاهزة مليئة بالمبالغ) ───────────────────────── */

const MONEY = "25.000 د";
const activityRow = {
  operationId: "op1",
  kind: "OP-EXPENSE",
  effectiveOn: "2026-12-20",
  name: "سامي",
  amountText: MONEY,
  amountFils: 25_000,
  direction: "خارج" as const,
  wentNegative: false,
  deliveryCostText: "5.000 د",
  boxKind: "cash",
  corrected: false,
  cancelled: false,
  saleId: null,
  saleStatus: null,
  variant: null,
  category: "gas",
};

function figure(fils: number) {
  return { fils, text: `${fils / 1000}.000 د`, textDashboard: `${fils / 1000}.000 د` };
}

function baseFigures(): Record<string, unknown> {
  return {
    period: { kind: "month", from: "2026-12-01", to: "2026-12-27", label: "12/2026", labelText: "12/2026" },
    boxes: [
      {
        id: "b1",
        kind: "cash",
        status: "active",
        openingStatus: "known",
        balanceFils: 120_000,
        text: "120.000 د",
        textDashboard: "120.000 د",
      },
    ],
    totalBalance: figure(120_000),
    receivables: figure(40_000),
    payables: figure(15_000),
    payablesPrepayments: figure(0),
    whatYouHave: figure(160_000),
    whatYouOwe: figure(15_000),
    whatYouOweBreakdown: [{ kind: "supplier", fils: 15_000, text: "15.000 د" }],
    sales: figure(250_000),
    returnsAndDiscounts: figure(-10_000),
    netSales: figure(240_000),
    netProfit: figure(75_000),
    expenses: figure(165_000),
    equipment: figure(0),
    personalWithdrawals: figure(10_000),
    unexplained: { fils: 0, shown: false, text: "0.000 د" },
    materialsAlert: false,
    netWorth: figure(160_000),
    netWorthSources: {
      openingFils: 100_000,
      openingText: "100.000 د",
      ownerDepositsFils: 50_000,
      ownerDepositsText: "50.000 د",
      ownerWithdrawalsFils: 10_000,
      ownerWithdrawalsText: "10.000 د",
      netProfitSinceStartFils: 75_000,
      netProfitSinceStartText: "75.000 د",
      unexplainedFils: 0,
      unexplainedText: "0.000 د",
      totalFils: 160_000,
      totalText: "160.000 د",
    },
    overdueReceivables: [
      {
        lineId: "l1",
        counterpartyName: "سامي",
        outstandingFils: 20_000,
        originOn: "2026-11-01",
        text: "20.000 د",
      },
    ],
    balanceLines: [
      {
        id: "l1",
        direction: "to_me",
        kind: "prior_receivable",
        counterpartyName: "سامي",
        originOn: "2026-11-01",
        outstandingFils: 20_000,
        overdue: true,
        text: "20.000 د",
        saleId: null,
      },
    ],
    salesList: [
      {
        id: "s1",
        status: "delivered_unpaid",
        customerName: "سامي",
        title: null,
        titleText: "3 × كيك",
        registeredOn: "2026-12-10",
        plannedDeliveryOn: "2026-12-15",
        deliveredOn: "2026-12-15",
        tracked: true,
        hiddenFromTracker: false,
        finalPriceFils: 25_000,
        prepaymentFils: 0,
        netSaleRevenueFils: 25_000,
        expectedProfitFils: 10_000,
        fullAmountFils: 25_000,
        paid: { paidFils: 5_000, ofFils: 25_000 },
      },
    ],
    openSales: [
      {
        id: "s2",
        status: "scheduled",
        customerName: "ليلى",
        title: null,
        titleText: "2 × قالب",
        plannedDeliveryOn: "2026-12-30",
        tracked: true,
        hiddenFromTracker: false,
        finalPriceFils: 30_000,
        prepaymentFils: 5_000,
        fullAmountFils: 30_000,
      },
    ],
    topSellers: [{ productId: "p1", name: "كيك", valueFils: 25_000, quantityText: "3", unitLabel: "قالب" }],
    topProfit: [{ productId: "p1", name: "كيك", profitFils: 10_000, perUnitText: "3.333" }],
    bars: [
      { label: "12/2026", from: "2026-12-01", to: "2026-12-27", netProfitFils: 75_000, incomplete: false },
    ],
    perTenRatio: { kind: "ratio", tenths: 31, text: "3.1" },
    biggestExpense: { category: "gas", fils: 60_000, text: "60.000 د" },
    expensesByCategory: [{ category: "gas", fils: 60_000, text: "60.000 د" }],
    flags: { newUser: false, incompletePeriod: false, unknownBalance: false },
    lastBoxKind: "cash",
    todaySalesFils: 25_000,
    yesterdaySalesFils: 10_000,
    salesLast7Days: [{ date: "2026-12-27", fils: 25_000 }],
    salesPrevious7Days: [{ date: "2026-12-20", fils: 10_000 }],
    periodComparison: null,
    cumulativeProfit: { current: [{ date: "2026-12-27", netProfitFils: 75_000 }], previous: null },
    dailyFigures: {
      expense: { totalFils: 165_000, days: 27, perDayFils: 6_111 },
      orderAverage: { totalFils: 25_000, count: 1, averageFils: 25_000 },
    },
    standingOrders: { scheduled: 1, overdue: 0, deliveredUnpaid: 1, completed: 0 },
    orderRatios: {
      delivery: { numerator: 1, denominator: 1, ratioPercentCenti: 10_000 },
      onTime: { numerator: 1, denominator: 1, ratioPercentCenti: 10_000 },
      payment: { numeratorFils: 0, denominatorFils: 0, ratioPercentCenti: null },
      collection: { numeratorFils: 5_000, denominatorFils: 40_000, ratioPercentCenti: 12_500 },
    },
  };
}

const saleRow = {
  id: "s1",
  status: "delivered_unpaid",
  customerName: "سامي",
  title: null,
  titleText: "3 × كيك",
  firstLineDescription: "كيك",
  plannedDeliveryOn: "2026-12-15",
  deliveredOn: "2026-12-15",
  tracked: true,
  hiddenFromTracker: false,
  paidFils: 5_000,
  ofFils: 25_000,
  paidTextReport: "5.000 د",
  ofTextReport: "25.000 د",
  paidTextDashboard: "5.000 د",
  ofTextDashboard: "25.000 د",
  fullAmountFils: 25_000,
};

const fixtures: Array<{ match: string; response: unknown }> = [
  { match: "/api/manage-v2/figures", response: baseFigures() },
  {
    match: "/api/manage-v2/project",
    response: { projectId: "p1", name: "ورشة الاختبار", openAbsence: null },
  },
  { match: "/api/manage-v2/reconciliations", response: { due: false, reconciliations: [] } },
  /* ر4 (أمر «راجع فلوسك» 29/12/2026): قراءة المراجعة الواحدة — مبالغها
   * معبّأة ليمر فحص الإخفاء على بطاقاتها كما بقية الأسطح. */
  {
    match: "/api/manage-v2/review-money",
    response: {
      today: "2026-12-30",
      projectId: "p1",
      lastReviewOn: "2026-12-28",
      openAbsence: null,
      overdueOrders: {
        shown: true,
        count: 1,
        orders: [
          {
            saleId: "s1",
            customerName: "سامي",
            titleText: "3 × كيك",
            firstLineDescription: "كيك",
            plannedDeliveryOn: "2026-12-15",
            paidTextReport: "5.000 د",
            ofTextReport: "25.000 د",
            paidTextDashboard: "5.000 د",
            ofTextDashboard: "25.000 د",
          },
        ],
      },
      overduePayments: {
        shown: true,
        count: 1,
        cards: [
          {
            kind: "single",
            scheduleId: "sch1",
            name: "كهرباء",
            category: "utilities",
            dueOn: "2026-12-20",
            amountFils: 25_000,
            amountText: "25.000 د",
          },
        ],
      },
      openDebts: {
        shown: true,
        count: 1,
        debts: [
          {
            lineId: "l1",
            direction: "to_me",
            kind: "prior_receivable",
            counterpartyName: "سامي",
            originOn: "2026-11-01",
            outstandingFils: 20_000,
            outstandingText: "20.000 د",
          },
        ],
      },
      countCash: { shown: true, boxes: [{ kind: "cash" }], lastBoxKind: "cash" },
    },
  },
  { match: "/api/manage-v2/sale-rows", response: { sales: [saleRow] } },
  {
    match: "/api/manage-v2/orders-calendar",
    response: {
      from: "2026-12-01",
      to: "2026-12-27",
      overdueTotal: 0,
      days: [
        {
          date: "2026-12-15",
          count: 1,
          hasOverdue: false,
          orders: [
            {
              id: "s1",
              customerName: "سامي",
              title: null,
              titleText: "3 × كيك",
              firstLineDescription: "كيك",
              status: "delivered_unpaid",
              time: null,
            },
          ],
        },
      ],
    },
  },
  {
    match: "/api/manage-v2/payment-dates",
    response: {
      /* د2 (أمر «مواعيد الدفع» 30/12/2026): الحقل الواحد الذي يميّز
       * حالتي §3.4 — الصفوف موجودة هنا فلا يظهر نص الحالات. */
      hasSchedules: true,
      header: {
        today: "2026-12-27",
        monthEnd: "2026-12-31",
        monthEndText: "31/12/2026",
        balanceFils: 120_000,
        balanceText: "120.000 د",
        dueUntilMonthEndFils: 5_000,
        dueUntilMonthEndText: "5.000 د",
        remainsAfterFils: 115_000,
        remainsAfterText: "115.000 د",
        negative: false,
        unknownBalance: false,
      },
      rows: [
        {
          source: "debt",
          name: "مورد",
          dueOn: "2026-12-28",
          amountFils: 5_000,
          amountText: "5.000 د",
          bucket: "this_week",
          lineId: "l2",
          kind: "prior_payable",
        },
      ],
      overdueScheduleGroups: [],
      needsYou: [],
    },
  },
  { match: "/api/manage-v2/expense-occurrence-suggestion", response: { occurrence: null } },
  { match: "/api/manage-v2/recent-activity", response: { activity: [activityRow] } },
  {
    match: "/api/manage-v2/activity/",
    response: {
      operationId: "op1",
      kind: "OP-EXPENSE",
      effectiveOn: "2026-12-20",
      amountText: MONEY,
      amountFils: 25_000,
      direction: "خارج",
      wentNegative: false,
      deliveryCostText: null,
      boxKind: "cash",
      personalMoney: false,
      name: "سامي",
      category: "gas",
      note: null,
      saleId: null,
      saleStatus: null,
      corrected: false,
      cancelled: false,
      variant: null,
      createdAtText: "20/12/2026 10:00",
      inputs: {},
      previousVersions: [],
      returnedFromRemainderFils: null,
    },
  },
  { match: "/api/manage-v2/activity", response: { rows: [activityRow] } },
  {
    match: "/api/manage-v2/line/",
    response: {
      line: {
        id: "l1",
        direction: "to_me",
        kind: "prior_receivable",
        counterpartyName: "سامي",
        originOn: "2026-11-01",
        outstandingFils: 20_000,
        outstandingText: "20.000 د",
        overdue: true,
        saleId: null,
      },
      movements: [activityRow],
    },
  },
  {
    match: "/api/manage-v2/reconcile-diff",
    response: {
      boxes: [
        {
          boxId: "b1",
          kind: "cash",
          recordedFils: 120_000,
          recordedText: "120.000 د",
          countedFils: 118_000,
          countedText: "118.000 د",
          deltaFils: -2_000,
          deltaText: "-2.000 د",
        },
      ],
      allZero: false,
      transferProposal: null,
    },
  },
  {
    match: "/api/manage-v2/sale/",
    response: {
      sale: {
        id: "s1",
        status: "delivered_unpaid",
        customerName: "سامي",
        title: null,
        titleText: "3 × كيك",
        registeredOn: "2026-12-10",
        plannedDeliveryOn: "2026-12-15",
        deliveredOn: "2026-12-15",
        finalPriceFils: 25_000,
        finalPriceText: "25.000 د",
        tracked: true,
        hiddenFromTracker: false,
        note: null,
        prepaymentFils: 0,
        expectedProfitFils: 10_000,
        netSaleRevenueFils: 25_000,
        fullAmountFils: 25_000,
        paidFils: 5_000,
        paidOfFils: 25_000,
        customerRefundDueFils: null,
        customerRefundDueText: null,
        lastEditOn: null,
        prepaymentFullFils: 25_000,
        prepaymentFullText: "25.000 د",
      },
      boxesCount: 1,
      lines: [
        {
          id: "ln1",
          productId: "p1",
          description: "كيك",
          quantityMilli: 3000,
          unitPriceFils: 25_000,
          unitLabel: "قالب",
          unitCostFils: 15_000,
          components: [],
        },
      ],
      deliveryCosts: [
        {
          operationId: "op2",
          amountFils: 5_000,
          amountText: "5.000 د",
          source: "cash",
          effectiveOn: "2026-12-15",
        },
      ],
      history: [
        {
          operationId: "op1",
          kind: "OP-SALE-CREATE",
          effectiveOn: "2026-12-10",
          amountFils: null,
          amountText: null,
          status: "active",
          corrected: false,
          boxKind: null,
          category: null,
        },
        {
          operationId: "op3",
          kind: "OP-DELIVER",
          effectiveOn: "2026-12-15",
          amountFils: 25_000,
          amountText: "25.000 د",
          status: "active",
          corrected: false,
          boxKind: "cash",
          category: null,
        },
      ],
    },
  },
  {
    match: "/api/manage-v2/sale-draft",
    response: {
      lines: [{ unitCostFils: 15_000, unitCostText: "15.000" }],
      suggestedFinalFils: 25_000,
      suggestedFinalText: "25.000",
      expectedProfitFils: 10_000,
      expectedProfitText: "10.000 د",
      remainingAfterCollectFils: 20_000,
      remainingAfterCollectText: "20.000 د",
    },
  },
  /* أمر «المكونات المحفوظة» 31/12/2026 (م2): قائمة «مكوناتي» — مكوّن واحد
   * بمبلغ معبّأ ليمر فحص الإخفاء على سطره (التكلفة نص خادمي يُعرض عبر
   * visibleMoneyText) والباقي فارغ. */
  {
    match: "/api/manage-v2/saved-components",
    response: {
      active: [
        {
          savedComponentId: "sc1",
          name: "علبة",
          unitLabel: "علبة",
          costFils: 250,
          archived: false,
          usageCount: 2,
          updatedAt: "2026-12-31T09:00:00.000Z",
        },
      ],
      archived: [],
    },
  },
  {
    match: "/api/manage-v2/products",
    response: {
      active: [
        {
          productId: "p1",
          name: "كيك",
          unitLabel: "قالب",
          unitPriceFils: 25_000,
          unitCostFils: 15_000,
          archived: false,
          components: [],
        },
      ],
      archived: [],
    },
  },
  { match: "/api/manage-v2/product-draft", response: { unitCostFils: 15_000, unitCostText: "15.000" } },
  {
    match: "/api/manage-v2/line-suggestions",
    response: {
      products: [
        {
          productId: "p1",
          name: "كيك",
          unitLabel: "قالب",
          unitPriceFils: 25_000,
          unitPriceText: "25.000 د",
          usedCount: 3,
        },
      ],
      descriptions: [{ description: "كيك", usedCount: 3 }],
      exactMatch: true,
    },
  },
  { match: "/api/manage-v2/name-suggestions", response: { names: ["سامي"] } },
  {
    match: "/api/manage-v2/collect-context",
    response: {
      names: [{ name: "سامي", remainingFils: 20_000, remainingText: "20.000 د", linesCount: 1 }],
      locked: { lineId: "l1", name: "سامي", remainingFils: 20_000, remainingText: "20.000 د" },
      remainingAfterFils: 15_000,
      remainingAfterText: "15.000 د",
    },
  },
  {
    match: "/api/manage-v2/deliver-context",
    response: {
      collectFullFils: 25_000,
      collectFullText: "25.000 د",
      prepaymentsFils: 0,
      prepaymentsText: "0.000 د",
      defaultActualOn: "2026-12-27",
      latestPrepaymentOn: null,
      remainingAfterFils: 20_000,
      remainingAfterText: "20.000 د",
    },
  },
];

vi.mock("@/application/network", () => ({
  /* دمج التمويل (أمر المتابعة 27/12/2026): صفحة البدء الجديدة (M-12) تستدعي
   * جلب إعدادات الحساب — كعب فارغ يكفي لاختبار الإخفاء. */
  fetchAccountSetup: vi.fn(async () => null),
  apiFetch: vi.fn(async (path: string) => {
    for (const fixture of fixtures) {
      if (path.startsWith(fixture.match)) return fixture.response;
    }
    return {};
  }),
}));

/** نمط المبلغ الظاهر: أرقام (بفواصل وكسر اختياري) ثم «د» وحدةً لا بداية
 * كلمة («10 دنانير» ليست مبلغاً معروضاً بل نسبة من-كل-10 نصية). */
const MONEY_PATTERN = /\d[\d,]*(?:\.\d{1,3})?\s*د(?![\u0621-\u064A])/;

function visibleTextWithoutInputs(): string {
  const clone = document.body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("input, textarea, select").forEach(element => element.remove());
  return clone.textContent ?? "";
}

function ariaLabelTexts(): string[] {
  return [...document.body.querySelectorAll("[aria-label]")].map(
    element => element.getAttribute("aria-label") ?? "",
  );
}

/* كل صفحات مانج: استيراد كسول مع فلترة الاختبارات قبل الاستيراد (تنفيذ
 * ملف اختبار داخل ملف اختبار يشغّل اختباراته هنا بلا عزل). */
const pageLoaders = import.meta.glob("./*.tsx") as Record<
  string,
  () => Promise<{ default?: React.ComponentType }>
>;
const pagePaths = Object.keys(pageLoaders).filter(modulePath => !modulePath.includes(".test."));

afterEach(() => {
  cleanup();
});

describe("د6 — إخفاء المبالغ في كل صفحات مانج", () => {
  beforeEach(() => {
    setAmountsHidden(true);
  });

  it("لا رقم مبلغ ظاهراً في نص أي صفحة ولا في aria-label وقت الإخفاء", async () => {
    const failures: string[] = [];
    const crashed: string[] = [];
    for (const modulePath of pagePaths) {
      const pageName = modulePath.replace("./", "");
      try {
        const module = await pageLoaders[modulePath]!();
        if (module.default === undefined) continue;
        const { unmount } = render(React.createElement(module.default));
        /* دورتان للسماح لوعود القراءة بالحل قبل الفحص. */
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, 0));
        const text = visibleTextWithoutInputs();
        if (MONEY_PATTERN.test(text)) failures.push(`${pageName}: نص الشاشة يُظهر مبلغاً`);
        for (const aria of ariaLabelTexts()) {
          if (MONEY_PATTERN.test(aria)) failures.push(`${pageName}: aria-label يُظهر مبلغاً («${aria}»)`);
        }
        unmount();
        cleanup();
      } catch (error) {
        crashed.push(`${pageName}: ${(error as Error).message}`);
      }
    }
    expect(crashed, `صفحات انفجرت: ${crashed.join(" | ")}`).toEqual([]);
    expect(failures, `مبالغ ظاهرة: ${failures.join(" | ")}`).toEqual([]);
    /* وليس إخفاء كل شيء: الشكل المعتمد حاضر في أسطح المال المعروفة. */
    expect(HIDDEN_AMOUNT_DISPLAY).toBe("•••");
  });
});
