/** @vitest-environment jsdom */

/*
 * أمر «مواعيد الدفع» 30/12/2026 (د5): «تاريخ الدفع» في تفاصيل خط «عليك»
 * ما عدا customer_refund — تعيينه وتغييره وإزالته عبر setBalanceLineDueOn
 * (تعديل مباشر R-17: لا عملية ولا قيد)، والخط «لك» وبطاقة استرداد
 * العميل بلا بطاقة التاريخ أصلاً. وكل بقية الصفحة كما هي.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BalanceLinePage from "@/pages/manage/BalanceLinePage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type {
  BalanceLineDetails,
  ManageFiguresResponse,
  SaleDetailsResponse,
} from "@/application/manage/api";

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/balances/line-1", navigate],
  useParams: () => ({ id: "line-1" }),
}));
vi.mock("@/application/time", () => ({ todayInAmman: () => "2026-12-30" }));
vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchBalanceLine: vi.fn(),
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    setBalanceLineDueOn: vi.fn(),
    /* و2 (أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026): الصفحة تقرأ
     * اسم المشروع (توقيع الرسالة) وعنوان الطلب (titleText) لنص التذكير. */
    fetchManageProject: vi.fn(),
    fetchSaleDetails: vi.fn(),
  };
});

const lineApi = vi.mocked(api.fetchBalanceLine);
const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const dueApi = vi.mocked(api.setBalanceLineDueOn);
const projectApi = vi.mocked(api.fetchManageProject);
const saleApi = vi.mocked(api.fetchSaleDetails);

function figures(): ManageFiguresResponse {
  return {
    period: { kind: "month", from: "2026-12-01", to: "2026-12-31", label: "12/2026", labelText: "12/2026" },
    boxes: [
      {
        id: "b-cash",
        kind: "cash",
        status: "active",
        openingStatus: "known",
        balanceFils: 350_000,
        text: "350.000 د",
        textDashboard: "350 د",
      },
    ],
    totalBalance: { fils: 350_000, text: "350.000 د", textDashboard: "350 د" },
    receivables: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    payables: { fils: 205_000, text: "205.000 د", textDashboard: "205 د" },
    payablesPrepayments: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    whatYouHave: { fils: 350_000, text: "350.000 د", textDashboard: "350 د" },
    whatYouOwe: { fils: 205_000, text: "205.000 د", textDashboard: "205 د" },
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
      openingFils: 300_000,
      openingText: "300.000 د",
      ownerDepositsFils: 0,
      ownerDepositsText: "0.000 د",
      ownerWithdrawalsFils: 0,
      ownerWithdrawalsText: "0.000 د",
      netProfitSinceStartFils: 0,
      netProfitSinceStartText: "0.000 د",
      unexplainedFils: 0,
      unexplainedText: "0.000 د",
      totalFils: 350_000,
      totalText: "350.000 د",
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
      expense: { totalFils: 0, days: 0, perDayFils: 0 },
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

function details(overrides: Partial<BalanceLineDetails["line"]> = {}): BalanceLineDetails {
  return {
    line: {
      id: "line-1",
      direction: "by_me",
      kind: "supplier",
      counterpartyName: "مطبعة النور",
      originOn: "2026-12-01",
      outstandingFils: 205_000,
      outstandingText: "205.000 د",
      overdue: false,
      saleId: null,
      dueOn: null,
      ...overrides,
    },
    movements: [],
  };
}

beforeEach(() => {
  navigate.mockReset();
  lineApi.mockReset();
  figuresApi.mockReset();
  dueApi.mockReset();
  projectApi.mockReset();
  saleApi.mockReset();
  projectApi.mockResolvedValue({ projectId: "p1", name: "مطبخ أم ليث", openAbsence: null });
});

afterEach(cleanup);

describe("د5 — «تاريخ الدفع» في تفاصيل خط «عليك»", () => {
  it("بلا تاريخ: بطاقة التاريخ مع «عيّن التاريخ» — والتعيين يمر بـ setBalanceLineDueOn ثم يعيد التحميل", async () => {
    lineApi.mockResolvedValue(details());
    figuresApi.mockResolvedValue(figures());
    render(<BalanceLinePage />);
    await screen.findByTestId("balance-line-due");
    expect(screen.getByText(MANAGE_STRINGS_AR["f.due_date"])).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.change_date"])).toBeNull();
    fireEvent.click(screen.getByTestId("balance-line-due-edit"));
    const input = screen.getByTestId("balance-line-due-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2027-01-05" } });
    dueApi.mockResolvedValue({ line: { lineId: "line-1", dueOn: "2027-01-05" } });
    lineApi.mockResolvedValue(details({ dueOn: "2027-01-05" }));
    fireEvent.click(screen.getByTestId("balance-line-due-save"));
    await waitFor(() => expect(dueApi).toHaveBeenCalledWith("line-1", "2027-01-05"));
    /* بعد الحفظ: التاريخ المعيَّن ظاهر بصيغة R-21 مع «غيّر التاريخ» و«إزالة». */
    await waitFor(() => expect(screen.getByText("05/01/2027")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.change_date"])).toBeTruthy();
    expect(screen.getByTestId("balance-line-due-remove")).toBeTruthy();
  });

  it("الإزالة ترسل null وتخفي التاريخ", async () => {
    lineApi.mockResolvedValue(details({ dueOn: "2027-01-05" }));
    figuresApi.mockResolvedValue(figures());
    render(<BalanceLinePage />);
    await screen.findByText("05/01/2027");
    dueApi.mockResolvedValue({ line: { lineId: "line-1", dueOn: null } });
    lineApi.mockResolvedValue(details());
    fireEvent.click(screen.getByTestId("balance-line-due-remove"));
    await waitFor(() => expect(dueApi).toHaveBeenCalledWith("line-1", null));
    await waitFor(() => expect(screen.queryByText("05/01/2027")).toBeNull());
  });

  it("فشل الحفظ: رسالة خطأ والبطاقة باقية", async () => {
    lineApi.mockResolvedValue(details());
    figuresApi.mockResolvedValue(figures());
    render(<BalanceLinePage />);
    await screen.findByTestId("balance-line-due");
    fireEvent.click(screen.getByTestId("balance-line-due-edit"));
    fireEvent.change(screen.getByTestId("balance-line-due-input"), { target: { value: "2027-01-05" } });
    dueApi.mockRejectedValueOnce(new Error("E-NO"));
    fireEvent.click(screen.getByTestId("balance-line-due-save"));
    expect(await screen.findByTestId("balance-line-due-error")).toBeTruthy();
    expect(screen.getByTestId("balance-line-due-input")).toBeTruthy();
  });

  it("خط «لك» أو customer_refund: لا بطاقة تاريخ أصلاً", async () => {
    lineApi.mockResolvedValue(details({ direction: "to_me", kind: "sale_remainder" }));
    figuresApi.mockResolvedValue(figures());
    render(<BalanceLinePage />);
    await screen.findByText("مطبعة النور");
    expect(screen.queryByTestId("balance-line-due")).toBeNull();
    cleanup();
    lineApi.mockResolvedValue(details({ kind: "customer_refund" }));
    render(<BalanceLinePage />);
    await screen.findByText("مطبعة النور");
    expect(screen.queryByTestId("balance-line-due")).toBeNull();
  });
});

/* ── و2 (أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026): «ذكّره» ────── */

function saleDetails(titleText: string): SaleDetailsResponse {
  return { sale: { titleText } } as unknown as SaleDetailsResponse;
}

describe("و2 — «ذكّره» على الدين", () => {
  function readyFor(line: Partial<BalanceLineDetails["line"]>) {
    lineApi.mockResolvedValue(details(line));
    figuresApi.mockResolvedValue(figures());
  }

  it("دين «لك» والمتبقي أكبر من صفر: «ذكّره» بين «تحصيل» و«لن يُحصَّل»، ويفتح ورقة الرسالة بنص التذكير", async () => {
    readyFor({
      direction: "to_me",
      kind: "sale_remainder",
      counterpartyName: "أبو أحمد",
      outstandingFils: 30_000,
      outstandingText: "30.000 د",
      saleId: "s1",
    });
    saleApi.mockResolvedValue(saleDetails("2 × مقلوبة"));
    render(<BalanceLinePage />);
    await screen.findByText("أبو أحمد");
    const remind = screen.getByRole("button", { name: MANAGE_STRINGS_AR["w.remind"] });
    const labels = Array.from(remind.parentElement?.querySelectorAll("button") ?? []).map(
      button => button.textContent,
    );
    expect(labels).toEqual([
      MANAGE_STRINGS_AR["a.collect_now"],
      MANAGE_STRINGS_AR["w.remind"],
      MANAGE_STRINGS_AR["f.short_writeoff"],
    ]);
    expect(screen.queryByTestId("manage-message-sheet")).toBeNull();
    fireEvent.click(remind);
    await screen.findByTestId("manage-message-sheet");
    expect(screen.getByTestId("manage-message-sheet").getAttribute("role")).toBe("dialog");
    /* نص الأمر حرفياً: التحية والتذكير سطراً واسم المشروع سطراً. */
    expect((screen.getByTestId("manage-message-text") as HTMLTextAreaElement).value).toBe(
      "مرحباً أبو أحمد، تذكير بالمبلغ المتبقي: 30.000 د من طلب «2 × مقلوبة». شكراً لك.\nمطبخ أم ليث",
    );
    expect(saleApi).toHaveBeenCalledWith("s1");
  });

  it("دين 50 حُصّل منه 20: الرسالة فيها 30 — نص المتبقي من الخادم بعملة واحدة", async () => {
    readyFor({
      direction: "to_me",
      kind: "sale_remainder",
      counterpartyName: "سامي",
      saleId: null,
      outstandingFils: 30_000,
      outstandingText: "30.000 د",
    });
    render(<BalanceLinePage />);
    await screen.findByText("سامي");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["w.remind"] }));
    const text = ((await screen.findByTestId("manage-message-text")) as HTMLTextAreaElement).value;
    expect(text).toContain("تذكير بالمبلغ المتبقي: 30.000 د.");
    expect(text).not.toContain("50.000");
    expect(text.match(/د/g)).toHaveLength(1);
  });

  it("دين «عليك» أو مسدد: لا زر «ذكّره»", async () => {
    readyFor({ direction: "by_me", kind: "supplier", saleId: null });
    render(<BalanceLinePage />);
    await screen.findByText("مطبعة النور");
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["w.remind"] })).toBeNull();
    expect(projectApi).not.toHaveBeenCalled();
    cleanup();
    readyFor({ direction: "to_me", kind: "sale_remainder", outstandingFils: 0, outstandingText: "0.000 د" });
    render(<BalanceLinePage />);
    await screen.findByText("مطبعة النور");
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["w.remind"] })).toBeNull();
  });

  it("بلا اسم: «مرحباً، …» ولا «بدون اسم»؛ ودين بلا طلب: بلا «من طلب» ولا قراءة طلب", async () => {
    readyFor({
      direction: "to_me",
      kind: "prior_receivable",
      counterpartyName: null,
      saleId: null,
      outstandingFils: 30_000,
      outstandingText: "30.000 د",
    });
    render(<BalanceLinePage />);
    await screen.findByText(MANAGE_STRINGS_AR["l.no_name"]);
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["w.remind"] }));
    const text = ((await screen.findByTestId("manage-message-text")) as HTMLTextAreaElement).value;
    expect(text).toBe("مرحباً، تذكير بالمبلغ المتبقي: 30.000 د. شكراً لك.\nمطبخ أم ليث");
    expect(text).not.toContain("بدون اسم");
    expect(saleApi).not.toHaveBeenCalled();
  });

  it("عنوان الطلب فارغ: يُحذف «من طلب»", async () => {
    readyFor({
      direction: "to_me",
      kind: "sale_remainder",
      counterpartyName: "أبو أحمد",
      saleId: "s1",
      outstandingFils: 30_000,
      outstandingText: "30.000 د",
    });
    saleApi.mockResolvedValue(saleDetails(""));
    render(<BalanceLinePage />);
    await screen.findByText("أبو أحمد");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["w.remind"] }));
    const text = ((await screen.findByTestId("manage-message-text")) as HTMLTextAreaElement).value;
    expect(text).toBe("مرحباً أبو أحمد، تذكير بالمبلغ المتبقي: 30.000 د. شكراً لك.\nمطبخ أم ليث");
  });
});
