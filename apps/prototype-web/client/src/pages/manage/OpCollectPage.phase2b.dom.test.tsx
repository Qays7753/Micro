/** @vitest-environment jsdom */

/*
 * #8 (المرحلة 2-ب — أمر المالك 26/12/2026): «سداد» من المطابقة كان يفتح
 * «تحصيل» — وضع المطابقة (?recon=1) كان يثبّت الاتجاه to_me فيتجاهل
 * payLock (pay=1)، فسؤال P-52 «هل سددت التزاماً؟» يفتح P-63 على «تحصيل»
 * (اتجاه لك) بدل «سداد» (عليك). القبول: لكل سؤال الاتجاه والنوع
 * والصندوق والمبلغ والتاريخ حسب P-52/G-21.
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
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchCollectContext: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    collectPayment: vi.fn(),
    payDebt: vi.fn(),
    fetchOperationDetails: vi.fn(),
    fetchManageEffect: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر أساس القالب (البند 6): سطر الأثر يُطلب من الخادم بجسم الحفظ نفسه. */
const effectApi = vi.mocked(api.fetchManageEffect);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const collectCtxApi = vi.mocked(api.fetchCollectContext);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const collectApi = vi.mocked(api.collectPayment);
const payApi = vi.mocked(api.payDebt);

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
    receivables: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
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

function collectContext(): CollectContextResponse {
  return { names: [], unnamedLines: [], locked: null, remainingAfterFils: null, remainingAfterText: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  effectApi.mockResolvedValue({ boxes: [], people: [], sales: [] });
  searchValue = "";
  figuresApi.mockResolvedValue(baseFigures());
  collectCtxApi.mockResolvedValue(collectContext());
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  collectApi.mockResolvedValue(applied("OP-COLLECT"));
  payApi.mockResolvedValue(applied("OP-PAY"));
});
afterEach(() => cleanup());

describe("#8 (المرحلة 2-ب) — سؤال «هل سددت التزاماً؟» من المطابقة", () => {
  it("pay=1 في وضع المطابقة: العنوان «سداد» والمفتاح مخفي والحفظ OP-PAY على صندوق الفرق بمبلغ |Δ| وبلا تاريخ", async () => {
    /* الرابط كما تبنيه ReconcilePage لسؤال r.less.pay. */
    searchValue =
      "?recon=1&pay=1&box=cash&amount=" + encodeURIComponent("-10.000 د") + "&from=%2Fmanage%2Freconcile";
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name")).toBeTruthy());
    /* الاتجاه/النوع مقفولان على السؤال (G-21): العنوان «سداد» والمفتاح
     * مخفي — كان العنوان «تحصيل» والاتجاه to_me ثابتاً. */
    expect(screen.getByText(MANAGE_STRINGS_AR["op.pay"])).toBeTruthy();
    expect(screen.queryByTestId("manage-collect-direction")).toBeNull();
    /* المبلغ |Δ| معبّى والمستفسر بالاتجاه الصحيح (التزام سابق لا مستحق). */
    expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("10.000");
    expect(screen.getByText(MANAGE_STRINGS_AR["f.prior_payable"])).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["f.prior_receivable"])).toBeNull();
    fireEvent.change(screen.getByTestId("manage-collect-name"), { target: { value: "محل الأدوات" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(payApi).toHaveBeenCalledTimes(1));
    /* الاتجاه والنوع والصندوق والمبلغ والتاريخ حسب P-52: سداد على صندوق
     * الفرق (cash) بمبلغ |Δ| وبلا تاريخ (اليوم R-26). */
    expect(payApi).toHaveBeenCalledWith({
      requestId: expect.any(String),
      amountFils: 10_000,
      box: "cash",
      counterpartyName: "محل الأدوات",
    });
    expect(collectApi).not.toHaveBeenCalled();
  });

  it("سؤال «هل حصّلت مبلغاً من أحد؟» (بلا pay) يبقى «تحصيل» كما كان", async () => {
    searchValue =
      "?recon=1&box=account&amount=" + encodeURIComponent("10.000 د") + "&from=%2Fmanage%2Freconcile";
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["op.collect"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.prior_receivable"])).toBeTruthy();
    fireEvent.change(screen.getByTestId("manage-collect-name"), { target: { value: "أبو خالد" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(collectApi).toHaveBeenCalledTimes(1));
    expect(collectApi).toHaveBeenCalledWith({
      requestId: expect.any(String),
      amountFils: 10_000,
      box: "account",
      counterpartyName: "أبو خالد",
    });
    expect(payApi).not.toHaveBeenCalled();
  });
});

describe("أمر أساس القالب 2/1/2027 (البند 6): «تحصيل» على القالب المشترك", () => {
  it("سؤال واحد أعلى الصفحة، وسطر الأثر بجسم التحصيل نفسه، و«الملاحظة» حقل نادر تحت «إظهار المزيد»", async () => {
    searchValue =
      "?recon=1&box=cash&amount=" + encodeURIComponent("10.000 د") + "&from=%2Fmanage%2Freconcile";
    effectApi.mockResolvedValue({
      boxes: [{ kind: "cash", before: 0, after: 10_000, beforeText: "0.000 د", afterText: "10.000 د" }],
      people: [],
      sales: [],
    });
    render(<OpCollectPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["q.collect"])).toBeTruthy());
    /* الملاحظة مخفية حتى يطلبها المستخدم — حقل واحد، لا كبسة إضافية للحفظ. */
    expect(screen.queryByTestId("manage-collect-note")).toBeNull();
    fireEvent.click(screen.getByTestId("manage-collect-more"));
    expect(screen.getByTestId("manage-collect-note")).toBeTruthy();
    fireEvent.change(screen.getByTestId("manage-collect-name"), { target: { value: "سامي" } });
    await waitFor(() => expect(effectApi).toHaveBeenCalledWith("collect", expect.anything()), {
      timeout: 4_000,
    });
    await waitFor(() => expect(screen.getByTestId("manage-effect").textContent).toContain("10.000 د"), {
      timeout: 4_000,
    });
    const [, body] = effectApi.mock.calls.at(-1)!;
    expect(body).toMatchObject({
      requestId: expect.any(String),
      amountFils: 10_000,
      box: "cash",
      counterpartyName: "سامي",
    });
    expect(screen.getByTestId("manage-form-main").textContent).toBe(MANAGE_STRINGS_AR["a.save"]);
    fireEvent.click(screen.getByTestId("manage-form-main"));
    await waitFor(() => expect(collectApi).toHaveBeenCalledTimes(1));
    expect(collectApi.mock.calls[0]![0]).toEqual(body);
  });
});
