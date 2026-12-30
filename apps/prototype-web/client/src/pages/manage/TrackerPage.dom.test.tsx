/** @vitest-environment jsdom */

/*
 * M5.3 (UX P-20 «متتبّع الطلبات» + الكونسبت §11): الحالات الحرفية —
 * الافتراضي تقويم وذكر آخر وضع، شريط الأسبوع من الأحد (R-5) بعنوان الشهر
 * بصيغة R-21 مع منتقي التاريخ، زر «اليوم» بشرطه، النقطة تحت الأيام ذات
 * الطلبات، الملغى يبقى ظاهرًا بتاريخ تسليمه المخطط، المسلَّم بتاريخه الفعلي،
 * المخفي والمضاف لاحقًا خارجها، وضع القائمة (المتأخرة أولًا ثم التواريخ
 * تصاعديًا بلا تكرار)، والفراغات الحرفية.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TrackerPage from "@/pages/manage/TrackerPage";
import { ApiError } from "@/application/network";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";
import type { SaleRow } from "@/application/manage/api";

const navigate = vi.fn();
let search = "";
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/tracker", navigate],
  useSearch: () => search,
}));

/* #26/#27 (المرحلة 2-أ): الصفحة تستدعي refresh عند 401 فتظهر بوابة الدخول
 * الموجودة — مقبوض هنا للتوكيد على الاستدعاء في اختبارات 401. */
const refreshSession = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    loading: false,
    failed: false,
    session: { authenticated: true },
    refresh: refreshSession,
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  }),
}));
vi.mock("@/application/time", () => ({
  todayInAmman: () => "2026-11-29",
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageSaleRows: vi.fn(),
  };
});

const rowsApi = vi.mocked(api.fetchManageSaleRows);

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
    orderNo: null,
    lineDescriptions: [],
    ...overrides,
  };
}

beforeEach(() => {
  search = "";
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe("M5.3 — P-20 المتتبّع: التقويم", () => {
  it("يفتح على التقويم افتراضيًا: عنوان الشهر R-21 وشريط الأسبوع من الأحد وزر «اليوم» مخفي عند اكتماله", async () => {
    rowsApi.mockResolvedValue({ sales: [] });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_orders_day"])).toBeTruthy());
    /* عنوان الشهر بصيغة R-21 — يتبع الأسبوع المعروض (تدقيق L5): اليوم
     * أحد 29/11/2026 فالشريط 29/11..5/12 يمتد على شهرين، ووسطه (2/12)
     * شهرَ الأغلبية — العنوان «12/2026» لا شهر اليوم المختار. */
    expect(screen.getByText("12/2026")).toBeTruthy();
    /* الأسبوع يبدأ بالأحد 2026-11-29 (اليوم أحد) — اليوم الأول 29. */
    expect(screen.getByText("29")).toBeTruthy();
    /* اليوم ظاهر ومختار: زر «اليوم» لا يظهر (شرط ظهوره). */
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.today"])).toBeNull();
  });

  it("زر «اليوم» يظهر عند اختيار يوم آخر ويعيد إليه", async () => {
    rowsApi.mockResolvedValue({ sales: [] });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("12/2026")).toBeTruthy());
    /* سهم الأسبوع التالي: اليوم لم يعد ظاهرًا — الزر يظهر. */
    fireEvent.click(screen.getByLabelText(MANAGE_STRINGS_AR["a.next"]));
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["a.today"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.today"]));
    await waitFor(() => expect(screen.queryByText(MANAGE_STRINGS_AR["a.today"])).toBeNull());
    /* العودة لأسبوع اليوم (29/11..5/12): العنوان شهر الأغلبية ثانية. */
    expect(screen.getByText("12/2026")).toBeTruthy();
  });

  it("نقطة تحت كل يوم ذي طلبات؛ طلبات اليوم المختار صفوف C-09", async () => {
    rowsApi.mockResolvedValue({
      sales: [saleRow(), saleRow({ id: "s2", customerName: "سلمى", plannedDeliveryOn: "2026-11-30" })],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    /* يومان بطلبات: نقطتان — تحت 29 و30. */
    const dots = document.querySelectorAll(".micro-manage-week__dot");
    expect(dots).toHaveLength(2);
    expect(screen.getByText("مقلوبة")).toBeTruthy();
    expect(screen.queryByText("سلمى")).toBeNull();
    /* كبسة يوم الغد (30): تظهر طلباته. */
    fireEvent.click(screen.getByText("30"));
    await waitFor(() => expect(screen.getByText("سلمى")).toBeTruthy());
    expect(screen.queryByText("أبو أحمد")).toBeNull();
  });

  it("مؤشر «المدفوع…» بصفوف C-09 هنا بثلاث منازل (قرار المالك AQ-1 — R-20): كل قائمة خارج «مشروعي الآن»", async () => {
    rowsApi.mockResolvedValue({ sales: [saleRow()] });
    render(<TrackerPage />);
    /* P-20 (كما P-12 وغيرها خارج P-10): نصا المؤشر جاهزان من الخادم
     * بصيغة التقرير — ٣ منازل دائمًا؛ «مشروعي الآن» وحده المدوّر. */
    await waitFor(() => expect(screen.getByText(/المدفوع 10\.000 د من 36\.000 د/)).toBeTruthy());
    expect(screen.queryByText(/المدفوع 10 د من 36 د/)).toBeNull();
  });

  it("الملغى يبقى ظاهرًا بتاريخ تسليمه المخطط (§11: لا حذف تلقائي)؛ المخفي خارج القائمة", async () => {
    rowsApi.mockResolvedValue({
      sales: [
        saleRow({ id: "s-cancel", status: "cancelled", customerName: "ملغى عميل" }),
        saleRow({ id: "s-hidden", hiddenFromTracker: true, customerName: "مخفي عميل" }),
        saleRow({ id: "s-untracked", tracked: false, customerName: "غير متتبع" }),
      ],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("ملغى عميل")).toBeTruthy());
    expect(screen.queryByText("مخفي عميل")).toBeNull();
    expect(screen.queryByText("غير متتبع")).toBeNull();
  });

  it("المسلَّم يعرض بتاريخ تسليمه الفعلي لا المخطط", async () => {
    rowsApi.mockResolvedValue({
      sales: [
        saleRow({
          id: "s-delivered",
          status: "completed",
          customerName: "مسلَّم عميل",
          plannedDeliveryOn: "2026-11-25",
          deliveredOn: "2026-11-29",
        }),
      ],
    });
    render(<TrackerPage />);
    /* اليوم المختار 29 (تاريخ التسليم الفعلي) — الطلب تحته لا تحت 25. */
    await waitFor(() => expect(screen.getByText("مسلَّم عميل")).toBeTruthy());
    expect(document.querySelectorAll(".micro-manage-week__dot")).toHaveLength(1);
  });

  it("معامل ?day= يفتح التقويم على يومه (وصول «عرض الكل» من P-10)", async () => {
    search = "?day=2026-12-02";
    rowsApi.mockResolvedValue({
      sales: [saleRow({ id: "s-far", plannedDeliveryOn: "2026-12-02", customerName: "بعيد عميل" })],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("12/2026")).toBeTruthy());
    await waitFor(() => expect(screen.getByText("بعيد عميل")).toBeTruthy());
  });

  it("#42 (المرحلة 2-ج): تسليم وتحصيل الصف يحملان from = الطلبات بيومها ووضعها", async () => {
    search = "?day=2026-12-02&mode=list";
    rowsApi.mockResolvedValue({
      sales: [
        saleRow({
          id: "s-del",
          status: "scheduled",
          plannedDeliveryOn: "2026-12-02",
          customerName: "مجدول عميل",
        }),
        saleRow({
          id: "s-pay",
          status: "delivered_unpaid",
          deliveredOn: "2026-12-01",
          customerName: "بانتظار عميل",
        }),
      ],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("مجدول عميل")).toBeTruthy());
    /* «تم التسليم» ← نموذج التسليم وعودته إلى الطلبات بنفس اليوم والوضع. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.deliver"]));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/deliver/s-del?from=${encodeURIComponent("/manage/tracker?day=2026-12-02&mode=list")}`,
    );
    /* «تحصيل» للمسلَّم غير المدفوع ← نموذج التحصيل وعودته كذلك. */
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.collect_now"]));
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/collect?sale=s-pay&from=${encodeURIComponent("/manage/tracker?day=2026-12-02&mode=list")}`,
    );
  });
});

describe("M5.3 — P-20 المتتبّع: القائمة والوضع", () => {
  it("يذكر آخر اختيار (قائمة) ويفتح على المتأخرة أولًا ثم التواريخ تصاعديًا بلا تكرار", async () => {
    search = "?mode=list";
    rowsApi.mockResolvedValue({
      sales: [
        saleRow({
          id: "s-late",
          status: "overdue",
          plannedDeliveryOn: "2026-11-20",
          customerName: "متأخر عميل",
        }),
        saleRow({ id: "s-today", customerName: "اليوم عميل" }),
        saleRow({ id: "s-tomorrow", plannedDeliveryOn: "2026-11-30", customerName: "الغد عميل" }),
      ],
    });
    const { unmount } = render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.overdue_orders"])).toBeTruthy());
    /* المتأخرة مجموعة أولى مثبتة. */
    expect(screen.getByText("متأخر عميل")).toBeTruthy();
    /* مجموعات التواريخ بعدها: اليوم ثم الغد (تصاعديًا). */
    const groups = [...document.querySelectorAll(".micro-manage-section__title")].map(
      node => node.textContent,
    );
    expect(groups[0]).toBe(MANAGE_STRINGS_AR["s.overdue_orders"]);
    expect(groups[1]).toBe("29/11/2026");
    expect(groups[2]).toBe("30/11/2026");
    /* المتأخر لا يتكرر داخل مجموعات التاريخ. */
    expect(groups.filter(g => g === "20/11/2026")).toHaveLength(0);
    unmount();

    /* الذاكرة: بلا معامل — يفتح على القائمة (آخر اختيار). */
    search = "";
    rowsApi.mockResolvedValue({ sales: [] });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_tracker"])).toBeTruthy());
  });

  it("القائمة الفارغة كلها: النص الحرفي للكتالوج", async () => {
    search = "?mode=list";
    rowsApi.mockResolvedValue({ sales: [] });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_tracker"])).toBeTruthy());
  });

  it("زر الصف حسب الحالة: «تم التسليم» للمجدول/المتأخر و«تحصيل» للمسلَّم غير المدفوع", async () => {
    rowsApi.mockResolvedValue({
      sales: [
        saleRow({ id: "s-ovd", status: "overdue", customerName: "متأخر عميل" }),
        saleRow({ id: "s-dup", status: "delivered_unpaid", customerName: "بانتظار عميل" }),
      ],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("متأخر عميل")).toBeTruthy());
    expect(screen.getAllByText(MANAGE_STRINGS_AR["a.deliver"])).toHaveLength(1);
    expect(screen.getAllByText(MANAGE_STRINGS_AR["a.collect_now"])).toHaveLength(1);
  });

  it("الرأس: «منتجاتي» و«طلب جديد» بوجهتيهما القانونية", async () => {
    rowsApi.mockResolvedValue({ sales: [] });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["s.tracker"])).toBeTruthy());
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["s.products"]));
    expect(navigate).toHaveBeenCalledWith("/manage/products");
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["t.new_order"]));
    /* #42 (المرحلة 2-ج): طلب جديد من المتتبّع يحمل from = الطلبات (وبمعاملات
     * يومها ووضعها إن وُجدت) فبعد الحفظ يعود إليها. */
    expect(navigate).toHaveBeenCalledWith(
      `/manage/op/sale?from=${encodeURIComponent(`/manage/tracker${search}`)}`,
    );
  });
});

describe("#26/#27 (المرحلة 2-أ) — أخطاء التحميل في المتتبّع", () => {
  it("انقطاع النت: E-OFFLINE مع زر إعادة المحاولة — لا فراغاً", async () => {
    rowsApi.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<TrackerPage />);
    expect(await screen.findByText(MANAGE_STRINGS_AR["E-OFFLINE"])).toBeTruthy();
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.retry"] })).toBeTruthy();
    expect(screen.queryByText(MANAGE_STRINGS_AR["e.empty_orders_day"])).toBeNull();
    expect(screen.queryByText(MANAGE_STRINGS_AR["e.empty_tracker"])).toBeNull();
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("إعادة المحاولة تعيد التحميل وتنجح فتُعرض الطلبات", async () => {
    rowsApi.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    rowsApi.mockResolvedValueOnce({ sales: [saleRow()] });
    render(<TrackerPage />);
    const retry = await screen.findByRole("button", { name: MANAGE_STRINGS_AR["a.retry"] });
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
  });

  it("خطأ 500: رسالة خطأ بلا انتقال", async () => {
    rowsApi.mockRejectedValueOnce(
      new ApiError(500, { code: "internal_error", message: "حدث خطأ غير متوقع — سُجل بلا أي بيانات خاصة." }),
    );
    render(<TrackerPage />);
    expect(await screen.findByText("حدث خطأ غير متوقع — سُجل بلا أي بيانات خاصة.")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("401: استدعاء refresh (شاشة الدخول الموجودة) — لا انتقال إلى البداية", async () => {
    rowsApi.mockRejectedValueOnce(
      new ApiError(401, { code: "unauthorized", message: "هذا الجزء يحتاج تسجيل الدخول." }),
    );
    render(<TrackerPage />);
    await waitFor(() => expect(refreshSession).toHaveBeenCalled());
    expect(navigate).not.toHaveBeenCalledWith("/manage/start");
  });

  it("404 manage_v2_project: صفحة البداية", async () => {
    rowsApi.mockRejectedValueOnce(
      new ApiError(404, {
        code: "not_found",
        message: "العنصر غير موجود أو غير متاح لحسابك.",
        details: { surface: "manage_v2_project" },
      }),
    );
    render(<TrackerPage />);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/start"));
  });
});

describe("أمر «البحث داخل الصفحات» ش2 — بحث «طلباتي»", () => {
  const SEARCH = "manage-tracker-search";

  function typeSearch(text: string): void {
    fireEvent.change(screen.getByTestId(SEARCH), { target: { value: text } });
  }

  it("طلب بعد أسبوعين يظهر بالبحث وأنت على اليوم: قائمة واحدة بصف OrderRow نفسه وزره وتاريخه، مكان التقويم", async () => {
    /* الوضع تقويماً صراحةً: آخر اختيار متغير على مستوى الوحدة يذكره اختبار سابق. */
    search = "?mode=calendar";
    rowsApi.mockResolvedValue({
      sales: [
        saleRow(),
        saleRow({ id: "s2", customerName: "سلمى", titleText: "كرسي", plannedDeliveryOn: "2026-12-13" }),
      ],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    expect(document.querySelector(".micro-manage-week")).not.toBeNull();
    typeSearch("سلمى");
    /* التقويم مكانه النتائج، والطلب البعيد ظاهر بتاريخه. */
    expect(document.querySelector(".micro-manage-week")).toBeNull();
    expect(screen.getByText("سلمى")).toBeTruthy();
    expect(screen.getByText("13/12/2026")).toBeTruthy();
    expect(screen.queryByText("أبو أحمد")).toBeNull();
    /* صف C-09 نفسه: زرّه السياقي («تم التسليم» للمجدول) وزر حجز التوصيل. */
    expect(screen.getByText(MANAGE_STRINGS_AR["a.deliver"])).toBeTruthy();
    expect(screen.getByTestId("tracker-book-delivery")).toBeTruthy();
  });

  it("المسح يعيد التقويم على اليوم المختار نفسه", async () => {
    search = "?day=2026-12-02&mode=calendar";
    rowsApi.mockResolvedValue({
      sales: [saleRow(), saleRow({ id: "s2", customerName: "سلمى", plannedDeliveryOn: "2026-12-13" })],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByTestId(SEARCH)).toBeTruthy());
    /* اليوم المختار 02/12 بلا طلبات فيه: نص الفراغ الحرفي كما كان. */
    expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_orders_day"])).toBeTruthy();
    typeSearch("سلمى");
    expect(document.querySelector(".micro-manage-week")).toBeNull();
    expect(screen.queryByText(MANAGE_STRINGS_AR["e.empty_orders_day"])).toBeNull();
    typeSearch("");
    await waitFor(() => expect(document.querySelector(".micro-manage-week")).not.toBeNull());
    /* اليوم المختار 02/12 كما كان، والعرض كما كان. */
    expect(document.querySelector(".micro-manage-week__day--selected")?.textContent).toBe("02");
    expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_orders_day"])).toBeTruthy();
  });

  it("طلب مخفي من المتتبّع لا يظهر في البحث؛ ولا نتائج ← «لا توجد نتائج»", async () => {
    rowsApi.mockResolvedValue({
      sales: [
        saleRow(),
        saleRow({ id: "s-hidden", hiddenFromTracker: true, customerName: "مخفي عميل" }),
        saleRow({ id: "s-untracked", tracked: false, customerName: "خارج المتتبع" }),
      ],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("أبو أحمد")).toBeTruthy());
    typeSearch("مخفي");
    expect(screen.queryByText("مخفي عميل")).toBeNull();
    expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeTruthy();
    typeSearch("خارج");
    expect(screen.queryByText("خارج المتتبع")).toBeNull();
    expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_search"])).toBeTruthy();
  });

  it("يبحث اسم الزبون وبنود الطلب ورقم الطلب؛ وكلمتان بأي ترتيب", async () => {
    rowsApi.mockResolvedValue({
      sales: [
        saleRow({ id: "s1", customerName: "أحمد فاطمة", lineDescriptions: ["طاولة خشب"], orderNo: 1012 }),
        saleRow({ id: "s2", customerName: "سامي", lineDescriptions: ["كرسي"], orderNo: 1013 }),
      ],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText("أحمد فاطمة")).toBeTruthy());
    /* تطبيع العربية في الاسم. */
    typeSearch("فاطمه");
    expect(screen.queryByText("سامي")).toBeNull();
    expect(screen.getByText("أحمد فاطمة")).toBeTruthy();
    /* بند الطلب. */
    typeSearch("خشب");
    expect(screen.getByText("أحمد فاطمة")).toBeTruthy();
    expect(screen.queryByText("سامي")).toBeNull();
    /* رقم الطلب بالأرقام العربية (١٠١٣ يحوي ١٣). */
    typeSearch("١٠١٣");
    expect(screen.getByText("سامي")).toBeTruthy();
    expect(screen.queryByText("أحمد فاطمة")).toBeNull();
    /* كلمتان بترتيب معكوس: البند ثم الاسم. */
    typeSearch("خشب احمد");
    expect(screen.getByText("أحمد فاطمة")).toBeTruthy();
    expect(screen.queryByText("سامي")).toBeNull();
    /* نص من مسافات: كل الطلبات الظاهرة كما بلا بحث. */
    typeSearch("   ");
    expect(screen.getByText("أحمد فاطمة")).toBeTruthy();
    expect(screen.getByText("سامي")).toBeTruthy();
  });

  it("الحقل مخفي حين لا يوجد أي طلب ظاهر، ونص البحث في ذاكرة الصفحة وحدها (لا في الرابط)", async () => {
    search = "?mode=calendar";
    rowsApi.mockResolvedValue({ sales: [] });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByText(MANAGE_STRINGS_AR["e.empty_orders_day"])).toBeTruthy());
    expect(screen.queryByTestId(SEARCH)).toBeNull();

    cleanup();
    search = "?mode=calendar";
    rowsApi.mockResolvedValue({ sales: [saleRow(), saleRow({ id: "s2", customerName: "سلمى" })] });
    const navigationsBefore = navigate.mock.calls.length;
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByTestId(SEARCH)).toBeTruthy());
    typeSearch("سلمى");
    await new Promise(resolve => setTimeout(resolve, 350));
    /* لا تنقل ولا وصل: نص البحث قد يكون اسم زبون فلا يُكتب في الرابط. */
    expect(navigate.mock.calls.length).toBe(navigationsBefore);
    expect(screen.getByText("سلمى")).toBeTruthy();
  });
});

describe("أمر «البحث داخل الصفحات» ش4 — سلوك الحقل المشترك في «طلباتي»", () => {
  it("زر «امسح البحث» يعيد التقويم، وrole=status يعلن عدد النتائج، ومفتاح البحث لا يرسل نموذجاً", async () => {
    search = "?mode=calendar";
    rowsApi.mockResolvedValue({
      sales: [saleRow(), saleRow({ id: "s2", customerName: "سلمى", plannedDeliveryOn: "2026-12-13" })],
    });
    render(<TrackerPage />);
    await waitFor(() => expect(screen.getByTestId("manage-tracker-search")).toBeTruthy());
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(screen.getByTestId("manage-tracker-search"), { target: { value: "سلمى" } });
    expect(screen.getByRole("status").textContent).toBe("عدد النتائج: 1");
    /* مفتاح البحث: الحدث ممنوع الافتراضي (لا إرسال نموذج) ويُفقد التركيز. */
    const input = screen.getByTestId("manage-tracker-search") as HTMLInputElement;
    input.focus();
    expect(fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 })).toBe(false);
    expect(document.activeElement).not.toBe(input);
    /* زر المسح: النتائج تختفي والتقويم يعيد بطبعه واليوم المختار. */
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.clear_search"] }));
    expect((screen.getByTestId("manage-tracker-search") as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector(".micro-manage-week")).not.toBeNull();
    expect(screen.getByText("أبو أحمد")).toBeTruthy();
  });
});
