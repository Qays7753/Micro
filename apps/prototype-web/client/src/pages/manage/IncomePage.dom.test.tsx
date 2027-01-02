/** @vitest-environment jsdom */

/**
 * ش2 acceptance (أمر المالك 31/12/2026 — سبب تغيّر الربح، DOC-074): قسم
 * «سبب تغيّر الربح» في قائمة الدخل (P-31) بعد سطر صافي الربح — الواجهة
 * تستقبل مفتاح كل جملة ومعاملاتها جاهزة من الخادم فتعرضها بالترتيب، ولا
 * تجمع ولا تطرح ولا تقارن مبلغاً.
 *
 *  - اختبار DOM لكل سطر (المفاتيح الـ21 كلها بنصها الكامل).
 *  - سطر «المقارنة بأول N …» بالعدد الفعلي من الخادم واسم المعدود الصحيح:
 *    يوم، يومان، 3 أيام، 11 يوماً.
 *  - null: لا قسم ولا عنوان ولا مكان فارغ؛ واستجابة قديمة بلا الحقل لا تكسر
 *    الصفحة.
 *  - المبالغ المخفية: «•••» مكان المبلغ والجملة تبقى.
 *  - عناوين حقيقية للقارئ الصوتي (section بـaria-labelledby وh2 حقيقي).
 *  - تبديل الفترة لا يُبقي شرح الفترة السابقة أثناء التحميل، ولا استجابة
 *    متأخرة من فترة قديمة؛ و«منذ البداية» بلا قسم.
 */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import IncomePage from "@/pages/manage/IncomePage";
import { MANAGE_STRINGS_AR, type ManageStringKey } from "@/application/manage/strings";
import { setAmountsHidden, HIDDEN_AMOUNT_DISPLAY } from "@/lib/moneyVisibility";
import * as api from "@/application/manage/api";
import type { ManageFiguresResponse } from "@/application/manage/api";

const navigate = vi.fn();
let currentSearch = "";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/income", navigate],
  useSearch: () => currentSearch,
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
  return { ...actual, fetchManageFigures: vi.fn() };
});

const figuresApi = vi.mocked(api.fetchManageFigures);

function figure(fils: number): { fils: number; text: string; textDashboard: string } {
  const text = `${fils < 0 ? "-" : ""}${Math.abs(Math.trunc(fils / 1000))}.${String(Math.abs(fils % 1000)).padStart(3, "0")} د`;
  return { fils, text, textDashboard: text };
}

/** استجابة قديمة كما كانت قبل هذا الأمر — بلا الحقلين الجديدين أصلًا. */
function oldFigures(overrides: Partial<ManageFiguresResponse> = {}): ManageFiguresResponse {
  return {
    period: { kind: "month", from: "2026-12-01", to: "2026-12-31", label: "12/2026", labelText: "12/2026" },
    boxes: [],
    totalBalance: figure(0),
    receivables: figure(0),
    payables: figure(0),
    payablesPrepayments: figure(0),
    whatYouHave: figure(0),
    whatYouOwe: figure(0),
    whatYouOweBreakdown: [],
    sales: figure(105_000),
    returnsAndDiscounts: figure(0),
    netSales: figure(105_000),
    netProfit: figure(38_000),
    expenses: figure(67_000),
    equipment: figure(0),
    personalWithdrawals: figure(0),
    ownerDeposits: figure(0),
    perTenRatio: { kind: "ratio", tenths: 36, text: "3.6" },
    biggestExpense: { category: "materials_packaging", fils: 62_000, text: "62.000 د" },
    expensesByCategory: [
      { category: "materials_packaging", fils: 62_000, text: "62.000 د" },
      { category: "gas", fils: 5_000, text: "5.000 د" },
    ],
    materialsAlert: false,
    unexplained: { fils: 0, shown: false, text: "0.000 د" },
    netWorth: figure(0),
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
    ...overrides,
  };
}

type Sentence = NonNullable<ManageFiguresResponse["profitExplanation"]>[number];

/** المشروع الحقيقي في نص الأمر: ربح 50 صار 38، والمبيعات زادت 5، والمصاريف زادت 17 منها مواد وتغليف 12. */
const REAL_PROJECT: Sentence[] = [
  { key: "px.profit_down", params: { amount: "12.000 د" } },
  { key: "px.cause_expenses_up_category", params: { amount: "17.000 د", category: "materials_packaging" } },
  { key: "px.despite_sales_up", params: { amount: "5.000 د" } },
];

const PX_TITLE = "سبب تغيّر الربح";

function sectionTitle(): HTMLElement | null {
  return screen.queryByRole("heading", { level: 2, name: PX_TITLE });
}

beforeEach(() => {
  currentSearch = "";
  navigate.mockReset();
  figuresApi.mockReset();
  setAmountsHidden(false);
});
afterEach(() => {
  cleanup();
  setAmountsHidden(false);
});

describe("ش2 — قسم «سبب تغيّر الربح» بعد سطر صافي الربح", () => {
  it("المشروع الحقيقي: الجمل الثلاث بالترتيب بنصها الكامل، وتحتها سطر المقارنة بالعدد الفعلي من الخادم", async () => {
    figuresApi.mockResolvedValue(
      oldFigures({ profitExplanation: REAL_PROJECT, profitExplanationDays: 27 }) as ManageFiguresResponse,
    );
    const { container } = render(<IncomePage />);
    await waitFor(() => expect(sectionTitle()).toBeTruthy());
    expect(screen.getByText("صافي الربح: 38.000 د")).toBeTruthy();
    expect(screen.getByText("انخفض صافي الربح 12.000 د عن الفترة السابقة")).toBeTruthy();
    expect(screen.getByText("السبب الأكبر: ارتفاع المصاريف 17.000 د، وأبرزها: مواد وتغليف")).toBeTruthy();
    expect(screen.getByText("في المقابل، ارتفعت المبيعات 5.000 د")).toBeTruthy();
    expect(screen.getByText("المقارنة بأول 27 يوماً من الفترة السابقة")).toBeTruthy();
    /* الترتيب: النتيجة ثم السبب ثم المعاكس؛ والقسم بعد سطر صافي الربح في ترتيب الصفحة. */
    const texts = Array.from(container.querySelectorAll("p")).map(p => p.textContent);
    const profitIndex = texts.indexOf("صافي الربح: 38.000 د");
    const resultIndex = texts.indexOf("انخفض صافي الربح 12.000 د عن الفترة السابقة");
    const causeIndex = texts.indexOf("السبب الأكبر: ارتفاع المصاريف 17.000 د، وأبرزها: مواد وتغليف");
    const despiteIndex = texts.indexOf("في المقابل، ارتفعت المبيعات 5.000 د");
    expect(profitIndex).toBeLessThan(resultIndex);
    expect(resultIndex).toBeLessThan(causeIndex);
    expect(causeIndex).toBeLessThan(despiteIndex);
  });

  it("اختبار DOM لكل سطر: المفاتيح الـ21 كلها تُعرض كجمل كاملة من الكتالوج", async () => {
    const rows: Array<[ManageStringKey, Record<string, string>]> = [
      ["px.profit_up", { amount: "12.000 د" }],
      ["px.profit_down", { amount: "12.000 د" }],
      ["px.to_profit", { amount: "5.000 د", pre: "20.000 د" }],
      ["px.to_loss", { amount: "20.000 د", pre: "30.000 د" }],
      ["px.loss_up", { amount: "15.000 د" }],
      ["px.loss_down", { amount: "15.000 د" }],
      ["px.cause_sales_up", { amount: "30.000 د" }],
      ["px.cause_sales_down", { amount: "30.000 د" }],
      ["px.cause_returns_up", { amount: "20.000 د" }],
      ["px.cause_returns_down", { amount: "20.000 د" }],
      ["px.cause_expenses_up", { amount: "17.000 د" }],
      ["px.cause_expenses_down", { amount: "17.000 د" }],
      ["px.cause_expenses_up_category", { amount: "17.000 د", category: "gas" }],
      ["px.cause_expenses_down_category", { amount: "17.000 د", category: "gas" }],
      ["px.despite_sales_up", { amount: "5.000 د" }],
      ["px.despite_sales_down", { amount: "20.000 د" }],
      ["px.despite_returns_up", { amount: "10.000 د" }],
      ["px.despite_returns_down", { amount: "5.000 د" }],
      ["px.despite_expenses_up", { amount: "10.000 د" }],
      ["px.despite_expenses_down", { amount: "5.000 د" }],
    ];
    /* كل مفتاح وحده (مع جملة النتيجة حين يكون هو الثاني أو الثالث) — مرة واحدة في كل تقديم. */
    for (const [key, params] of rows) {
      cleanup();
      const sentences: Sentence[] =
        key.startsWith("px.cause") || key.startsWith("px.despite")
          ? [
              { key: rows[0]![0], params: rows[0]![1] },
              { key, params },
            ]
          : [{ key, params }];
      figuresApi.mockResolvedValue(
        oldFigures({ profitExplanation: sentences, profitExplanationDays: 27 }) as never,
      );
      const view = render(<IncomePage />);
      await waitFor(() => expect(sectionTitle()).toBeTruthy());
      const expected = MANAGE_STRINGS_AR[key as ManageStringKey]
        .replace("{amount}", params.amount ?? "")
        .replace("{pre}", params.pre ?? "")
        .replace("{category}", params.category ? MANAGE_STRINGS_AR[params.category as ManageStringKey] : "");
      expect(screen.getByText(expected)).toBeTruthy();
      view.unmount();
    }
    /* البلا تغيّر: الجملة الأولى وحدها. */
    figuresApi.mockResolvedValue(
      oldFigures({
        profitExplanation: [{ key: "px.unchanged", params: {} }],
        profitExplanationDays: 27,
      }) as never,
    );
    render(<IncomePage />);
    await waitFor(() => expect(sectionTitle()).toBeTruthy());
    expect(screen.getByText("لم يتغيّر صافي الربح عن الفترة السابقة")).toBeTruthy();
    expect(screen.getByText("المقارنة بأول 27 يوماً من الفترة السابقة")).toBeTruthy();
  });

  it("اسم المعدود صحيح: يوم، يومين (مجرور بـ«أول»)، 3 أيام، 11 يوماً", async () => {
    /* تصحيح المالك 31/12/2026 (أمر الجمع): «بأول» حرف جر يجرّ الاسم
     * بعد «أول» فالصواب «يومين» لا «يومان». */
    const cases: Array<[number, string]> = [
      [1, "المقارنة بأول يوم من الفترة السابقة"],
      [2, "المقارنة بأول يومين من الفترة السابقة"],
      [3, "المقارنة بأول 3 أيام من الفترة السابقة"],
      [10, "المقارنة بأول 10 أيام من الفترة السابقة"],
      [11, "المقارنة بأول 11 يوماً من الفترة السابقة"],
    ];
    for (const [days, expected] of cases) {
      cleanup();
      figuresApi.mockResolvedValue(
        oldFigures({
          profitExplanation: [{ key: "px.unchanged", params: {} }],
          profitExplanationDays: days,
        }) as never,
      );
      render(<IncomePage />);
      await waitFor(() => expect(screen.queryByText(expected)).toBeTruthy());
      /* لا يُكتب العدد مع 1 و2: لا «أول 1 يوم» ولا «أول 2 يومين». */
      expect(screen.queryByText(/أول [12] /)).toBeNull();
    }
  });
});

describe("ش2 — null: لا قسم ولا عنوان ولا مكان فارغ", () => {
  it("null من الخادم (استجابة بلا شرح): بلا قسم", async () => {
    figuresApi.mockResolvedValue(
      oldFigures({ profitExplanation: null, profitExplanationDays: null }) as never,
    );
    const { container } = render(<IncomePage />);
    await waitFor(() => expect(screen.getByText("صافي الربح: 38.000 د")).toBeTruthy());
    expect(sectionTitle()).toBeNull();
    expect(screen.queryByText(PX_TITLE)).toBeNull();
    expect(container.querySelector("[data-profit-explanation]")).toBeNull();
    expect(screen.queryByText(/المقارنة بأول/)).toBeNull();
  });

  it("استجابة قديمة بلا الحقل لا تكسر الصفحة: الأرقام كلها كما كانت وبلا قسم", async () => {
    figuresApi.mockResolvedValue(oldFigures());
    const { container } = render(<IncomePage />);
    await waitFor(() => expect(screen.getByText("صافي الربح: 38.000 د")).toBeTruthy());
    expect(screen.getByText("المبيعات: 105.000 د")).toBeTruthy();
    expect(screen.getByText("المصاريف: 67.000 د")).toBeTruthy();
    expect(sectionTitle()).toBeNull();
    expect(container.querySelector("[data-profit-explanation]")).toBeNull();
  });

  it("«منذ البداية» بلا قسم (الخادم يعيد null)", async () => {
    currentSearch = "?period=since_start";
    figuresApi.mockResolvedValue(
      oldFigures({
        period: {
          kind: "since_start",
          from: "0001-01-01",
          to: "2026-12-27",
          label: "27/12/2026",
          labelText: "27/12/2026",
        },
        profitExplanation: null,
        profitExplanationDays: null,
      }) as never,
    );
    render(<IncomePage />);
    await waitFor(() => expect(figuresApi).toHaveBeenCalledWith("since_start", { lists: false }));
    await waitFor(() => expect(screen.getByText("صافي الربح: 38.000 د")).toBeTruthy());
    expect(sectionTitle()).toBeNull();
  });
});

describe("ش2 — المبالغ المخفية وعناوين القارئ الصوتي", () => {
  it("المبالغ المخفية: «•••» مكان المبلغ والجملة تبقى", async () => {
    figuresApi.mockResolvedValue(
      oldFigures({
        profitExplanation: [
          ...REAL_PROJECT.slice(0, 2),
          { key: "px.to_profit", params: { amount: "5.000 د", pre: "20.000 د" } },
        ],
        profitExplanationDays: 27,
      }) as never,
    );
    setAmountsHidden(true);
    render(<IncomePage />);
    await waitFor(() => expect(sectionTitle()).toBeTruthy());
    expect(screen.getByText(`انخفض صافي الربح ${HIDDEN_AMOUNT_DISPLAY} عن الفترة السابقة`)).toBeTruthy();
    expect(
      screen.getByText(`السبب الأكبر: ارتفاع المصاريف ${HIDDEN_AMOUNT_DISPLAY}، وأبرزها: مواد وتغليف`),
    ).toBeTruthy();
    expect(
      screen.getByText(
        `صافي الربح ${HIDDEN_AMOUNT_DISPLAY}، مقابل خسارة ${HIDDEN_AMOUNT_DISPLAY} في الفترة السابقة`,
      ),
    ).toBeTruthy();
    /* اسم التصنيف ليس مبلغًا فيبقى، وعدد الأيام ليس مبلغًا فيبقى. */
    expect(screen.getByText("المقارنة بأول 27 يوماً من الفترة السابقة")).toBeTruthy();
    expect(screen.queryByText(/12\.000 د|17\.000 د|5\.000 د|20\.000 د/)).toBeNull();
  });

  it("عنوان حقيقي للقارئ الصوتي: القسم موسومًا بعنوانه، والجمل نص لا لون وحده", async () => {
    figuresApi.mockResolvedValue(
      oldFigures({ profitExplanation: REAL_PROJECT, profitExplanationDays: 27 }) as never,
    );
    const { container } = render(<IncomePage />);
    await waitFor(() => expect(sectionTitle()).toBeTruthy());
    const section = container.querySelector("[data-profit-explanation]");
    expect(section).not.toBeNull();
    const heading = section!.querySelector("h2")!;
    expect(heading.textContent).toBe(PX_TITLE);
    expect(section!.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(heading.id).not.toBe("");
  });
});

describe("ش2 — تبديل الفترة لا يُبقي شرح الفترة السابقة أثناء التحميل", () => {
  it("أثناء تحميل الفترة الجديدة لا قسم، ولا استجابة متأخرة من فترة قديمة تظهر", async () => {
    let resolveMonth!: (value: ManageFiguresResponse) => void;
    let resolveWeek!: (value: ManageFiguresResponse) => void;
    let resolveYear!: (value: ManageFiguresResponse) => void;
    figuresApi.mockImplementation(period => {
      if ((period ?? "month") === "month") {
        return new Promise(resolve => {
          resolveMonth = resolve;
        });
      }
      if ((period ?? "month") === "week") {
        return new Promise(resolve => {
          resolveWeek = resolve;
        });
      }
      return new Promise(resolve => {
        resolveYear = resolve;
      });
    });
    const view = render(<IncomePage />);
    resolveMonth(
      oldFigures({
        profitExplanation: [{ key: "px.profit_up", params: { amount: "12.000 د" } }],
        profitExplanationDays: 27,
      }) as never,
    );
    await waitFor(() => expect(screen.getByText("ارتفع صافي الربح 12.000 د عن الفترة السابقة")).toBeTruthy());

    /* تبديل الفترة إلى الأسبوع: تحميل — لا شرح للفترة السابقة. */
    currentSearch = "?period=week";
    view.rerender(<IncomePage />);
    await waitFor(() => expect(screen.queryByText("ارتفع صافي الربح 12.000 د عن الفترة السابقة")).toBeNull());
    expect(sectionTitle()).toBeNull();
    expect(screen.queryByText(/المقارنة بأول/)).toBeNull();
    expect(document.querySelector(".micro-manage-page")?.getAttribute("aria-busy")).toBe("true");

    /* قبل أن تصل الأسبوع يُبدَّل إلى السنة: استجابة الأسبوع تصل متأخرة فلا تُعرض. */
    currentSearch = "?period=year";
    view.rerender(<IncomePage />);
    await waitFor(() => expect(figuresApi).toHaveBeenCalledWith("year", { lists: false }));
    resolveWeek(
      oldFigures({
        period: {
          kind: "week",
          from: "2026-12-27",
          to: "2027-01-02",
          label: "27/12/2026 – 02/01/2027",
          labelText: "27/12/2026 – 02/01/2027",
        },
        profitExplanation: [{ key: "px.unchanged", params: {} }],
        profitExplanationDays: 7,
      }) as never,
    );
    /* تظل السنة قيد التحميل: لا شرح أسبوع. */
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(sectionTitle()).toBeNull();
    expect(document.querySelector(".micro-manage-page")?.getAttribute("aria-busy")).toBe("true");

    resolveYear(
      oldFigures({
        period: { kind: "year", from: "2026-01-01", to: "2026-12-31", label: "2026", labelText: "2026" },
        profitExplanation: [{ key: "px.loss_up", params: { amount: "15.000 د" } }],
        profitExplanationDays: 300,
      }) as never,
    );
    await waitFor(() =>
      expect(screen.getByText("ارتفع صافي الخسارة 15.000 د عن الفترة السابقة")).toBeTruthy(),
    );
    expect(screen.getByText("المقارنة بأول 300 يوماً من الفترة السابقة")).toBeTruthy();
    expect(screen.queryByText("لم يتغيّر صافي الربح عن الفترة السابقة")).toBeNull();
  });
});
