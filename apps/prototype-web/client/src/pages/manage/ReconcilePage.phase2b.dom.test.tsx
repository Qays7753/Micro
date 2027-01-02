/** @vitest-environment jsdom */

/*
 * #1 (المرحلة 2-ب — أمر المالك 26/12/2026): المطابقة ما تنحفظ أبداً —
 * جسم طلب الشاشة نفسه هو موضوع القبول: لكل صندوق فعّال
 * {box: النوع، countedFils، recordedAtStartFils} حيث رصيد البدء هو
 * المسجَّل لحظة أول «التالي» (من أول رد فروق) ويُحفظ خلال التحويل
 * (P-51) والذهاب لنماذج الأسئلة والرجوع (rc/ra في رابط العودة) — بلا
 * إعادة حساب بعد إجابة حرّكت المسجَّل (§3.10 و§7.2-5). كان الطلب يرسل
 * {boxId, countedFils} فيرفضه الخادم بـE-AMOUNT.
 *
 * الحالات الحرفية من القبول: مطابقة عادية مطابقة، وبفرق (Q19)، وبعد
 * تحويل، وبعد إجابة سؤال (الإنهاء التلقائي)، وأول رصيد مجهول، وبعد
 * انقطاع (مفتاح طلب واحد — لا تكرار Q19، ومدخل complete الصادق:
 * counted مقابل recordedAtStart المحفوظ لا المسجَّل بعد الإجابة).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReconcilePage from "@/pages/manage/ReconcilePage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ManageFiguresResponse } from "@/application/manage/api";

const navigate = vi.fn();
const searchRef = { value: "" };
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/reconcile", navigate],
  useSearch: () => searchRef.value,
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

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchReconcileDiff: vi.fn(),
    finishReconcile: vi.fn(),
    transferBetweenBoxes: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const diffApi = vi.mocked(api.fetchReconcileDiff);
const finishApi = vi.mocked(api.finishReconcile);
const transferApi = vi.mocked(api.transferBetweenBoxes);

function figure(fils: number): { fils: number; text: string; textDashboard: string } {
  const text = `${Math.trunc(fils / 1000)}.000 د`;
  return { fils, text, textDashboard: fils % 1000 === 0 ? `${Math.trunc(fils / 1000)} د` : text };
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
    ...overrides,
  } as ManageFiguresResponse;
}

function diffResponse(
  boxes: Array<{ boxId: string; kind: "cash" | "account"; recordedFils: number | null; countedFils: number }>,
) {
  const rows = boxes.map(box => {
    const delta = box.recordedFils === null ? 0 : box.countedFils - box.recordedFils;
    const sign = delta < 0 ? "-" : "";
    return {
      boxId: box.boxId,
      kind: box.kind,
      recordedFils: box.recordedFils,
      recordedText: box.recordedFils === null ? null : `${box.recordedFils / 1000}.000 د`,
      countedFils: box.countedFils,
      countedText: `${box.countedFils / 1000}.000 د`,
      deltaFils: delta,
      deltaText: `${sign}${Math.abs(delta) / 1000}.000 د`,
    };
  });
  const positive = rows.find(r => r.deltaFils > 0);
  const negative = rows.find(r => r.deltaFils < 0);
  const proposal =
    positive !== undefined && negative !== undefined
      ? {
          fromBox: negative.kind,
          toBox: positive.kind,
          amountFils: Math.min(positive.deltaFils, -negative.deltaFils),
          amountText: `${Math.min(positive.deltaFils, -negative.deltaFils) / 1000}.000 د`,
        }
      : null;
  return { boxes: rows, allZero: rows.every(r => r.deltaFils === 0), transferProposal: proposal };
}

function appliedOutcome(kind: string, amountFils: number) {
  return {
    outcome: "applied" as const,
    result: {
      operationId: "op-1",
      kind,
      effectiveOn: "2026-12-27",
      amountFils,
      entryIds: [],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  searchRef.value = "";
  figuresApi.mockResolvedValue(baseFigures());
  finishApi.mockResolvedValue(appliedOutcome("OP-RECONCILE", 0));
});
afterEach(() => cleanup());

describe("#1 (المرحلة 2-ب) — جسم طلب الإنهاء من الشاشة", () => {
  it("مطابقة عادية مطابقة: {box، countedFils، recordedAtStartFils من أول رد فروق} وسياق routine", async () => {
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 300_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[0]!);
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    /* القبول الحرفي: جسم الطلب كما يبنيه الخادم — نوع الصندوق لا boxId،
     * ورصيد البدء من أول رد فروق (recordedFils). */
    expect(finishApi).toHaveBeenCalledWith({
      requestId: expect.any(String),
      context: "routine",
      boxes: [
        { box: "cash", countedFils: 300_000, recordedAtStartFils: 300_000 },
        { box: "account", countedFils: 50_000, recordedAtStartFils: 50_000 },
      ],
    });
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeTruthy());
  });

  it("بفرق (Q19): الإنهاء يحمل رصيد بدء «التالي» والموجود كما كُتب", async () => {
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 295_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "295.000" } });
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(screen.getByText(/يوجد نقص 5\.000 د/)).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.finish"]));
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    expect(finishApi).toHaveBeenCalledWith({
      requestId: expect.any(String),
      context: "routine",
      boxes: [
        { box: "cash", countedFils: 295_000, recordedAtStartFils: 300_000 },
        { box: "account", countedFils: 50_000, recordedAtStartFils: 50_000 },
      ],
    });
  });

  it("بعد تحويل (P-51): رصيد البدء يبقى ما كان قبل التحويل — لا المسجَّل بعده", async () => {
    /* أول «التالي»: 300/50 مسجلاً، الموجود 290/60 ← اقتراح 10. */
    diffApi.mockResolvedValueOnce(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 290_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 60_000 },
      ]),
    );
    transferApi.mockResolvedValue(appliedOutcome("OP-TRANSFER", 10_000));
    /* بعد التحويل: المسجَّل صار 290/60 والفرق صفر — الإنهاء التلقائي. */
    diffApi.mockResolvedValueOnce(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 290_000, countedFils: 290_000 },
        { boxId: "b-account", kind: "account", recordedFils: 60_000, countedFils: 60_000 },
      ]),
    );
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "290.000" } });
    fireEvent.change(screen.getByTestId("manage-recon-count-account"), { target: { value: "60.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() =>
      expect(
        screen.getByText(
          MANAGE_STRINGS_AR["S-RECON-TRANSFER"]
            .replace("{amount}", "10.000 د")
            .replace("{from}", "نقد")
            .replace("{to}", "حساب"),
        ),
      ).toBeTruthy(),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.transfer"]));
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    /* رصيد البدء = لحظة أول «التالي» (300/50) — التحويل حرّك المسجَّل
     * (290/60) ولا يُعتمد. */
    expect(finishApi).toHaveBeenCalledWith({
      requestId: expect.any(String),
      context: "routine",
      boxes: [
        { box: "cash", countedFils: 290_000, recordedAtStartFils: 300_000 },
        { box: "account", countedFils: 60_000, recordedAtStartFils: 50_000 },
      ],
    });
  });

  it("بعد إجابة سؤال (رجوع من نموذج): الإنهاء التلقائي يستخدم rc/ra من الرابط لا المسجَّل بعد الإجابة (§7.2-5)", async () => {
    /* رابط الرجوع كما تبنيه الشاشة بعد إجابة أغلقت الفرق: الموجود محفوظ
     * (c/a) ورصيد البدء محفوظ (rc/ra = 300/50 لحظة «التالي»). */
    searchRef.value = "step=questions&c=295000&a=50000&rc=300000&ra=50000";
    /* رد الفروق الجديد: الإجابة حرّكت المسجَّل (295/50) فصار الفرق صفراً
     * ← إنهاء تلقائي. لو أُعيد حساب رصيد البدء من هذا الرد لصار 295
     * ولادّعى الانقطاع اكتمالاً كاذباً (complete=true) خلافاً لـ§7.2-5:
     * الفرق لحظة الخطوة 1 لم يكن صفراً. */
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 295_000, countedFils: 295_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    render(<ReconcilePage />);
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    expect(finishApi).toHaveBeenCalledWith({
      requestId: expect.any(String),
      context: "routine",
      boxes: [
        { box: "cash", countedFils: 295_000, recordedAtStartFils: 300_000 },
        { box: "account", countedFils: 50_000, recordedAtStartFils: 50_000 },
      ],
    });
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeTruthy());
  });

  it("أول رصيد مجهول: recordedAtStartFils=null للصندوق المجهول وسياق first_unknown_opening — حتى في الإنهاء التلقائي داخل load", async () => {
    /* الرابط كما يُبنى لمجهول: rc غائب (المجهول لا رصيد مسجَّل له).
     * الإنهاء التلقائي داخل load كان يقرأ حالة figures القديمة (null)
     * فيرسل routine ويرفض الخادم — البند: مرّر الأرقام المقروءة
     * مباشرة (المجهول من رد الفروق نفسه). */
    searchRef.value = "step=questions&c=100000&ra=50000";
    figuresApi.mockResolvedValue(
      baseFigures({
        boxes: [
          {
            id: "b-cash",
            kind: "cash",
            status: "active",
            openingStatus: "unknown",
            balanceFils: null,
            balanceLabelKey: "l.unknown_balance",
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
        totalBalance: { fils: null, labelKey: "l.unknown_balance" },
        flags: { newUser: false, incompletePeriod: true, unknownBalance: true },
      }),
    );
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: null, countedFils: 100_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    render(<ReconcilePage />);
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    expect(finishApi).toHaveBeenCalledWith({
      requestId: expect.any(String),
      context: "first_unknown_opening",
      boxes: [
        { box: "cash", countedFils: 100_000, recordedAtStartFils: null },
        { box: "account", countedFils: 50_000, recordedAtStartFils: 50_000 },
      ],
    });
  });

  it("#20: سياق العودة يغلب المجهول — الشاشة ترسل return_after_absence لا first_unknown_opening", async () => {
    /* عودة + صندوق مجهول: كان المجهول يغلب السياق فترسل الشاشة
     * first_unknown_opening بلا حدث انقطاع مفتوح فيرفضها السيرفر
     * (E-AMOUNT) ولا تنحفظ مطابقة العودة أبداً. */
    searchRef.value = "step=questions&context=return_after_absence&c=100000&ra=50000";
    figuresApi.mockResolvedValue(
      baseFigures({
        boxes: [
          {
            id: "b-cash",
            kind: "cash",
            status: "active",
            openingStatus: "unknown",
            balanceFils: null,
            balanceLabelKey: "l.unknown_balance",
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
        totalBalance: { fils: null, labelKey: "l.unknown_balance" },
        flags: { newUser: false, incompletePeriod: true, unknownBalance: true },
      }),
    );
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: null, countedFils: 100_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    render(<ReconcilePage />);
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    expect(finishApi).toHaveBeenCalledWith({
      requestId: expect.any(String),
      context: "return_after_absence",
      boxes: [
        { box: "cash", countedFils: 100_000, recordedAtStartFils: null },
        { box: "account", countedFils: 50_000, recordedAtStartFils: 50_000 },
      ],
    });
  });

  it("#35: «هل سددت التزاماً؟» بس إذا في سطر by_me مفتوح — لا بعد دفعة مقدمة من زبون ولا بعد سداد كامل", async () => {
    /* ثلاث حالات القبول الحرفية على نفس الجلسة. */
    diffApi.mockResolvedValue(
      diffResponse([{ boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 290_000 }]),
    );
    const renderQuestions = async () => {
      render(<ReconcilePage />);
      await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
      fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "290.000" } });
      fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
      fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
      await waitFor(() => expect(screen.getByText(/يوجد نقص 10\.000 د/)).toBeTruthy());
    };

    /* (1) لا التزامات ومعه دفعة مقدمة من زبون (payables > 0 من PRE
     * وحدها — كان السؤال يظهر بها خطأً). */
    figuresApi.mockResolvedValue(
      baseFigures({
        payables: figure(20_000),
        payablesPrepayments: figure(20_000),
        balanceLines: [],
      }),
    );
    await renderQuestions();
    expect(screen.queryByText(MANAGE_STRINGS_AR["r.less.pay"])).toBeNull();
    expect(screen.getByText(MANAGE_STRINGS_AR["r.less.expense"])).toBeTruthy();
    cleanup();

    /* (2) التزام مفتوح متبقيه أكبر من صفر ← يظهر. */
    figuresApi.mockResolvedValue(
      baseFigures({
        payables: figure(38_000),
        payablesPrepayments: figure(20_000),
        balanceLines: [
          {
            id: "l-pay",
            direction: "by_me",
            kind: "prior_payable",
            counterpartyName: "محل الأدوات",
            originOn: "2026-12-01",
            outstandingFils: 18_000,
            overdue: false,
            text: "18.000 د",
            saleId: null,
          },
        ],
      }),
    );
    await renderQuestions();
    expect(screen.getByText(MANAGE_STRINGS_AR["r.less.pay"])).toBeTruthy();
    cleanup();

    /* (3) التزام مسدَّد كاملاً (متبقيه صفر) ← لا يظهر. */
    figuresApi.mockResolvedValue(
      baseFigures({
        payables: figure(0),
        balanceLines: [
          {
            id: "l-paid",
            direction: "by_me",
            kind: "prior_payable",
            counterpartyName: "محل الأدوات",
            originOn: "2026-12-01",
            outstandingFils: 0,
            overdue: false,
            text: "0.000 د",
            saleId: null,
          },
        ],
      }),
    );
    await renderQuestions();
    expect(screen.queryByText(MANAGE_STRINGS_AR["r.less.pay"])).toBeNull();
  });

  it("بعد انقطاع: E-OFFLINE ولا حفظ؛ إعادة المحاولة بمفتاح الطلب نفسه (لا تكرار Q19) وبالجسم نفسه", async () => {
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 295_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    finishApi.mockRejectedValueOnce(new TypeError("fetch failed"));
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "295.000" } });
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(screen.getByText(/يوجد نقص 5\.000 د/)).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.finish"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-OFFLINE"])).toBeTruthy());
    expect(screen.queryByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeNull();
    /* إعادة المحاولة: مفتاح الطلب نفسه (R-25/T55) والجسم نفسه. */
    finishApi.mockResolvedValueOnce(appliedOutcome("OP-RECONCILE", 5_000));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.finish"]));
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(2));
    const first = finishApi.mock.calls[0]![0];
    const second = finishApi.mock.calls[1]![0];
    expect(second.requestId).toBe(first.requestId);
    expect(second.context).toBe("routine");
    expect(second.boxes).toEqual([
      { box: "cash", countedFils: 295_000, recordedAtStartFils: 300_000 },
      { box: "account", countedFils: 50_000, recordedAtStartFils: 50_000 },
    ]);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeTruthy());
  });
});
