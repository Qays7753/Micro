/** @vitest-environment jsdom */

/*
 * أمر «راجع فلوسك» 29/12/2026 (ر6): صفحات العودة الثلاث صارت تحويلات
 * لحظية (replace) إلى شاشة المراجعة الواحدة /manage/review — فما بقي
 * هنا من اختبارات الصفحات القديمة سوى القبول الجديد نفسه: الروابط
 * الثلاثة تصل إلى المراجعة، بلا طلبات سيرفر من الصفحات القديمة.
 * حالات الصفحات التي ما زالت صحيحة نُقلت إلى اختبار الشاشة الجديدة
 * (MoneyReviewPage.dom.test.tsx)، وإعدادات P-11 انتقلت إلى صفحة الإعدادات
 * الواحدة (الفقرة التالية).
 *
 * ف36 (أمر «أقسام خارج نماذج المال» 2/1/2027): صفحة إعدادات مانج القديمة
 * (/manage/settings) صارت تحويلاً إلى صفحة الإعدادات الواحدة (/settings)،
 * وفيها محرر الاسم نفسه للمسجَّل (اسم الخادم). قبول P-11 نفسه انتقل إلى
 * Settings.projectName.dom.test.tsx هناك (قاعدة lint تمنع مخزن الذاكرة تحت
 * pages/): الاسم الحالي معبّى، والحفظ يعيد التسمية على الخادم، والاسم
 * الفارغ مرفوض بلا نداء، والرجوع بلا تسمية.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Router, Switch } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import ManageSettingsRedirect from "@/pages/manage/SettingsPage";
import ProfileRedirect from "@/pages/Profile";
import ReturnOrdersPage from "@/pages/manage/ReturnOrdersPage";
import ReturnBalancesPage from "@/pages/manage/ReturnBalancesPage";
import ReturnConfirmPage from "@/pages/manage/ReturnConfirmPage";
import * as api from "@/application/manage/api";

const navigate = vi.fn();
/** موضع واجهة الإعدادات قابع لكل اختبار (P-11 يقرأ الموضع لا يغيّره). */
let locationValue = "/settings";
vi.mock("wouter", async importOriginal => {
  /* تعطيل جزئي: Redirect وRouter وRoute وSwitch حقيقيون — اختبار
   * التحويل يمشي على موجّه الذاكرة الحقيقي لا على كعب. */
  const actual = await importOriginal<typeof import("wouter")>();
  return {
    ...actual,
    useLocation: () => [locationValue, navigate],
    useSearch: () => "",
    useParams: () => ({}),
  };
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
  locationValue = "/settings";
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("ف36 — الروابط القديمة تصل إلى صفحة الإعدادات الواحدة", () => {
  it.each([
    ["/manage/settings", "manage-settings-redirect"],
    ["/profile", "profile-redirect"],
  ])("%s ← تحويل لحظي إلى /settings بreplace", async path => {
    const memory = memoryLocation({ path, record: true });
    render(
      <Router hook={memory.hook}>
        <Switch>
          <Route path="/manage/settings" component={ManageSettingsRedirect} />
          <Route path="/profile" component={ProfileRedirect} />
          <Route path="/settings">صفحة-الإعدادات</Route>
        </Switch>
      </Router>,
    );
    await waitFor(() => expect(memory.history).toEqual(["/settings"]));
    expect(screen.getByText("صفحة-الإعدادات")).toBeTruthy();
    /* تحويل صرف: لا طلبات سيرفر ولا كتابة. */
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
