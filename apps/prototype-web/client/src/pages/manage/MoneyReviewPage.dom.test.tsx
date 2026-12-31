/** @vitest-environment jsdom */

/*
 * أمر «راجع فلوسك» 29/12/2026 — ر4: اختبار DOM لكل صف في جدول البطاقات
 * (طلب / دفعة موعد واحدة / مجموعة دفعات / دين له تاريخ فات / دين مفتوح)
 * + قبولات الأمر: L2 («دفعت» ثم خروج بلا حفظ لا يسجل شيئاً) وL15 (خروج
 * ورجوع يبقيان ما أُجيب) و«لا شيء مفتوح: يظهر العدّ وحده» — مع رسالة
 * «تراجع» (ر3) بعد كل جواب سجّل عملية، وتشغيلها بعد الرجوع من نموذج
 * (savedOps)، وحفظ «ما زال قائماً» لهذه المراجعة في تخزين الجلسة.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MoneyReviewPage from "@/pages/manage/MoneyReviewPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { ReviewMoneyResponse } from "@/application/manage/api";

const navigate = vi.fn();
/** سلسلة البحث قابلة للتوجيه لكل اختبار (savedOps بعد رجوع نموذج). */
let searchValue = "";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/review", navigate],
  useSearch: () => searchValue,
}));
vi.mock("@/application/time", () => ({ todayInAmman: () => "2026-12-30" }));
vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchReviewMoney: vi.fn(),
    collectPayment: vi.fn(),
    payDebt: vi.fn(),
    payScheduleOccurrences: vi.fn(),
    skipPaymentOccurrence: vi.fn(),
    undoReviewAnswer: vi.fn(),
  };
});

const reviewApi = vi.mocked(api.fetchReviewMoney);
const collectApi = vi.mocked(api.collectPayment);
const payApi = vi.mocked(api.payDebt);
const groupPayApi = vi.mocked(api.payScheduleOccurrences);
const skipApi = vi.mocked(api.skipPaymentOccurrence);
const undoApi = vi.mocked(api.undoReviewAnswer);

/** دفعة موعد واحدة (كهرباء 45 فات موعدها 20/12). */
const singleCard = {
  kind: "single" as const,
  scheduleId: "sch1",
  name: "كهرباء",
  category: "utilities",
  dueOn: "2026-12-20",
  amountFils: 45_000,
  amountText: "45.000 د",
};

/** مجموعة إيجار: ثلاث دفعات فائتة (250 لكل منها). */
const groupCard = {
  kind: "group" as const,
  scheduleId: "sch2",
  name: "إيجار المحل",
  category: "rent",
  missedCount: 3,
  missed: [
    { dueOn: "2026-09-30", amountFils: 250_000, amountText: "250.000 د" },
    { dueOn: "2026-10-31", amountFils: 250_000, amountText: "250.000 د" },
    { dueOn: "2026-11-30", amountFils: 250_000, amountText: "250.000 د" },
  ],
  totalFils: 750_000,
  totalText: "750.000 د",
};

/** دين له تاريخ فات (مطبعة 205 فات موعدها 20/12). */
const datedDebtCard = {
  kind: "dated_debt" as const,
  lineId: "l9",
  name: "مطبعة النور",
  debtKind: "supplier",
  dueOn: "2026-12-20",
  amountFils: 205_000,
  amountText: "205.000 د",
};

const overdueOrder = {
  saleId: "s1",
  customerName: "أبو أحمد",
  titleText: "مقلوبة",
  firstLineDescription: "مقلوبة",
  plannedDeliveryOn: "2026-12-18",
  paidTextReport: "10.000 د",
  ofTextReport: "36.000 د",
  paidTextDashboard: "10 د",
  ofTextDashboard: "36 د",
};

const openDebt = {
  lineId: "l1",
  direction: "to_me" as const,
  kind: "prior_receivable",
  counterpartyName: "أم خالد",
  originOn: "2026-11-13",
  outstandingFils: 18_000,
  outstandingText: "18.000 د",
};

function reviewWith(overrides: Partial<ReviewMoneyResponse> = {}): ReviewMoneyResponse {
  return {
    today: "2026-12-30",
    projectId: "p1",
    lastReviewOn: null,
    openAbsence: null,
    overdueOrders: { shown: false, count: 0, orders: [] },
    overduePayments: { shown: false, count: 0, cards: [] },
    openDebts: { shown: false, count: 0, debts: [] },
    countCash: { shown: true, boxes: [{ kind: "cash" }], lastBoxKind: "cash" },
    ...overrides,
  };
}

beforeEach(() => {
  navigate.mockReset();
  reviewApi.mockReset();
  collectApi.mockReset();
  payApi.mockReset();
  groupPayApi.mockReset();
  skipApi.mockReset();
  undoApi.mockReset();
  searchValue = "";
  sessionStorage.clear();
});

afterEach(cleanup);

describe("ر4 — بطاقة طلب", () => {
  it("«تم التسليم» و«أُلغي» يفتحان نافذتي الطلب ويرجعان إلى المراجعة، و«ما زال قائماً» يطوي بلا عملية", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({ overdueOrders: { shown: true, count: 1, orders: [overdueOrder] } }),
    );
    render(<MoneyReviewPage />);
    await screen.findByText("أبو أحمد");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.deliver"] }));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/deliver/s1?from=${encodeURIComponent("/manage/review")}`,
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.cancelled"] }));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/cancel-sale/s1?from=${encodeURIComponent("/manage/review")}`,
    );
    /* لا عملية من أي زر الطلب — لا كتابة. */
    expect(collectApi).not.toHaveBeenCalled();
    expect(groupPayApi).not.toHaveBeenCalled();
    /* «ما زال قائماً»: تنطوي البطاقة وتبقى في مكانها وتُحفظ للمراجعة. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.still_open"] }));
    await waitFor(() => expect(sessionStorage.getItem("manage:review:p1:start")).not.toBeNull());
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["a.deliver"] })).toBeNull();
    expect(screen.getByText("أبو أحمد")).toBeTruthy();
  });
});

describe("ر4 — بطاقة دفعة موعد واحدة", () => {
  it("«تم الدفع» يفتح نموذج المصروف معبّأً ومربوطاً بالدفعة (L2: لا شيء قبل «حفظ»)", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({ overduePayments: { shown: true, count: 1, cards: [singleCard] } }),
    );
    render(<MoneyReviewPage />);
    await screen.findByText("كهرباء");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.paid"] }));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/expense?review=1&schedule=sch1&dueOn=2026-12-20&amountFils=45000&category=utilities&from=${encodeURIComponent(
        "/manage/review",
      )}`,
    );
    /* L2: الخروج بلا حفظ لا يسجل شيئاً — لم يستدعم النموذج أصلاً من هنا. */
    expect(groupPayApi).not.toHaveBeenCalled();
  });

  it("«تخطّي هذه الدفعة» تخطي (PS-8) بلا رسالة «تراجع»، و«ما زال قائماً» يطوي بلا عملية", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({ overduePayments: { shown: true, count: 1, cards: [singleCard] } }),
    );
    skipApi.mockResolvedValue({
      occurrence: { occurrenceId: "occ-1", status: "skipped" },
    });
    render(<MoneyReviewPage />);
    await screen.findByText("كهرباء");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.pay_skip"] }));
    await waitFor(() => expect(skipApi).toHaveBeenCalledWith("sch1", "2026-12-20"));
    /* التخطي ليس عملية (ر3) — لا رسالة «تراجع». */
    expect(screen.queryByTestId("review-undo-toast")).toBeNull();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["r.pay_skip"] })).toBeNull(),
    );
    /* «ما زال قائماً» يُحفظ لهذه المراجعة بمفتاح المشروع وآخر مراجعة. */
    const fresh = reviewWith({ overduePayments: { shown: true, count: 1, cards: [singleCard] } });
    reviewApi.mockResolvedValue(fresh);
    const second = render(<MoneyReviewPage />);
    await screen.findByText("كهرباء");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.still_open"] }));
    await waitFor(() => expect(sessionStorage.getItem("manage:review:p1:start")).not.toBeNull());
    second.unmount();
  });
});

describe("ر4 — بطاقة مجموعة دفعات", () => {
  it("«دُفعت كاملة» (ر2) بعد عرض المجموع — بصندوق واحد تنفذ فوراً وبرسالة «تراجع»", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({ overduePayments: { shown: true, count: 1, cards: [groupCard] } }),
    );
    groupPayApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operations: [
          { operationId: "op-a", kind: "OP-EXPENSE" },
          { operationId: "op-b", kind: "OP-EXPENSE" },
          { operationId: "op-c", kind: "OP-EXPENSE" },
        ],
      },
    });
    render(<MoneyReviewPage />);
    /* سؤال واحد مجمّع + المجموع معروضاً من الخادم. */
    expect(
      await screen.findByText(
        MANAGE_STRINGS_AR["r.overdue_group"].replace("{name}", "إيجار المحل").replace("{n}", "3"),
      ),
    ).toBeTruthy();
    expect(screen.getByText(`${MANAGE_STRINGS_AR["l.total"]}: 750.000 د`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.paid_all"] }));
    await waitFor(() =>
      expect(groupPayApi).toHaveBeenCalledWith(
        expect.objectContaining({
          scheduleId: "sch2",
          dueOns: ["2026-09-30", "2026-10-31", "2026-11-30"],
          box: "cash",
        }),
      ),
    );
    /* رسالة فيها «تراجع» (ر3). */
    expect(await screen.findByTestId("review-undo-toast")).toBeTruthy();
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.undo"] })).toBeTruthy();
  });

  it("«تم الدفع بعضها» تعرض الدفعات ليختار منها وتستعمل ر2 للمختار — معطلة قبل الاختيار", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({ overduePayments: { shown: true, count: 1, cards: [groupCard] } }),
    );
    groupPayApi.mockResolvedValue({
      outcome: "applied",
      result: { operations: [{ operationId: "op-x", kind: "OP-EXPENSE" }] },
    });
    render(<MoneyReviewPage />);
    await screen.findByText(
      MANAGE_STRINGS_AR["r.overdue_group"].replace("{name}", "إيجار المحل").replace("{n}", "3"),
    );
    const someButton = screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.paid_some"] });
    expect(someButton.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByTestId("review-select-2026-10-31"));
    expect(someButton.hasAttribute("disabled")).toBe(false);
    fireEvent.click(someButton);
    await waitFor(() =>
      expect(groupPayApi).toHaveBeenCalledWith(
        expect.objectContaining({ scheduleId: "sch2", dueOns: ["2026-10-31"] }),
      ),
    );
  });

  it("«لم تُدفع» بلا عملية ولا رسالة — البطاقة تنطوي", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({ overduePayments: { shown: true, count: 1, cards: [groupCard] } }),
    );
    render(<MoneyReviewPage />);
    await screen.findByText(
      MANAGE_STRINGS_AR["r.overdue_group"].replace("{name}", "إيجار المحل").replace("{n}", "3"),
    );
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.not_paid"] }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["r.paid_all"] })).toBeNull(),
    );
    expect(groupPayApi).not.toHaveBeenCalled();
    expect(screen.queryByTestId("review-undo-toast")).toBeNull();
  });
});

describe("ر4 — بطاقة دين له تاريخ فات", () => {
  it("«تم الدفع» يفتح نموذج السداد معبّأً (المبلغ من الخادم) والمبلغ قابل للتعديل", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({ overduePayments: { shown: true, count: 1, cards: [datedDebtCard] } }),
    );
    render(<MoneyReviewPage />);
    await screen.findByText("مطبعة النور");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.paid"] }));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/collect?review=1&pay=1&line=l9&amountFils=205000&box=cash&from=${encodeURIComponent(
        "/manage/review",
      )}`,
    );
    expect(payApi).not.toHaveBeenCalled();
  });
});

describe("ر4 — بطاقة دين مفتوح", () => {
  it("صندوق واحد: «حُصِّل أو سُدِّد» فوراً بكامل المتبقي وبتاريخ اليوم + رسالة «تراجع»", async () => {
    reviewApi.mockResolvedValue(reviewWith({ openDebts: { shown: true, count: 1, debts: [openDebt] } }));
    collectApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op-1",
        kind: "OP-COLLECT",
        effectiveOn: "2026-12-30",
        amountFils: 18_000,
        entryIds: [],
      },
    });
    render(<MoneyReviewPage />);
    /* جهة الدين كلمةً «لك» لا باللون وحده. */
    expect(await screen.findByText(`أم خالد · ${MANAGE_STRINGS_AR["t.to_me"]}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.settled"] }));
    await waitFor(() =>
      expect(collectApi).toHaveBeenCalledWith(
        expect.objectContaining({
          amountFils: 18_000,
          box: "cash",
          balanceLineId: "l1",
          effectiveOn: "2026-12-30",
        }),
      ),
    );
    expect(await screen.findByTestId("review-undo-toast")).toBeTruthy();
  });

  it("صندوقان: بعد اختيار الصندوق، والسداد يستعمل payDebt لا collectPayment", async () => {
    const byMe = { ...openDebt, lineId: "l2", direction: "by_me" as const };
    reviewApi.mockResolvedValue(
      reviewWith({
        openDebts: { shown: true, count: 1, debts: [byMe] },
        countCash: { shown: true, boxes: [{ kind: "cash" }, { kind: "account" }], lastBoxKind: "cash" },
      }),
    );
    payApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op-2",
        kind: "OP-PAY",
        effectiveOn: "2026-12-30",
        amountFils: 18_000,
        entryIds: [],
      },
    });
    render(<MoneyReviewPage />);
    expect(await screen.findByText(`أم خالد · ${MANAGE_STRINGS_AR["t.by_me"]}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["f.account"] }));
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.settled"] }));
    await waitFor(() =>
      expect(payApi).toHaveBeenCalledWith(expect.objectContaining({ box: "account", balanceLineId: "l2" })),
    );
    expect(collectApi).not.toHaveBeenCalled();
  });

  it("فشل الحفظ يبقي البطاقة مفتوحة مع رسالة الخطأ", async () => {
    reviewApi.mockResolvedValue(reviewWith({ openDebts: { shown: true, count: 1, debts: [openDebt] } }));
    const { ApiError } = await import("@/application/network");
    collectApi.mockRejectedValue(
      new ApiError(400, {
        code: "E-NO-OPEN-BALANCE",
        message: MANAGE_STRINGS_AR["E-NO-OPEN-BALANCE"],
      }),
    );
    render(<MoneyReviewPage />);
    await screen.findByText(`أم خالد · ${MANAGE_STRINGS_AR["t.to_me"]}`);
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.settled"] }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(MANAGE_STRINGS_AR["E-NO-OPEN-BALANCE"]);
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.settled"] })).toBeTruthy();
  });
});

describe("ر4 — «تراجع» (ر3) بعد الرجوع من نموذج وL15", () => {
  it("savedOps بعد الرجوع من نموذج: رسالة «تراجع» تظهر ونجاحها يعيد التحميل", async () => {
    reviewApi.mockResolvedValue(reviewWith({ openDebts: { shown: true, count: 1, debts: [openDebt] } }));
    undoApi.mockResolvedValue({
      outcome: "applied",
      result: { operations: [], undone: [] },
    });
    searchValue = "?savedOps=op-9,op-10&saved=deliver";
    render(<MoneyReviewPage />);
    expect(await screen.findByTestId("review-undo-toast")).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["a.deliver"])).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.undo"] }));
    await waitFor(() =>
      expect(undoApi).toHaveBeenCalledWith({
        requestId: expect.any(String),
        operationIds: ["op-9", "op-10"],
      }),
    );
    await waitFor(() => expect(reviewApi).toHaveBeenCalledTimes(2));
  });

  it("L15: خروج ورجوع يبقيان ما أُجيب («ما زال قائماً» محفوظ لهذه المراجعة)", async () => {
    const withDebt = reviewWith({ openDebts: { shown: true, count: 1, debts: [openDebt] } });
    reviewApi.mockResolvedValue(withDebt);
    const first = render(<MoneyReviewPage />);
    await screen.findByText(`أم خالد · ${MANAGE_STRINGS_AR["t.to_me"]}`);
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.still_open"] }));
    await waitFor(() => expect(sessionStorage.getItem("manage:review:p1:start")).not.toBeNull());
    first.unmount();
    /* الرجوع: البطاقة ما زالت منطوية (نفس المراجعة — نفس المفتاح). */
    reviewApi.mockResolvedValue(withDebt);
    render(<MoneyReviewPage />);
    await screen.findByText("مطابقة الرصيد");
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["r.settled"] })).toBeNull();
  });

  it("مراجعة جديدة (تاريخ آخر مراجعة تغير): إجابات المراجعة السابقة لا تعود", async () => {
    const withDebt = reviewWith({ openDebts: { shown: true, count: 1, debts: [openDebt] } });
    reviewApi.mockResolvedValue(withDebt);
    const first = render(<MoneyReviewPage />);
    await screen.findByText(`أم خالد · ${MANAGE_STRINGS_AR["t.to_me"]}`);
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.still_open"] }));
    await waitFor(() => expect(sessionStorage.getItem("manage:review:p1:start")).not.toBeNull());
    first.unmount();
    /* بعد «إنهاء» العدّ: آخر مراجعة تقدمت — مفتاح جديد والإجابة القديمة تُمسح. */
    reviewApi.mockResolvedValue(
      reviewWith({
        lastReviewOn: "2026-12-30",
        openDebts: { shown: true, count: 1, debts: [openDebt] },
      }),
    );
    render(<MoneyReviewPage />);
    await screen.findByText(MANAGE_STRINGS_AR["r.last_review"].replace("{date}", "30/12/2026"));
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["r.settled"] })).toBeTruthy();
    expect(sessionStorage.getItem("manage:review:p1:start")).toBeNull();
  });
});

describe("ر4 — لا شيء مفتوح: يظهر العدّ وحده", () => {
  it("بلا خطوات مكشوفة: «تحقّق من الرصيد» وحده وفتحه المطابقة بسياقها", async () => {
    reviewApi.mockResolvedValue(reviewWith({ lastReviewOn: "2026-12-28" }));
    render(<MoneyReviewPage />);
    expect(
      await screen.findByText(MANAGE_STRINGS_AR["r.last_review"].replace("{date}", "28/12/2026")),
    ).toBeTruthy();
    expect(screen.queryByTestId("review-step-orders")).toBeNull();
    expect(screen.queryByTestId("review-step-payments")).toBeNull();
    expect(screen.queryByTestId("review-step-debts")).toBeNull();
    const countButton = screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.count_money"] });
    expect(countButton).toBeTruthy();
    fireEvent.click(countButton);
    expect(navigate).toHaveBeenCalledWith(
      `/manage/reconcile?from=${encodeURIComponent("/manage/review")}&done=${encodeURIComponent("/")}`,
    );
  });

  it("الانقطاع المفتوح: جملة r.absence_intro والعدّ بسياق العودة", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({
        openAbsence: { startedOn: "2026-11-25", endedOn: "2026-12-30", daysSinceLastRecord: 35 },
      }),
    );
    render(<MoneyReviewPage />);
    expect(
      await screen.findByText(MANAGE_STRINGS_AR["r.absence_intro"].replace("{days}", "35")),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.count_money"] }));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/reconcile?context=return_after_absence&from=${encodeURIComponent(
        "/manage/review",
      )}&done=${encodeURIComponent("/")}`,
    );
  });
});

describe("ر4/ر6 — حالات منطقية منقولة من صفحات العودة القديمة", () => {
  it("بطاقة الطلب: بلا شارة «متأخر» وبنص «المدفوع…» بصيغة التقرير وتاريخ التسليم المخطط", async () => {
    reviewApi.mockResolvedValue(
      reviewWith({ overdueOrders: { shown: true, count: 1, orders: [overdueOrder] } }),
    );
    render(<MoneyReviewPage />);
    await screen.findByText("أبو أحمد");
    /* P-12: بلا شارة الحالة المتأخرة (لا تحذير) — وتاريخ التسليم المخطط R-21. */
    expect(screen.queryByText(MANAGE_STRINGS_AR["st.overdue"])).toBeNull();
    expect(screen.getByText(`${MANAGE_STRINGS_AR["f.planned_date"]}: 18/12/2026`)).toBeTruthy();
    /* F5: مؤشر «المدفوع…» بثلاث منازل خارج «مشروعي الآن». */
    expect(screen.getByText("المدفوع 10.000 د من 36.000 د")).toBeTruthy();
  });

  it("بطاقة الدين: عمر الدين (R-19) ظاهر إلى جانب الوجهة والمبلغ", async () => {
    reviewApi.mockResolvedValue(reviewWith({ openDebts: { shown: true, count: 1, debts: [openDebt] } }));
    render(<MoneyReviewPage />);
    expect(await screen.findByText(`أم خالد · ${MANAGE_STRINGS_AR["t.to_me"]}`)).toBeTruthy();
    /* عمر خط الديون كما في P-13: النشأة 2026-11-13 واليوم 2026-12-30
     * ← 47 يومًا ← «منذ 6 أسابيع» (نص الكتالوج جاهز بلا حساب مالي). */
    expect(screen.getByText(MANAGE_STRINGS_AR["l.age_weeks"].replace("{n}", "6"))).toBeTruthy();
  });
});
