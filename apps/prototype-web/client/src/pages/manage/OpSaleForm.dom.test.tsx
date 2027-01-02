/** @vitest-environment jsdom */

/*
 * M5.8 (UX P-60/P-61/P-62 «بيع أو طلب»): نموذج واحد للطلب والبيع المباشر —
 * ينفتح على لوحة اختيار البند (P-61)، والسعر النهائي يتعبّأ تلقائيًا
 * بنص الخادم المقترح والربح المتوقع نصًا جاهزًا (صفر حسابات في الواجهة)،
 * وسؤال الفلوس يتغير بالتاريخ (طلب/بيع مباشر)، و«حفظ وتم التسليم» يسلسل
 * OP-SALE-CREATE ثم OP-DELIVER بتحصيله الفوري، وT56: انقطاع الشبكة
 * يعرض E-OFFLINE ولا يُحفظ شيء.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpSalePage from "@/pages/manage/OpSalePage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import { ApiError } from "@/application/network";
import type {
  LineSuggestionsResponse,
  ManageFiguresResponse,
  SaleDraftResponse,
} from "@/application/manage/api";

const navigate = vi.fn();
let searchValue = "";
let paramsValue: Record<string, string> = {};
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/op/sale", navigate],
  useSearch: () => searchValue,
  useParams: () => paramsValue,
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchNameSuggestions: vi.fn(),
    fetchSaleDraft: vi.fn(),
    fetchLineSuggestions: vi.fn(),
    fetchManageProducts: vi.fn(),
    fetchSaleDetails: vi.fn(),
    createSale: vi.fn(),
    deliverSale: vi.fn(),
    saveDeliveredSale: vi.fn(),
    recordPrepayment: vi.fn(),
    addSaleDeliveryCost: vi.fn(),
    updateSaleFields: vi.fn(),
    fetchManageEffect: vi.fn(),
    fetchManageEffectChain: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const draftApi = vi.mocked(api.fetchSaleDraft);
const nameSuggestionsApi = vi.mocked(api.fetchNameSuggestions);
const suggestionsApi = vi.mocked(api.fetchLineSuggestions);
const productsApi = vi.mocked(api.fetchManageProducts);
const detailsApi = vi.mocked(api.fetchSaleDetails);
const createApi = vi.mocked(api.createSale);
const deliverApi = vi.mocked(api.deliverSale);
const saveDeliveredApi = vi.mocked(api.saveDeliveredSale);
const prepayApi = vi.mocked(api.recordPrepayment);
const deliveryCostApi = vi.mocked(api.addSaleDeliveryCost);
const fieldsApi = vi.mocked(api.updateSaleFields);
/* أمر أساس القالب (البند 6): سطر الأثر يُطلب من الخادم بجسم الحفظ نفسه. */
const effectApi = vi.mocked(api.fetchManageEffect);
const effectChainApi = vi.mocked(api.fetchManageEffectChain);
const NO_EFFECT: api.ManageEffect = { boxes: [], people: [], sales: [] };

function baseFigures(): ManageFiguresResponse {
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
    totalBalance: { fils: 350_000, text: "350.000 د", textDashboard: "350 د" },
    receivables: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    payables: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    payablesPrepayments: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
    whatYouHave: { fils: 350_000, text: "350.000 د", textDashboard: "350 د" },
    whatYouOwe: { fils: 0, text: "0.000 د", textDashboard: "0 د" },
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
    lastBoxKind: "cash",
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
  } as ManageFiguresResponse;
}

function draft(figures: Partial<SaleDraftResponse>): SaleDraftResponse {
  return {
    lines: [{ unitCostFils: 18_000, unitCostText: "18.000" }],
    suggestedFinalFils: null,
    suggestedFinalText: null,
    expectedProfitFils: null,
    expectedProfitText: null,
    remainingAfterCollectFils: null,
    remainingAfterCollectText: null,
    ...figures,
  };
}

function suggestions(): LineSuggestionsResponse {
  return {
    products: [
      {
        productId: "p-1",
        name: "منسف",
        unitLabel: "صحن",
        unitPriceFils: 25_000,
        unitPriceText: "25.000",
        usedCount: 3,
      },
    ],
    descriptions: [{ description: "توصيل لحفلة", usedCount: 1 }],
    exactMatch: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  searchValue = "";
  paramsValue = {};
  effectApi.mockResolvedValue(NO_EFFECT);
  effectChainApi.mockResolvedValue(NO_EFFECT);
  figuresApi.mockResolvedValue(baseFigures());
  suggestionsApi.mockResolvedValue(suggestions());
  nameSuggestionsApi.mockResolvedValue({ names: [] });
  draftApi.mockResolvedValue(
    draft({
      suggestedFinalFils: 25_000,
      suggestedFinalText: "25.000",
      expectedProfitFils: 7_000,
      expectedProfitText: "7.000 د",
    }),
  );
  createApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-1",
      kind: "OP-SALE-CREATE",
      effectiveOn: "2026-11-28",
      amountFils: 25_000,
      entryIds: [],
      data: { saleId: "sale-1" },
    },
  });
  deliverApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-2",
      kind: "OP-DELIVER",
      effectiveOn: "2026-11-28",
      amountFils: null,
      entryIds: [],
    },
  });
  /* س3 (أمر المالك 29/12/2026): «حفظ وتم التسليم» فعل واحد بطلب واحد. */
  saveDeliveredApi.mockResolvedValue({
    outcome: "applied",
    result: {
      saleId: "sale-1",
      orderNo: 1001,
      operations: [
        { operationId: "op-1", kind: "OP-SALE-CREATE" },
        { operationId: "op-2", kind: "OP-DELIVER" },
      ],
      deliver: { status: "completed" },
    },
  });
  prepayApi.mockResolvedValue({
    outcome: "applied",
    result: {
      operationId: "op-3",
      kind: "OP-PREPAYMENT",
      effectiveOn: "2026-11-28",
      amountFils: 5_000,
      entryIds: [],
    },
  });
});
afterEach(() => {
  cleanup();
});

async function pickFirstProduct(): Promise<void> {
  await waitFor(() => expect(screen.getByTestId("manage-picker-product-منسف")).toBeTruthy());
  fireEvent.click(screen.getByTestId("manage-picker-product-منسف"));
  await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["f.lines"])).toBeTruthy());
}

/** ظهور صفوف اللوحة (قراءتها ممهلة 200 مللي). */
async function pickerReady(): Promise<void> {
  await waitFor(() => expect(screen.getByTestId("manage-picker-product-منسف")).toBeTruthy());
  await waitFor(() => expect(screen.getByTestId("manage-picker-description-توصيل لحفلة")).toBeTruthy());
}

describe("M5.8 — P-60/P-61/P-62 بيع أو طلب", () => {
  it("بيع جديد: تنفتح P-61 مباشرة والاختيار يعود بالنموذج والسعر المقترح والربح نص الخادم", async () => {
    render(<OpSalePage />);
    /* P-61 أولًا: البحث والمنتجات والأوصاف السابقة. */
    await waitFor(() => expect(screen.getByTestId("manage-picker-search")).toBeTruthy());
    await pickerReady();
    await pickFirstProduct();
    /* السعر النهائي معبّأ بنص الخادم المقترح. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    expect(screen.getByText(`${MANAGE_STRINGS_AR["l.expected_profit"]} 7.000 د`)).toBeTruthy();
  });

  it("نص حر غير مطابق: صف «وصف نصي» يضيف بندًا بلا سعر", async () => {
    render(<OpSalePage />);
    await waitFor(() => expect(screen.getByTestId("manage-picker-search")).toBeTruthy());
    fireEvent.change(screen.getByTestId("manage-picker-search"), { target: { value: "طلب خاص" } });
    await waitFor(() => expect(screen.getByTestId("manage-picker-free-text")).toBeTruthy());
    fireEvent.click(screen.getByTestId("manage-picker-free-text"));
    await waitFor(() => expect(screen.getByText("طلب خاص")).toBeTruthy());
    /* بلا سعر: لا «المبلغ كاملاً» في سؤال الفلوس (اليوم). */
    expect(screen.queryByTestId("manage-sale-money-full")).toBeNull();
    expect(screen.getByTestId("manage-sale-money-part")).toBeTruthy();
  });

  it("ت5 (أمر المالك 28/12/2026 — live-trial-round1): «١٥» تظهر 15 فوراً في الكمية والمبلغ — لا «المبلغ يجب أن يكون أكبر من صفر»", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    /* حقل الكمية المباشر: «١٢٫٥» تصير 12.5 لحظة الكتابة. */
    const qty = screen.getByTestId("manage-line-qty-0") as HTMLInputElement;
    fireEvent.change(qty, { target: { value: "١٢٫٥" } });
    expect(qty.value).toBe("12.5");
    /* حقل المبلغ (C-01): «١٥» تصير 15 لحظة الكتابة — والفارسية كذلك. */
    fireEvent.click(screen.getByTestId("manage-sale-money-part"));
    const part = (await screen.findByTestId("manage-sale-part")) as HTMLInputElement;
    fireEvent.change(part, { target: { value: "١٥" } });
    expect(part.value).toBe("15");
    fireEvent.change(part, { target: { value: "۱۵" } });
    expect(part.value).toBe("15");
    /* النص غير الرقمي لا يُطبَّع إلى رقم — يبقى كما كتب ويرفضه المحلل. */
    fireEvent.change(part, { target: { value: "عبد" } });
    expect(part.value).toBe("عبد");
  });

  it("G1 (P-60): اختيار «جزء» ينفتح حقل المبلغ جاهزًا للكتابة وحده (autoFocus — بلا لمسة)", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    /* «المبلغ كاملاً» افتراضي مع سعر نهائي — كبسة «جزء» واحدة كافية. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByTestId("manage-sale-money-part"));
    /* الحقل ينفتح جاهزًا للكتابة لحاله: التركيز فيه دون أي كبسة إضافية. */
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("manage-sale-part")));
  });

  it("«حفظ وتم التسليم» اليوم: فعل واحد بطلب واحد (س3) بتحصيله الكامل", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    /* «المبلغ كاملاً» افتراضي مع سعر نهائي (P-60 بند 6 — رحلة 3.3
     * بثلاث كبسات بلا لمس سؤال الفلوس): الراديو محدد أصلًا — الافتراض
     * أثرٌ يصل مع أرقام المسودة غير المتزامنة فيُنتظر لا يُفحص فورًا
     * (تدقيق ما بعد التنفيذ H1: كان فحصًا متزامنًا متقلبًا). */
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    /* عدّل بأمر المالك 29/12/2026 (س3): كان إنشاءً بطلب ثم تسليماً بطلب
     * ثانٍ؛ الآن الفعل الواحد «حفظ وتم التسليم» طلب واحد بمفتاح واحد. */
    await waitFor(() => expect(saveDeliveredApi).toHaveBeenCalledTimes(1));
    expect(saveDeliveredApi).toHaveBeenCalledWith(
      expect.objectContaining({
        plannedDeliveryOn: expect.any(String),
        lines: expect.any(Array),
        finalPriceFils: 25_000,
        collection: { amountFils: 25_000, box: "cash" },
      }),
    );
    expect(createApi).not.toHaveBeenCalled();
    expect(deliverApi).not.toHaveBeenCalled();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
  });

  it("P-72 (انحدار التدقيق): زيادة محصَّلة من رفيق التسليم بالشكل المسطّح الحقيقي", async () => {
    /* الشكل الحرفي الذي يرسله معالج M2.4: companion = { operationId, kind,
     * ...companionData } — الرسائل داخل الرفيق نفسه لا متداخلة. */
    /* س3 (29/12/2026): رسائل الرفيق مسطَّحة في نتيجة الفعل الواحد. */
    saveDeliveredApi.mockResolvedValue({
      outcome: "applied",
      result: {
        saleId: "sale-1",
        orderNo: 1001,
        operations: [{ operationId: "op-1", kind: "OP-SALE-CREATE" }],
        deliver: { status: "completed" },
        messages: ["S-OVERPAY-KEPT"],
        overpayKeptFils: 5_000,
        overpayKeptText: "5.000 د",
      },
    });
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    /* «المبلغ كاملاً» افتراضي مع سعر نهائي — يُنتظر تحدّده قبل الكبسة (نمط
     * الاختبار الشقيق «حفظ وتم التسليم» نفسه): الافتراض أثرٌ يصل مع أرقام
     * المسودة غير المتزامنة، وكبسة «سلّم الآن» قبل تحدّده تُوقِع في فرع
     * "بلا تحصيل" فلا يُقرأ رفيق التسليم أصلًا ولا يظهر إشعار الزيادة —
     * هذا هو جذر الرشّة (شوهد في CI run 1189 وبمحلي 30/11/2026: الإشعار
     * لا يظهر أبدًا فلا تنفع أي مهلة أطول)؛ التراجع عن مهلة 5000م‌ث
     * المؤقتة إلى الافتراض بعد علاج الجذر. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    await waitFor(() => expect(screen.getByTestId("manage-sale-overpaid")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["S-OVERPAY-KEPT"].replace("{amount}", "5.000 د"))).toBeTruthy();
  });

  it("س3 (29/12/2026): زيادة محصَّلة مع توصيل — طلب واحد يحمل التحصيل والتوصيل ثم رسالة الزيادة", async () => {
    /* سعر 10 ودفعة 12 وتوصيل 2 (قبول البند): عدّل بأمر المالك 29/12/2026
     * (س3) — كانت سلسلة طلبات (إنشاء ← تسليم بتحصيل ← توصيل) والزيادة
     * تعرض بعد اكتمالها؛ الآن الفعل الواحد يحمل التحصيل والتوصيل معاً
     * والرسالة من نتيجته المسطَّحة. */
    saveDeliveredApi.mockResolvedValue({
      outcome: "applied",
      result: {
        saleId: "sale-1",
        orderNo: 1001,
        operations: [{ operationId: "op-1", kind: "OP-SALE-CREATE" }],
        deliver: { status: "completed" },
        messages: ["S-OVERPAY-KEPT"],
        overpayKeptFils: 2_000,
        overpayKeptText: "2.000 د",
      },
    });
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.change(screen.getByTestId("manage-sale-final-price"), { target: { value: "10.000" } });
    fireEvent.click(screen.getByTestId("manage-sale-show-more"));
    fireEvent.change(screen.getByTestId("manage-sale-delivery"), { target: { value: "2.000" } });
    /* الاسم يظهر بعد فتح «المزيد» — يمر مع الفعل (س1). */
    fireEvent.change(screen.getByTestId("manage-sale-customer"), { target: { value: "أبو خالد" } });
    fireEvent.click(screen.getByTestId("manage-sale-money-part"));
    fireEvent.change(screen.getByTestId("manage-sale-part"), { target: { value: "12.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    /* طلب واحد يحمل التحصيل 12 والتوصيل 2 معاً. */
    await waitFor(() => expect(saveDeliveredApi).toHaveBeenCalledTimes(1));
    expect(saveDeliveredApi).toHaveBeenCalledWith(
      expect.objectContaining({
        customerName: "أبو خالد",
        finalPriceFils: 10_000,
        collection: { amountFils: 12_000, box: "cash" },
        deliveryCost: { amountFils: 2_000, source: "cash" },
      }),
    );
    expect(deliveryCostApi).not.toHaveBeenCalled();
    /* ثم شاشة الزيادة — من نتيجة الفعل الواحد. */
    await waitFor(() => expect(screen.getByTestId("manage-sale-overpaid")).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["S-OVERPAY-KEPT"].replace("{amount}", "2.000 د"))).toBeTruthy();
    expect(navigate).not.toHaveBeenCalledWith("/");
  });

  it("طلب مستقبلي: الاسم اختياري (ق1) و«جزء» = OP-PREPAYMENT بتاريخ الدفعة", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    /* غدًا: وضع الطلب — سؤال «هل استلمت دفعة؟». */
    fireEvent.click(screen.getByTestId("manage-sale-date-tomorrow"));
    expect(screen.getByText(MANAGE_STRINGS_AR["f.prepayment_q"])).toBeTruthy();
    /* الافتراضي «لا» (#49) — ق1 (27/12/2026): الاسم لم يعد إجبارياً؛
     * «جزء» بلا اسم ينشئ الطلب ثم الدفعة المقدمة وحدها. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-none") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByTestId("manage-sale-money-part"));
    fireEvent.change(screen.getByTestId("manage-sale-part"), { target: { value: "5.000" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(prepayApi).toHaveBeenCalledTimes(1));
    expect(prepayApi).toHaveBeenCalledWith(
      expect.objectContaining({ saleId: "sale-1", amountFils: 5_000, box: "cash" }),
    );
    expect(deliverApi).not.toHaveBeenCalled();
  });

  it("#49 (المرحلة 2-أ): طلب «غداً» بلا لمس سؤال الدفعة — الافتراضي «لا» ويعود «كاملاً» لليوم واليدوي محفوظ", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    /* 1. منتج بسعر و«اليوم»: «المبلغ كاملاً» (P-60 بند 6). */
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    /* 2. «غداً» بلا لمس السؤال: الافتراضي «لا» (ux-final 721/753) — لا
     * يبقى «المبلغ كاملاً» من أثر اليوم فيُسجَّل قبضٌ لم يحصل. */
    fireEvent.click(screen.getByTestId("manage-sale-date-tomorrow"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-none") as HTMLInputElement).checked).toBe(true),
    );
    expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(false);
    /* 3. رجوع إلى «اليوم»: يعود «المبلغ كاملاً». */
    fireEvent.click(screen.getByTestId("manage-sale-date-today"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    /* 4. اختيار «جزء» يدوياً ثم تغيير التاريخ: يبقى «جزء» (اليد الصريحة
     * محفوظة — moneyTouched). */
    fireEvent.click(screen.getByTestId("manage-sale-money-part"));
    fireEvent.click(screen.getByTestId("manage-sale-date-tomorrow"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-part") as HTMLInputElement).checked).toBe(true),
    );
  });

  it("#49 (المرحلة 2-أ): حفظ طلب بكراً بلا لمس الدفعة — لا دفعة مقدمة ولا تحصيل والرصيد لا يتغير", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-sale-date-tomorrow"));
    /* بلا لمس سؤال الدفعة: «لا» — الحفظ ينشئ الطلب وحده. */
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-none") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.change(screen.getByTestId("manage-sale-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(1));
    expect(prepayApi).not.toHaveBeenCalled();
    expect(deliverApi).not.toHaveBeenCalled();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
  });

  it("س3 (29/12/2026): فشل «حفظ وتم التسليم» — لا يبقى شيء محفوظاً والمستخدم على النموذج", async () => {
    /* عدّل بأمر المالك 29/12/2026 (س3): كان الإنشاء ينجح بطلب ثم يفشل
     * التسليم بطلب ثانٍ فيبقى الطلب المحفوظ ويُنقل المستخدم لصفحته؛
     * الآن الفعل واحد — فشله لا يترك بيعاً ولا حركة، والنموذج باقٍ. */
    saveDeliveredApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    /* أمر أساس القالب (البند 2): ضاع الرد فالفحص بالطلب نفسه، ثم لم يعرف
     * بعد — «لم نتأكد بعد. لا تُعد التسجيل.» (لا «لم يُحفظ» حيث لا يُعرف). */
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    expect(screen.getByText(MANAGE_STRINGS_AR["a.check_now"])).toBeTruthy();
    expect(saveDeliveredApi).toHaveBeenCalledTimes(2);
    expect(createApi).not.toHaveBeenCalled();
    expect(deliverApi).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    /* النموذج باقٍ بما كُتب فيه — لا إنشاء إطلاقاً. */
    expect(screen.getByText("منسف")).toBeTruthy();
  });

  it("#46 (المرحلة 2-أ) + البند 2: ضاع رد الدفعة المقدمة بعد الإنشاء — «لم نتأكد بعد»، و«تحقّق الآن» يعيد السلسلة بالرقم نفسه فلا تُحفظ مرتين", async () => {
    /* كان الاختبار يثبت الانتقال إلى صفحة الطلب بنص «انقطع الاتصال» — وهذا
     * يقول إن الخطوة لم تُحفظ حيث لا يُعرف، ويعيدها بمفتاح جديد (مراجعة
     * الـDiff). */
    prepayApi.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    prepayApi.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-sale-date-tomorrow"));
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-none") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByTestId("manage-sale-money-part"));
    fireEvent.change(screen.getByTestId("manage-sale-part"), { target: { value: "5.000" } });
    fireEvent.change(screen.getByTestId("manage-sale-customer"), { target: { value: "سامي" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy(), {
      timeout: 4_000,
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByText(MANAGE_STRINGS_AR["E-OFFLINE"])).toBeNull();
    /* كل إعادة تُرسل الطلبَين بالجسم نفسه (المفتاح نفسه) — لا مفتاح جديد. */
    const firstCreate = JSON.stringify(createApi.mock.calls[0]?.[0]);
    expect(createApi.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(createApi.mock.calls.every(call => JSON.stringify(call[0]) === firstCreate)).toBe(true);
    const firstPrepay = JSON.stringify(prepayApi.mock.calls[0]?.[0]);
    expect(prepayApi.mock.calls.every(call => JSON.stringify(call[0]) === firstPrepay)).toBe(true);
    /* «تحقّق الآن» والخادم يجيب: السلسلة تُكمَل ولا يُقال «غير مكتمل». */
    prepayApi.mockResolvedValue({
      outcome: "applied",
      result: {
        operationId: "op-3",
        kind: "OP-PREPAYMENT",
        effectiveOn: "2026-11-28",
        amountFils: 5_000,
        entryIds: [],
      },
    } as never);
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.check_now"]));
    await waitFor(() => expect(navigate).toHaveBeenCalled(), { timeout: 4_000 });
    expect(JSON.stringify(navigate.mock.calls.at(-1))).not.toContain("incomplete");
  });

  it("#46 (المرحلة 2-أ): رفض مؤكد لتكلفة التوصيل بعد الإنشاء — صفحة الطلب بالخطوة الناقصة وسبب الرفض", async () => {
    deliveryCostApi.mockRejectedValue(
      new ApiError(400, { code: "bad_request", message: "مبلغ غير صالح", details: { code: "E-AMOUNT" } }),
    );
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-sale-show-more"));
    fireEvent.change(screen.getByTestId("manage-sale-delivery"), { target: { value: "2.000" } });
    fireEvent.click(screen.getByTestId("manage-sale-money-none"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_only"]));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        `/manage/sale/sale-1?incomplete=delivery-cost&error=${encodeURIComponent(MANAGE_STRINGS_AR["E-AMOUNT"])}`,
      ),
    );
    expect(createApi).toHaveBeenCalledTimes(1);
  });

  it("#28 (المرحلة 2-أ): «المزيد» بتوصيل وملاحظة وتاريخ وتتبع ثم إغلاقه واحفظ — كلها محفوظة", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    /* افتح «المزيد» واكتب توصيلاً وملاحظة وتاريخ تسجيل والمس مفتاح التتبع.
     * ق3 (27/12/2026): طلب اليوم متتبَّع افتراضياً (>= اليوم) فالمفتاح
     * مشغول — المسه ليطفئه فتُرسل القيمة اليدوية tracked: false. */
    fireEvent.click(screen.getByTestId("manage-sale-show-more"));
    fireEvent.change(screen.getByTestId("manage-sale-delivery"), { target: { value: "2.500" } });
    const trackInput = screen
      .getAllByRole("checkbox")
      .find(input => (input as HTMLInputElement).checked === true) as HTMLInputElement;
    fireEvent.click(trackInput);
    const noteInput = screen.getByTestId("manage-sale-note");
    fireEvent.change(noteInput, { target: { value: "ملاحظة الطلب" } });
    const registeredInput = screen.getByTestId("manage-sale-registered").querySelector("input")!;
    fireEvent.change(registeredInput, { target: { value: "2026-11-20" } });
    /* أغلق «المزيد» ثم احفظ — القيم المكتوبة تُرسل لا تُرمى. سؤال الفلوس
     * «لا» حتى يكون الحفظ وحده (الكامل بدون تسليم = دفعة مقدمة، ليست
     * محل هذا البند). */
    fireEvent.click(screen.getByTestId("manage-sale-show-more"));
    expect(screen.queryByTestId("manage-sale-delivery")).toBeNull();
    fireEvent.click(screen.getByTestId("manage-sale-money-none"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_only"]));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(1));
    expect(createApi).toHaveBeenCalledWith(
      expect.objectContaining({
        tracked: false,
        registeredOn: "2026-11-20",
        note: "ملاحظة الطلب",
      }),
    );
    /* التوصيل حركة مستقلة بعد الإنشاء — بقييمة المكتوبة. */
    await waitFor(() =>
      expect(deliveryCostApi).toHaveBeenCalledWith(
        expect.objectContaining({ saleId: "sale-1", amountFils: 2_500 }),
      ),
    );
    expect(prepayApi).not.toHaveBeenCalled();
    expect(deliverApi).not.toHaveBeenCalled();
  });

  it("#28 (المرحلة 2-أ): توصيل غير صالح ← E-AMOUNT ووقف الحفظ — لا طلب ولا حركة", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-sale-show-more"));
    fireEvent.change(screen.getByTestId("manage-sale-delivery"), { target: { value: "1.2.3" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_only"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["E-AMOUNT"])).toBeTruthy());
    expect(createApi).not.toHaveBeenCalled();
    expect(deliveryCostApi).not.toHaveBeenCalled();
    expect(deliverApi).not.toHaveBeenCalled();
    expect(prepayApi).not.toHaveBeenCalled();
  });

  it("T56: انقطاع الشبكة عند الحفظ — لا يُعرف بعد فلا يُعاد التسجيل، والمسودة باقية", async () => {
    /* عُدّل بأمر أساس القالب (البند 2): نص الحقيقة الجديد بدل E-OFFLINE. */
    createApi.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save_only"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.unconfirmed"])).toBeTruthy());
    expect(deliverApi).not.toHaveBeenCalled();
    expect(prepayApi).not.toHaveBeenCalled();
    /* الحقول مقفلة ما دام الحفظ لم يُحسم — والزر الرئيسي صار «تحقّق الآن». */
    expect(screen.getByText(MANAGE_STRINGS_AR["a.check_now"])).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.save_only"])).toBeNull();
    expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).matches(":disabled")).toBe(
      true,
    );
    /* المسودة باقية: البند لم يُمسح. */
    expect(screen.getByText("منسف")).toBeTruthy();
  });

  it("وضع التعديل (?id=): التاريخ والسعر قابلان للتعديل قبل التسليم والحفظ = /sale-fields", async () => {
    searchValue = "?id=sale-9";
    detailsApi.mockResolvedValue({
      sale: {
        id: "sale-9",
        orderNo: null,
        plannedTimeMinutes: null,
        plannedDurationMinutes: null,
        status: "scheduled",
        customerName: "سامي",
        title: null,
        titleText: "1 × كيك",
        registeredOn: "2026-11-28",
        plannedDeliveryOn: "2026-11-30",
        deliveredOn: null,
        finalPriceFils: 25_000,
        finalPriceText: "25.000 د",
        tracked: true,
        hiddenFromTracker: false,
        note: null,
        prepaymentFils: 0,
        expectedProfitFils: 7_000,
        netSaleRevenueFils: 0,
        fullAmountFils: 25_000,
        paidFils: 0,
        paidOfFils: 25_000,
        customerRefundDueFils: null,
        customerRefundDueText: null,
        lastEditOn: null,
        prepaymentFullFils: 25_000,
        prepaymentFullText: "25.000 د",
        remainingFils: null,
        remainingText: null,
      },
      boxesCount: 2,
      lines: [
        {
          id: "l-1",
          productId: null,
          description: "منسف",
          quantityMilli: 1000,
          unitPriceFils: 25_000,
          unitLabel: "صحن",
          unitCostFils: 18_000,
          components: [],
        },
      ],
      deliveryCosts: [],
      history: [],
    });
    fieldsApi.mockResolvedValue({ sale: {} });
    render(<OpSalePage />);
    await waitFor(() => expect(screen.getByText("منسف")).toBeTruthy());
    /* لا سؤال فلوس في وضع التعديل. */
    expect(screen.queryByText(MANAGE_STRINGS_AR["f.prepayment_q"])).toBeNull();
    expect(screen.queryByText(MANAGE_STRINGS_AR["t.collected_now"])).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() =>
      expect(fieldsApi).toHaveBeenCalledWith(expect.objectContaining({ saleId: "sale-9" })),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/sale/sale-9"));
  });

  it("وضع المطابقة (?recon=1): التاريخ اليوم وزر وحيد والتحصيل الكامل على صندوق الفرق", async () => {
    searchValue = "?recon=1&box=account&amount=53.000%20%D8%AF";
    render(<OpSalePage />);
    /* بيع جديد: تنفتح P-61 أولًا. */
    await pickFirstProduct();
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.today"])).toBeTruthy());
    /* السعر معبّأ بفرق المطابقة والمفتاح تحصيل كامل مقفول. */
    expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("53.000");
    expect(screen.queryByTestId("manage-sale-date-tomorrow")).toBeNull();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    /* س3 (29/12/2026): الفعل الواحد بطلب واحد — التحصيل الكامل على
     * صندوق الفرق داخله. */
    await waitFor(() => expect(saveDeliveredApi).toHaveBeenCalledTimes(1));
    expect(saveDeliveredApi).toHaveBeenCalledWith(
      expect.objectContaining({ collection: { amountFils: 53_000, box: "account" } }),
    );
    expect(deliverApi).not.toHaveBeenCalled();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/reconcile"));
  });

  /* #17 (المرحلة 2-ج): «بانتظار الدفع» يقفل التعديل كما تقفله «مسلَّم»،
   * والملغى (P-60): الاسم وتاريخ التسجيل والملاحظة فقط. */
  function editSaleDetails(status: string) {
    detailsApi.mockResolvedValue({
      sale: {
        id: "sale-9",
        orderNo: null,
        plannedTimeMinutes: null,
        plannedDurationMinutes: null,
        status,
        customerName: "سامي",
        title: null,
        titleText: "1 × كيك",
        registeredOn: "2026-11-28",
        plannedDeliveryOn: "2026-11-30",
        deliveredOn: "2026-11-30",
        finalPriceFils: 25_000,
        finalPriceText: "25.000 د",
        tracked: true,
        hiddenFromTracker: false,
        note: null,
        prepaymentFils: 0,
        expectedProfitFils: 7_000,
        netSaleRevenueFils: 25_000,
        fullAmountFils: 25_000,
        paidFils: 0,
        paidOfFils: 25_000,
        customerRefundDueFils: null,
        customerRefundDueText: null,
        lastEditOn: null,
        prepaymentFullFils: 25_000,
        prepaymentFullText: "25.000 د",
        remainingFils: null,
        remainingText: null,
      },
      boxesCount: 2,
      lines: [
        {
          id: "l-1",
          productId: null,
          description: "منسف",
          quantityMilli: 1000,
          unitPriceFils: 25_000,
          unitLabel: "صحن",
          unitCostFils: 18_000,
          components: [],
        },
      ],
      deliveryCosts: [],
      history: [],
    });
    fieldsApi.mockResolvedValue({ sale: {} });
  }

  it.each([
    ["delivered_unpaid", "بانتظار الدفع"],
    ["completed", "مكتمل"],
  ])("#17: حالة %s مقفولة كما تقفل الشاشة «مسلَّم»", async status => {
    searchValue = "?id=sale-9";
    editSaleDetails(status);
    render(<OpSalePage />);
    await waitFor(() => expect(screen.getByText("منسف")).toBeTruthy());
    /* السعر والتاريخ والبنود كلها مقفولة — كما في «مسلَّم». */
    expect(screen.queryByTestId("manage-sale-final-price")).toBeNull();
    expect(screen.queryByTestId("manage-sale-date-today")).toBeNull();
    expect(screen.queryByTestId("manage-sale-add-line")).toBeNull();
    /* الحفظ لا يرسل إلا حقول P-60 (بلا سعر/تاريخ مخطط/بنود). */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(fieldsApi).toHaveBeenCalledTimes(1));
    const sent = fieldsApi.mock.calls[0][0];
    expect(sent.saleId).toBe("sale-9");
    expect(sent.finalPriceFils).toBeUndefined();
    expect(sent.plannedDeliveryOn).toBeUndefined();
    expect(sent.lines).toBeUndefined();
  });

  it("#17: الملغى يسمح بالاسم وتاريخ التسجيل والملاحظة فقط", async () => {
    searchValue = "?id=sale-9";
    editSaleDetails("cancelled");
    render(<OpSalePage />);
    await waitFor(() => expect(screen.getByText("منسف")).toBeTruthy());
    /* المقفول: السعر والتاريخ المخطط والبنود. */
    expect(screen.queryByTestId("manage-sale-final-price")).toBeNull();
    expect(screen.queryByTestId("manage-sale-date-today")).toBeNull();
    expect(screen.queryByTestId("manage-sale-add-line")).toBeNull();
    /* المتاح: الاسم وتاريخ التسجيل والملاحظة (P-60). */
    fireEvent.change(screen.getByTestId("manage-sale-customer"), { target: { value: "أبو خالد" } });
    fireEvent.click(screen.getByTestId("manage-sale-show-more"));
    const registeredInput = screen.getByTestId("manage-sale-registered").querySelector("input")!;
    fireEvent.change(registeredInput, { target: { value: "2026-11-20" } });
    fireEvent.change(screen.getByTestId("manage-sale-note"), { target: { value: "ملاحظة الملغى" } });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(fieldsApi).toHaveBeenCalledTimes(1));
    expect(fieldsApi.mock.calls[0][0]).toEqual({
      saleId: "sale-9",
      customerName: "أبو خالد",
      /* ق2 (27/12/2026): العنوان دائم الإرسال في التعديل — والفراغ يمسحه. */
      title: null,
      registeredOn: "2026-11-20",
      note: "ملاحظة الملغى",
    });
  });
});

describe("#42 (المرحلة 2-ج) — بيع من الأزرار السريعة بالمالية: العودة إلى المالية", () => {
  it("«حفظ وتم التسليم» من المالية (from): الوجهة المالية لا مشروعي الآن", async () => {
    searchValue = "?from=%2Fmanage%2Ffinance";
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-money-full") as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    /* س3 (29/12/2026): طلب واحد للفعل الواحد. */
    await waitFor(() => expect(saveDeliveredApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/finance"));
  });
});

describe("أمر أساس القالب 2/1/2027 (البند 6 و8): نموذج البيع على القالب المشترك", () => {
  it("سطر الأثر يُطلب بجسم «حفظ وتم التسليم» نفسه ويعرض نص الخادم فوق الزر — ولا يُحسب في الواجهة", async () => {
    effectApi.mockResolvedValue({
      boxes: [
        {
          kind: "cash",
          before: 300_000,
          after: 325_000,
          beforeText: "300.000 د",
          afterText: "325.000 د",
        },
      ],
      netProfit: { before: 0, after: 7_000, beforeText: "0.000 د", afterText: "7.000 د" },
      people: [],
      sales: [
        {
          saleId: "sale-1",
          orderNo: 1001,
          status: { before: "", after: "completed" },
          remaining: { before: null, after: 0, beforeText: null, afterText: "0.000 د" },
        },
      ],
    });
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    /* نص الخادم كما هو (بإخفاء المبالغ عند الحاجة) — فوق الزر الرئيسي.
     * وقفة الأثر 400 مللي بعد آخر تغيّر في الجسم (تعبئة السعر). */
    await waitFor(
      () =>
        expect(screen.getByTestId("manage-effect").textContent).toContain(MANAGE_STRINGS_AR["fx.new_order"]),
      { timeout: 4_000 },
    );
    const effectText = screen.getByTestId("manage-effect").textContent ?? "";
    expect(effectText).toContain(
      MANAGE_STRINGS_AR["fx.box"]
        .replace("{box}", MANAGE_STRINGS_AR["f.cash"])
        .replace("{amount}", "325.000 د"),
    );
    const [kind, body] = effectApi.mock.calls.at(-1)!;
    expect(kind).toBe("sale-deliver");
    expect(body).toMatchObject({
      requestId: expect.any(String),
      finalPriceFils: 25_000,
      tracked: false,
      collection: { amountFils: 25_000, box: "cash" },
    });
    /* الزر الرئيسي واحد، و«حفظ فقط» ثانوي تحته بلا كبسة إضافية. */
    expect(screen.getByTestId("manage-form-main").textContent).toBe(MANAGE_STRINGS_AR["a.deliver_now"]);
    expect(screen.getByTestId("manage-sale-save-only").textContent).toBe(MANAGE_STRINGS_AR["a.save_only"]);
    /* مراجعة الـDiff: كل زر يرى أثره هو — فوق «حفظ فقط» سطر لسلسلته بالخطوات
     * نفسها التي ستُرسل، بعنوان يسمّي الزر. */
    await waitFor(() => expect(effectChainApi).toHaveBeenCalled(), { timeout: 4_000 });
    const saveOnlySteps = effectChainApi.mock.calls.at(-1)![0];
    expect(saveOnlySteps.map(step => step.kind)).toEqual(["sale-create", "prepayment"]);
    expect(screen.getByTestId("manage-effect-secondary-caption").textContent).toBe(
      MANAGE_STRINGS_AR["s.effect_if"].replace("{action}", MANAGE_STRINGS_AR["a.save_only"]),
    );
    expect(screen.getByTestId("manage-effect-secondary").textContent).not.toBe("");
    /* الجسم المُرسل هو نفسه جسم الأثر حرفياً (المفتاح نفسه) — فالأثر هو المحفوظ. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    await waitFor(() => expect(saveDeliveredApi).toHaveBeenCalledTimes(1));
    expect(saveDeliveredApi.mock.calls[0]![0]).toEqual(body);
  });

  it("مراجعة الـDiff: «حفظ فقط» في بيع اليوم يُرسل الخطوات التي عُرض أثرها فوق الزر الثانوي", async () => {
    effectChainApi.mockResolvedValue({
      boxes: [
        { kind: "cash", before: 300_000, after: 305_000, beforeText: "300.000 د", afterText: "305.000 د" },
      ],
      people: [],
      sales: [],
    });
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-sale-money-part"));
    fireEvent.change(screen.getByTestId("manage-sale-part"), { target: { value: "5.000" } });
    fireEvent.change(screen.getByTestId("manage-sale-customer"), { target: { value: "سامي" } });
    await waitFor(() => expect(effectChainApi).toHaveBeenCalled(), { timeout: 4_000 });
    const steps = effectChainApi.mock.calls.at(-1)![0];
    expect(steps.map(step => step.kind)).toEqual(["sale-create", "prepayment"]);
    fireEvent.click(screen.getByTestId("manage-sale-save-only"));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(prepayApi).toHaveBeenCalledTimes(1));
    expect(createApi.mock.calls[0]![0]).toEqual(steps[0]!.body);
    expect(prepayApi.mock.calls[0]![0]).toEqual({ ...steps[1]!.body, saleId: "sale-1" });
    effectChainApi.mockResolvedValue(NO_EFFECT);
  });

  it("الطلب المستقبلي: أثر «حفظ فقط» سلسلة بالخطوات نفسها التي تُرسل، والدفعة والتوصيل تشيران إلى الطلب المنشأ", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-sale-date-tomorrow"));
    fireEvent.click(screen.getByTestId("manage-sale-money-part"));
    fireEvent.change(screen.getByTestId("manage-sale-part"), { target: { value: "5.000" } });
    fireEvent.click(screen.getByTestId("manage-sale-show-more"));
    fireEvent.change(screen.getByTestId("manage-sale-delivery"), { target: { value: "2.500" } });
    await waitFor(() => expect(effectChainApi).toHaveBeenCalled(), { timeout: 4_000 });
    const steps = effectChainApi.mock.calls.at(-1)![0];
    expect(steps.map(step => step.kind)).toEqual(["sale-create", "prepayment", "sale-delivery-cost"]);
    expect(steps[1]!.body).toMatchObject({ amountFils: 5_000, box: "cash", saleId: api.CHAIN_CREATED_SALE });
    expect(steps[2]!.body).toMatchObject({ amountFils: 2_500, saleId: api.CHAIN_CREATED_SALE });
    /* طلب واحد للأثر لا ثلاثة. */
    expect(effectApi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(createApi).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(deliveryCostApi).toHaveBeenCalledWith(expect.objectContaining({ saleId: "sale-1" })),
    );
    /* الأجسام المُرسلة = خطوات الأثر، لا شيء سوى معرّف الطلب بعد إنشائه. */
    expect(createApi.mock.calls[0]![0]).toEqual(steps[0]!.body);
    expect(prepayApi.mock.calls[0]![0]).toEqual({ ...steps[1]!.body, saleId: "sale-1" });
    expect(deliveryCostApi.mock.calls[0]![0]).toEqual({ ...steps[2]!.body, saleId: "sale-1" });
  });

  it("وضع التعديل: أثر sale-update بجسم sale-fields نفسه — الفرق ظاهر قبل الحفظ (ف10)", async () => {
    searchValue = "?id=sale-9";
    detailsApi.mockResolvedValue({
      sale: {
        id: "sale-9",
        orderNo: null,
        plannedTimeMinutes: null,
        plannedDurationMinutes: null,
        status: "scheduled",
        customerName: "سامي",
        title: null,
        titleText: "1 × كيك",
        registeredOn: "2026-11-28",
        plannedDeliveryOn: "2026-11-30",
        deliveredOn: null,
        finalPriceFils: 25_000,
        finalPriceText: "25.000 د",
        tracked: true,
        hiddenFromTracker: false,
        note: null,
        prepaymentFils: 0,
        expectedProfitFils: 7_000,
        netSaleRevenueFils: 0,
        fullAmountFils: 25_000,
        paidFils: 0,
        paidOfFils: 25_000,
        customerRefundDueFils: null,
        customerRefundDueText: null,
        lastEditOn: null,
        prepaymentFullFils: 25_000,
        prepaymentFullText: "25.000 د",
        remainingFils: null,
        remainingText: null,
      },
      boxesCount: 2,
      lines: [
        {
          id: "l-1",
          productId: null,
          description: "منسف",
          quantityMilli: 1000,
          unitPriceFils: 25_000,
          unitLabel: "صحن",
          unitCostFils: 18_000,
          components: [],
        },
      ],
      deliveryCosts: [],
      history: [],
    });
    fieldsApi.mockResolvedValue({ sale: {} });
    render(<OpSalePage />);
    await screen.findByText("منسف");
    fireEvent.change(screen.getByTestId("manage-sale-final-price"), { target: { value: "20.000" } });
    await waitFor(() => expect(effectApi).toHaveBeenCalledWith("sale-update", expect.anything()), {
      timeout: 4_000,
    });
    const [, body] = effectApi.mock.calls.at(-1)!;
    expect(body).toMatchObject({ saleId: "sale-9", plannedDeliveryOn: "2026-11-30", finalPriceFils: 20_000 });
    expect(screen.getByText(MANAGE_STRINGS_AR["q.sale_edit"])).toBeTruthy();
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(fieldsApi).toHaveBeenCalledTimes(1));
    expect(fieldsApi.mock.calls[0]![0]).toEqual(body);
  });

  it("بيع بلا تحصيل وبلا اسم: «أدخل الاسم» عند الحقل الظاهر وحده، بلا إرسال وما كُتب باقٍ", async () => {
    render(<OpSalePage />);
    await pickFirstProduct();
    await waitFor(() =>
      expect((screen.getByTestId("manage-sale-final-price") as HTMLInputElement).value).toBe("25.000"),
    );
    fireEvent.click(screen.getByTestId("manage-sale-money-none"));
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver_now"]));
    /* الحقل كان مخفياً (بيع مدفوع كاملاً) فيظهر مع رسالته عنده مرة واحدة. */
    await waitFor(() => expect(screen.getByTestId("manage-sale-customer")).toBeTruthy());
    expect(screen.getAllByText(MANAGE_STRINGS_AR["E-NAME-REQUIRED"])).toHaveLength(1);
    /* الرسالة داخل حقل الاسم نفسه (بجانب خانته)، لا سطر عام. */
    expect(screen.getByText(MANAGE_STRINGS_AR["E-NAME-REQUIRED"]).closest(".micro-manage-field")).toContain(
      screen.getByTestId("manage-sale-customer"),
    );
    expect(saveDeliveredApi).not.toHaveBeenCalled();
    expect(screen.getByText("منسف")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });
});
