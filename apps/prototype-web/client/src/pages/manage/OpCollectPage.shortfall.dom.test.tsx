/** @vitest-environment jsdom */

/*
 * #15 (المرحلة 2-ج — أمر المالك 26/12/2026): «المتبقي» برسالة التحصيل
 * الناقص غلط — fetchCollectContext لم يكن يضع collectFils في جسم الطلب
 * (فترسله الشاشة فيرميه)، والتحصيل المفتوح من صفحة طلب (?sale=) لا
 * يرسل lineId فلا يظهر سؤال التحصيل الناقص (P-71) أصلاً وتبقى رسالة
 * «بقي {amount}» فارغة. القبول: متبقٍ 20 وتحصيل 15 ← الرسالة تعرض 5؛
 * وتحصيل بالاسم لمن له سطر واحد مفتوح ← الرقم نفسه ولا رسالة فارغة.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpCollectPage from "@/pages/manage/OpCollectPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { CollectContextResponse, ManageFiguresResponse } from "@/application/manage/api";

const navigate = vi.fn();
let searchValue = "";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/op/collect", navigate],
  useSearch: () => searchValue,
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageFigures: vi.fn(),
    fetchCollectContext: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    collectPayment: vi.fn(),
    payDebt: vi.fn(),
    fetchOperationDetails: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
const collectCtxApi = vi.mocked(api.fetchCollectContext);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const collectApi = vi.mocked(api.collectPayment);

function applied(kind: string) {
  return {
    outcome: "applied" as const,
    result: { operationId: `op-${kind}`, kind, effectiveOn: "2026-12-27", amountFils: 10_000, entryIds: [] },
  };
}

function baseFigures(overrides: Partial<ManageFiguresResponse> = {}): ManageFiguresResponse {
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
    lastBoxKind: null,
    ...overrides,
  } as ManageFiguresResponse;
}

function emptyContext(): CollectContextResponse {
  return { names: [], locked: null, remainingAfterFils: null, remainingAfterText: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  searchValue = "";
  figuresApi.mockResolvedValue(baseFigures());
  collectCtxApi.mockResolvedValue(emptyContext());
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  collectApi.mockResolvedValue(applied("OP-COLLECT"));
});
afterEach(() => cleanup());

describe("#15 (المرحلة 2-ج) — رقم «بقي» بسؤال التحصيل الناقص P-71", () => {
  it("تحصيل ناقص من صفحة الطلب (?sale=): السؤال يظهر بالرقم الصحيح (20−15=5)", async () => {
    /* الطلب له سطر مفتوح واحد متبقية 20.000 د — كما تبنيه SaleDetailPage. */
    searchValue = "?sale=sale-1";
    figuresApi.mockResolvedValue(
      baseFigures({
        balanceLines: [
          {
            id: "line-1",
            direction: "to_me",
            kind: "sale_remainder",
            counterpartyName: "أبو خالد",
            originOn: "2026-12-20",
            outstandingFils: 20_000,
            overdue: false,
            text: "20.000 د",
            saleId: "sale-1",
          },
        ],
      }),
    );
    /* رد الفتح: الخط المقفول بمتبقيه (بلا collectFils بعد). */
    collectCtxApi.mockResolvedValueOnce({
      names: [],
      locked: { lineId: "line-1", name: "أبو خالد", remainingFils: 20_000, remainingText: "20.000 د" },
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    /* رد onValidate: المتبقي بعد تحصيل 15 المرشَّح = 5. */
    collectCtxApi.mockResolvedValueOnce({
      names: [],
      locked: { lineId: "line-1", name: "أبو خالد", remainingFils: 20_000, remainingText: "20.000 د" },
      remainingAfterFils: 5_000,
      remainingAfterText: "5.000 د",
    });
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    /* الفتح أرسل lineId قفل الطلب — بدونه يبقى السؤال لا يظهر أصلاً. */
    expect(collectCtxApi).toHaveBeenLastCalledWith({ direction: "to_me", lineId: "line-1" });
    fireEvent.change(screen.getByTestId("manage-collect-amount"), { target: { value: "15.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    /* السؤال ظهر، وجسم الطلب حمل collectFils مع lineId معاً. */
    await waitFor(() => expect(screen.getByTestId("manage-collect-shortfall")).toBeTruthy());
    expect(collectCtxApi).toHaveBeenLastCalledWith({ direction: "to_me", lineId: "line-1", collectFils: 15_000 });
    /* الرقم الخادمي 5 — لا رسالة فارغة. */
    expect(screen.getByTestId("manage-collect-shortfall").textContent).toContain("5.000 د");
    expect(screen.getByText(MANAGE_STRINGS_AR["f.short_remain"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.short_writeoff"])).toBeTruthy();
    /* الحفظ لم يتم بعد — السؤال قبل التسجيل. */
    expect(collectApi).not.toHaveBeenCalled();
  });

  it("تحصيل بالاسم لمن له سطر واحد مفتوح: يرسل سطره فيظهر الرقم نفسه ولا رسالة فارغة", async () => {
    searchValue = "";
    figuresApi.mockResolvedValue(
      baseFigures({
        balanceLines: [
          {
            id: "line-2",
            direction: "to_me",
            kind: "sale_remainder",
            counterpartyName: "أبو خالد",
            originOn: "2026-12-20",
            outstandingFils: 20_000,
            overdue: false,
            text: "20.000 د",
            saleId: "sale-2",
          },
        ],
      }),
    );
    /* رد الفتح: الاسم له سطر واحد مفتوح (linesCount=1 §5 OP-COLLECT). */
    collectCtxApi.mockResolvedValueOnce({
      names: [{ name: "أبو خالد", remainingFils: 20_000, remainingText: "20.000 د", linesCount: 1 }],
      locked: null,
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    collectCtxApi.mockResolvedValueOnce({
      names: [{ name: "أبو خالد", remainingFils: 20_000, remainingText: "20.000 د", linesCount: 1 }],
      locked: { lineId: "line-2", name: "أبو خالد", remainingFils: 20_000, remainingText: "20.000 د" },
      remainingAfterFils: 5_000,
      remainingAfterText: "5.000 د",
    });
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-collect-name"), { target: { value: "أبو خالد" } });
    fireEvent.change(screen.getByTestId("manage-collect-amount"), { target: { value: "15.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByTestId("manage-collect-shortfall")).toBeTruthy());
    /* سطر الاسم الوحيد أُرسل مع collectFils — فالرقم الخادمي يظهر. */
    expect(collectCtxApi).toHaveBeenLastCalledWith({
      direction: "to_me",
      lineId: "line-2",
      collectFils: 15_000,
    });
    expect(screen.getByTestId("manage-collect-shortfall").textContent).toContain("5.000 د");
    expect(collectApi).not.toHaveBeenCalled();
  });
});
