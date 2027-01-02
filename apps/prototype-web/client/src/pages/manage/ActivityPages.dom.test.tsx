/** @vitest-environment jsdom */

/*
 * M5.6 (UX P-41–P-46): الحالات الحرفية — السجل بالفلاتر والتجميع R-28
 * والفراغات، تفاصيل الحركة بمحتواها وأزرارها ونسخها السابقة، والمجمّع
 * بقائمة عملياته، والمستحقات والالتزامات بجهتيهما ومجموعة المقدمات،
 * وتفاصيل الخط وحركاته، وإضافة السابق بتحققاتها.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ActivityPage from "@/pages/manage/ActivityPage";
import ActivityDetailPage from "@/pages/manage/ActivityDetailPage";
import BalancesPage from "@/pages/manage/BalancesPage";
import BalanceLinePage from "@/pages/manage/BalanceLinePage";
import AddPriorPage from "@/pages/manage/AddPriorPage";
import ActivityVersionsPage from "@/pages/manage/ActivityVersionsPage";
import { activityKindLabelOf, activityKindText } from "@/components/manage/ActivityRowView";
import type { ActivityRow } from "@/application/manage/api";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ActivityLogRow, ManageFiguresResponse, OperationVersion } from "@/application/manage/api";

let currentPath = "/manage/activity";
const navigate = vi.fn((to: string) => {
  currentPath = to;
});
vi.mock("wouter", () => ({
  /* #42 (المرحلة 2-ج): مسار wouter الحقيقي بلا استعلام — currentPath
   * هنا يحمل الاستعلام لراحة useParams فتُقشَر قبل إعطائه للمسار. */
  useLocation: () => [currentPath.split("?")[0]!, navigate],
  useSearch: () => (currentPath.includes("?") ? currentPath.slice(currentPath.indexOf("?") + 1) : ""),
  useParams: () => {
    const match = /^\/manage\/(?:activity|balances)\/([^/?]+)/.exec(currentPath);
    return { id: match === null ? "" : decodeURIComponent(match[1]) };
  },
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
    fetchActivityLog: vi.fn(),
    fetchOperationDetails: vi.fn(),
    fetchBalanceLine: vi.fn(),
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    addPriorBalance: vi.fn(),
  };
});

const logApi = vi.mocked(api.fetchActivityLog);
const detailsApi = vi.mocked(api.fetchOperationDetails);
const lineApi = vi.mocked(api.fetchBalanceLine);
const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const priorApi = vi.mocked(api.addPriorBalance);

function figure(fils: number): { fils: number; text: string; textDashboard: string } {
  const text = `${Math.trunc(fils / 1000)}.${String(fils % 1000).padStart(3, "0")} د`;
  return { fils, text, textDashboard: text };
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
        balanceFils: 90_000,
        text: "90.000 د",
        textDashboard: "90 د",
      },
      {
        id: "b-account",
        kind: "account",
        status: "active",
        openingStatus: "known",
        balanceFils: 0,
        text: "0.000 د",
        textDashboard: "0 د",
      },
    ],
    totalBalance: figure(90_000),
    receivables: figure(18_000),
    payables: figure(0),
    payablesPrepayments: figure(0),
    whatYouHave: figure(108_000),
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
    netWorth: figure(90_000),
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
    balanceLines: [
      {
        id: "line-1",
        direction: "to_me",
        kind: "sale_remainder",
        counterpartyName: "أم خالد",
        originOn: "2026-11-14",
        outstandingFils: 18_000,
        overdue: true,
        text: "18.000 د",
      },
    ],
    salesList: [
      {
        id: "sale-1",
        status: "scheduled",
        customerName: "محمد",
        registeredOn: "2026-11-25",
        plannedDeliveryOn: "2026-11-30",
        deliveredOn: null,
        tracked: true,
        hiddenFromTracker: false,
        finalPriceFils: 80_000,
        prepaymentFils: 20_000,
        netSaleRevenueFils: 0,
        expectedProfitFils: null,
        fullAmountFils: 80_000,
        paid: { paidFils: 20_000, ofFils: 80_000 },
      },
    ],
    openSales: [],
    topSellers: [],
    topProfit: [],
    bars: [],
    flags: { newUser: false, incompletePeriod: false, unknownBalance: false },
    ...overrides,
  } as ManageFiguresResponse;
}

function singleRow(
  overrides: Partial<Extract<ActivityLogRow, { compound: false }>> = {},
): Extract<ActivityLogRow, { compound: false }> {
  return {
    compound: false,
    operationId: "op-1",
    kind: "OP-EXPENSE",
    effectiveOn: "2026-11-26",
    name: "غاز",
    amountText: "10.000 د",
    amountFils: 10_000,
    direction: null,
    wentNegative: false,
    deliveryCostText: null,
    boxKind: null,
    corrected: false,
    cancelled: false,
    saleId: null,
    saleStatus: null,
    variant: null,
    category: "gas",
    ...overrides,
  };
}

function version(
  overrides: Partial<OperationVersion> = {},
): OperationVersion & { returnedFromRemainderFils: number | null } {
  return {
    operationId: "op-1",
    kind: "OP-EXPENSE",
    effectiveOn: "2026-11-26",
    amountText: "10.000 د",
    deliveryCostText: null,
    boxKind: null,
    personalMoney: false,
    name: "غاز",
    category: "gas",
    note: null,
    saleId: null,
    saleStatus: null,
    corrected: false,
    cancelled: false,
    variant: null,
    wentNegative: false,
    createdAtText: "26/11/2026 14:30",
    /* #37 (المرحلة 2-أ): مدخلات العملية الأصلية — تفاصيل العرض لا
     * تستعملها هنا. */
    inputs: null,
    /* #12 (المرحلة 2-ج): حقل تفاصيل الحركة الموسع (ما خصه المرتجع). */
    returnedFromRemainderFils: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  currentPath = "/manage/activity";
  figuresApi.mockResolvedValue(baseFigures());
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  logApi.mockResolvedValue({ rows: [] });
});
afterEach(() => cleanup());

/* ── P-41 الحركات ────────────────────────────────────────────────────── */

describe("M5.6 — P-41 الحركات", () => {
  it("البحث وفلترا النوع والفترة؛ والمجمّع R-28 بسعره وحالته؛ والفراغان الحرفيان", async () => {
    logApi.mockResolvedValue({
      rows: [
        {
          compound: true,
          groupId: "sale-1@2026-11-26",
          labelKey: "op.sale",
          effectiveOn: "2026-11-26",
          name: "سامي",
          amountText: "25.000 د",
          amountFils: 25_000,
          direction: null,
          wentNegative: false,
          saleId: "sale-1",
          saleStatus: "completed",
          corrected: false,
          cancelled: false,
          members: [
            {
              operationId: "op-c",
              kind: "OP-SALE-CREATE",
              amountText: "25.000 د",
              amountFils: 25_000,
              direction: null,
              wentNegative: false,
              corrected: false,
              cancelled: false,
            },
            {
              operationId: "op-d",
              kind: "OP-DELIVER",
              amountText: null,
              amountFils: null,
              direction: null,
              wentNegative: false,
              corrected: false,
              cancelled: false,
            },
          ],
        },
        singleRow(),
      ],
    });
    render(<ActivityPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.activity"])).toBeTruthy());
    /* المجمّع: التسمية + الحالة + السعر. */
    expect(screen.getByText(new RegExp(`بيع أو طلب · مكتمل`))).toBeTruthy();
    expect(screen.getByText("25.000 د")).toBeTruthy();
    /* صف مفرد. */
    expect(screen.getByText("غاز")).toBeTruthy();
    /* الفلاتر مطلوبة من الخادم بالافتراضي: النوع كله والفترة منذ البداية. */
    expect(logApi).toHaveBeenCalledWith(expect.objectContaining({ type: "all", period: "since_start" }));
    /* كبسة المجمّع ← P-42 بقائمة عملياته. */
    fireEvent.click(screen.getByText(/مكتمل/));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/group-sale-1%402026-11-26");
  });

  it("تغيير الفلتر يعيد الكتابة إلى الوصل؛ والفراغان الحرفيان", async () => {
    const view = render(<ActivityPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["t.filter_type"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.expense"]));
    expect(navigate).toHaveBeenCalledWith("/manage/activity?type=op.expense", { replace: true });
    view.unmount();

    logApi.mockResolvedValue({ rows: [] });
    render(<ActivityPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_activity"])).toBeTruthy());
  });

  it("تدقيق (جدول ج-1): صف السحب «سحب شخصي» وسلفته «سلفة لشخص» — «سحب» مجموعة الفلتر وحدها", async () => {
    logApi.mockResolvedValue({
      rows: [
        singleRow({ operationId: "op-w", kind: "OP-OWNER-WITHDRAWAL", name: null, category: null }),
        singleRow({
          operationId: "op-l",
          kind: "OP-OWNER-WITHDRAWAL",
          variant: "loan_given",
          name: "أبو خالد",
          category: null,
        }),
      ],
    });
    render(<ActivityPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["f.withdraw_personal"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["f.withdraw_loan"])).toBeTruthy();
    /* مجموعة الفلتر تبقى «سحب» (عمود مجموعة الفلتر في ج-1). */
    expect(screen.getByText(MANAGE_STRINGS_AR["op.withdraw"])).toBeTruthy();
  });

  it("تدقيق (جدول ج-1): عنوان تفاصيل السحب «سحب شخصي» — variant من العملية", async () => {
    currentPath = "/manage/activity/op-w";
    detailsApi.mockResolvedValue({
      ...version({ operationId: "op-w", kind: "OP-OWNER-WITHDRAWAL", category: null }),
      previousVersions: [],
    });
    render(<ActivityDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["f.withdraw_personal"])).toBeTruthy());
  });
});

/* ── P-42/P-43 تفاصيل الحركة ─────────────────────────────────────────── */

describe("M5.6 — P-42/P-43 تفاصيل الحركة", () => {
  it("المحتوى الثماني والأزرار الحرفية والنسخ السابقة قراءة", async () => {
    currentPath = "/manage/activity/op-1";
    detailsApi.mockResolvedValue({
      ...version({ kind: "OP-COLLECT", saleId: "sale-1", corrected: true, boxKind: "cash", name: "سامي" }),
      previousVersions: [
        version({ operationId: "op-0", kind: "OP-COLLECT", amountText: "5.000 د", cancelled: true }),
      ],
    });
    render(<ActivityDetailPage />);
    await waitFor(() => expect(screen.getByText(/تحصيل · معدَّلة/)).toBeTruthy());
    expect(screen.getByText("المبلغ: 10.000 د")).toBeTruthy();
    expect(screen.getByText("الصندوق: نقد")).toBeTruthy();
    expect(screen.getByText("الاسم: سامي")).toBeTruthy();
    /* فتح الطلب + تعديل + إلغاء + النسخ السابقة. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.open_sale"]));
    expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-1");
    expect(screen.getByText(MANAGE_STRINGS_AR["a.edit"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.cancel"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["l.previous_versions"])).toBeTruthy();
    /* تدقيق M9: النسخ السابقة زر يفتح P-43 (لا قسم مختصر داخل الصفحة). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["l.previous_versions"]));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-1/versions");
  });

  it("تدقيق M9 — P-43 النسخ السابقة صفحة كاملة: محتوى P-42 (1–6) ووقت تسجيلها و«رجوع»", async () => {
    currentPath = "/manage/activity/op-1/versions";
    detailsApi.mockResolvedValue({
      ...version({ kind: "OP-COLLECT", corrected: true, boxKind: "cash", name: "سامي" }),
      previousVersions: [
        version({
          operationId: "op-0",
          kind: "OP-COLLECT",
          amountText: "5.000 د",
          boxKind: "cash",
          name: "سامي",
          cancelled: true,
          note: "دفعة أولى",
          createdAtText: "25/11/2026 10:15",
        }),
      ],
    });
    render(<ActivityVersionsPage />);
    await waitFor(() => expect(screen.getAllByTestId("manage-version-card").length).toBe(1));
    /* نفس محتوى P-42 (1–6): النوع + الملغاة + التاريخ الفعلي. */
    expect(screen.getByText(/تحصيل · ملغاة · 26\//, { exact: false })).toBeTruthy();
    /* وقت تسجيلها (نص الخادم بتوقيت عمّان). */
    expect(screen.getByText("تاريخ التسجيل: 25/11/2026 10:15")).toBeTruthy();
    expect(screen.getByText("المبلغ: 5.000 د")).toBeTruthy();
    expect(screen.getByText("الصندوق: نقد")).toBeTruthy();
    expect(screen.getByText("الاسم: سامي")).toBeTruthy();
    expect(screen.getByText(`ملاحظة: دفعة أولى`)).toBeTruthy();
    /* رجوع ← P-42. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.back"]));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-1");
  });

  it("تسليم فعّال: إلغاء التسليم وتصحيح السعر ولا تعديل عام؛ والمجمّع بقائمته", async () => {
    currentPath = "/manage/activity/op-d";
    detailsApi.mockResolvedValue({
      ...version({ kind: "OP-DELIVER", saleId: "sale-1" }),
      previousVersions: [],
    });
    const view = render(<ActivityDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.undo_delivery"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.price_correction"])).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.edit"])).toBeNull();
    view.unmount();

    currentPath = `/manage/activity/group-${encodeURIComponent("sale-1@2026-11-26")}`;
    logApi.mockResolvedValue({
      rows: [
        {
          compound: true,
          groupId: "sale-1@2026-11-26",
          labelKey: "op.sale",
          effectiveOn: "2026-11-26",
          name: "سامي",
          amountText: "25.000 د",
          amountFils: 25_000,
          direction: null,
          wentNegative: false,
          saleId: "sale-1",
          saleStatus: "completed",
          corrected: false,
          cancelled: false,
          members: [
            {
              operationId: "op-c",
              kind: "OP-SALE-CREATE",
              amountText: "25.000 د",
              amountFils: 25_000,
              direction: null,
              wentNegative: false,
              corrected: false,
              cancelled: false,
            },
            {
              operationId: "op-d",
              kind: "OP-DELIVER",
              amountText: null,
              amountFils: null,
              direction: null,
              wentNegative: false,
              corrected: false,
              cancelled: false,
            },
          ],
        },
      ],
    });
    render(<ActivityDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.activity"])).toBeTruthy());
    /* قائمة عمليات المجمّع — كبسة أي وحدة تفتح تفاصيلها. */
    fireEvent.click(screen.getByText("تسليم"));
    expect(navigate).toHaveBeenCalledWith("/manage/activity/op-d");
    /* #23 (المرحلة 2-ج): كبسة صف البيع تفتح صفحة الطلب P-21 (لا تفاصيل
     * حركة البيع) — الصف الزر لا عنوان المجموعة. */
    const saleRow = screen.getAllByText(MANAGE_STRINGS_AR["op.sale"]).find(el => el.closest("button"))!;
    fireEvent.click(saleRow);
    expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-1");
  });

  it("#12 (المرحلة 2-ج): تعديل المرتجع والدفعة وتوصيل الطلب يفتح نموذجه بمعرف الطلب", async () => {
    /* مسار المرتجع لا يوجد بلا رقم طلب أصلاً، والدفعة وتوصيل الطلب
     * العاريان يفتحان النموذج بلا ارتباط — الثلاثة تُبنى بsaleId. */
    for (const [kind, formPath] of [
      ["OP-RETURN", "/manage/op/return"],
      ["OP-PREPAYMENT", "/manage/op/prepayment"],
      ["OP-SALE-DELIVERY-COST", "/manage/op/sale-delivery"],
    ] as const) {
      detailsApi.mockResolvedValue({
        ...version({ kind, saleId: "sale-7" }),
        previousVersions: [],
      });
      const view = render(<ActivityDetailPage />);
      await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.edit"])).toBeTruthy());
      fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.edit"]));
      expect(navigate).toHaveBeenLastCalledWith(
        `${formPath}/sale-7?correct=op-1&from=${encodeURIComponent("/manage/activity/op-1")}`,
      );
      view.unmount();
    }
    /* غير المرتبطة بطلب تبقى على رابطها العاري (مصروف). */
    detailsApi.mockResolvedValue({
      ...version({ kind: "OP-EXPENSE", operationId: "op-2" }),
      previousVersions: [],
    });
    currentPath = "/manage/activity/op-2";
    render(<ActivityDetailPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.edit"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.edit"]));
    expect(navigate).toHaveBeenLastCalledWith(
      `/manage/op/expense?correct=op-2&from=${encodeURIComponent("/manage/activity/op-2")}`,
    );
  });
});

/* ── P-44 المستحقات والالتزامات ──────────────────────────────────────── */

describe("M5.6 — P-44 المستحقات والالتزامات", () => {
  it("«لك»: الجملة وصف الخط بنوعه ومتبقية وعمره وزر الإضافة؛ تبديل «عليك» يفتح على الجهة", async () => {
    currentPath = "/manage/balances?tab=to_me";
    render(<BalancesPage />);
    await waitFor(() =>
      expect(
        screen.getByText(MANAGE_STRINGS_AR["s.receivables"].replace("{amount}", "18.000 د")),
      ).toBeTruthy(),
    );
    expect(screen.getByText(/أم خالد · متبقٍ على طلب/)).toBeTruthy();
    expect(screen.getByText(/منذ أسبوعين|منذ \d+/)).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["t.by_me"]));
    expect(navigate).toHaveBeenCalledWith("/manage/balances?tab=by_me");
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.add_prior"]));
    /* #42 (المرحلة 2-ج): الإضافة تحمل from = القائمة بتبويبها فبعد
     * الحفظ يعود إليها. */
    expect(navigate).toHaveBeenCalledWith(
      "/manage/balances/add-prior?direction=to_me&from=%2Fmanage%2Fbalances%3Ftab%3Dto_me",
    );
  });

  it("«عليك»: الفراغ الحرفي مع الزر؛ ومجموعة الدفعات المقدمة بطلباتها", async () => {
    currentPath = "/manage/balances?tab=by_me";
    const view = render(<BalancesPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_payables"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.add_prior_payable"])).toBeTruthy();
    /* مجموعة الدفعات المقدمة: طلب محمد بـ20.000 د — صفوف القوائم
     * بثلاث منازل دائمًا مع «د» (R-20/R-22 — تدقيق L6). */
    expect(screen.getByText(MANAGE_STRINGS_AR["t.prepayments_group"])).toBeTruthy();
    expect(screen.getByText("محمد")).toBeTruthy();
    expect(screen.getByText("20.000 د")).toBeTruthy();
    view.unmount();
  });
});

describe("أمر «البحث داخل الصفحات» ش3 — بحث «لمين عليك»", () => {
  const SEARCH = "manage-balances-search";

  function typeSearch(text: string): void {
    fireEvent.change(screen.getByTestId(SEARCH), { target: { value: text } });
  }

  const lines = {
    balanceLines: [
      {
        id: "line-1",
        direction: "to_me",
        kind: "sale_remainder",
        saleId: null,
        counterpartyName: "أم خالد",
        originOn: "2026-11-14",
        outstandingFils: 18_000,
        overdue: true,
        text: "18.000 د",
      },
      {
        id: "line-2",
        direction: "to_me",
        kind: "sale_remainder",
        saleId: null,
        counterpartyName: "خالد العدس",
        originOn: "2026-11-15",
        outstandingFils: 5_000,
        overdue: false,
        text: "5.000 د",
      },
      {
        id: "line-3",
        direction: "to_me",
        kind: "prior_receivable",
        saleId: null,
        counterpartyName: null,
        originOn: "2026-11-16",
        outstandingFils: 7_000,
        overdue: false,
        text: "7.000 د",
      },
      {
        id: "line-4",
        direction: "by_me",
        kind: "supplier",
        saleId: null,
        counterpartyName: "مؤسسة التوريد",
        originOn: "2026-11-16",
        outstandingFils: 30_000,
        overdue: false,
        text: "30.000 د",
      },
    ],
  };

  it("البحث باسم الشخص في التبويب المفتوح ويشمل قسم الدفعات المقدمة؛ والمجاميع لا تتغير؛ و«بدون اسم» لا يُطابق", async () => {
    currentPath = "/manage/balances?tab=to_me";
    figuresApi.mockResolvedValue(baseFigures(lines));
    const view = render(<BalancesPage />);
    await waitFor(() => expect(screen.getByTestId(SEARCH)).toBeTruthy());
    const summaryBefore = document.querySelector(".micro-manage-card__line")?.textContent;
    expect(summaryBefore).toBeTruthy();
    /* «خالد»: خطّا «أم خالد» و«خالد العدس» فقط — وصف «بدون اسم» لا يطابق. */
    typeSearch("خالد");
    expect(screen.getByText(/أم خالد ·/)).toBeTruthy();
    expect(screen.getByText(/خالد العدس ·/)).toBeTruthy();
    expect(screen.queryByText(/بدون اسم ·/)).toBeNull();
    /* المجموع (الجملة) كما هو لا يتغير مع البحث. */
    expect(document.querySelector(".micro-manage-card__line")?.textContent).toBe(summaryBefore);
    view.unmount();
  });

  it("«بدون اسم» لا يُطابق نص بحث؛ وبلا نتائج «لا توجد نتائج» بلا زر تبويب آخر حين لا تطابق هناك أيضًا", async () => {
    currentPath = "/manage/balances?tab=to_me";
    figuresApi.mockResolvedValue(baseFigures(lines));
    const view = render(<BalancesPage />);
    await waitFor(() => expect(screen.getByTestId(SEARCH)).toBeTruthy());
    typeSearch("بدون");
    expect(screen.queryByText(/بدون اسم ·/)).toBeNull();
    expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeTruthy();
    /* لا تطابق في «عليك» لكلمة «بدون»: لا زر للتبويب الآخر (زر التبويب
     * «عليك» نفسه قائم كالعادة — المنع على زر النتائج وحده). */
    expect(screen.queryByRole("button", { name: /عدد النتائج/ })).toBeNull();
    typeSearch("اسم");
    expect(screen.queryByText(/بدون اسم ·/)).toBeNull();
    view.unmount();
  });

  it("إن لم يوجد شيء هنا ووُجد في التبويب الآخر: زر باسمه وعدد نتائجه تحت «لا توجد نتائج»، والنص يبقى بعد الانتقال", async () => {
    currentPath = "/manage/balances?tab=to_me";
    figuresApi.mockResolvedValue(baseFigures(lines));
    const view = render(<BalancesPage />);
    await waitFor(() => expect(screen.getByTestId(SEARCH)).toBeTruthy());
    typeSearch("توريد");
    expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeTruthy();
    const other = screen.getByRole("button", { name: `عليك — عدد النتائج: 1` });
    fireEvent.click(other);
    expect(navigate).toHaveBeenCalledWith("/manage/balances?tab=by_me");
    /* (محاكاة wouter: التنقل يعيد الرسم على الوصل الجديد.) */
    currentPath = "/manage/balances?tab=by_me";
    view.rerender(<BalancesPage />);
    await waitFor(() => expect(screen.getByText(/مؤسسة التوريد ·/)).toBeTruthy());
    /* النص بقي بعد الانتقال. */
    expect((screen.getByTestId(SEARCH) as HTMLInputElement).value).toBe("توريد");
    view.unmount();
  });

  it("«عليك»: البحث يشمل قسم الدفعات المقدمة (اسم الزبون)", async () => {
    currentPath = "/manage/balances?tab=by_me";
    figuresApi.mockResolvedValue(baseFigures(lines));
    const view = render(<BalancesPage />);
    await waitFor(() => expect(screen.getByTestId(SEARCH)).toBeTruthy());
    typeSearch("محمد");
    /* صف الدفعة المقدمة لطلب محمد ظاهر، وخط «مؤسسة التوريد» لا (لا يطابق). */
    expect(screen.getByText("محمد")).toBeTruthy();
    expect(screen.queryByText(/مؤسسة التوريد ·/)).toBeNull();
    expect(screen.getByText(MANAGE_STRINGS_AR["t.prepayments_group"])).toBeTruthy();
    typeSearch("توريد");
    expect(screen.getByText(/مؤسسة التوريد ·/)).toBeTruthy();
    expect(screen.queryByText("محمد")).toBeNull();
    view.unmount();
  });

  it("الحقل مخفي حين لا يوجد أي صف في الصفحة (لا خطوط مفتوحة ولا دفعات مقدمة)", async () => {
    currentPath = "/manage/balances?tab=to_me";
    figuresApi.mockResolvedValue(
      baseFigures({ balanceLines: [], salesList: [{ ...baseFigures().salesList[0]!, prepaymentFils: 0 }] }),
    );
    const view = render(<BalancesPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_receivables"])).toBeTruthy());
    expect(screen.queryByTestId(SEARCH)).toBeNull();
    view.unmount();
  });

  it("تصحيح ت1 (31/12/2026): خط مسدد بالكامل في التبويب الآخر لا يُظهر زر التبويب الآخر؛ والمفتوح يُظهره", async () => {
    currentPath = "/manage/balances?tab=to_me";
    /* في «عليك»: خط لـ«مؤسسة التوريد» مسدد بالكامل (outstandingFils=0) وخط
     * مفتوح لـ«مورد الكراسي». البحث عن «توريد» في «لك» لا يجد شيئاً هنا —
     * والمسدد لا يظهر في «عليك» فلا يصح عرض زر بعدد نتائج لصفوف لن تُعرض. */
    figuresApi.mockResolvedValue(
      baseFigures({
        balanceLines: [
          {
            id: "line-1",
            direction: "to_me",
            kind: "sale_remainder",
            counterpartyName: "أم خالد",
            originOn: "2026-11-14",
            outstandingFils: 18_000,
            overdue: true,
            text: "18.000 د",
            saleId: null,
          },
          {
            id: "line-settled",
            direction: "by_me",
            kind: "supplier",
            counterpartyName: "مؤسسة التوريد",
            originOn: "2026-11-15",
            outstandingFils: 0,
            overdue: false,
            text: "0.000 د",
            saleId: null,
          },
          {
            id: "line-open",
            direction: "by_me",
            kind: "supplier",
            counterpartyName: "مورد الكراسي",
            originOn: "2026-11-16",
            outstandingFils: 30_000,
            overdue: false,
            text: "30.000 د",
            saleId: null,
          },
        ],
      }),
    );
    const view = render(<BalancesPage />);
    await waitFor(() => expect(screen.getByTestId(SEARCH)).toBeTruthy());
    typeSearch("توريد");
    expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeTruthy();
    /* المسدد لا يُعدّ: لا زر للتبويب الآخر. */
    expect(screen.queryByRole("button", { name: /عدد النتائج/ })).toBeNull();
    typeSearch("كراسي");
    /* الخط المفتوح وحده يُعدّ: الزر يظهر بعدد نتائج 1. */
    const other = screen.getByRole("button", { name: `عليك — عدد النتائج: 1` });
    expect(other).toBeTruthy();
    view.unmount();
  });

  it("ش4: role=status يعلن عدد نتائج التبويب المفتوح، وزر «امسح البحث» يمسح ويعيد كل الصفوف", async () => {
    currentPath = "/manage/balances?tab=to_me";
    figuresApi.mockResolvedValue(baseFigures(lines));
    const view = render(<BalancesPage />);
    await waitFor(() => expect(screen.getByTestId(SEARCH)).toBeTruthy());
    expect(screen.queryByRole("status")).toBeNull();
    typeSearch("خالد");
    expect(screen.getByRole("status").textContent).toBe("عدد النتائج: 2");
    typeSearch("توريد");
    expect(screen.getByRole("status").textContent).toBe("عدد النتائج: 0");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.clear_search"] }));
    expect((screen.getByTestId(SEARCH) as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/مؤسسة التوريد ·/)).toBeNull(); /* تبويب «لك» كما كان */
    expect(screen.getByText(/أم خالد ·/)).toBeTruthy();
    view.unmount();
  });
});

/* ── P-45 تفاصيل الخط ────────────────────────────────────────────────── */

describe("M5.6 — P-45 تفاصيل المستحق", () => {
  it("النوع والمتبقي والعمر وفتح الطلب والأساسي تحصيل وحركاته", async () => {
    currentPath = "/manage/balances/line-1";
    lineApi.mockResolvedValue({
      line: {
        id: "line-1",
        direction: "to_me",
        kind: "sale_remainder",
        counterpartyName: "أم خالد",
        originOn: "2026-11-14",
        outstandingFils: 18_000,
        outstandingText: "18.000 د",
        overdue: true,
        saleId: "sale-1",
        /* د5 (أمر «مواعيد الدفع» 30/12/2026): أُضيف dueOn لجواب تفاصيل
         * الخط بأمر صريح — هذه التعبئة تُعدَّل معه. */
        dueOn: null,
      },
      movements: [
        singleRow({ operationId: "op-9", kind: "OP-DELIVER", name: null, category: null, amountText: null }),
      ],
    });
    render(<BalanceLinePage />);
    await waitFor(() => expect(screen.getByText("أم خالد")).toBeTruthy());
    expect(screen.getByText(/18\.000 د · منذ/)).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.collect_now"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.short_writeoff"])).toBeTruthy();
    /* #42 (المرحلة 2-ج): «تحصيل» يحمل from = تفاصيل المستحق فبعد
     * الحفظ يعود إليها لا إلى قائمة المستحقات. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.collect_now"]));
    expect(navigate).toHaveBeenCalledWith(
      "/manage/op/collect?line=line-1&from=%2Fmanage%2Fbalances%2Fline-1",
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.open_sale"]));
    expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-1");
    /* الحركات على الخط. */
    expect(screen.getByText("تسليم")).toBeTruthy();
  });

  it("#42 (المرحلة 2-ج): «سداد» التزام يحمل from = تفاصيل المستحق", async () => {
    currentPath = "/manage/balances/line-2";
    lineApi.mockResolvedValue({
      line: {
        id: "line-2",
        direction: "by_me",
        kind: "supplier",
        counterpartyName: "مطعم الأصيل",
        originOn: "2026-11-14",
        outstandingFils: 25_000,
        outstandingText: "25.000 د",
        overdue: false,
        saleId: null,
        /* د5: حقل التاريخ الجديد بأمر صريح — التعبئة تُعدَّل معه. */
        dueOn: null,
      },
      movements: [],
    });
    render(<BalanceLinePage />);
    await waitFor(() => expect(screen.getByText("مطعم الأصيل")).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.pay"]));
    expect(navigate).toHaveBeenCalledWith(
      "/manage/op/collect?line=line-2&pay=1&from=%2Fmanage%2Fbalances%2Fline-2",
    );
  });
});

/* ── P-46 إضافة سابق ────────────────────────────────────────────────── */

describe("M5.6 — P-46 إضافة مستحق سابق", () => {
  it("العنوان بنص الزر؛ التحققات الثلاثة تحت الحقول؛ الحفظ ← P-44", async () => {
    currentPath = "/manage/balances/add-prior?direction=to_me";
    priorApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-ADD-PRIOR-BALANCE",
        effectiveOn: "2026-11-28",
        amountFils: 5_000,
        entryIds: [],
      },
    });
    render(<AddPriorPage />);
    expect(screen.getByText(MANAGE_STRINGS_AR["a.add_prior"])).toBeTruthy();
    const save = screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button")!;
    /* ن2 (المرحلة 2-أ): عدّل بسببه — كان الفارغ يعطّل الحفظ بلا أي رسالة
     * (نمط أمر المالك في AddPriorPage.tsx)؛ صار الفحص داخل الحفظ
     * برسالة تحت الحقل الناقص. */
    expect(save.getAttribute("disabled")).toBeNull();
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-NAME-REQUIRED"])).toBeTruthy());
    expect(priorApi).not.toHaveBeenCalled();
    /* الاسم الفارغ → E-NAME-REQUIRED تحت الحقل. */
    fireEvent.change(screen.getByTestId("manage-prior-name"), { target: { value: "أبو أحمد" } });
    fireEvent.change(screen.getByTestId("manage-prior-amount"), { target: { value: "5.000" } });
    expect(screen.getByText(MANAGE_STRINGS_AR["l.prior_no_profit"])).toBeTruthy();
    fireEvent.click(save);
    await waitFor(() =>
      expect(priorApi).toHaveBeenCalledWith(
        expect.objectContaining({ direction: "to_me", counterpartyName: "أبو أحمد", amountFils: 5_000 }),
      ),
    );
    expect(navigate).toHaveBeenCalledWith("/manage/balances?tab=to_me");
  });

  it("مبلغ غير صالح: E-AMOUNT تحت الحقل بلا نداء (C-08)", async () => {
    currentPath = "/manage/balances/add-prior?direction=by_me";
    render(<AddPriorPage />);
    expect(screen.getByText(MANAGE_STRINGS_AR["a.add_prior_payable"])).toBeTruthy();
    fireEvent.change(screen.getByTestId("manage-prior-name"), { target: { value: "مطبعة النور" } });
    fireEvent.change(screen.getByTestId("manage-prior-amount"), { target: { value: "abc" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]).closest("button")!);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeTruthy());
    expect(priorApi).not.toHaveBeenCalled();
  });

  it("تدقيق (§1.2 — فئة L10): «رجوع» يخرج لتبويب الفتح بلا OP-ADD-PRIOR-BALANCE", async () => {
    currentPath = "/manage/balances/add-prior?direction=to_me";
    render(<AddPriorPage />);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.back"]).closest("button")!);
    expect(navigate).toHaveBeenCalledWith("/manage/balances?tab=to_me");
    expect(priorApi).not.toHaveBeenCalled();
  });
});

describe("#13 (المرحلة 2-ج) — حقل البحث لا يختفي مع كل حرف", () => {
  it("خمسة أحرف متتالية: الحقل باقٍ بتركيزه وطلب واحد بعد التوقف وreplace لا push", async () => {
    currentPath = "/manage/activity";
    /* صف واحد في الرد الأول: أمر «البحث داخل الصفحات» ش4 يخفي حقل البحث
     * في صفحة بلا أي صف — وهذه الاختبارات موضوعها الحقل نفسه (التركيز
     * والتأخير والوصل) لا الفراغ، فصار الرد الأول بصف واحد. */
    logApi.mockResolvedValue({ rows: [singleRow()] });
    const view = render(<ActivityPage />);
    await waitFor(() => expect(screen.getByTestId("manage-activity-search")).toBeTruthy());
    const input = screen.getByTestId("manage-activity-search") as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);
    /* كتابة خمسة أحرف متتالية — الحقل لا يُفكك مع أي حرف. */
    const typed = "ساميو";
    for (let i = 1; i <= typed.length; i++) {
      fireEvent.change(input, { target: { value: typed.slice(0, i) } });
      expect(screen.getByTestId("manage-activity-search")).toBeTruthy();
      expect(document.activeElement).toBe(input);
    }
    /* بعد التوقف (~300ms): طلب واحد بالقيمة النهائية، والوصل استُبدل. */
    await new Promise(resolve => setTimeout(resolve, 450));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(navigate).toHaveBeenLastCalledWith(`/manage/activity?search=${encodeURIComponent("ساميو")}`, {
      replace: true,
    });
    /* (محاكاة wouter: التنقل يعيد الرسم على الوصل الجديد.) */
    view.rerender(<ActivityPage />);
    await waitFor(() => expect(logApi.mock.calls.some(call => call[0]?.search === "ساميو")).toBe(true));
    /* طلب البحث واحد (بعد طلب الفتح) — لا طلب لكل حرف. */
    expect(logApi.mock.calls.filter(call => typeof call[0]?.search === "string").length).toBe(1);
  });

  it("ملاحظة المراجعة 2: فلتر أثناء مؤقّت البحث — المؤقّت يُلغى ونص البحث يدخل وصل الفلتر نفسه (لا يسقطه بعده)", async () => {
    currentPath = "/manage/activity";
    logApi.mockResolvedValue({ rows: [singleRow()] });
    const view = render(<ActivityPage />);
    await waitFor(() => expect(screen.getByTestId("manage-activity-search")).toBeTruthy());
    const input = screen.getByTestId("manage-activity-search") as HTMLInputElement;
    /* كتابة «سامي» — المؤقّت جارٍ (لم تمرّ الـ300ms بعد). */
    fireEvent.change(input, { target: { value: "سامي" } });
    /* فلتر النوع خلال المهلة: وصل واحد يحمل البحث والفلتر معاً (كان
     * المؤقّت يطلق بعده برابط ما قبل الفلتر فيسقطه). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["op.expense"]));
    await waitFor(() =>
      expect(navigate).toHaveBeenLastCalledWith(
        `/manage/activity?search=${encodeURIComponent("سامي")}&type=op.expense`,
        { replace: true },
      ),
    );
    /* الحقل أبقى نصه — لم يُصفَّر ولم يُستبدل. */
    expect((screen.getByTestId("manage-activity-search") as HTMLInputElement).value).toBe("سامي");
    /* بعد مهلة المؤقّت (450ms): لا ثاني تنقل — المؤقّت أُلغي فلا يُطلق
     * وصلاً قديماً بلا الفلتر. */
    const callsAfterFilter = navigate.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 450));
    expect(navigate.mock.calls.length).toBe(callsAfterFilter);
    /* (محاكاة wouter: التنقل يعيد الرسم على الوصل الجديد.) */
    view.rerender(<ActivityPage />);
    await waitFor(() =>
      expect(
        logApi.mock.calls.some(call => call[0]?.search === "سامي" && call[0]?.type === "op.expense"),
      ).toBe(true),
    );
  });

  it("رد قديم يصل متأخراً لا يغيّر النتائج", async () => {
    currentPath = "/manage/activity";
    logApi.mockResolvedValue({ rows: [singleRow()] });
    const view = render(<ActivityPage />);
    await waitFor(() => expect(screen.getByTestId("manage-activity-search")).toBeTruthy());
    const input = screen.getByTestId("manage-activity-search") as HTMLInputElement;
    /* كتابة «س» ثم استكمال «سامي» — طلبان (بحث «س» ثم بحث «سامي»). */
    let resolveStale!: (value: { rows: unknown[] }) => void;
    logApi.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveStale = resolve as typeof resolveStale;
        }),
    );
    fireEvent.change(input, { target: { value: "س" } });
    await new Promise(resolve => setTimeout(resolve, 450));
    view.rerender(<ActivityPage />);
    await waitFor(() => expect(resolveStale).toBeTruthy());
    const freshRow = {
      compound: false,
      operationId: "op-fresh",
      kind: "OP-EXPENSE",
      effectiveOn: "2026-11-26",
      name: "الأحدث",
      amountText: "1.000 د",
      deliveryCostText: null,
      boxKind: "cash",
      corrected: false,
      cancelled: false,
      saleId: null,
      saleStatus: null,
      variant: null,
      category: "gas",
    } as unknown as ActivityLogRow;
    logApi.mockImplementationOnce(async () => ({ rows: [freshRow] }));
    fireEvent.change(input, { target: { value: "سامي" } });
    await new Promise(resolve => setTimeout(resolve, 450));
    view.rerender(<ActivityPage />);
    /* الرد الحديث وصل أولاً وعرض نتيجته (الاسم داخل سطر التاريخ
     * والاسم — والصندوق معه). */
    await waitFor(() =>
      expect(
        screen.getAllByText((_, element) => (element?.textContent ?? "").includes("الأحدث")).length,
      ).toBeGreaterThan(0),
    );
    /* الرد القديم (بحث «س») يصل الآن — لا يغيّر النتائج. */
    const staleRow = {
      ...freshRow,
      operationId: "op-stale",
      name: "القديم",
    } as unknown as ActivityLogRow;
    resolveStale({ rows: [staleRow] });
    await new Promise(resolve => setTimeout(resolve, 120));
    expect(
      screen.queryAllByText((_, element) => (element?.textContent ?? "").includes("القديم")).length,
    ).toBe(0);
    expect(
      screen.getAllByText((_, element) => (element?.textContent ?? "").includes("الأحدث")).length,
    ).toBeGreaterThan(0);
  });
});

describe("#18 (المرحلة 2-ج) — لا أسماء تقنية بتفاصيل الحركة", () => {
  it("كل أنواع الحركات في الدومين — لا نص يبدأ بـOP- في التسمية المشتركة", () => {
    /* كل أنواع spec §5.0 وما يكتب صفوفاً في السجل. */
    const kinds = [
      "OP-SETUP",
      "OP-ADD-BOX",
      "OP-ADD-PRIOR-BALANCE",
      "OP-SALE-CREATE",
      "OP-PREPAYMENT",
      "OP-DELIVER",
      "OP-CANCEL-SALE",
      "OP-RETURN",
      "OP-PRICE-CORRECTION",
      "OP-UNDO-DELIVERY",
      "OP-COLLECT",
      "OP-WRITE-OFF",
      "OP-PAY",
      "OP-EXPENSE",
      "OP-SALE-DELIVERY-COST",
      "OP-OWNER-DEPOSIT",
      "OP-OWNER-WITHDRAWAL",
      "OP-TRANSFER",
      "OP-MERGE-BOXES",
      "OP-SPLIT-BOXES",
      "OP-RECONCILE",
      "OP-CANCEL-OPERATION",
      "OP-TRACKER-HIDE",
      "OP-TRACKER-ADD",
    ];
    for (const kind of kinds) {
      const row = {
        operationId: "op-x",
        kind,
        effectiveOn: "2026-11-26",
        name: null,
        amountText: null,
        deliveryCostText: null,
        boxKind: null,
        corrected: false,
        cancelled: false,
        saleId: null,
        saleStatus: null,
        variant: null,
        category: kind === "OP-EXPENSE" || kind === "OP-SALE-DELIVERY-COST" ? "gas" : null,
      } as unknown as ActivityRow;
      expect(activityKindText(row).startsWith("OP-")).toBe(false);
      expect(activityKindLabelOf(kind).startsWith("OP-")).toBe(false);
    }
  });

  it("تفاصيل الحركة: المصروف والدفعة وتوصيل الطلب بعناوينها لا برموزها", async () => {
    for (const [kind, category, expected] of [
      ["OP-EXPENSE", "gas", MANAGE_STRINGS_AR["gas"]],
      ["OP-PREPAYMENT", null, MANAGE_STRINGS_AR["a.prepayment"]],
      ["OP-SALE-DELIVERY-COST", "sale_delivery", MANAGE_STRINGS_AR["sale_delivery"]],
    ] as const) {
      currentPath = "/manage/activity/op-1";
      detailsApi.mockResolvedValue({
        ...version({ kind, category: category as string | null }),
        previousVersions: [],
      });
      const view = render(<ActivityDetailPage />);
      await waitFor(() => expect(screen.getByRole("heading").textContent).toBe(expected));
      expect(document.body.textContent?.includes("OP-")).toBe(false);
      view.unmount();
    }
  });
});

describe("أمر «البحث داخل الصفحات» ش1 — نص حقل «الحركات»", () => {
  it("نص الحقل «بحث» بدل «بحث بالاسم»، ونص البحث يُرسل كما كُتب (التطبيع في الخادم)", async () => {
    currentPath = "/manage/activity";
    logApi.mockResolvedValue({ rows: [singleRow()] });
    const view = render(<ActivityPage />);
    await waitFor(() => expect(screen.getByTestId("manage-activity-search")).toBeTruthy());
    const input = screen.getByTestId("manage-activity-search") as HTMLInputElement;
    expect(input.placeholder).toBe("بحث");
    expect(MANAGE_STRINGS_AR["t.search"]).toBe("بحث");
    fireEvent.change(input, { target: { value: "١٢" } });
    await new Promise(resolve => setTimeout(resolve, 450));
    view.rerender(<ActivityPage />);
    await waitFor(() => expect(logApi.mock.calls.some(call => call[0]?.search === "١٢")).toBe(true));
    view.unmount();
  });

  it("تصحيح ت2 (31/12/2026): مسح بحثٍ بلا نتائج والرد متأخر — الحقل نفسه باقٍ بتركيزه، وكتابة نص جديد قبله لا تضيع", async () => {
    currentPath = "/manage/activity";
    /* الفتح الأول: صف واحد فيظهر الحقل. */
    logApi.mockResolvedValueOnce({ rows: [singleRow()] });
    const view = render(<ActivityPage />);
    const input = (await screen.findByTestId("manage-activity-search")) as HTMLInputElement;
    /* بحث بلا نتائج: «لا توجد نتائج» والحقل باقٍ (فيه نص). */
    logApi.mockResolvedValueOnce({ rows: [] });
    fireEvent.change(input, { target: { value: "لا شيء البتة" } });
    await new Promise(resolve => setTimeout(resolve, 450));
    view.rerender(<ActivityPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeTruthy());
    /* المسح والرد المتأخر: طلب ما بعد المسح لا يُحل بعد. */
    let resolveAfterClear!: (value: { rows: unknown[] }) => void;
    logApi.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveAfterClear = resolve as typeof resolveAfterClear;
        }),
    );
    const fieldElement = input; /* العنصر نفسه — لا يُفكك إثناء انتظار الرد. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.clear_search"] }));
    await new Promise(resolve => setTimeout(resolve, 450));
    view.rerender(<ActivityPage />);
    await waitFor(() => expect(resolveAfterClear).toBeTruthy());
    /* الحقل نفسه باقٍ في DOM وعليه التركيز (لوحة المفاتيح لا تسقط). */
    expect(fieldElement.isConnected).toBe(true);
    expect(document.activeElement).toBe(fieldElement);
    expect((fieldElement as HTMLInputElement).value).toBe("");
    /* كتابة نص جديد قبل وصول الرد: الحقل يحمله ولا يُفكك ولا يضيع. */
    fireEvent.change(fieldElement, { target: { value: "غاز" } });
    expect((screen.getByTestId("manage-activity-search") as HTMLInputElement).value).toBe("غاز");
    expect(screen.getByTestId("manage-activity-search")).toBe(fieldElement);
    /* وصل الرد: صفوف موجودة فالحقل باقٍ بقيمته. */
    resolveAfterClear({ rows: [singleRow()] });
    await waitFor(() =>
      expect(
        screen.getAllByText((_, element) => (element?.textContent ?? "").includes("غاز")).length,
      ).toBeGreaterThan(0),
    );
    expect((screen.getByTestId("manage-activity-search") as HTMLInputElement).value).toBe("غاز");
    view.unmount();
  });

  it("تصحيح ت2 (31/12/2026): الحقل يظهر مع فلتر النوع أو الفترة حتى لو كانت النتائج فارغة، ويختفي فقط بإثبات السجل فارغاً بلا بحث ولا فلتر", async () => {
    currentPath = "/manage/activity?type=op.expense";
    logApi.mockResolvedValue({ rows: [] });
    const view = render(<ActivityPage />);
    /* فلتر النوع مفعّل من الوصل: الحقل ظاهر رغم الفراغ. */
    await waitFor(() => expect(screen.getByTestId("manage-activity-search")).toBeTruthy());
    /* رابط بلا فلتر ولا بحث ونتائج فارغة: الحقل مخفي. */
    currentPath = "/manage/activity";
    view.rerender(<ActivityPage />);
    await waitFor(() => expect(screen.queryByTestId("manage-activity-search")).toBeNull());
    /* فلتر الفترة (غير الافتراضي «منذ البداية») كذلك يبقي الحقل. */
    currentPath = "/manage/activity?period=week";
    view.rerender(<ActivityPage />);
    await waitFor(() => expect(screen.getByTestId("manage-activity-search")).toBeTruthy());
    view.unmount();
  });

  it("ش4: زر «امسح البحث» يمسح الحقل ويخرج البحث من الوصل، وrole=status يعلن عدد نتائج الخادم، والحقل type=search", async () => {
    currentPath = "/manage/activity";
    logApi.mockResolvedValue({ rows: [singleRow()] });
    const view = render(<ActivityPage />);
    await waitFor(() => expect(screen.getByTestId("manage-activity-search")).toBeTruthy());
    const input = screen.getByTestId("manage-activity-search") as HTMLInputElement;
    expect(input.type).toBe("search");
    /* لا زر مسح ولا إعلان قبل النص. */
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["a.clear_search"] })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(input, { target: { value: "غاز" } });
    await new Promise(resolve => setTimeout(resolve, 450));
    view.rerender(<ActivityPage />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("عدد النتائج: 1"));
    /* المسح: الحقل يفرغ، والوصل يعود بلا بحث، والتركيز باقٍ في الحقل. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.clear_search"] }));
    expect((screen.getByTestId("manage-activity-search") as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(screen.getByTestId("manage-activity-search"));
    await new Promise(resolve => setTimeout(resolve, 450));
    expect(navigate).toHaveBeenLastCalledWith("/manage/activity", { replace: true });
    expect(screen.queryByRole("status")).toBeNull();
    view.unmount();
  });
});
