/** @vitest-environment jsdom */

/*
 * #41 (المرحلة 2-ب — أمر المالك 26/12/2026): العودة بعد الانقطاع كانت
 * تحبس المستخدم — المطابقة تُفتح بfrom=/manage/return/balances فترجعه
 * «لاحقاً»/«حسناً» إلى صفحة الديون الفارغة التي تحوّله للمطابقة من جديد
 * (لفّة بلا نهاية والشريط السفلي مخفي)، ومع ديون باقية ترجعه إليها بعد
 * ما خلص. الإصلاح: from=%2F بالموضعين (ux-final P-50: من العودة ← P-10).
 *
 * القبول الحرفي بموجّه حقيقي (memoryLocation): العودة بدون ديون ←
 * «لاحقاً» ← مشروعي الآن؛ ونفسه بعد «حسناً»؛ ومع ديون باقية.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Router, Switch } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import ReturnBalancesPage from "@/pages/manage/ReturnBalancesPage";
import ReconcilePage from "@/pages/manage/ReconcilePage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ManageFiguresResponse } from "@/application/manage/api";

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

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageProject: vi.fn(),
    fetchManageFigures: vi.fn(),
    fetchReconcileDiff: vi.fn(),
    finishReconcile: vi.fn(),
  };
});

const projectApi = vi.mocked(api.fetchManageProject);
const figuresApi = vi.mocked(api.fetchManageFigures);
const diffApi = vi.mocked(api.fetchReconcileDiff);
const finishApi = vi.mocked(api.finishReconcile);

function figure(fils: number): { fils: number; text: string; textDashboard: string } {
  const text = `${Math.trunc(fils / 1000)}.000 د`;
  return { fils, text, textDashboard: fils % 1000 === 0 ? `${Math.trunc(fils / 1000)} د` : text };
}

function figuresWithLines(lines: ManageFiguresResponse["balanceLines"]): ManageFiguresResponse {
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
    balanceLines: lines,
    salesList: [],
    openSales: [],
    topSellers: [],
    topProfit: [],
    bars: [],
    flags: { newUser: false, incompletePeriod: false, unknownBalance: false },
    lastBoxKind: null,
    /* أرقام اللوحة الجديدة (ق5/ر3-ر8 — 27/12/2026): محاكاة صفرية. */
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

const emptyLines = figuresWithLines([]);

/** موجّه حقيقي بذاكرة يجمع صفحة الديون والمطابقة كما في MicroRouter. */
function renderReturnFlow(path: string) {
  const memory = memoryLocation({ path, record: true });
  render(
    <Router hook={memory.hook}>
      <Switch>
        <Route path="/manage/return/balances" component={ReturnBalancesPage} />
        <Route path="/manage/reconcile" component={ReconcilePage} />
        <Route path="/">/</Route>
      </Switch>
    </Router>,
  );
  return memory;
}

beforeEach(() => {
  vi.clearAllMocks();
  projectApi.mockResolvedValue({
    projectId: "p1",
    name: "مشروع",
    openAbsence: { startedOn: "2026-12-01", endedOn: "2026-12-27", daysSinceLastRecord: 20 },
  });
  figuresApi.mockResolvedValue(emptyLines);
  finishApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-recon",
      kind: "OP-RECONCILE",
      effectiveOn: "2026-12-27",
      amountFils: 0,
      entryIds: [],
    },
  });
});
afterEach(() => cleanup());

describe("#41 (المرحلة 2-ب) — الخروج من مطابقة العودة إلى مشروعي الآن", () => {
  it("العودة بدون ديون: الفارغة تحوّل للمطابقة (replace) و«لاحقاً» ← مشروعي الآن لا لفّة", async () => {
    const memory = renderReturnFlow("/manage/return/balances");
    /* الفارغة تحوّل تلقائياً للمطابقة بسياق العودة وfrom=%2F (كان
     * from=/manage/return/balances فتعود إليها فتُحوّل من جديد). */
    await waitFor(() =>
      expect(memory.history.at(-1)).toBe("/manage/reconcile?context=return_after_absence&from=%2F"),
    );
    /* صفحة المطابقة صارت معروضة (زر «التالي»). */
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.next"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    await waitFor(() => expect(memory.history.at(-1)).toBe("/"));
  });

  it("ونفسه بعد «حسناً»: إنهاء مطابق للكل ← النتيجة ← «حسناً» ← مشروعي الآن", async () => {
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
    const memory = renderReturnFlow("/manage/return/balances");
    await waitFor(() =>
      expect(memory.history.at(-1)).toBe("/manage/reconcile?context=return_after_absence&from=%2F"),
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.next"])).toBeTruthy());
    /* كله مطابق ← إنهاء مباشر ← النتيجة ← «حسناً» ← مشروعي الآن. */
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[0]!);
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.ok"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.ok"]));
    await waitFor(() => expect(memory.history.at(-1)).toBe("/"));
  });

  it("مع ديون باقية: «التالي» من صفحة الديون يفتح المطابقة و«لاحقاً» ← مشروعي الآن", async () => {
    figuresApi.mockResolvedValue(
      figuresWithLines([
        {
          id: "l-1",
          direction: "to_me",
          kind: "prior_receivable",
          counterpartyName: "أبو خالد",
          originOn: "2026-12-01",
          outstandingFils: 18_000,
          overdue: false,
          text: "18.000 د",
          saleId: null,
        },
      ]),
    );
    const memory = renderReturnFlow("/manage/return/balances?seen=1");
    /* الديون ظاهرة (لا تحويل تلقائي) ثم «التالي» ← المطابقة بfrom=%2F. */
    await waitFor(() => expect(screen.getByText("أبو خالد")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() =>
      expect(memory.history.at(-1)).toBe("/manage/reconcile?context=return_after_absence&from=%2F"),
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.next"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    await waitFor(() => expect(memory.history.at(-1)).toBe("/"));
  });
});
