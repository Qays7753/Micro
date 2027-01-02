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
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    correctOperation: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const collectCtxApi = vi.mocked(api.fetchCollectContext);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const collectApi = vi.mocked(api.collectPayment);
const correctApi = vi.mocked(api.correctOperation);
const operationDetailsApi = vi.mocked(api.fetchOperationDetails);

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
  return { names: [], unnamedLines: [], locked: null, remainingAfterFils: null, remainingAfterText: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  searchValue = "";
  figuresApi.mockResolvedValue(baseFigures());
  collectCtxApi.mockResolvedValue(emptyContext());
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  collectApi.mockResolvedValue(applied("OP-COLLECT"));
  correctApi.mockResolvedValue(applied("OP-CORRECT"));
});
afterEach(() => cleanup());

describe("ت2 (أمر المالك 28/12/2026 — live-trial-round1) — الديون بلا اسم في التحصيل الحر", () => {
  it("دينان بلا اسم سطران منفصلان في الاقتراحات؛ اختيار أحدهما يقفل النموذج على lineId ويحصّل منه وحده", async () => {
    collectCtxApi.mockResolvedValue({
      names: [{ name: "سامي", remainingFils: 3_000, remainingText: "3.000 د", linesCount: 1 }],
      unnamedLines: [
        {
          lineId: "line-unnamed-1",
          description: "طلاء جدار",
          remainingFils: 8_000,
          remainingText: "8.000 د",
        },
        {
          lineId: "line-unnamed-2",
          description: "توصيل كيك",
          remainingFils: 5_000,
          remainingText: "5.000 د",
        },
      ],
      locked: null,
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    render(<OpCollectPage />);
    /* السطران يظهران بالشكل نفسه: وصف الطلب و«بقي {amount}». */
    const picker = await screen.findByTestId("manage-collect-unnamed");
    const rows = within(picker).getAllByRole("button");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("طلاء جدار");
    expect(rows[0]!.textContent).toContain("الباقي");
    expect(rows[0]!.textContent).toContain("8.000");
    expect(rows[1]!.textContent).toContain("توصيل كيك");
    expect(rows[1]!.textContent).toContain("5.000");
    /* الاختيار يقفل النموذج على lineId: الاسم للقراءة «بدون اسم» والمبلغ
     * كامل المتبقي — المسار القائم نفسه عند الدخول من صفحة السطر. */
    fireEvent.click(rows[0]!);
    await waitFor(() => expect(screen.getByTestId("manage-collect-name-locked")).toBeTruthy());
    expect(screen.getByTestId("manage-collect-name-locked").textContent).toBe(MANAGE_STRINGS_AR["l.no_name"]);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("8.000"),
    );
    await waitFor(() =>
      expect(collectCtxApi).toHaveBeenLastCalledWith({ direction: "to_me", lineId: "line-unnamed-1" }),
    );
    /* الحفظ يرسل balanceLineId للخط المختار وحده. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(collectApi).toHaveBeenCalledTimes(1));
    expect(collectApi).toHaveBeenCalledWith(
      expect.objectContaining({ balanceLineId: "line-unnamed-1", amountFils: 8_000 }),
    );
  });
});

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
      unnamedLines: [],
      locked: { lineId: "line-1", name: "أبو خالد", remainingFils: 20_000, remainingText: "20.000 د" },
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    /* رد onValidate: المتبقي بعد تحصيل 15 المرشَّح = 5. */
    collectCtxApi.mockResolvedValueOnce({
      names: [],
      unnamedLines: [],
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
    expect(collectCtxApi).toHaveBeenLastCalledWith({
      direction: "to_me",
      lineId: "line-1",
      collectFils: 15_000,
    });
    /* الرقم الخادمي 5 — لا رسالة فارغة. */
    expect(screen.getByTestId("manage-collect-shortfall").textContent).toContain("5.000 د");
    expect(screen.getByText(MANAGE_STRINGS_AR["f.short_remain"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.short_writeoff"])).toBeTruthy();
    /* الحفظ لم يتم بعد — السؤال قبل التسجيل. */
    expect(collectApi).not.toHaveBeenCalled();
    /* مراجعة الـDiff: أثر قرار «لن يُحصَّل» يُطلب بجسمه نفسه (مع قرار النقص)
     * ويُعرض فوق زره، ثم يُرسل الجسم الذي عُرض أثره. */
    const effectApi = vi.spyOn(api, "fetchManageEffect").mockResolvedValue({
      boxes: [],
      netProfit: { before: 50_000, after: 45_000, beforeText: "50.000 د", afterText: "45.000 د" },
      people: [],
      sales: [],
    } as never);
    await waitFor(() => expect(screen.getByTestId("manage-effect-writeoff")).toBeTruthy(), { timeout: 4_000 });
    if (process.env.DBG) throw new Error("DBG " + JSON.stringify(effectApi.mock.calls.map(c => c[1])) + " STATUS " + JSON.stringify(screen.getByTestId("manage-effect-writeoff").textContent));
    await waitFor(
      () =>
        expect(effectApi).toHaveBeenCalledWith(
          "collect",
          expect.objectContaining({ shortfall: "write_off", amountFils: 15_000 }),
        ),
      { timeout: 4_000 },
    );
    await waitFor(() =>
      expect(screen.getByTestId("manage-effect-writeoff").textContent).toContain(
        MANAGE_STRINGS_AR["fx.profit"].replace("{amount}", "45.000 د"),
      ),
    );
    const writeOffBody = effectApi.mock.calls.at(-1)![1];
    if (process.env.DBG) throw new Error("DBG " + JSON.stringify(effectApi.mock.calls.map(c => c[1])));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.short_writeoff"]));
    await waitFor(() => expect(collectApi).toHaveBeenCalledTimes(1));
    expect(collectApi.mock.calls[0]![0]).toEqual(writeOffBody);
    effectApi.mockRestore();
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
      unnamedLines: [],
      locked: null,
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    collectCtxApi.mockResolvedValueOnce({
      names: [{ name: "أبو خالد", remainingFils: 20_000, remainingText: "20.000 د", linesCount: 1 }],
      unnamedLines: [],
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

/** تفاصيل حركة بوضع التعديل — كما يعيدها الخادم (المحقول المحفوظة). */
function correctionDetails(inputs: Record<string, unknown> | null) {
  return {
    operationId: "op-collect-1",
    kind: "OP-COLLECT",
    effectiveOn: "2026-12-20",
    amountText: "22.000 د",
    deliveryCostText: null,
    boxKind: "cash",
    personalMoney: false,
    name: "أبو خالد",
    category: null,
    note: null,
    saleId: "sale-1",
    saleStatus: "delivered_unpaid",
    corrected: false,
    cancelled: false,
    variant: null,
    wentNegative: false,
    createdAtText: "20/12/2026 12:00",
    inputs,
    returnedFromRemainderFils: null,
    previousVersions: [],
  };
}

describe("#39 (المرحلة 2-ج) — سؤال P-71 بتعديل التحصيل (بعد استثناء الأصل)", () => {
  it("الأصل فيه شطب: السؤال بالمتبقي بعد الاستثناء و«لن يُحصَّل» معبأ والحفظ يمرره", async () => {
    searchValue = "?correct=op-collect-1&from=%2Fmanage%2Factivity%2Fop-collect-1";
    figuresApi.mockResolvedValue(baseFigures());
    /* خط الأصل بعد الاستثناء: متبقيه 25 (تحصيل 22 + شطب 3) رغم أن
     * متبقيه الحالي صفر — رقم الخادم لا حساب في الشاشة. */
    collectCtxApi.mockResolvedValue({
      names: [],
      unnamedLines: [],
      locked: { lineId: "line-1", name: "أبو خالد", remainingFils: 25_000, remainingText: "25.000 د" },
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    operationDetailsApi.mockResolvedValue(
      correctionDetails({
        amountFils: 22_000,
        box: "cash",
        balanceLineId: "line-1",
        shortfall: "write_off",
        effectiveOn: "2026-12-20",
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("22.000"),
    );
    /* السؤال ظاهر: مبلغه المتبقي بعد استثناء الأصل (25) — والاختيار
     * «لن يُحصَّل» معبأ من inputs.shortfall. */
    expect(screen.getByTestId("manage-collect-correct-remaining").textContent).toContain("25.000 د");
    expect(
      (
        screen
          .getByText(MANAGE_STRINGS_AR["f.short_writeoff"])
          .closest("label")!
          .querySelector("input") as HTMLInputElement
      ).checked,
    ).toBe(true);
    /* مبلغ أقل (20) والاختيار كما هو: الحفظ يمرر shortfall بالتصحيح. */
    fireEvent.change(screen.getByTestId("manage-collect-amount"), { target: { value: "20.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(correctApi).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: "op-collect-1",
        inputs: expect.objectContaining({ amountFils: 20_000, shortfall: "write_off" }),
      }),
    );
    expect(collectApi).not.toHaveBeenCalled();
  });

  it("الأصل بلا شطب: الافتراضي «يبقى مستحقاً» والاختيار يُرسل عند تغييره؛ والمبلغ الكامل بلا سؤال", async () => {
    searchValue = "?correct=op-collect-1&from=%2Fmanage%2Factivity%2Fop-collect-1";
    figuresApi.mockResolvedValue(baseFigures());
    collectCtxApi.mockResolvedValue({
      names: [],
      unnamedLines: [],
      locked: { lineId: "line-1", name: "أبو خالد", remainingFils: 25_000, remainingText: "25.000 د" },
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    operationDetailsApi.mockResolvedValue(
      correctionDetails({
        amountFils: 15_000,
        box: "cash",
        balanceLineId: "line-1",
        effectiveOn: "2026-12-20",
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("15.000"),
    );
    /* الافتراضي «يبقى مستحقاً». */
    expect(
      (
        screen
          .getByText(MANAGE_STRINGS_AR["f.short_remain"])
          .closest("label")!
          .querySelector("input") as HTMLInputElement
      ).checked,
    ).toBe(true);
    /* اختيار «لن يُحصَّل» يُرسل مع الحفظ. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["f.short_writeoff"]));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    expect(correctApi).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: "op-collect-1",
        inputs: expect.objectContaining({ amountFils: 15_000, shortfall: "write_off" }),
      }),
    );
  });

  it("المبلغ الكامل (25 = المتبقي بعد الاستثناء): لا سؤال ولا shortfall يُرسل", async () => {
    searchValue = "?correct=op-collect-1&from=%2Fmanage%2Factivity%2Fop-collect-1";
    figuresApi.mockResolvedValue(baseFigures());
    collectCtxApi.mockResolvedValue({
      names: [],
      unnamedLines: [],
      locked: { lineId: "line-1", name: "أبو خالد", remainingFils: 25_000, remainingText: "25.000 د" },
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    operationDetailsApi.mockResolvedValue(
      correctionDetails({
        amountFils: 15_000,
        box: "cash",
        balanceLineId: "line-1",
        effectiveOn: "2026-12-20",
      }),
    );
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("15.000"),
    );
    /* المبلغ الكامل: السؤال يختفي. */
    fireEvent.change(screen.getByTestId("manage-collect-amount"), { target: { value: "25.000" } });
    await waitFor(() => expect(screen.queryByTestId("manage-collect-correct-shortfall")).toBeNull());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(correctApi).toHaveBeenCalledTimes(1));
    const sent = correctApi.mock.calls[0]![0] as { inputs: Record<string, unknown> };
    expect(sent.inputs.amountFils).toBe(25_000);
    expect(sent.inputs.shortfall).toBeUndefined();
  });
});
