/** @vitest-environment jsdom */

/*
 * أمر «مواعيد الدفع» وربح الشهر 30/12/2026 — د2: اختبار DOM لكل مجموعة
 * وحالة في شاشة «مواعيد الدفع» — الرأس («رصيدك»/«عليك حتى»/«يبقى بعدها»،
 * وسالب «ينقصك»، وصندوق غير معروف L10: «عليك حتى» وحده)، والمجموعات
 * الأربع من bucket والفارغة لا تظهر، و«لا مواعيد دفع» مع «أضف موعداً»،
 * و«دفعت كل مواعيد هذا الشهر.»، والخطأ مع «إعادة المحاولة». كل الأرقام
 * نصوص الخادم الجاهزة (R-23: لا حساب في الواجهة).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PaymentDatesPage from "@/pages/manage/PaymentDatesPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { PaymentDatesHeader, PaymentDatesResponse, PaymentDatesRow } from "@/application/manage/api";

const navigate = vi.fn();
let searchValue = "";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/payment-dates", navigate],
  useSearch: () => searchValue,
}));
vi.mock("@/application/time", () => ({ todayInAmman: () => "2026-12-30" }));
vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchPaymentDates: vi.fn(),
  };
});

const datesApi = vi.mocked(api.fetchPaymentDates);

function headerWith(overrides: Partial<PaymentDatesHeader> = {}): PaymentDatesHeader {
  return {
    today: "2026-12-30",
    monthEnd: "2026-12-31",
    monthEndText: "31/12/2026",
    balanceFils: 595_500,
    balanceText: "595.500 د",
    dueUntilMonthEndFils: 500_000,
    dueUntilMonthEndText: "500.000 د",
    remainsAfterFils: 95_500,
    remainsAfterText: "95.500 د",
    negative: false,
    unknownBalance: false,
    ...overrides,
  };
}

/** موعد كهرباء 45 فات موعده (5/12) — إيجار شهري هذا الأسبوع — دين مورّد
 *  لاحقاً هذا الشهر — اشتراك في الشهر القادم. */
function rowWith(overrides: Partial<PaymentDatesRow> = {}): PaymentDatesRow {
  return {
    source: "schedule",
    name: "كهرباء",
    dueOn: "2026-12-05",
    amountFils: 45_000,
    amountText: "45.000 د",
    bucket: "overdue",
    scheduleId: "sch1",
    repeat: "none",
    category: "utilities",
    ...overrides,
  };
}

function datesWith(overrides: Partial<PaymentDatesResponse> = {}): PaymentDatesResponse {
  return {
    header: headerWith(),
    rows: [],
    overdueScheduleGroups: [],
    needsYou: [],
    hasSchedules: true,
    ...overrides,
  };
}

beforeEach(() => {
  navigate.mockReset();
  datesApi.mockReset();
  searchValue = "";
});

afterEach(cleanup);

describe("د2 — رأس الشاشة", () => {
  it("«رصيدك» و«عليك حتى {التاريخ}» ثم «يبقى بعدها» بالأكبر — نصوص الخادم كما هي", async () => {
    datesApi.mockResolvedValue(datesWith());
    render(<PaymentDatesPage />);
    expect(
      await screen.findByText(MANAGE_STRINGS_AR["s.balance"].replace("{amount}", "595.500 د")),
    ).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.due_until"].replace("{date}", "31/12/2026"))).toBeTruthy();
    expect(screen.getByText("500.000 د")).toBeTruthy();
    expect(screen.getByTestId("payment-dates-remains").textContent).toContain("95.500 د");
    expect(screen.getByTestId("payment-dates-remains").textContent).toContain(
      MANAGE_STRINGS_AR["f.remains_after"],
    );
  });

  it("سالب: «ينقصك {المبلغ}»", async () => {
    datesApi.mockResolvedValue(
      datesWith({
        header: headerWith({ remainsAfterFils: -45_000, remainsAfterText: "-45.000 د", negative: true }),
      }),
    );
    render(<PaymentDatesPage />);
    expect(
      await screen.findByText(MANAGE_STRINGS_AR["f.missing_amount"].replace("{amount}", "-45.000 د")),
    ).toBeTruthy();
  });

  it("L10: صندوق غير معروف — «عليك حتى» وحده، لا رصيد ولا «يبقى بعدها»", async () => {
    datesApi.mockResolvedValue(
      datesWith({
        header: headerWith({
          unknownBalance: true,
          balanceFils: null,
          balanceText: null,
          remainsAfterFils: null,
          remainsAfterText: null,
        }),
      }),
    );
    render(<PaymentDatesPage />);
    expect(
      await screen.findByText(MANAGE_STRINGS_AR["f.due_until"].replace("{date}", "31/12/2026")),
    ).toBeTruthy();
    expect(screen.queryByTestId("payment-dates-remains")).toBeNull();
    expect(screen.queryByText(MANAGE_STRINGS_AR["f.remains_after"])).toBeNull();
  });
});

describe("د2 — المجموعات والصفوف", () => {
  it("كل مجموعة تظهر بصفوفها والفارغة لا تظهر؛ الصف: الاسم والتاريخ و«كل شهر» والمبلغ وزر «دفعت»", async () => {
    datesApi.mockResolvedValue(
      datesWith({
        rows: [
          rowWith(),
          rowWith({
            name: "إيجار المحل",
            dueOn: "2027-01-02",
            bucket: "this_week",
            scheduleId: "sch2",
            repeat: "monthly",
            category: "rent",
            amountFils: 250_000,
            amountText: "250.000 د",
          }),
          rowWith({
            source: "debt",
            name: "مطبعة النور",
            dueOn: "2026-12-28",
            bucket: "later_this_month",
            lineId: "l1",
            kind: "supplier",
            amountFils: 205_000,
            amountText: "205.000 د",
          }),
          rowWith({
            name: "اشتراك الأدوات",
            dueOn: "2027-01-20",
            bucket: "next_month",
            scheduleId: "sch4",
            repeat: "none",
            amountFils: 30_000,
            amountText: "30.000 د",
          }),
        ],
      }),
    );
    render(<PaymentDatesPage />);
    expect(await screen.findByText("كهرباء")).toBeTruthy();
    /* المجموعات الأربع بحلقاتها؛ لا مجموعة خامسة فارغة. */
    expect(screen.getByTestId("payment-dates-group-overdue")).toBeTruthy();
    expect(screen.getByTestId("payment-dates-group-this_week")).toBeTruthy();
    expect(screen.getByTestId("payment-dates-group-later_this_month")).toBeTruthy();
    expect(screen.getByTestId("payment-dates-group-next_month")).toBeTruthy();
    /* الصف: التاريخ بصيغة R-21، و«كل شهر» للشهري، ونوع الدين للدين، والمبلغ. */
    expect(screen.getByText("05/12/2026")).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["f.every_month"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["l.kind_supplier"])).toBeTruthy();
    expect(screen.getByText("205.000 د")).toBeTruthy();
    /* زر «دفعت» لكل صف. */
    expect(screen.getAllByRole("button", { name: MANAGE_STRINGS_AR["a.paid"] })).toHaveLength(4);
  });

  it("ما فات موعده تذكير لا خطأ: سطر التاريخ بلا لون الخطأ (بلا صنف الخطأ)", async () => {
    datesApi.mockResolvedValue(datesWith({ rows: [rowWith()] }));
    render(<PaymentDatesPage />);
    await screen.findByText("كهرباء");
    const row = screen.getByTestId("payment-dates-row-s:sch1:2026-12-05");
    expect(row.querySelector(".micro-manage-chip--error")).toBeNull();
  });
});

describe("د2 — الحالات", () => {
  it("«لا مواعيد دفع» مع «أضف موعداً» — لا صفوف ولا مواعيد أصلاً (hasSchedules=false)", async () => {
    datesApi.mockResolvedValue(datesWith({ hasSchedules: false }));
    render(<PaymentDatesPage />);
    expect(await screen.findByText(MANAGE_STRINGS_AR["e.no_payment_dates"])).toBeTruthy();
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.add_schedule"] })).toBeTruthy();
  });

  it("«دفعت كل مواعيد هذا الشهر.» — مواعيد موجودة ولا شيء يستحق حتى آخر الشهر", async () => {
    datesApi.mockResolvedValue(
      datesWith({
        header: headerWith({
          dueUntilMonthEndFils: 0,
          dueUntilMonthEndText: "0.000 د",
          remainsAfterFils: 595_500,
          remainsAfterText: "595.500 د",
        }),
        rows: [rowWith({ dueOn: "2027-01-20", bucket: "next_month", scheduleId: "sch9" })],
      }),
    );
    render(<PaymentDatesPage />);
    expect(await screen.findByText(MANAGE_STRINGS_AR["e.paid_all_month"])).toBeTruthy();
    /* المواعيد البعيدة باقية في مجموعتها — الحالة ليست «لا مواعيد». */
    expect(screen.getByText("كهرباء")).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["e.no_payment_dates"])).toBeNull();
  });

  it("الخطأ: الرسالة مع «إعادة المحاولة»، وبالنجاح يعاد التحميل", async () => {
    datesApi.mockRejectedValueOnce(new Error("E-NO"));
    render(<PaymentDatesPage />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    const retry = screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.retry"] });
    datesApi.mockResolvedValueOnce(datesWith());
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByTestId("payment-dates-header")).toBeTruthy());
  });

  it("الرجوع: زر الرجوع يعود إلى from إن كان مساراً داخلياً آمناً", async () => {
    searchValue = "?from=%2Fmanage%2Fboxes";
    datesApi.mockResolvedValue(datesWith());
    render(<PaymentDatesPage />);
    await screen.findByTestId("payment-dates-header");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.back"] }));
    expect(navigate).toHaveBeenCalledWith("/manage/boxes");
  });
});
