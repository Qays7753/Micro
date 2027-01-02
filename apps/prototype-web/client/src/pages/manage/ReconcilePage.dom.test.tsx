/** @vitest-environment jsdom */

/*
 * M5.7 (UX P-50–P-53): نافذة المطابقة — الجملة بفروق الخادم، مطابق/غير
 * مطابق لكل صندوق والمجهول إجباري بلا «مطابق»، التالي بالفروق الثلاثة
 * (كله صفر ← إنهاء؛ فرقان بعكس بعض ← اقتراح §7.1-2؛ وإلا أسئلة الفرق)،
 * وتأكيد التحويل، وإنهاء Q19 والنتيجة، ولاحقًا بلا حفظ.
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
    fetchReconcileDiff: vi.fn(),
    finishReconcile: vi.fn(),
    transferBetweenBoxes: vi.fn(),
    fetchManageEffect: vi.fn(),
  };
});
const effectApi = vi.mocked(api.fetchManageEffect);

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
    period: { kind: "month", from: "2026-11-01", to: "2026-11-30", label: "11/2026", labelText: "11/2026" },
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

beforeEach(() => {
  effectApi.mockResolvedValue({ boxes: [], people: [], sales: [] });
  vi.clearAllMocks();
  searchRef.value = "";
  figuresApi.mockResolvedValue(baseFigures());
});
afterEach(() => cleanup());

describe("M5.7 — P-50 الأرصدة", () => {
  it("الجملة بالتفصيل وصندوقان: مطابق يسجّل المسجَّل وغير المطابق حقلًا؛ لاحقًا يخرج بلا حفظ", async () => {
    render(<ReconcilePage />);
    await waitFor(() =>
      expect(
        screen.getByText(
          MANAGE_STRINGS_AR["r.prompt"]
            .replace("{total}", "350 د")
            .replace("{breakdown}", "نقد 300 د · حساب 50 د"),
        ),
      ).toBeTruthy(),
    );
    /* مطابق للنقد. */
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[0]!);
    /* لاحقًا — خروج بلا حفظ إلى المصدر. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    expect(navigate).toHaveBeenCalledWith("/");
    expect(finishApi).not.toHaveBeenCalled();
  });

  it("«لاحقًا» يرجع لمصدر الفتح (?from=) لا إلى P-10 دائمًا", async () => {
    searchRef.value = "from=%2Fmanage%2Fboxes";
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    expect(navigate).toHaveBeenCalledWith("/manage/boxes");
  });

  it("المجهول: بلا جملة وبلا «مطابق» والموجود إجباري", async () => {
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
        ],
        totalBalance: { fils: null, labelKey: "l.unknown_balance" },
        flags: { newUser: false, incompletePeriod: true, unknownBalance: true },
      }),
    );
    render(<ReconcilePage />);
    await waitFor(() => expect(screen.getByText(/غير معروف حتى المطابقة/)).toBeTruthy());
    expect(screen.queryByText(MANAGE_STRINGS_AR["r.match"])).toBeNull();
    expect(screen.queryByText(/رصيدك المسجَّل/)).toBeNull();
  });

  it("تدقيق L8: «التالي» معطّل حتى يُنجاوَب كل صندوق؛ غير الصالح يفعّله لتظهر E-AMOUNT (G-08/C-08)", async () => {
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    const nextOf = () => screen.getByText(MANAGE_STRINGS_AR["a.next"]).closest("button") as HTMLButtonElement;
    /* لا صندوق مُنجاوَب بعد: معطّل بلا رسالة (G-08 + P-50 «بعد ما ينجاوب كل صندوق»). */
    expect(nextOf().disabled).toBe(true);
    /* مطابق للنقد وحده: الحساب بعده لم يُنجاوَب — يبقى معطّلاً. */
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[0]!);
    expect(nextOf().disabled).toBe(true);
    /* نص غير صالح في «الموجود» للحساب: الزر يتفعّل (C-08) والكبسة
     * تُظهر E-AMOUNT بلا نداء فروق ولا مسح للنص. */
    fireEvent.change(screen.getByTestId("manage-recon-count-account"), {
      target: { value: "12.5.5" },
    });
    expect(nextOf().disabled).toBe(false);
    fireEvent.click(nextOf()!);
    expect(screen.getByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeTruthy();
    expect(diffApi).not.toHaveBeenCalled();
    expect((screen.getByTestId("manage-recon-count-account") as HTMLInputElement).value).toBe("12.5.5");
    /* الصفر «موجود» مشروعة: يعمل «التالي» ويُرسل الفروق بالصفر (E-AMOUNT لا ينطبق). */
    fireEvent.change(screen.getByTestId("manage-recon-count-account"), {
      target: { value: "0" },
    });
    diffApi.mockResolvedValueOnce(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 300_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 0 },
      ]),
    );
    fireEvent.click(nextOf()!);
    await waitFor(() => expect(diffApi).toHaveBeenCalled());
  });
});

describe("M5.7 — التالي: الفروق الثلاثة", () => {
  it("كله مطابق ← إنهاء مباشر ← النتيجة (لا Q19)", async () => {
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 300_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    finishApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-RECONCILE",
        effectiveOn: "2026-11-28",
        amountFils: 0,
        entryIds: [],
      },
    });
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[0]!);
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() =>
      expect(finishApi).toHaveBeenCalledWith(expect.objectContaining({ context: "routine" })),
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeTruthy());
  });

  it("فرقان بعكس بعض ← P-51 باقتراح §7.1-2؛ التأكيد يحوّل ثم أسئلة الفرق", async () => {
    diffApi.mockResolvedValueOnce(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 290_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 60_000 },
      ]),
    );
    transferApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-TRANSFER",
        effectiveOn: "2026-11-28",
        amountFils: 10_000,
        entryIds: [],
      },
    });
    diffApi.mockResolvedValueOnce(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 290_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 60_000 },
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
    await waitFor(() =>
      expect(transferApi).toHaveBeenCalledWith(
        expect.objectContaining({ fromBox: "cash", toBox: "account", amountFils: 10_000 }),
      ),
    );
  });

  it("نقص واحد ← P-52 بأسئلته وسطر التذكير وإنهاء Q19 ← النتيجة بالفرق", async () => {
    const response = diffResponse([
      { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 295_000 },
    ]);
    diffApi.mockResolvedValue(response);
    finishApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-RECONCILE",
        effectiveOn: "2026-11-28",
        amountFils: 5_000,
        entryIds: [],
      },
    });
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "295.000" } });
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(screen.getByText(/يوجد نقص 5\.000 د/)).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["r.less.expense"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["r.all_places"])).toBeTruthy();
    /* أسئلة الزيادة لا تظهر مع نقص. */
    expect(screen.queryByText(MANAGE_STRINGS_AR["r.more.collect"])).toBeNull();
    /* «سداد» لا يظهر بلا التزامات مفتوحة (§7.1-3). */
    expect(screen.queryByText(MANAGE_STRINGS_AR["r.less.pay"])).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.finish"]));
    await waitFor(() => expect(finishApi).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeTruthy());
    /* تدقيق M11 (P-53): جملة النقص الحرفية — لا دلتا خام بإشارتها. */
    expect(screen.getByText(/يوجد نقص 5\.000 د غير مفسَّر/)).toBeTruthy();
  });

  it("المجهول: السياق first_unknown_opening عند الإنهاء (§7.3)", async () => {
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
        ],
        totalBalance: { fils: null, labelKey: "l.unknown_balance" },
        flags: { newUser: false, incompletePeriod: true, unknownBalance: true },
      }),
    );
    diffApi.mockResolvedValue(
      diffResponse([{ boxId: "b-cash", kind: "cash", recordedFils: null, countedFils: 100_000 }]),
    );
    finishApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-RECONCILE",
        effectiveOn: "2026-11-28",
        amountFils: 0,
        entryIds: [],
      },
    });
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "100.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() =>
      expect(finishApi).toHaveBeenCalledWith(expect.objectContaining({ context: "first_unknown_opening" })),
    );
  });
});

describe("تدقيق ما بعد التنفيذ — أقفال G-21 ورجوع P-52 وسياق العودة", () => {
  it("G-21: أزرار النقص تحمل أقفال السؤال (pay=1 / mode) ووجهة الرجوع بالموجود المحفوظ", async () => {
    /* #35 (المرحلة 2-ب): عُدّل الإعداد بالسبب الموثق — كان يظهر «سداد»
     * بpayables وحدها وهي تجمع الدفعات المقدمة (§8) والأمر يجعل الشرط
     * سطر by_me مفتوحاً؛ أُضيف سطر التزام مفتوح فعلي لتبقى نية الاختبار
     * (السؤال يظهر مع التزامات مفتوحة) والأقفال كما هي. */
    figuresApi.mockResolvedValue(
      baseFigures({
        payables: figure(18_000),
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
    diffApi.mockResolvedValue(
      diffResponse([{ boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 290_000 }]),
    );
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "290.000" } });
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(screen.getByText(/يوجد نقص 10\.000 د/)).toBeTruthy());
    /* «سداد» يظهر مع التزامات مفتوحة (§7.1-3). */
    expect(screen.getByText(MANAGE_STRINGS_AR["r.less.pay"])).toBeTruthy();
    /* #1 (المرحلة 2-ب): عُدّل الرابط المتوقع بالسبب الموثق — وجهة الرجوع
     * تحمل الآن رصيد البدء (rc/ra) كما يفرض البند، وإلا فُقد رصيد لحظة
     * «التالي» عند إعادة بناء الصفحة بعد الإجابة. الأقفال كما هي.
     * #43: ومعهما from الأصلي — مصدر فتح المطابقة لم يعد يضيع في رحلة
     * الأسئلة (بلا from هنا كان يرجع دائماً إلى «/»). */
    const fromParam = encodeURIComponent(
      "/manage/reconcile?step=questions&c=290000&a=50000&rc=300000&from=%2F",
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.less.pay"]));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/collect?recon=1&box=cash&amount=${encodeURIComponent("-10.000 د")}&pay=1&from=${fromParam}`,
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.less.withdraw"]));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/owner?recon=1&box=cash&amount=${encodeURIComponent(
        "-10.000 د",
      )}&mode=withdraw&from=${fromParam}`,
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.less.lend"]));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/owner?recon=1&box=cash&amount=${encodeURIComponent(
        "-10.000 د",
      )}&mode=withdraw_loan&from=${fromParam}`,
    );
  });

  it("G-21: أزرار الزيادة تحمل أقفالها (mode=deposit / deposit_borrowed)", async () => {
    diffApi.mockResolvedValue(
      diffResponse([{ boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 310_000 }]),
    );
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "310.000" } });
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(screen.getByText(/توجد زيادة 10\.000 د/)).toBeTruthy());
    /* #1 (المرحلة 2-ب): مثل سابقه — الرابط يحمل رصيد البدء (rc).
     * #43: ومعه from الأصلي. */
    const fromParam = encodeURIComponent(
      "/manage/reconcile?step=questions&c=310000&a=50000&rc=300000&from=%2F",
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.more.deposit"]));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/owner?recon=1&box=cash&amount=${encodeURIComponent(
        "10.000 د",
      )}&mode=deposit&from=${fromParam}`,
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.more.borrow"]));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/owner?recon=1&box=cash&amount=${encodeURIComponent(
        "10.000 د",
      )}&mode=deposit_borrowed&from=${fromParam}`,
    );
  });

  it("الرجوع من إجابة (?step=questions&c=&a=): الفرق محسوب من جديد بلا إدخال", async () => {
    searchRef.value = "step=questions&c=295000&a=50000";
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 295_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    render(<ReconcilePage />);
    await waitFor(() => expect(screen.getByText(/يوجد نقص 5\.000 د/)).toBeTruthy());
    expect(diffApi).toHaveBeenCalledWith([
      { boxId: "b-cash", countedFils: 295_000 },
      { boxId: "b-account", countedFils: 50_000 },
    ]);
  });

  it("الرجوع المفلق للفرق (كله صفر): إنهاء تلقائي ← P-53", async () => {
    searchRef.value = "step=questions&c=300000&a=50000";
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 300_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    finishApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-RECONCILE",
        effectiveOn: "2026-11-28",
        amountFils: 0,
        entryIds: [],
      },
    });
    render(<ReconcilePage />);
    await waitFor(() =>
      expect(finishApi).toHaveBeenCalledWith(expect.objectContaining({ context: "routine" })),
    );
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeTruthy());
  });

  it("سياق تدفق العودة (?context=return_after_absence) يصل إلى الإنهاء (§7.2-5)", async () => {
    searchRef.value = "step=questions&context=return_after_absence&c=295000&a=50000";
    diffApi.mockResolvedValue(
      diffResponse([{ boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 295_000 }]),
    );
    finishApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-RECONCILE",
        effectiveOn: "2026-11-28",
        amountFils: 5_000,
        entryIds: [],
      },
    });
    render(<ReconcilePage />);
    await waitFor(() => expect(screen.getByText(/يوجد نقص 5\.000 د/)).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.finish"]));
    await waitFor(() =>
      expect(finishApi).toHaveBeenCalledWith(expect.objectContaining({ context: "return_after_absence" })),
    );
  });

  it("فشل الإنهاء (انقطاع): «لم نتأكد بعد» ولا نتيجة زائفة (T56)", async () => {
    diffApi.mockResolvedValue(
      diffResponse([{ boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 295_000 }]),
    );
    finishApi.mockRejectedValue(new TypeError("fetch failed"));
    render(<ReconcilePage />);
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    fireEvent.change(screen.getByTestId("manage-recon-count-cash"), { target: { value: "295.000" } });
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(screen.getByText(/يوجد نقص 5\.000 د/)).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.finish"]));
    /* أمر أساس القالب (البند 2): ضاع الرد فالفحص بالطلب نفسه ثم «لم نتأكد
     * بعد» — لا «لم يُحفظ» حيث لا يُعرف، ولا نتيجة زائفة. */
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    expect(screen.queryByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeNull();
  });
  /* ر5 (أمر «راجع فلوسك» 29/12/2026): المراجعة تفتح العدّ بوجهة رجوع إليها
   * وبعد «إنهاء» تعود إلى «مشروعي الآن» (done=/) لا إلى المراجعة — فلا
   * يلتف الرجوع ولا تُعاد المراجعة بعد اكتمالها. */
  it("من المراجعة: «لاحقاً» يعود إلى المراجعة، و«حسناً» بعد الإنهاء يعود إلى /", async () => {
    diffApi.mockResolvedValue(
      diffResponse([
        { boxId: "b-cash", kind: "cash", recordedFils: 300_000, countedFils: 300_000 },
        { boxId: "b-account", kind: "account", recordedFils: 50_000, countedFils: 50_000 },
      ]),
    );
    finishApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op",
        kind: "OP-RECONCILE",
        effectiveOn: "2026-12-30",
        amountFils: 0,
        entryIds: [],
      },
    });
    searchRef.value = `from=${encodeURIComponent("/manage/review")}&done=${encodeURIComponent("/")}`;
    render(<ReconcilePage />);
    /* الرجوع قبل «إنهاء» يعود إلى المراجعة. */
    await waitFor(() => screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["d.recon_later"]));
    expect(navigate).toHaveBeenCalledWith("/manage/review");
    /* وبعد «إنهاء» يعود إلى «/». */
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[0]!);
    fireEvent.click(screen.getAllByText(MANAGE_STRINGS_AR["r.match"])[1]!);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["d.recon_done"])).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.ok"] }));
    expect(navigate).toHaveBeenCalledWith("/");
  });
});

describe("أمر أساس القالب 2/1/2027 (البند 6 و8): المطابقة — سطر الأثر و«هذا الإجراء نهائي»", () => {
  it("سطر الأثر يُطلب بجسم الإنهاء نفسه (الموجود المكتوب) و«نهائي» قبل زر «إنهاء»", async () => {
    effectApi.mockResolvedValue({
      boxes: [
        { kind: "cash", before: 300_000, after: 295_000, beforeText: "300.000 د", afterText: "295.000 د" },
      ],
      people: [],
      sales: [],
    });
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
    await waitFor(() => expect(effectApi).toHaveBeenCalledWith("reconcile", expect.anything()), {
      timeout: 4_000,
    });
    const [, body] = effectApi.mock.calls.at(-1)!;
    expect(body).toMatchObject({
      context: "routine",
      boxes: [
        { box: "cash", countedFils: 295_000, recordedAtStartFils: 300_000 },
        { box: "account", countedFils: 50_000, recordedAtStartFils: 50_000 },
      ],
    });
    /* «هذا الإجراء نهائي» في شريط الحفظ قبل الزر. */
    const finalText = await screen.findByText(MANAGE_STRINGS_AR["d.final"]);
    const next = screen.getByText(MANAGE_STRINGS_AR["a.next"]);
    expect(
      (finalText as HTMLElement).compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(next);
    await waitFor(() => expect(screen.getByText(/يوجد نقص 5\.000 د/)).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["d.final"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["r.finish"])).toBeTruthy();
    /* مراجعة الـDiff: ما أُرسل للإنهاء هو ما عُرض أثره — السياق والصناديق
     * والرقم نفسه. */
    finishApi.mockResolvedValue({ outcome: "applied", result: { operationId: "op-fin" } } as never);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["r.finish"]));
    await waitFor(() => expect(finishApi).toHaveBeenCalledTimes(1));
    const effectBody = effectApi.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    const savedBody = finishApi.mock.calls[0]?.[0] as unknown as Record<string, unknown>;
    expect(savedBody).toEqual(effectBody);
  });
});
