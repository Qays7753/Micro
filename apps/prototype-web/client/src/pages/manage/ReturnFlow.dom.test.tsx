/** @vitest-environment jsdom */

/*
 * أمر «راجع فلوسك» 29/12/2026 (ر6): صفحات العودة الثلاث صارت تحويلات
 * لحظية (replace) إلى شاشة المراجعة الواحدة /manage/review — فما بقي
 * هنا من اختبارات الصفحات القديمة سوى القبول الجديد نفسه: الروابط
 * الثلاثة تصل إلى المراجعة، بلا طلبات سيرفر من الصفحات القديمة.
 * حالات الصفحات التي ما زالت صحيحة نُقلت إلى اختبار الشاشة الجديدة
 * (MoneyReviewPage.dom.test.tsx)، وإعدادات P-11 بقيت هنا كما هي.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Router, Switch } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import SettingsPage from "@/pages/manage/SettingsPage";
import ReturnOrdersPage from "@/pages/manage/ReturnOrdersPage";
import ReturnBalancesPage from "@/pages/manage/ReturnBalancesPage";
import ReturnConfirmPage from "@/pages/manage/ReturnConfirmPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";

const navigate = vi.fn();
/** موضع واجهة الإعدادات قابع لكل اختبار (P-11 يقرأ الموضع لا يغيّره). */
let locationValue = "/manage/settings";
vi.mock("wouter", async importOriginal => {
  /* تعطيل جزئي: Redirect وRouter وRoute وSwitch حقيقيون — اختبار
   * التحويل يمشي على موجّه الذاكرة الحقيقي لا على كعب. */
  const actual = await importOriginal<typeof import("wouter")>();
  return { ...actual, useLocation: () => [locationValue, navigate] };
});
vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageProject: vi.fn(),
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchManageSaleRows: vi.fn(),
    renameProject: vi.fn(),
    collectPayment: vi.fn(),
    payDebt: vi.fn(),
  };
});

const projectApi = vi.mocked(api.fetchManageProject);
const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));
const rowsApi = vi.mocked(api.fetchManageSaleRows);
const renameApi = vi.mocked(api.renameProject);
const collectApi = vi.mocked(api.collectPayment);
const payApi = vi.mocked(api.payDebt);

/** موجّه ذاكرة حقيقي بأسعار الموجّه: أثر التحويل يظهر في سجل
 *  memory.history (replace يستبدل المدخل الأخير فلا يزيد السجل). */
function renderRedirectFlow(path: string) {
  const memory = memoryLocation({ path, record: true });
  render(
    <Router hook={memory.hook}>
      <Switch>
        <Route path="/manage/return/orders" component={ReturnOrdersPage} />
        <Route path="/manage/return/balances" component={ReturnBalancesPage} />
        <Route path="/manage/return/confirm" component={ReturnConfirmPage} />
        <Route path="/manage/review">صفحة-المراجعة</Route>
      </Switch>
    </Router>,
  );
  return memory;
}

beforeEach(() => {
  navigate.mockReset();
  projectApi.mockReset();
  figuresApi.mockReset();
  rowsApi.mockReset();
  renameApi.mockReset();
  collectApi.mockReset();
  payApi.mockReset();
  locationValue = "/manage/settings";
});

afterEach(cleanup);

describe("M5.2 — P-11 الإعدادات (R-17)", () => {
  it("يعرض الاسم الحالي معبّى و«حفظ» يعيد التسمية ثم يعود", async () => {
    projectApi.mockResolvedValue({ projectId: "p1", name: "الاسم القديم", openAbsence: null });
    renameApi.mockResolvedValue({ projectId: "p1", name: "الاسم الجديد" });
    render(<SettingsPage />);
    const field = (await screen.findByTestId("manage-settings-name")) as HTMLInputElement;
    expect(field.value).toBe("الاسم القديم");
    fireEvent.change(field, { target: { value: "الاسم الجديد" } });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    await waitFor(() => expect(renameApi).toHaveBeenCalledWith("الاسم الجديد"));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
  });

  it("اسم فارغ: E-NAME-REQUIRED تحت الحقل ولا نداء", async () => {
    projectApi.mockResolvedValue({ projectId: "p1", name: "س", openAbsence: null });
    render(<SettingsPage />);
    const field = (await screen.findByTestId("manage-settings-name")) as HTMLInputElement;
    fireEvent.change(field, { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.save"] }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(MANAGE_STRINGS_AR["E-NAME-REQUIRED"]);
    expect(renameApi).not.toHaveBeenCalled();
  });

  it("تدقيق (§1.2 — فئة L10): «رجوع» يخرج لـP-10 بلا إعادة تسمية — الحفظ لم يكن المخرج الوحيد", async () => {
    projectApi.mockResolvedValue({ projectId: "p1", name: "الاسم القديم", openAbsence: null });
    render(<SettingsPage />);
    await screen.findByTestId("manage-settings-name");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.back"] }));
    expect(navigate).toHaveBeenCalledWith("/");
    expect(renameApi).not.toHaveBeenCalled();
  });
});

describe("ر6 (أمر «راجع فلوسك» 29/12/2026) — الروابط القديمة تصل إلى المراجعة", () => {
  it.each(["/manage/return/orders", "/manage/return/balances", "/manage/return/confirm"])(
    "%s ← تحويل لحظي إلى /manage/review بreplace بلا طلبات سيرفر",
    async path => {
      const memory = renderRedirectFlow(path);
      /* التحويل استبدال (replace) لا دفع (push): مدخل البداية نفسه يُستبدل
       * فيبقى سجل الموجّه بطول 1 — لو كان push لصار 2. */
      await waitFor(() => expect(memory.history).toEqual(["/manage/review"]));
      /* المراجعة معروضة فعلاً (الموجّه وصل الشاشة لا مجرد تغيير العنوان)،
       * والقبول: لا طلبات سيرفر من الصفحات القديمة — تحويلات صرفة. */
      expect(screen.getByText("صفحة-المراجعة")).toBeTruthy();
      expect(projectApi).not.toHaveBeenCalled();
      expect(figuresApi).not.toHaveBeenCalled();
      expect(rowsApi).not.toHaveBeenCalled();
      expect(collectApi).not.toHaveBeenCalled();
      expect(payApi).not.toHaveBeenCalled();
    },
  );
});
