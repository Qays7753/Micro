/** @vitest-environment jsdom */

/**
 * ت4 (أمر المالك 28/12/2026 — live-trial-round1): تحديث الصفحة وسط نموذج
 * كان يمسح كل المدخلات بلا تنبيه (تقرير التجربة الحية، المشكلة 4 — أُعيد
 * إنتاجه مرتين على نموذج البيع). الحارس المشترك useBeforeUnloadGuard يسجّل
 * beforeunload فقط حين يوجد إدخال لم يُحفظ: التنبيه يظهر بعد الكتابة، ولا
 * يظهر في نموذج لم يُلمس (والقيم المعبأة تلقائياً ليست إدخالاً)، ويزول بعد
 * الحفظ الناجح (التنقل يفكّ الصفحة فيُزال المستمع — التفريغ هنا بالمثل).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpCollectPage from "@/pages/manage/OpCollectPage";
import OpExpensePage from "@/pages/manage/OpExpensePage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { CollectContextResponse, ManageFiguresResponse } from "@/application/manage/api";

const navigate = vi.fn();
let searchValue = "";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/op/expense", navigate],
  useSearch: () => searchValue,
  useParams: () => ({}),
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchCollectContext: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    recordExpense: vi.fn(),
    collectPayment: vi.fn(),
    payDebt: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const contextApi = vi.mocked(api.fetchCollectContext);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const expenseApi = vi.mocked(api.recordExpense);

function baseFigures(overrides: Partial<ManageFiguresResponse> = {}): ManageFiguresResponse {
  return {
    period: { kind: "month", from: "2026-12-01", to: "2026-12-31", label: "12/2026", labelText: "12/2026" },
    boxes: [
      {
        id: "b-cash",
        kind: "cash",
        status: "active",
        name: null,
        balanceFils: 100_000,
        balanceText: "100.000 د",
      },
    ],
    counts: null,
    netProfit: null,
    whatYouHave: null,
    whatYouOwe: null,
    overdueReceivables: [],
    balanceLines: [],
    salesList: [],
    openSales: [],
    topSellers: [],
    topProfit: [],
    bars: [],
    flags: { newUser: false, incompletePeriod: false, unknownBalance: false },
    lastBoxKind: "cash",
    todaySalesFils: 0,
    yesterdaySalesFils: 0,
    salesLast7Days: [],
    salesPrevious7Days: [],
    ...overrides,
  } as ManageFiguresResponse;
}

function beforeUnloadPrevented(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  vi.clearAllMocks();
  searchValue = "";
  figuresApi.mockResolvedValue(baseFigures());
  contextApi.mockResolvedValue({
    names: [],
    unnamedLines: [],
    locked: null,
    remainingAfterFils: null,
    remainingAfterText: null,
  });
  nameSuggestionsApi.mockResolvedValue({ names: [] });
});

afterEach(() => {
  cleanup();
  expect(beforeUnloadPrevented()).toBe(false);
});

describe("ت4 (أمر المالك 28/12/2026 — live-trial-round1) — حارس beforeunload لنماذج مانج", () => {
  it("نموذج المصروف: لا تنبيه قبل اللمس، وبعد الكتابة تنبيه، وبعد الحفظ الناجح يزول (التنقل يفك الصفحة)", async () => {
    expenseApi.mockResolvedValue({
      outcome: "applied" as const,
      result: {
        operationId: "op-1",
        kind: "OP-EXPENSE",
        effectiveOn: "2026-12-29",
        amountFils: 5_000,
        entryIds: [],
      },
    });
    render(<OpExpensePage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-expense-amount") as HTMLInputElement).value).toBe(""),
    );
    /* لم يُلمس النموذج: لا مستمع قبل التفريغ — التحديث صامت آمن هنا. */
    expect(beforeUnloadPrevented()).toBe(false);
    /* كتابة المبلغ واختيار التصنيف الإلزامي (G-08): الحارس مسجَّل والتحديث ينبه. */
    fireEvent.change(screen.getByTestId("manage-expense-amount"), { target: { value: "5.000" } });
    const firstChoice = await screen.findByTestId("manage-expense-category-materials_packaging");
    fireEvent.click(firstChoice);
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(true));
    /* الحفظ الناجح ينقّل (يفكّ الصفحة فيُزال المستمع) — التفريغ هنا بالمثل. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    cleanup();
    expect(beforeUnloadPrevented()).toBe(false);
  });

  it("التحصيل المقفول على خط (?line=): المبلغ المعبأ تلقائياً ليس إدخالاً — والكتابة فوقه تنبّه", async () => {
    searchValue = "?line=line-1";
    contextApi.mockResolvedValue({
      names: [],
      unnamedLines: [],
      locked: { lineId: "line-1", name: "أبو خالد", remainingFils: 20_000, remainingText: "20.000 د" },
      remainingAfterFils: null,
      remainingAfterText: null,
    });
    render(<OpCollectPage />);
    await waitFor(() =>
      expect((screen.getByTestId("manage-collect-amount") as HTMLInputElement).value).toBe("20.000"),
    );
    /* تعبئة الخادم التلقائية لا تُعد إدخالاً — لا تنبيه قبل لمس المستخدم. */
    expect(beforeUnloadPrevented()).toBe(false);
    /* الكتابة فوق المبلغ إدخال — التنبيه يسجَّل. */
    fireEvent.change(screen.getByTestId("manage-collect-amount"), { target: { value: "15.000" } });
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(true));
  });
});
