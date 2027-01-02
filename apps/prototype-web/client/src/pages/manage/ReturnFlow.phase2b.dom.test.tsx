/** @vitest-environment jsdom */

/*
 * #41 (المرحلة 2-ب — أمر المالك 26/12/2026): العودة بعد الانقطاع كانت
 * تحبس المستخدم في لفّة بلا نهاية. أعيد توصيفه لأمر «راجع فلوسك»
 * 29/12/2026 (ر5): شاشة المراجعة الواحدة تفتح العدّ بfrom=المراجعة
 * وdone=%2F — «لاحقاً» يرجع للمراجعة (صفحة مستقرة بلا تحويل تلقائي،
 * فلا لفّة)، وإنهاء العدّ ينتهي ب«حسناً» إلى «مشروعي الآن» (done=/).
 *
 * القبول بموجّه ذاكرة حقيقي: المراجعة + المطابقة كما في MicroRouter.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Router, Switch } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import MoneyReviewPage from "@/pages/manage/MoneyReviewPage";
import ReconcilePage from "@/pages/manage/ReconcilePage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ManageFiguresResponse, ReviewMoneyResponse } from "@/application/manage/api";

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

vi.mock("@/application/time", () => ({ todayInAmman: () => "2026-12-30" }));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchReviewMoney: vi.fn(),
    fetchManageProject: vi.fn(),
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchReconcileDiff: vi.fn(),
    finishReconcile: vi.fn(),
  };
});

const reviewApi = vi.mocked(api.fetchReviewMoney);
const projectApi = vi.mocked(api.fetchManageProject);
const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const diffApi = vi.mocked(api.fetchReconcileDiff);
const finishApi = vi.mocked(api.finishReconcile);

function figure(fils: number): { fils: number; text: string; textDashboard: string } {
  const text = `${Math.trunc(fils / 1000)}.000 د`;
  return { fils, text, textDashboard: fils % 1000 === 0 ? `${Math.trunc(fils / 1000)} د` : text };
}

function figuresWithTwoBoxes(): ManageFiguresResponse {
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
    totalBalance: figure(350_000),
    receivables: figure(0),
    payables: figure(0),
    payablesPrepayments: figure(0),
    whatYouHave: figure(350_000),
    whatYouOwe: figure(0),
    whatYouOweBreakdown: [],
    sales: figure(0),
    returnsAndDiscounts: figure(0),
    netSales: figure(0),
    netProfit: figure(0),
    expenses: figure(0),
    equipment: figure(0),
    personalWithdrawals: figure(0),
    ownerDeposits: figure(0),
    perTenRatio: { kind: "hidden", labelKey: "c.withdrawals_only" },
    biggestExpense: null,
    expensesByCategory: [],
    materialsAlert: false,
    unexplained: { fils: 0, shown: false, text: "0.000 د" },
    netWorth: figure(350_000),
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
    lastBoxKind: null,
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

/** مراجعة بلا شيء مفتوح غير العدّ (مفتوحة بعد انقطاع أو تذكير أسبوعي). */
function reviewWith(overrides: Partial<ReviewMoneyResponse> = {}): ReviewMoneyResponse {
  return {
    today: "2026-12-30",
    projectId: "p1",
    lastReviewOn: null,
    openAbsence: null,
    overdueOrders: { shown: false, count: 0, orders: [] },
    overduePayments: { shown: false, count: 0, cards: [] },
    openDebts: { shown: false, count: 0, debts: [] },
    countCash: { shown: true, boxes: [{ kind: "cash" }], lastBoxKind: "cash" },
    ...overrides,
  };
}

/** موجّه ذاكرة حقيقي يجمع المراجعة والمطابقة كما في MicroRouter. */
function renderReviewFlow(path: string) {
  const memory = memoryLocation({ path, record: true });
  render(
    <Router hook={memory.hook}>
      <Switch>
        <Route path="/manage/review" component={MoneyReviewPage} />
        <Route path="/manage/reconcile" component={ReconcilePage} />
        <Route path="/">/</Route>
      </Switch>
    </Router>,
  );
  return memory;
}

beforeEach(() => {
  vi.clearAllMocks();
  reviewApi.mockResolvedValue(reviewWith());
  projectApi.mockResolvedValue({ projectId: "p1", name: "مشروع", openAbsence: null });
  figuresApi.mockResolvedValue(figuresWithTwoBoxes());
  finishApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-recon",
      kind: "OP-RECONCILE",
      effectiveOn: "2026-12-30",
      amountFils: 0,
      entryIds: [],
    },
  });
});
afterEach(() => cleanup());

describe("#41 (المرحلة 2-ب) — العدّ من المراجعة لا يلفّ: لاحقًا يرجع للمراجعة، و«حسناً» يخرج للرئيسية", () => {
  it("«إنهاء العدّ» يفتح المطابقة بfrom=المراجعة وdone=%2F؛ «لاحقاً» يرجع للمراجعة صفحةً مستقرة بلا تحويل", async () => {
    const memory = renderReviewFlow("/manage/review");
    /* المراجعة معروضة ووحدها — لا شيء مفتوح: يظهر العدّ (ر4). */
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.count_money"] })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.count_money"] }));
    /* فتح العدّ: من=المراجعة (لا لفّة قبل الإنهاء) ووجهة الإنهاء الرئيسية. */
    await waitFor(() =>
      expect(memory.history.at(-1)).toBe("/manage/reconcile?from=%2Fmanage%2Freview&done=%2F"),
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.next"])).toBeTruthy());
    /* «لاحقاً» يرجع للمراجعة نفسها — صفحة مستقرة بلا إعادة توجيه تلقائية
     * (لاحظ السجل: عودة عادية لا حلقة)، والعدّ ما زال متاحًا فيها. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    await waitFor(() => expect(memory.history.at(-1)).toBe("/manage/review"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.count_money"] })).toBeTruthy(),
    );
  });

  it("العدّ بعد انقطاع: بسياقه القائم؛ وإنهاء مطابق للكل ← النتيجة ← «حسناً» ← «مشروعي الآن»", async () => {
    diffApi.mockResolvedValue({
      boxes: [
        {
          boxId: "b-cash",
          kind: "cash",
          recordedFils: 300_000,
          recordedText: "300.000 د",
          countedFils: 300_000,
          countedText: "300.000 د",
          deltaFils: 0,
          deltaText: "0.000 د",
        },
        {
          boxId: "b-account",
          kind: "account",
          recordedFils: 50_000,
          recordedText: "50.000 د",
          countedFils: 50_000,
          countedText: "50.000 د",
          deltaFils: 0,
          deltaText: "0.000 د",
        },
      ],
      allZero: true,
      transferProposal: null,
    });
    reviewApi.mockResolvedValue(
      reviewWith({
        openAbsence: { startedOn: "2026-12-01", endedOn: "2026-12-27", daysSinceLastRecord: 20 },
      }),
    );
    const memory = renderReviewFlow("/manage/review");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.count_money"] })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.count_money"] }));
    /* انقطاع مفتوح ← المطابقة بسياقه (ر5). */
    await waitFor(() =>
      expect(memory.history.at(-1)).toBe(
        "/manage/reconcile?context=return_after_absence&from=%2Fmanage%2Freview&done=%2F",
      ),
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.next"])).toBeTruthy());
    /* كله مطابق ← إنهاء مباشر ← النتيجة ← «حسناً» ← الرئيسية (done=/):
     * هذا ما كان يلفّ — كان يرجع لصفحة الديون الفارغة فتعيده للمطابقة. */
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[0]!);
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.ok"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    await waitFor(() => expect(memory.history.at(-1)).toBe("/"));
  });

  it("مع شيء مفتوح باقٍ (طلب فات موعده): «لاحقاً» يرجع للمراجعة وبطاقتها باقية — لا لفّة ولا فقدان", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({
        overdueOrders: {
          shown: true,
          count: 1,
          orders: [
            {
              saleId: "s1",
              customerName: "أبو أحمد",
              titleText: "مقلوبة",
              firstLineDescription: "مقلوبة",
              plannedDeliveryOn: "2026-12-18",
              paidTextReport: "10.000 د",
              ofTextReport: "36.000 د",
              paidTextDashboard: "10 د",
              ofTextDashboard: "36 د",
            },
          ],
        },
      }),
    );
    const memory = renderReviewFlow("/manage/review");
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.count_money"] }));
    await waitFor(() =>
      expect(memory.history.at(-1)).toBe("/manage/reconcile?from=%2Fmanage%2Freview&done=%2F"),
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.next"])).toBeTruthy());
    /* خروج ب«لاحقاً»: المراجعة نفسها والبطاقة المفتوحة ما زالت مكانها —
     * المستخدم يكمل جوابها ثم ينهي العدّ متى شاء (لا يحبس في المطابقة). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    await waitFor(() => expect(memory.history.at(-1)).toBe("/manage/review"));
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
  });
});
