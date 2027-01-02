/** @vitest-environment jsdom */

/*
 * M5.2 (UX P-10 «مشروعي الآن»): الحالات الحرفية — الرأس والإعدادات، بطاقة
 * العودة بأيام الخادم، التنبيه السالب لصندوق معروف فقط، الرصيد الإجمالي
 * وتفصيل الصندوقين والمجهول، إخفاء الصفور، تذكير R-8 (r.prompt/r.prompt_single)
 * وإخفاؤه مع التنبيه السالب و«لاحقاً» للجلسة، طلبات اليوم والغد (G-06) بحد
 * 5، المتأخرة، المستحقات المتأخرة بحد 3، الأزرار السريعة C-07 بترتيبها،
 * والفارغة الجديدة (الرصيد + الأزرار فقط). و404 → P-01.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NowPage from "@/pages/manage/NowPage";
import { ApiError } from "@/application/network";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ManageFiguresResponse, ProjectStateResponse, SaleRow } from "@/application/manage/api";

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/", navigate],
  /* #42 (المرحلة 2-ج): خطاف روابط النماذج يقرأ بحث الصفحة الحالية. */
  useSearch: () => "",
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
vi.mock("@/application/time", () => ({
  todayInAmman: () => "2026-11-29",
}));

vi.mock("@/application/manage/api", async importOriginal => {
  /* الدوال النقية (خرائط الأخطاء) تبقى الحقيقية؛ النداءات الشبكية وحدها
   * تُموَّك — نفس شكل استجابات الخادم. */
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    detectAbsence: vi.fn().mockResolvedValue({}),
    fetchManageProject: vi.fn(),
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchReconciliationLog: vi.fn(),
    fetchManageSaleRows: vi.fn(),
    fetchPaymentDates: vi.fn(),
  };
});

const projectApi = vi.mocked(api.fetchManageProject);
const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const logApi = vi.mocked(api.fetchReconciliationLog);
const rowsApi = vi.mocked(api.fetchManageSaleRows);
const datesApi = vi.mocked(api.fetchPaymentDates);

const filled = (key: keyof typeof MANAGE_STRINGS_AR, params: Record<string, string>) =>
  MANAGE_STRINGS_AR[key].replace(/\{(\w+)\}/g, (_, name) => params[name] ?? "");

function moneyFigure(fils: number) {
  return { fils, text: `${fils / 1000}.000 د`, textDashboard: `${fils / 1000} د` };
}

function baseFigures(overrides: Partial<ManageFiguresResponse> = {}): ManageFiguresResponse {
  return {
    period: { kind: "month", from: "2026-11-01", to: "2026-11-29", label: "11/2026", labelText: "11/2026" },
    boxes: [
      {
        id: "b1",
        kind: "cash",
        status: "active",
        openingStatus: "known",
        balanceFils: 225_000,
        text: "225.000 د",
        textDashboard: "225 د",
      },
    ],
    totalBalance: moneyFigure(225_000),
    receivables: moneyFigure(18_000),
    payables: moneyFigure(10_000),
    payablesPrepayments: moneyFigure(10_000),
    whatYouHave: moneyFigure(243_000),
    whatYouOwe: moneyFigure(10_000),
    whatYouOweBreakdown: [],
    sales: moneyFigure(42_000),
    returnsAndDiscounts: moneyFigure(0),
    netSales: moneyFigure(42_000),
    netProfit: moneyFigure(9_500),
    expenses: moneyFigure(32_500),
    equipment: moneyFigure(0),
    personalWithdrawals: moneyFigure(15_000),
    ownerDeposits: moneyFigure(7_000),
    perTenRatio: { perTenText: "2.3", shown: true },
    biggestExpense: null,
    expensesByCategory: [],
    materialsAlert: false,
    unexplained: { fils: 0, shown: false, text: "0.000 د" },
    netWorth: moneyFigure(233_000),
    netWorthSources: null,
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

function projectState(overrides: Partial<ProjectStateResponse> = {}): ProjectStateResponse {
  return {
    projectId: "p1",
    name: "مطبخ أم ليث",
    openAbsence: null,
    ...overrides,
  };
}

function saleRow(overrides: Partial<SaleRow> = {}): SaleRow {
  return {
    id: "s1",
    status: "scheduled",
    customerName: "أبو أحمد",
    title: null,
    titleText: "مقلوبة",
    firstLineDescription: "مقلوبة",
    plannedDeliveryOn: "2026-11-29",
    deliveredOn: null,
    tracked: true,
    hiddenFromTracker: false,
    paidFils: 10_000,
    ofFils: 36_000,
    paidTextReport: "10.000 د",
    ofTextReport: "36.000 د",
    paidTextDashboard: "10 د",
    ofTextDashboard: "36 د",
    fullAmountFils: 26_000,
    /* ش2 (أمر «البحث داخل الصفحات»): الحقلان الجديدان في SaleRow (نق12
     * رقم الطلب وأوصاف البنود) — قيم محايدة كما تصل من الخادم. */
    orderNo: null,
    lineDescriptions: [],
    ...overrides,
  };
}

async function renderReady(
  figuresOverrides: Partial<ManageFiguresResponse> = {},
  projectOverrides: Partial<ProjectStateResponse> = {},
  rows: SaleRow[] = [saleRow()],
  due = false,
) {
  projectApi.mockResolvedValue(projectState(projectOverrides));
  figuresApi.mockResolvedValue(baseFigures(figuresOverrides));
  logApi.mockResolvedValue({ due, reconciliations: [] });
  rowsApi.mockResolvedValue({ sales: rows });
  render(<NowPage />);
  await waitFor(() => expect(screen.getByText("مطبخ أم ليث")).toBeTruthy());
}

beforeEach(() => {
  navigate.mockReset();
  projectApi.mockReset();
  figuresApi.mockReset();
  logApi.mockReset();
  rowsApi.mockReset();
  datesApi.mockReset();
  datesApi.mockResolvedValue({
    header: {
      today: "2026-11-29",
      monthEnd: "2026-11-30",
      monthEndText: "30/11/2026",
      balanceFils: 225_000,
      balanceText: "225.000 د",
      dueUntilMonthEndFils: 0,
      dueUntilMonthEndText: "0.000 د",
      remainsAfterFils: 225_000,
      remainsAfterText: "225.000 د",
      negative: false,
      unknownBalance: false,
    },
    rows: [],
    overdueScheduleGroups: [],
    needsYou: [],
    hasSchedules: false,
  });
});

afterEach(cleanup);

describe("M5.2 — P-10 مشروعي الآن (UX P-10)", () => {
  it("الرأس: اسم المشروع + أيقونة الإعدادات → P-11", async () => {
    await renderReady();
    expect(screen.getByText("مطبخ أم ليث")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["t.settings"] }));
    expect(navigate).toHaveBeenCalledWith("/manage/settings");
  });

  it("الكشف عند الفتح (§7.2-1) يُستدعى قبل القراءات", async () => {
    await renderReady();
    expect(api.detectAbsence).toHaveBeenCalled();
  });

  /* ر5 (أمر «راجع فلوسك» 29/12/2026): بطاقة العودة تفتح المراجعة نفسها —
   * عدّل التوكيد بالسبب الموثق (كان P-12 بوجهته القديمة). */
  it("بطاقة العودة بأيام الخادم (r.absence_intro) وزر «ابدأ» → المراجعة — ولا فتح تلقائي", async () => {
    await renderReady(
      {},
      { openAbsence: { startedOn: "2026-11-09", endedOn: "2026-11-29", daysSinceLastRecord: 20 } },
    );
    expect(screen.getByText(filled("r.absence_intro", { days: "20" }))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.start"] }));
    expect(navigate).toHaveBeenCalledWith("/manage/review");
    /* التطبيق لا يفتح أي صفحة تلقائيًا — البطاقة فقط. */
    expect(navigate).not.toHaveBeenCalledWith("/manage/review", { replace: true });
  });

  it("لا بطاقة عودة بلا انقطاع مفتوح", async () => {
    await renderReady();
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.start"])).toBeNull();
  });

  it("التنبيه السالب لصندوق معروف + «ابدأ المطابقة»؛ المجهول بلا تنبيه", async () => {
    await renderReady({
      boxes: [
        {
          id: "b1",
          kind: "cash",
          status: "active",
          openingStatus: "known",
          balanceFils: -30_000,
          text: "-30.000 د",
          textDashboard: "-30 د",
        },
      ],
      totalBalance: moneyFigure(-30_000),
    });
    expect(screen.getByText(MANAGE_STRINGS_AR["w.negative_box"])).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: MANAGE_STRINGS_AR["a.start_recon"] })[0]!);
    expect(navigate).toHaveBeenCalledWith("/manage/reconcile?from=%2F");

    cleanup();
    navigate.mockClear();
    await renderReady({
      boxes: [
        {
          id: "b1",
          kind: "cash",
          status: "active",
          openingStatus: "unknown",
          balanceFils: null,
          balanceLabelKey: "l.unknown_balance",
        },
      ],
      totalBalance: { fils: null, labelKey: "l.unknown_balance" },
      flags: { newUser: false, incompletePeriod: true, unknownBalance: true },
    });
    expect(screen.queryByText(MANAGE_STRINGS_AR["w.negative_box"])).toBeNull();
    /* N-37: جملة الرصيد المجهول الكاملة مكان الإجمالي. */
    expect(screen.getByText(MANAGE_STRINGS_AR["s.balance_unknown"])).toBeTruthy();
  });

  it("الرصيد الإجمالي (s.balance) يفتح الصناديق؛ التفصيل مع صندوقين فقط", async () => {
    await renderReady({
      boxes: [
        {
          id: "b1",
          kind: "cash",
          status: "active",
          openingStatus: "known",
          balanceFils: 76_500,
          text: "76.500 د",
          textDashboard: "76.500 د",
        },
        {
          id: "b2",
          kind: "account",
          status: "active",
          openingStatus: "known",
          balanceFils: 160_000,
          text: "160.000 د",
          textDashboard: "160 د",
        },
      ],
      totalBalance: moneyFigure(236_500),
    });
    expect(screen.getByText(filled("s.balance", { amount: "236.5 د" }))).toBeTruthy();
    expect(
      screen.getByText(`${MANAGE_STRINGS_AR["f.cash"]} 76.500 د · ${MANAGE_STRINGS_AR["f.account"]} 160 د`),
    ).toBeTruthy();
    fireEvent.click(screen.getByText(filled("s.balance", { amount: "236.5 د" })));
    expect(navigate).toHaveBeenCalledWith("/manage/boxes");
  });

  it("المستحقات والالتزامات تظهران بقيمهما وتخفيان عند الصفر؛ النقر → P-44", async () => {
    await renderReady();
    expect(screen.getByText(filled("s.receivables", { amount: "18 د" }))).toBeTruthy();
    expect(screen.getByText(filled("s.payables", { amount: "10 د", pre: "10 د" }))).toBeTruthy();
    fireEvent.click(screen.getByText(filled("s.receivables", { amount: "18 د" })));
    expect(navigate).toHaveBeenCalledWith("/manage/balances?tab=to_me");

    cleanup();
    await renderReady({
      receivables: moneyFigure(0),
      payables: moneyFigure(0),
      payablesPrepayments: moneyFigure(0),
    });
    expect(screen.queryByText(MANAGE_STRINGS_AR["s.receivables"].split("{")[0])).toBeNull();
  });

  it("التزام بلا دفعات مقدمة: N-26 (s.payables_no_pre)", async () => {
    await renderReady({ payablesPrepayments: moneyFigure(0) });
    expect(screen.getByText(filled("s.payables_no_pre", { amount: "10 د" }))).toBeTruthy();
  });

  it("تذكير R-8: r.prompt مع تفصيل الصندوقين وr.prompt_single لواحد؛ «لاحقاً» يخفيه (G-10)", async () => {
    await renderReady(
      {
        boxes: [
          {
            id: "b1",
            kind: "cash",
            status: "active",
            openingStatus: "known",
            balanceFils: 76_500,
            text: "76.500 د",
            textDashboard: "76.500 د",
          },
          {
            id: "b2",
            kind: "account",
            status: "active",
            openingStatus: "known",
            balanceFils: 160_000,
            text: "160.000 د",
            textDashboard: "160 د",
          },
        ],
        totalBalance: moneyFigure(236_500),
      },
      {},
      [],
      true,
    );
    const prompt = filled("r.prompt", {
      total: "236.5 د",
      breakdown: `${MANAGE_STRINGS_AR["f.cash"]} 76.500 د · ${MANAGE_STRINGS_AR["f.account"]} 160 د`,
    });
    expect(screen.getByText(prompt)).toBeTruthy();
    /* ر5: تذكير المطابقة الأسبوعي يفتح المراجعة نفسها (وجهة العدّ فيها). */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.start_recon"] }));
    expect(navigate).toHaveBeenCalledWith("/manage/review");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["d.recon_later"] }));
    await waitFor(() => expect(screen.queryByText(prompt)).toBeNull());
  });

  /* ر5: عند ظهور بطاقة العودة يختفي تذكير R-8 — الحالتان تفتحان المراجعة
   * نفسها فلا يتنافسان على الانتباه. */
  it("بطاقة العودة تُخفي تذكير المطابقة الأسبوعي", async () => {
    await renderReady(
      {},
      { openAbsence: { startedOn: "2026-11-09", endedOn: "2026-11-29", daysSinceLastRecord: 20 } },
      [],
      true,
    );
    expect(screen.getByTestId("manage-return-card")).toBeTruthy();
    expect(screen.queryByTestId("manage-recon-reminder")).toBeNull();
  });

  it("التذكير لا يظهر مع التنبيه السالب (لا تكرار لزر المطابقة)", async () => {
    await renderReady(
      {
        boxes: [
          {
            id: "b1",
            kind: "cash",
            status: "active",
            openingStatus: "known",
            balanceFils: -30_000,
            text: "-30.000 د",
            textDashboard: "-30 د",
          },
        ],
        totalBalance: moneyFigure(-30_000),
      },
      {},
      [],
      true,
    );
    expect(screen.queryByTestId("manage-recon-reminder")).toBeNull();
    expect(screen.getByText(MANAGE_STRINGS_AR["w.negative_box"])).toBeTruthy();
  });

  it("طلبات اليوم والغد (G-06): مجموعتان بصفوف C-09 وزر «تم التسليم» على اليوم", async () => {
    await renderReady({}, {}, [
      saleRow({ id: "s-today", plannedDeliveryOn: "2026-11-29" }),
      saleRow({
        id: "s-tomorrow",
        plannedDeliveryOn: "2026-11-30",
        customerName: "سلمى",
        titleText: "ورق عنب",
        firstLineDescription: "ورق عنب",
      }),
      saleRow({ id: "s-delivered", status: "completed", deliveredOn: "2026-11-28" }),
      saleRow({ id: "s-cancelled", status: "cancelled" }),
    ]);
    expect(screen.getByText(MANAGE_STRINGS_AR["s.today_orders"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.today"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.tomorrow"])).toBeTruthy();
    expect(screen.getByText("مقلوبة")).toBeTruthy();
    expect(screen.getByText("ورق عنب")).toBeTruthy();
    /* المسلَّم والملغى خارج القائمة (G-06): عموداهما لا يظهران؛ وصف
     * «ورق عنب» (الغد) مرة واحدة فقط. */
    expect(screen.getAllByText("ورق عنب")).toHaveLength(1);
    const deliverButtons = screen.getAllByRole("button", { name: MANAGE_STRINGS_AR["a.deliver"] });
    fireEvent.click(deliverButtons[0]!);
    /* #42 (المرحلة 2-ج): التسليم من «مشروعي الآن» يحمل from=%2F فبعد
     * الحفظ يعود إليها لا إلى صفحة الطلب. */
    expect(navigate).toHaveBeenCalledWith("/manage/op/deliver/s-today?from=%2F");
  });

  it("مؤشر «المدفوع…» بصفوف C-09 هنا مدوّرًا (قرار المالك AQ-1 — R-20/G-24): «مشروعي الآن» وحده", async () => {
    await renderReady();
    /* P-10 هو السطح الوحيد (مع جمل اللوحة) الذي تُعرض فيه المبالغ مدوّرة؛
     * النصان جاهزان من الخادم بصيغة اللوحة — لا تنسيق بالعميل (R-23). */
    expect(screen.getByText("المدفوع 10 د من 36 د")).toBeTruthy();
    expect(screen.queryByText("المدفوع 10.000 د من 36.000 د")).toBeNull();
    /* «المدفوع {X}» فقط قبل التسليم بلا سعر نهائي: النص المدوّر أيضًا. */
    await renderReady({}, {}, [saleRow({ ofFils: null, ofTextReport: null, ofTextDashboard: null })]);
    expect(screen.getByText("المدفوع 10 د")).toBeTruthy();
  });

  it("المتأخرة قسم مستقل، والمستحقات المتأخرة بحد 3 + «عرض الكل»", async () => {
    await renderReady(
      {
        overdueReceivables: [
          {
            lineId: "l1",
            counterpartyName: "أم خالد",
            outstandingFils: 18_000,
            originOn: "2026-11-13",
            text: "18.000 د",
          },
          {
            lineId: "l2",
            counterpartyName: "سامي",
            outstandingFils: 8_000,
            originOn: "2026-11-01",
            text: "8.000 د",
          },
          {
            lineId: "l3",
            counterpartyName: "ليان",
            outstandingFils: 5_000,
            originOn: "2026-11-20",
            text: "5.000 د",
          },
          {
            lineId: "l4",
            counterpartyName: "رابع",
            outstandingFils: 3_000,
            originOn: "2026-11-20",
            text: "3.000 د",
          },
        ],
      },
      {},
      [saleRow({ id: "s-late", status: "overdue", plannedDeliveryOn: "2026-11-20" })],
    );
    expect(screen.getByText(MANAGE_STRINGS_AR["s.overdue_orders"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["s.overdue_receivables"])).toBeTruthy();
    /* حد 3: الرابع غائب + «عرض الكل» حاضر. */
    expect(screen.queryByText("رابع")).toBeNull();
    expect(
      screen.getByText(
        filled("s.overdue_receivable", {
          name: "أم خالد",
          /* ق6 (القرار 15، 27/12/2026): ثلاث منازل دائماً — jodDashboardAmount. */
          amount: "18.000 د",
          age: MANAGE_STRINGS_AR["l.age_week2"],
        }),
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getAllByRole("button", { name: MANAGE_STRINGS_AR["a.view_all"] })[
        screen.getAllByRole("button", { name: MANAGE_STRINGS_AR["a.view_all"] }).length - 1
      ]!,
    );
    expect(navigate).toHaveBeenCalledWith("/manage/balances?tab=to_me");
  });

  it("الفارغة الجديدة: الرصيد والأزرار السريعة فقط (G-13)", async () => {
    await renderReady(
      {
        receivables: moneyFigure(0),
        payables: moneyFigure(0),
        payablesPrepayments: moneyFigure(0),
        flags: { newUser: true, incompletePeriod: false, unknownBalance: false },
      },
      {},
      [],
    );
    expect(screen.getByText(filled("s.balance", { amount: "225 د" }))).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["s.today_orders"])).toBeNull();
    expect(screen.queryByText(MANAGE_STRINGS_AR["s.overdue_orders"])).toBeNull();
    expect(screen.queryByText(MANAGE_STRINGS_AR["s.overdue_receivables"])).toBeNull();
  });

  it("الأزرار السريعة C-07 بالترتيب الملزم الأربعة ووجهاتها", async () => {
    await renderReady();
    const order = ["op.sale", "op.collect_pay", "op.expense", "op.owner"] as const;
    for (const key of order) {
      expect(screen.getAllByRole("button", { name: MANAGE_STRINGS_AR[key] }).length).toBeGreaterThan(0);
    }
    fireEvent.click(screen.getAllByRole("button", { name: MANAGE_STRINGS_AR["op.sale"] })[0]!);
    /* #42 (المرحلة 2-ج): كل زر سريع يحمل from = الصفحة الحالية — من
     * «مشروعي الآن» (%2F) فبعد الحفظ يعود إليها. */
    expect(navigate).toHaveBeenCalledWith("/manage/op/sale?from=%2F");
  });

  it("404 الموحّد (لا مشروع): توجيه إلى P-01", async () => {
    /* #26/#27 (المرحلة 2-أ): المحاكاة صارت مغلّف الخادم الحقيقي — 404
     * بـdetails.surface = manage_v2_project (الوحيد الذي يوجّه إلى البداية
     * بعد الأمر؛ كل خطأ آخر رسالة خطأ بلا انتقال) — نية الاختبار نفسها:
     * لا مشروع مالي بعد ← P-01 (R-24). */
    projectApi.mockRejectedValueOnce(
      new ApiError(404, {
        code: "not_found",
        message: "العنصر غير موجود أو غير متاح لحسابك.",
        details: { surface: "manage_v2_project" },
      }),
    );
    figuresApi.mockResolvedValue(baseFigures());
    logApi.mockResolvedValue({ due: false, reconciliations: [] });
    rowsApi.mockResolvedValue({ sales: [] });
    render(<NowPage />);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/start"));
  });

  it("انقطاع الاتصال: E-OFFLINE (T56) بلا تحويل", async () => {
    projectApi.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    figuresApi.mockResolvedValue(baseFigures());
    logApi.mockResolvedValue({ due: false, reconciliations: [] });
    rowsApi.mockResolvedValue({ sales: [] });
    render(<NowPage />);
    expect(await screen.findAllByText(MANAGE_STRINGS_AR["E-OFFLINE"])).not.toHaveLength(0);
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });
});

describe("د5/د6 (أمر «مواعيد الدفع» 30/12/2026) — المداخل وربح الشهر", () => {
  it("زرّا البطاقة تحت الرصيد: «مطابقة الرصيد» و«مواعيد الدفع» — والبطاقة نفسها تفتح الصناديق", async () => {
    await renderReady();
    const buttons = screen.getByTestId("now-money-buttons");
    expect(buttons.querySelectorAll("button")[0]?.textContent).toBe(MANAGE_STRINGS_AR["s.money_review"]);
    expect(buttons.querySelectorAll("button")[1]?.textContent).toBe(MANAGE_STRINGS_AR["s.payment_dates"]);
    fireEvent.click(buttons.querySelectorAll("button")[0]!);
    expect(navigate).toHaveBeenCalledWith("/manage/review");
    fireEvent.click(buttons.querySelectorAll("button")[1]!);
    expect(navigate).toHaveBeenCalledWith("/manage/payment-dates");
    /* البطاقة نفسها تبقى تفتح الصناديق. */
    fireEvent.click(screen.getByText(filled("s.balance", { amount: "225 د" })));
    expect(navigate).toHaveBeenCalledWith("/manage/boxes");
  });

  it("«يحتاجك»: حتى 3 صفوف بالاسم والتاريخ والمبلغ وزر «دفعت»، و«عرض الكل» عند الفائض", async () => {
    datesApi.mockResolvedValue({
      header: {
        today: "2026-11-29",
        monthEnd: "2026-11-30",
        monthEndText: "30/11/2026",
        balanceFils: 225_000,
        balanceText: "225.000 د",
        dueUntilMonthEndFils: 0,
        dueUntilMonthEndText: "0.000 د",
        remainsAfterFils: 225_000,
        remainsAfterText: "225.000 د",
        negative: false,
        unknownBalance: false,
      },
      rows: [],
      overdueScheduleGroups: [],
      hasSchedules: true,
      needsYou: [
        {
          source: "schedule",
          name: "كهرباء",
          dueOn: "2026-11-29",
          amountFils: 45_000,
          amountText: "45.000 د",
          bucket: "this_week",
          scheduleId: "s1",
          repeat: "none",
          category: "utilities",
        },
        {
          source: "schedule",
          name: "إيجار المحل",
          dueOn: "2026-12-01",
          amountFils: 250_000,
          amountText: "250.000 د",
          bucket: "later_this_month",
          scheduleId: "s2",
          repeat: "monthly",
          category: "rent",
        },
        {
          source: "schedule",
          name: "اشتراك الأدوات",
          dueOn: "2026-11-30",
          amountFils: 30_000,
          amountText: "30.000 د",
          bucket: "this_week",
          scheduleId: "s3",
          repeat: "none",
          category: "tools",
        },
        {
          source: "schedule",
          name: "الغاز",
          dueOn: "2026-12-02",
          amountFils: 20_000,
          amountText: "20.000 د",
          bucket: "later_this_month",
          scheduleId: "s4",
          repeat: "none",
          category: "gas",
        },
      ],
    });
    await renderReady();
    const section = await screen.findByTestId("now-needs-you");
    expect(section.querySelector("h2")?.textContent).toBe(MANAGE_STRINGS_AR["s.payment_dates"]);
    /* حتى 3 صفوف: الرابع لا يظهر، و«عرض الكل» إلى الشاشة. */
    expect(screen.getByTestId("now-needs-you-s1")).toBeTruthy();
    expect(screen.getByTestId("now-needs-you-s2")).toBeTruthy();
    expect(screen.getByTestId("now-needs-you-s3")).toBeTruthy();
    expect(screen.queryByTestId("now-needs-you-s4")).toBeNull();
    expect(screen.getByText("29/11/2026")).toBeTruthy();
    expect(screen.getByText("45.000 د")).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.view_all"]));
    expect(navigate).toHaveBeenCalledWith("/manage/payment-dates");
    /* «دفعت»: نموذج المصروف بمعاملات دفعته وfrom الرئيسية. */
    fireEvent.click(
      screen.getByTestId("now-needs-you-s1").querySelector("button.micro-prim-button") as HTMLElement,
    );
    expect(navigate).toHaveBeenLastCalledWith(
      "/manage/op/expense?review=1&schedule=s1&dueOn=2026-11-29&amountFils=45000&category=utilities&from=%2F",
    );
  });

  it("فشل قراءة «يحتاجك» وحده لا يُسقط الصفحة — القسم يختفي وحده", async () => {
    datesApi.mockRejectedValue(new Error("E-NO"));
    await renderReady();
    expect(screen.getByText("مطبخ أم ليث")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("now-money-buttons")).toBeTruthy());
    expect(screen.queryByTestId("now-needs-you")).toBeNull();
  });

  /* ص5 (تصحيحات 30/12/2026): القراءة صارت تُطلب مع القراءات الأربع بالتوازي
   * (كانت تُنتظر بعدها فتبطئ الرئيسية) — الاختبار يثبت أن الطلب يبدأ قبل
   * اكتمال قراءة أخرى: قراءة الأرقام معلّقة والطلب انطلق أصلاً. */
  it("ص5: طلب «يحتاجك» يبدأ مع القراءات الأربع لا بعدها — قبل اكتمال قراءة الأرقام", async () => {
    let releaseFigures!: (value: ManageFiguresResponse) => void;
    figuresApi.mockReturnValue(
      new Promise<ManageFiguresResponse>(resolve => {
        releaseFigures = resolve;
      }),
    );
    projectApi.mockResolvedValue(projectState());
    logApi.mockResolvedValue({ due: false, reconciliations: [] });
    rowsApi.mockResolvedValue({ sales: [saleRow()] });
    render(<NowPage />);
    await waitFor(() => expect(datesApi).toHaveBeenCalledTimes(1));
    /* القراءات لم تكتمل بعد — الصفحة ما زالت في التحميل والطلب انطلق. */
    expect(screen.queryByText("مطبخ أم ليث")).toBeNull();
    releaseFigures(baseFigures());
    await waitFor(() => expect(screen.getByText("مطبخ أم ليث")).toBeTruthy());
  });

  /* ص5: عُدِّل الاختبار — كان يثبت أن القراءة لا تُطلب مع بطاقة العودة؛
   * بالتوازي لا يُعرف الانقطاع إلا بعد اكتمال قراءة المشروع، فالطلب يُجرى
   * وفشله وحده لا يُسقط الصفحة. ما بقي ملزماً: القسم لا يظهر مع البطاقة. */
  it("«يحتاجك» لا تظهر مع بطاقة العودة — المراجعة تسأل عنها", async () => {
    datesApi.mockRejectedValue(new Error("dates read may fail with absence — page stays"));
    await renderReady(
      {},
      { openAbsence: { startedOn: "2026-11-01", endedOn: "2026-11-10", daysSinceLastRecord: 5 } },
    );
    expect(screen.getByTestId("manage-return-card")).toBeTruthy();
    expect(screen.queryByTestId("now-needs-you")).toBeNull();
  });

  it("د6: سطر ربح الشهر — «هذا الشهر:» + نص c.profit، والضغط يفتح قائمة الدخل الشهرية", async () => {
    await renderReady();
    const line = screen.getByTestId("now-month-profit");
    expect(line.textContent).toContain(MANAGE_STRINGS_AR["f.this_month"]);
    expect(line.textContent).toContain(filled("c.profit", { amount: "9.5 د" }));
    fireEvent.click(line);
    expect(navigate).toHaveBeenCalledWith("/manage/finance/income?period=month");
  });

  it("د6: شهر بلا مبيعات ولا مصاريف — السطر لا يظهر", async () => {
    await renderReady({ sales: moneyFigure(0), expenses: moneyFigure(0), netProfit: moneyFigure(0) });
    expect(screen.queryByTestId("now-month-profit")).toBeNull();
  });
});
