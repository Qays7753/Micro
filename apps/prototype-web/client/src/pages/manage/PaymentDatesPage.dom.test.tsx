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
    createPaymentSchedule: vi.fn(),
    updatePaymentSchedule: vi.fn(),
    skipPaymentOccurrence: vi.fn(),
    stopPaymentSchedule: vi.fn(),
  };
});

const datesApi = vi.mocked(api.fetchPaymentDates);
const createApi = vi.mocked(api.createPaymentSchedule);
const updateApi = vi.mocked(api.updatePaymentSchedule);
const skipApi = vi.mocked(api.skipPaymentOccurrence);
const stopApi = vi.mocked(api.stopPaymentSchedule);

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
  createApi.mockReset();
  updateApi.mockReset();
  skipApi.mockReset();
  stopApi.mockReset();
  searchValue = "";
});

afterEach(cleanup);

describe("د2 — رأس الشاشة", () => {
  it("«رصيدك» و«المستحق حتى {التاريخ}» ثم «المتبقي بعدها» بالأكبر — نصوص الخادم كما هي", async () => {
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

  it("سالب: «ينقص {المبلغ}»", async () => {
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

  it("L10: صندوق غير معروف — «عليك حتى» وحده، لا رصيد ولا «المتبقي بعدها»", async () => {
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
  it("كل مجموعة تظهر بصفوفها والفارغة لا تظهر؛ الصف: الاسم والتاريخ و«كل شهر» والمبلغ وزر «تم الدفع»", async () => {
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

  it("«تم الدفع كل مواعيد هذا الشهر.» — مواعيد موجودة ولا شيء يستحق حتى آخر الشهر", async () => {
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

describe("د3 — ورقة «أضف موعداً»", () => {
  /** فتح الورقة من زر «أضف موعداً» في القائمة. */
  async function openAddSheet() {
    datesApi.mockResolvedValue(datesWith());
    render(<PaymentDatesPage />);
    await screen.findByTestId("payment-dates-header");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.add_schedule"] }));
    await screen.findByTestId("payment-dates-sheet-name");
  }

  /** تعبئة الاسم والمبلغ والتاريخ كما يكتبها صاحب المشروع. */
  function fillSheet(name: string, amount: string, date: string) {
    fireEvent.change(screen.getByTestId("payment-dates-sheet-name"), { target: { value: name } });
    fireEvent.change(screen.getByTestId("payment-dates-sheet-amount"), { target: { value: amount } });
    fireEvent.change(screen.getByTestId("payment-dates-sheet-date"), { target: { value: date } });
  }

  it("الحقول: الاسم والمبلغ وتاريخ الدفع و«يتكرر كل شهر» مغلق والتصنيف افتراضه «أخرى»", async () => {
    await openAddSheet();
    expect(screen.getByTestId("payment-dates-sheet-amount").getAttribute("value")).toBe("");
    expect(screen.getByTestId("payment-dates-sheet-date").getAttribute("value")).toBe("");
    expect(
      (screen.getByTestId("payment-dates-sheet-repeat").querySelector("input") as HTMLInputElement).checked,
    ).toBe(false);
    expect((screen.getByTestId("payment-dates-sheet-category-other") as HTMLInputElement).checked).toBe(true);
  });

  it("حقل ناقص: الخطأ عنده وما كُتب يبقى — التاريخ الناقص وحده", async () => {
    await openAddSheet();
    fillSheet("كهرباء", "45", "");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    expect((await screen.findByTestId("payment-dates-sheet-date-error")).textContent).toBe(
      MANAGE_STRINGS_AR["E-DATE-REQUIRED"],
    );
    /* ما كُتب باقٍ — لا يمسح الخطأ المدخلات (C-08). */
    expect((screen.getByTestId("payment-dates-sheet-name") as HTMLInputElement).value).toBe("كهرباء");
    expect((screen.getByTestId("payment-dates-sheet-amount") as HTMLInputElement).value).toBe("45");
    expect(createApi).not.toHaveBeenCalled();
  });

  it("الاسم الناقص والمبلغ الناقص: الخطأ عند حقلَيهما، وما كُتب يبقى", async () => {
    await openAddSheet();
    fireEvent.change(screen.getByTestId("payment-dates-sheet-amount"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    expect((await screen.findByTestId("payment-dates-sheet-name-error")).textContent).toBe(
      MANAGE_STRINGS_AR["E-NAME-REQUIRED"],
    );
    expect(screen.getByTestId("payment-dates-sheet-amount").textContent).not.toContain(
      MANAGE_STRINGS_AR["E-AMOUNT"],
    );
    expect((await screen.findByTestId("payment-dates-sheet-date-error")).textContent).toBe(
      MANAGE_STRINGS_AR["E-DATE-REQUIRED"],
    );
    expect((screen.getByTestId("payment-dates-sheet-amount") as HTMLInputElement).value).toBe("45");
    expect(createApi).not.toHaveBeenCalled();
  });

  it("الحفظ يرسل القيم كما كُتبت — ويتكرر الشهري والتصنيف المختار", async () => {
    await openAddSheet();
    fillSheet("كهرباء", "45", "2027-01-05");
    fireEvent.click(
      screen.getByTestId("payment-dates-sheet-repeat").querySelector("input") as HTMLInputElement,
    );
    fireEvent.click(screen.getByTestId("payment-dates-sheet-category-utilities") as HTMLInputElement);
    createApi.mockResolvedValueOnce({
      schedule: {
        scheduleId: "x",
        name: "كهرباء",
        amountFils: 45_000,
        firstDueOn: "2027-01-05",
        repeat: "monthly",
        category: "utilities",
        stoppedOn: null,
      },
    });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(1));
    const call = createApi.mock.calls[0]?.[0];
    expect(call?.name).toBe("كهرباء");
    expect(call?.amountFils).toBe(45_000);
    expect(call?.firstDueOn).toBe("2027-01-05");
    expect(call?.repeat).toBe("monthly");
    expect(call?.category).toBe("utilities");
    expect(typeof call?.scheduleId).toBe("string");
    /* النجاح يعيد تحميل القائمة. */
    await waitFor(() => expect(datesApi).toHaveBeenCalledTimes(2));
  });

  it("فشل الحفظ يبقي النموذج كما كُتب، وإعادة المحاولة تكرر المعرّف نفسه", async () => {
    await openAddSheet();
    fillSheet("إيجار", "250", "2027-01-01");
    /* أمر أساس القالب (البند 2): الفشل غير الموصوف مجهول — الفحص بالطلب
     * نفسه فوراً، ثم «لم نتأكد بعد» بلا انتقال، والحقول مقفلة. */
    createApi.mockRejectedValue(new Error("E-NO"));
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    expect(createApi).toHaveBeenCalledTimes(2);
    /* النموذج كما كُتب. */
    expect((screen.getByTestId("payment-dates-sheet-name") as HTMLInputElement).value).toBe("إيجار");
    expect((screen.getByTestId("payment-dates-sheet-amount") as HTMLInputElement).value).toBe("250");
    /* «تحقّق الآن»: المعرّف نفسه — لا موعدان. */
    createApi.mockResolvedValue({
      schedule: {
        scheduleId: "x",
        name: "إيجار",
        amountFils: 250_000,
        firstDueOn: "2027-01-01",
        repeat: "none",
        category: "other",
        stoppedOn: null,
      },
    });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.check_now"] }));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(3));
    expect(createApi.mock.calls[2]?.[0]?.scheduleId).toBe(createApi.mock.calls[0]?.[0]?.scheduleId);
  });
});

describe("د3 — تفاصيل الموعد وصف الدين", () => {
  /** شهري فاتت منه دفعة (5/12) وبقيت قادمتها (5/1) — «عدّل» يعرض القادمة. */
  function monthlyWithOverdue(): PaymentDatesResponse {
    return datesWith({
      rows: [
        rowWith({
          name: "إيجار المحل",
          dueOn: "2026-12-05",
          bucket: "overdue",
          scheduleId: "schM",
          repeat: "monthly",
          category: "rent",
          amountFils: 250_000,
          amountText: "250.000 د",
        }),
        rowWith({
          name: "إيجار المحل",
          dueOn: "2027-01-05",
          bucket: "next_month",
          scheduleId: "schM",
          repeat: "monthly",
          amountFils: 250_000,
          amountText: "250.000 د",
        }),
      ],
    });
  }

  async function openDetailsOf(testId: string) {
    datesApi.mockResolvedValue(monthlyWithOverdue());
    render(<PaymentDatesPage />);
    await screen.findByTestId("payment-dates-header");
    fireEvent.click(screen.getByTestId(testId).querySelector(".micro-manage-row__title") as HTMLElement);
    await screen.findByTestId("payment-dates-details");
  }

  it("ضغط صف الموعد يفتح تفاصيله: «عدّل»، و«تخطّي هذه الدفعة»، و«أوقف الموعد»", async () => {
    await openDetailsOf("payment-dates-row-s:schM:2026-12-05");
    expect(screen.getByTestId("payment-dates-details-edit").textContent).toBe(
      MANAGE_STRINGS_AR["a.edit_schedule"],
    );
    expect(screen.getByTestId("payment-dates-details-skip").textContent).toBe(
      MANAGE_STRINGS_AR["r.pay_skip"],
    );
    expect(screen.getByTestId("payment-dates-details-stop").textContent).toBe(
      MANAGE_STRINGS_AR["a.stop_schedule"],
    );
  });

  it("«تخطّي هذه الدفعة» يزيل هذه الدفعة وحدها: نداء التخطي بتاريخها ثم إعادة التحميل", async () => {
    await openDetailsOf("payment-dates-row-s:schM:2026-12-05");
    skipApi.mockResolvedValueOnce({ occurrence: { occurrenceId: "o1", status: "skipped" } });
    fireEvent.click(screen.getByTestId("payment-dates-details-skip"));
    await waitFor(() => expect(skipApi).toHaveBeenCalledWith("schM", "2026-12-05"));
    await waitFor(() => expect(datesApi).toHaveBeenCalledTimes(2));
  });

  it("«أوقف الموعد» بسؤال تأكيد: لا نداء قبل التأكيد، والنداء بيوم القراءة", async () => {
    await openDetailsOf("payment-dates-row-s:schM:2026-12-05");
    fireEvent.click(screen.getByTestId("payment-dates-details-stop"));
    expect(await screen.findByTestId("payment-dates-stop-question")).toBeTruthy();
    expect(stopApi).not.toHaveBeenCalled();
    stopApi.mockResolvedValueOnce({
      schedule: {
        scheduleId: "schM",
        name: "إيجار المحل",
        amountFils: 250_000,
        firstDueOn: "2026-12-05",
        repeat: "monthly",
        category: "rent",
        stoppedOn: "2026-12-30",
      },
    });
    fireEvent.click(screen.getByTestId("payment-dates-stop-confirm"));
    await waitFor(() => expect(stopApi).toHaveBeenCalledWith("schM", "2026-12-30"));
    await waitFor(() => expect(datesApi).toHaveBeenCalledTimes(2));
  });

  it("«عدّل» للشهري يعرض تاريخ أقرب دفعة لم يفت موعدها لا تاريخ الفائتة", async () => {
    await openDetailsOf("payment-dates-row-s:schM:2026-12-05");
    fireEvent.click(screen.getByTestId("payment-dates-details-edit"));
    expect(((await screen.findByTestId("payment-dates-sheet-date")) as HTMLInputElement).value).toBe(
      "2027-01-05",
    );
    /* الحفظ بلا تغيير يرسل التعديل بمعرّف الموعد — وبلا firstDueOn وبلا
     * repeat: ص3 (تصحيحات 30/12/2026) — التاريخ المعروض أقرب دفعة لا مرسى
     * الموعد، فإرساله بلا أن غيّره المستخدم يعيد إرساء الشهري (موعد يوم 31
     * يصير يوم 28). عُدِّل الاختبار من إرسالهما إلى عدم إرسالهما لهذا السبب. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(updateApi).toHaveBeenCalledTimes(1));
    expect(updateApi.mock.calls[0]?.[0]).toEqual({
      scheduleId: "schM",
      name: "إيجار المحل",
      amountFils: 250_000,
      category: "rent",
    });
  });

  it("ضغط صف الدين يفتح صفحته في «لمين عليك»", async () => {
    datesApi.mockResolvedValue(
      datesWith({
        rows: [
          rowWith({
            source: "debt",
            name: "مطبعة النور",
            dueOn: "2026-12-28",
            bucket: "later_this_month",
            lineId: "l1",
            kind: "supplier",
          }),
        ],
      }),
    );
    render(<PaymentDatesPage />);
    await screen.findByTestId("payment-dates-header");
    fireEvent.click(
      screen.getByTestId("payment-dates-row-d:l1").querySelector(".micro-manage-row__title") as HTMLElement,
    );
    expect(navigate).toHaveBeenCalledWith("/manage/balances/l1");
  });
});

describe("ص3 (تصحيحات 30/12/2026) — ورقة التعديل ترسل التاريخ والتكرار فقط إن تغيّرا", () => {
  /** موعد شهري مرساه يوم 31: أقرب دفعة لم يفت موعدها 28/2 (فبراير) وبعدها 31/3. */
  function monthlyOnDay31(): PaymentDatesResponse {
    return datesWith({
      header: headerWith({ today: "2027-02-10", monthEnd: "2027-02-28", monthEndText: "28/02/2027" }),
      rows: [
        rowWith({
          name: "إيجار المحل",
          dueOn: "2027-02-28",
          bucket: "later_this_month",
          scheduleId: "sch31",
          repeat: "monthly",
          category: "rent",
          amountFils: 250_000,
          amountText: "250.000 د",
        }),
        rowWith({
          name: "إيجار المحل",
          dueOn: "2027-03-31",
          bucket: "next_month",
          scheduleId: "sch31",
          repeat: "monthly",
          category: "rent",
          amountFils: 250_000,
          amountText: "250.000 د",
        }),
      ],
    });
  }

  /** فتح ورقة التعديل من صف الموعد المذكور. */
  async function openEditOf(response: PaymentDatesResponse, rowId: string) {
    datesApi.mockResolvedValue(response);
    render(<PaymentDatesPage />);
    await screen.findByTestId("payment-dates-header");
    fireEvent.click(screen.getByTestId(rowId).querySelector(".micro-manage-row__title") as HTMLElement);
    await screen.findByTestId("payment-dates-details");
    fireEvent.click(screen.getByTestId("payment-dates-details-edit"));
    await screen.findByTestId("payment-dates-sheet-name");
  }

  async function save(): Promise<unknown> {
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(updateApi).toHaveBeenCalledTimes(1));
    return updateApi.mock.calls[0]?.[0];
  }

  it("موعد يوم 31 عُدّل اسمه وحده: لا يُرسل firstDueOn ولا repeat — فيبقى يوم 31 في مارس", async () => {
    await openEditOf(monthlyOnDay31(), "payment-dates-row-s:sch31:2027-02-28");
    /* الورقة تعرض أقرب دفعة (28/2) — وهي ليست مرسى الموعد (يوم 31). */
    expect((screen.getByTestId("payment-dates-sheet-date") as HTMLInputElement).value).toBe("2027-02-28");
    fireEvent.change(screen.getByTestId("payment-dates-sheet-name"), {
      target: { value: "إيجار المحل الجديد" },
    });
    const call = await save();
    expect(call).toEqual({
      scheduleId: "sch31",
      name: "إيجار المحل الجديد",
      amountFils: 250_000,
      category: "rent",
    });
    expect(call).not.toHaveProperty("firstDueOn");
    expect(call).not.toHaveProperty("repeat");
  });

  it("تعديل المبلغ وحده لا يرسل أياً منهما", async () => {
    await openEditOf(monthlyOnDay31(), "payment-dates-row-s:sch31:2027-02-28");
    fireEvent.change(screen.getByTestId("payment-dates-sheet-amount"), { target: { value: "300" } });
    const call = await save();
    expect(call).toEqual({ scheduleId: "sch31", name: "إيجار المحل", amountFils: 300_000, category: "rent" });
  });

  it("تغيير التاريخ وحده يرسل firstDueOn دون repeat", async () => {
    await openEditOf(monthlyOnDay31(), "payment-dates-row-s:sch31:2027-02-28");
    fireEvent.change(screen.getByTestId("payment-dates-sheet-date"), { target: { value: "2027-03-01" } });
    const call = await save();
    expect(call).toEqual({
      scheduleId: "sch31",
      name: "إيجار المحل",
      amountFils: 250_000,
      firstDueOn: "2027-03-01",
      category: "rent",
    });
    expect(call).not.toHaveProperty("repeat");
  });

  it("تغيير التكرار وحده يرسل repeat مع التاريخ المعروض — المرة الواحدة على التاريخ الذي رآه المستخدم لا مرسى الشهري القديم", async () => {
    await openEditOf(monthlyOnDay31(), "payment-dates-row-s:sch31:2027-02-28");
    fireEvent.click(
      screen.getByTestId("payment-dates-sheet-repeat").querySelector("input") as HTMLInputElement,
    );
    const call = await save();
    expect(call).toEqual({
      scheduleId: "sch31",
      name: "إيجار المحل",
      amountFils: 250_000,
      firstDueOn: "2027-02-28",
      repeat: "none",
      category: "rent",
    });
  });
});

/* ص4 (تصحيحات 30/12/2026): «دفعت» من هذه الشاشة يعود إليها بعد الحفظ —
 * from هو الشاشة نفسها (/manage/payment-dates) لا originPath الذي كان يرجع
 * إلى الرئيسية. الاختبارات الثلاثة أدناه ثبتت القديم وعُدِّلت لهذا السبب. */
describe("د4 — «تم الدفع» من الشاشة", () => {
  it("موعد: يفتح نموذج المصروف بمعاملات الدفعة المفردة كما في شاشة المراجعة، وfrom هذه الشاشة", async () => {
    datesApi.mockResolvedValue(datesWith({ rows: [rowWith()] }));
    render(<PaymentDatesPage />);
    await screen.findByTestId("payment-dates-header");
    fireEvent.click(
      screen
        .getByTestId("payment-dates-row-s:sch1:2026-12-05")
        .querySelector("button.micro-prim-button") as HTMLElement,
    );
    expect(navigate).toHaveBeenCalledWith(
      "/manage/op/expense?review=1&schedule=sch1&dueOn=2026-12-05&amountFils=45000&category=utilities&from=%2Fmanage%2Fpayment-dates",
    );
  });

  it("دين: يفتح نموذج السداد بمعاملات دين فات موعده", async () => {
    datesApi.mockResolvedValue(
      datesWith({
        rows: [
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
        ],
      }),
    );
    render(<PaymentDatesPage />);
    await screen.findByTestId("payment-dates-header");
    fireEvent.click(
      screen.getByTestId("payment-dates-row-d:l1").querySelector("button.micro-prim-button") as HTMLElement,
    );
    expect(navigate).toHaveBeenCalledWith(
      "/manage/op/collect?review=1&pay=1&line=l1&amountFils=205000&from=%2Fmanage%2Fpayment-dates",
    );
  });

  it("«تم الدفع» يعود إلى شاشة المواعيد ولو فُتحت من مصدر آخر: from الشاشة لا مصدرها (زر الرجوع وحده يتبع المصدر)", async () => {
    searchValue = "?from=%2Fmanage%2Fboxes";
    datesApi.mockResolvedValue(datesWith({ rows: [rowWith()] }));
    render(<PaymentDatesPage />);
    await screen.findByTestId("payment-dates-header");
    fireEvent.click(
      screen
        .getByTestId("payment-dates-row-s:sch1:2026-12-05")
        .querySelector("button.micro-prim-button") as HTMLElement,
    );
    expect(navigate).toHaveBeenCalledWith(
      "/manage/op/expense?review=1&schedule=sch1&dueOn=2026-12-05&amountFils=45000&category=utilities&from=%2Fmanage%2Fpayment-dates",
    );
    /* وزر الرجوع في الشاشة نفسها يبقى يعود إلى المصدر الداخلي. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.back"] }));
    expect(navigate).toHaveBeenLastCalledWith("/manage/boxes");
  });
});
