/** @vitest-environment jsdom */

/*
 * M5.5 (UX P-37 «الصناديق» + P-38/P-39/P-40): الحالات الحرفية — قائمة
 * الصناديق بأزرارها بشرط ظهورها، إضافة الحساب (C-01 أو «لا أعرف الآن»)،
 * دمج الصندوقين بجملته ومانعه المجهول، وفصل الصندوقين (صفر مقبول وE-SPLIT
 * -AMOUNT من الخادم ومانع النقد المجهول).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BoxesPage from "@/pages/manage/BoxesPage";
import BoxAddPage from "@/pages/manage/BoxAddPage";
import BoxMergePage from "@/pages/manage/BoxMergePage";
import BoxSplitPage from "@/pages/manage/BoxSplitPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import { ApiError } from "@/application/network";
import * as api from "@/application/manage/api";
import type { ManageFiguresResponse } from "@/application/manage/api";

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/boxes", navigate],
}));

/* #26/#27 (المرحلة 2-أ): الصفحة تستدعي refresh عند 401 فتظهر بوابة الدخول
 * الموجودة — محاكاة صامتة للخطاف بهوية مستقرة كما الخطاف الحقيقي
 * (useCallback): هوية refresh ثابتة وإلا أُعيد إنشاء load كل رسم. */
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
    addManageBox: vi.fn(),
    mergeManageBoxes: vi.fn(),
    splitManageBoxes: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const addBoxApi = vi.mocked(api.addManageBox);
const mergeApi = vi.mocked(api.mergeManageBoxes);
const splitApi = vi.mocked(api.splitManageBoxes);

function figure(fils: number): { fils: number; text: string; textDashboard: string } {
  const text = `${fils < 0 ? "-" : ""}${Math.abs(Math.trunc(fils / 1000))}.${String(Math.abs(fils % 1000)).padStart(3, "0")} د`;
  const whole = fils % 1000 === 0;
  return { fils, text, textDashboard: whole ? `${Math.trunc(fils / 1000)} د` : text };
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
        balanceFils: 120_000,
        text: "120.000 د",
        textDashboard: "120 د",
      },
      {
        id: "b-account",
        kind: "account",
        status: "active",
        openingStatus: "known",
        balanceFils: 40_000,
        text: "40.000 د",
        textDashboard: "40 د",
      },
    ],
    totalBalance: figure(160_000),
    receivables: figure(0),
    payables: figure(0),
    payablesPrepayments: figure(0),
    whatYouHave: figure(160_000),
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
    netWorth: figure(160_000),
    netWorthSources: {
      openingFils: 160_000,
      openingText: "160.000 د",
      ownerDepositsFils: 0,
      ownerDepositsText: "0.000 د",
      ownerWithdrawalsFils: 0,
      ownerWithdrawalsText: "0.000 د",
      netProfitSinceStartFils: 0,
      netProfitSinceStartText: "0.000 د",
      unexplainedFils: 0,
      unexplainedText: "0.000 د",
      totalFils: 160_000,
      totalText: "160.000 د",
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
    /* أرقام اللوحة الجديدة (ق5/ر3-ر8 — 27/12/2026): محاكاة صفرية — لا
     * تعرضها أي شاشة بعد (قاعدة الأمر 10). */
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
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  figuresApi.mockResolvedValue(baseFigures());
});
afterEach(() => cleanup());

/* ── P-37 الصناديق ───────────────────────────────────────────────────── */

describe("M5.5 — P-37 الصناديق", () => {
  it("الرصيد الإجمالي وصفّا الصندوقين، وكل الأزرار الخمسة بشرطها مع صندوقين", async () => {
    render(<BoxesPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.boxes"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["s.balance"].replace("{amount}", "160 د"))).toBeTruthy();
    expect(screen.getByText("نقد")).toBeTruthy();
    expect(screen.getByText("حساب")).toBeTruthy();
    expect(screen.getByText("120 د")).toBeTruthy();
    expect(screen.getByText("40 د")).toBeTruthy();
    /* الأزرار: تحويل ودمج (صندوقان) + ابدأ المطابقة (دائمًا)؛ لا إضافة ولا فصل. */
    expect(screen.getByText(MANAGE_STRINGS_AR["op.transfer"])).toBeTruthy();
    expect(screen.getAllByText(MANAGE_STRINGS_AR["a.merge"])[0]).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.start_recon"])).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.add_box"])).toBeNull();
    expect(
      screen.queryAllByText(MANAGE_STRINGS_AR["a.split"]).filter(el => el.closest("button") !== null),
    ).toEqual([]);
    /* كبسة المطابقة ← P-50. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.start_recon"]));
    expect(navigate).toHaveBeenCalledWith("/manage/reconcile?from=%2Fmanage%2Fboxes");
  });

  it("صندوق واحد: زر الإضافة يظهر بلا تحويل ولا دمج؛ والسالب تنبيهه تحت الصندوق", async () => {
    figuresApi.mockResolvedValue(
      baseFigures({
        boxes: [
          {
            id: "b-cash",
            kind: "cash",
            status: "active",
            openingStatus: "known",
            balanceFils: -5_000,
            text: "-5.000 د",
            textDashboard: "-5.000 د",
          },
        ],
        totalBalance: figure(-5_000),
      }),
    );
    render(<BoxesPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.add_box"])).toBeTruthy());
    expect(screen.queryByText(MANAGE_STRINGS_AR["op.transfer"])).toBeNull();
    expect(
      screen.queryAllByText(MANAGE_STRINGS_AR["a.merge"]).filter(el => el.closest("button") !== null),
    ).toEqual([]);
    /* تحت الصندوق المعروف السالب: w.negative_box. */
    expect(screen.getByText(MANAGE_STRINGS_AR["w.negative_box"])).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.add_box"]));
    expect(navigate).toHaveBeenCalledWith("/manage/boxes/add");
  });

  it("حساب مدموج: زر الفصل يظهر؛ ورصيد مجهول: N-37 ولا تنبيه سالب", async () => {
    figuresApi.mockResolvedValue(
      baseFigures({
        boxes: [
          {
            id: "b-cash",
            kind: "cash",
            status: "active",
            openingStatus: "known",
            balanceFils: 90_000,
            text: "90.000 د",
            textDashboard: "90 د",
          },
          {
            id: "b-account",
            kind: "account",
            status: "merged",
            openingStatus: "known",
            balanceFils: 0,
            text: "0.000 د",
            textDashboard: "0 د",
          },
        ],
        totalBalance: figure(90_000),
      }),
    );
    const view = render(<BoxesPage />);
    await waitFor(() => expect(screen.getAllByText(MANAGE_STRINGS_AR["a.split"])[0]).toBeTruthy());
    /* الحساب المدموج ليس صفًّا فعّالًا — صف واحد فقط. */
    expect(screen.queryByText("0 د")).toBeNull();
    view.unmount();

    figuresApi.mockResolvedValue(
      baseFigures({
        boxes: [
          {
            id: "b-cash",
            kind: "cash",
            status: "active",
            openingStatus: "known",
            balanceFils: 10_000,
            text: "10.000 د",
            textDashboard: "10 د",
          },
          {
            id: "b-account",
            kind: "account",
            status: "active",
            openingStatus: "unknown",
            balanceFils: null,
            balanceLabelKey: "l.unknown_balance",
          },
        ],
        totalBalance: { fils: null, labelKey: "l.unknown_balance" },
        flags: { newUser: false, incompletePeriod: true, unknownBalance: true },
      }),
    );
    render(<BoxesPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.balance_unknown"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["l.unknown_balance"])).toBeTruthy();
    /* المجهول لا تنبيه سالب له. */
    expect(screen.queryByText(MANAGE_STRINGS_AR["w.negative_box"])).toBeNull();
  });
});

/* ── P-38 إضافة صندوق ────────────────────────────────────────────────── */

describe("M5.5 — P-38 إضافة صندوق", () => {
  it("«حساب» + «غير معروف حالياً» بتلميحه؛ الحفظ بلا مدخل معطّل ثم OP-ADD-BOX ← P-37", async () => {
    addBoxApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-ADD-BOX",
        effectiveOn: "2026-11-28",
        amountFils: 0,
        entryIds: [],
      },
    });
    render(<BoxAddPage />);
    const save = screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button")!;
    /* ن2 (المرحلة 2-أ): عدّل بسببه — كان الفارغ يعطّل الحفظ بلا أي رسالة
     * (نمط أمر المالك في BoxAddPage.tsx)؛ صار الفحص داخل الحفظ: E-AMOUNT
     * عند الحقل بلا إرسال، و«لا أعرف الآن» يحفظ مباشرة. */
    expect(save.getAttribute("disabled")).toBeNull();
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeTruthy());
    expect(addBoxApi).not.toHaveBeenCalled();
    /* «لا أعرف الآن» يفعّل الحفظ ويعطّل الحقل ويعرض التلميح. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["t.unknown_now"]));
    expect(screen.getByText(MANAGE_STRINGS_AR["t.unknown_hint"])).toBeTruthy();
    expect(save.getAttribute("disabled")).toBeNull();
    fireEvent.click(save);
    await waitFor(() =>
      expect(addBoxApi).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "account", opening: { unknown: true } }),
      ),
    );
    expect(navigate).toHaveBeenCalledWith("/manage/boxes");
  });

  it("مبلغ غير صالح: E-AMOUNT تحت الحقل ولا نداء (C-08: لا مسح)", async () => {
    render(<BoxAddPage />);
    const input = screen.getByTestId("manage-box-add-amount");
    fireEvent.change(input, { target: { value: "12.35.9" } });
    const save = screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button")!;
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeTruthy());
    expect((input as HTMLInputElement).value).toBe("12.35.9");
    expect(addBoxApi).not.toHaveBeenCalled();
  });

  it("ن3 (المرحلة 2-ج): النوع المكرر يُرفض برسالة E-BOX-LIMIT الشارحة للسبب", async () => {
    addBoxApi.mockRejectedValue(
      new ApiError(400, { code: "e-box-limit", message: "limit", details: { code: "E-BOX-LIMIT" } }),
    );
    render(<BoxAddPage />);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["t.unknown_now"]));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button")!);
    /* الرسالة الثانية المعتمدة — لا «الحد الأقصى صندوقان» الغامضة. */
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-BOX-LIMIT"])).toBeTruthy());
  });

  it("تدقيق (§1.2 — L10): «رجوع» يخرج لـP-37 بلا OP-ADD-BOX — الحفظ لم يكن المخرج الوحيد", async () => {
    render(<BoxAddPage />);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.back"]).closest("button")!);
    expect(navigate).toHaveBeenCalledWith("/manage/boxes");
    expect(addBoxApi).not.toHaveBeenCalled();
  });
});

/* ── P-39 دمج الصندوقين ──────────────────────────────────────────────── */

describe("M5.5 — P-39 دمج الصندوقين", () => {
  it("أمر أساس القالب (البند 6): سطر الأثر لجسم الدمج نفسه يُسأل من الخادم قبل الحفظ", async () => {
    const effectApi = vi.spyOn(api, "fetchManageEffect").mockResolvedValue({
      boxes: [
        {
          kind: "cash",
          before: 120_000,
          after: 160_000,
          beforeText: "120.000 د",
          afterText: "160.000 د",
        },
      ],
      people: [],
      sales: [],
    } as never);
    render(<BoxMergePage />);
    await waitFor(
      () => {
        expect(effectApi).toHaveBeenCalledWith(
          "merge-boxes",
          expect.objectContaining({ requestId: expect.any(String) }),
        );
        expect(screen.getByTestId("manage-effect").textContent).toContain(
          MANAGE_STRINGS_AR["fx.box"]
            .replace("{box}", MANAGE_STRINGS_AR["f.cash"])
            .replace("{amount}", "160.000 د"),
        );
      },
      { timeout: 4_000 },
    );
    /* ما دام الرصيد معروفاً لا يُعاد السؤال بلا سبب. */
    expect(effectApi).toHaveBeenCalledTimes(1);
    effectApi.mockRestore();
  });

  it("جملة «سيصبح رصيد النقد» بالرصيد الإجمالي؛ التأكيد → OP-MERGE-BOXES ← P-37", async () => {
    mergeApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-MERGE-BOXES",
        effectiveOn: "2026-11-28",
        amountFils: 0,
        entryIds: [],
      },
    });
    render(<BoxMergePage />);
    await waitFor(() =>
      expect(screen.getByText(MANAGE_STRINGS_AR["d.merge"].replace("{amount}", "160 د"))).toBeTruthy(),
    );
    fireEvent.click(
      screen
        .getAllByText(MANAGE_STRINGS_AR["a.merge"])
        .find(el => el.closest("button") !== null)!
        .closest("button")!,
    );
    await waitFor(() => expect(mergeApi).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/manage/boxes");
  });

  it("رصيد مجهول: مكان التأكيد E-MERGE-UNKNOWN + «ابدأ المطابقة» ← P-50", async () => {
    figuresApi.mockResolvedValue(
      baseFigures({ flags: { newUser: false, incompletePeriod: true, unknownBalance: true } }),
    );
    render(<BoxMergePage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-MERGE-UNKNOWN"])).toBeTruthy());
    expect(
      screen.queryAllByText(MANAGE_STRINGS_AR["a.merge"]).filter(el => el.closest("button") !== null),
    ).toEqual([]);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.start_recon"]));
    expect(navigate).toHaveBeenCalledWith("/manage/reconcile?from=%2Fmanage%2Fboxes");
  });

  it("فشل الخادم: رسالة §11 ولا خروج (E-BOX-STATE مثالًا)", async () => {
    mergeApi.mockRejectedValue(
      new ApiError(400, { code: "e-box-state", message: "دولة", details: { code: "E-BOX-STATE" } }),
    );
    render(<BoxMergePage />);
    await waitFor(() => expect(screen.getAllByText(MANAGE_STRINGS_AR["a.merge"])[0]).toBeTruthy());
    fireEvent.click(
      screen
        .getAllByText(MANAGE_STRINGS_AR["a.merge"])
        .find(el => el.closest("button") !== null)!
        .closest("button")!,
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-BOX-STATE"])).toBeTruthy());
    expect(navigate).not.toHaveBeenCalledWith("/manage/boxes");
  });
});

/* ── P-40 فصل الصندوقين ──────────────────────────────────────────────── */

describe("M5.5 — P-40 فصل الصندوقين", () => {
  it("أمر أساس القالب (البند 6): لا أثر والمبلغ فارغ، ثم سطر الأثر بجسم الفصل نفسه (amountFils)", async () => {
    const effectApi = vi.spyOn(api, "fetchManageEffect").mockResolvedValue({
      boxes: [
        {
          kind: "cash",
          before: 120_000,
          after: 80_000,
          beforeText: "120.000 د",
          afterText: "80.000 د",
        },
      ],
      people: [],
      sales: [],
    } as never);
    render(<BoxSplitPage />);
    await waitFor(() => expect(screen.getByText("نقد: 120 د")).toBeTruthy());
    expect(effectApi).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("manage-box-split-amount"), { target: { value: "40.000" } });
    await waitFor(
      () => {
        expect(effectApi).toHaveBeenCalledWith(
          "split-boxes",
          expect.objectContaining({ requestId: expect.any(String), amountFils: 40_000 }),
        );
        expect(screen.getByTestId("manage-effect").textContent).toContain(
          MANAGE_STRINGS_AR["fx.box"]
            .replace("{box}", MANAGE_STRINGS_AR["f.cash"])
            .replace("{amount}", "80.000 د"),
        );
      },
      { timeout: 4_000 },
    );
    effectApi.mockRestore();
  });
  it("«نقد» برصيده + «مبلغ الحساب» (صفر مقبول) → OP-SPLIT-BOXES ← P-37", async () => {
    splitApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-SPLIT-BOXES",
        effectiveOn: "2026-11-28",
        amountFils: 0,
        entryIds: [],
      },
    });
    render(<BoxSplitPage />);
    await waitFor(() => expect(screen.getByText("نقد: 120 د")).toBeTruthy());
    const save = screen
      .getAllByText(MANAGE_STRINGS_AR["a.split"])
      .find(el => el.closest("button") !== null)!
      .closest("button")!;
    /* الفارغ يعطّل؛ الصفر مقبول. */
    expect(save.getAttribute("disabled")).not.toBeNull();
    fireEvent.change(screen.getByTestId("manage-box-split-amount"), { target: { value: "0" } });
    expect(save.getAttribute("disabled")).toBeNull();
    fireEvent.click(save);
    await waitFor(() => expect(splitApi).toHaveBeenCalledWith(expect.objectContaining({ amountFils: 0 })));
    expect(navigate).toHaveBeenCalledWith("/manage/boxes");
  });

  it("E-SPLIT-AMOUNT من الخادم تُعرض ولا خروج؛ ونقد مجهول: E-MERGE-UNKNOWN", async () => {
    splitApi.mockRejectedValue(
      new ApiError(400, { code: "e-split-amount", message: "مبلغ", details: { code: "E-SPLIT-AMOUNT" } }),
    );
    render(<BoxSplitPage />);
    await waitFor(() => expect(screen.getAllByText(MANAGE_STRINGS_AR["a.split"])[0]).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-box-split-amount"), { target: { value: "500" } });
    fireEvent.click(
      screen
        .getAllByText(MANAGE_STRINGS_AR["a.split"])
        .find(el => el.closest("button") !== null)!
        .closest("button")!,
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-SPLIT-AMOUNT"])).toBeTruthy());
    expect(navigate).not.toHaveBeenCalledWith("/manage/boxes");
  });

  it("نقد مجهول الافتتاح: مكان التأكيد E-MERGE-UNKNOWN + «ابدأ المطابقة»", async () => {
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
            status: "merged",
            openingStatus: "known",
            balanceFils: 0,
            text: "0.000 د",
            textDashboard: "0 د",
          },
        ],
        flags: { newUser: false, incompletePeriod: true, unknownBalance: true },
      }),
    );
    render(<BoxSplitPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-MERGE-UNKNOWN"])).toBeTruthy());
    expect(
      screen.queryAllByText(MANAGE_STRINGS_AR["a.split"]).filter(el => el.closest("button") !== null),
    ).toEqual([]);
    expect(screen.getByText(MANAGE_STRINGS_AR["a.start_recon"])).toBeTruthy();
  });
});
