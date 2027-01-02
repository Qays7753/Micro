/** @vitest-environment jsdom */

/*
 * أمر «راجع فلوسك» 29/12/2026 (ر6): صفحات العودة الثلاث صارت تحويلات
 * لحظية (replace) إلى شاشة المراجعة الواحدة /manage/review — فما بقي
 * هنا من اختبارات الصفحات القديمة سوى القبول الجديد نفسه: الروابط
 * الثلاثة تصل إلى المراجعة، بلا طلبات سيرفر من الصفحات القديمة.
 * حالات الصفحات التي ما زالت صحيحة نُقلت إلى اختبار الشاشة الجديدة
 * (MoneyReviewPage.dom.test.tsx)، وإعدادات P-11 بقيت هنا كما هي.
 *
 * ف36 (أمر «أقسام خارج نماذج المال» 2/1/2027): صفحة إعدادات مانج القديمة
 * (/manage/settings) صارت تحويلاً إلى صفحة الإعدادات الواحدة (/settings)،
 * وفيها محرر الاسم نفسه للمسجَّل (اسم الخادم). قبول P-11 نفسه يُفحص هناك:
 * الاسم الحالي معبّى، والحفظ يعيد التسمية على الخادم، والاسم الفارغ مرفوض
 * بلا نداء، والرجوع بلا تسمية.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Router, Switch } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import ManageSettingsRedirect from "@/pages/manage/SettingsPage";
import ProfileRedirect from "@/pages/Profile";
import SettingsPage from "@/pages/Settings";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import { getPrototypeLocalStore, usePrototypeServices } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import { OwnerProfileService } from "@/application/owner/ownerProfileService";
import { manageErrorText } from "@/application/manage/presentation";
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
  return { ...actual, useLocation: () => [locationValue, navigate], useSearch: () => "", useParams: () => ({}) };
});
/* ف36: جلسة مسجَّل له مشروع على الخادم — الاسم المعروض هو اسم الخادم. */
const sessionState = vi.hoisted(() => ({
  loading: false,
  failed: false,
  session: {
    authenticated: true,
    identity: { email: "owner@example.com", displayName: "مالك" },
    project: { name: "الاسم القديم", manageReady: true },
  },
  refresh: vi.fn(async () => undefined),
  signIn: vi.fn(),
  signOutAndRefresh: vi.fn(),
}));
vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: () => sessionState }));
vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
  getPrototypeLocalStore: vi.fn(),
}));
vi.mocked(getPrototypeLocalStore).mockReturnValue(new MemoryLocalStore());
vi.mocked(usePrototypeServices).mockReturnValue({
  formDrafts: { clearAll: vi.fn(async () => ({ ok: true })) },
  preferences: new PreferenceService(new MemoryLocalStore()),
  profiles: new ProfileService(new MemoryLocalStore()),
  ownerProfile: new OwnerProfileService(new MemoryLocalStore()),
  transfers: undefined,
  dataVersion: 0,
  notifyDataChanged: vi.fn(),
} as unknown as ReturnType<typeof usePrototypeServices>);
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
  sessionState.session.project = { name: "الاسم القديم", manageReady: true };
  /* لا مشروع مانج على الخادم في هذه الاختبارات (زر نسخة الخادم لا يظهر). */
  projectApi.mockRejectedValue(new Error("not_found"));
  /* صفحة الإعدادات الواحدة تركّب أقسام الحساب التي تقرأ من الشبكة — رد
   * محايد لكل طلب (لا مشروع مانج، لا جلسات) كما في اختباراتها. */
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ error: { code: "not_found", message: "غير موجود" } }), { status: 404 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

/** صفحة الإعدادات الواحدة كما تُركَّب داخل القشرة (المزوّدان كما في التطبيق). */
async function renderSettingsPage() {
  render(
    <ThemeProvider defaultTheme="system" switchable>
      <MoneyVisibilityProvider>
        <SettingsPage />
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
  await screen.findByTestId("settings-page");
}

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

describe("M5.2 — P-11 الإعدادات (R-17) في صفحة الإعدادات الواحدة", () => {
  it("يعرض الاسم الحالي (اسم الخادم) و«حفظ الاسم» يعيد التسمية على الخادم ويبقى في الإعدادات", async () => {
    renameApi.mockResolvedValue({ projectId: "p1", name: "الاسم الجديد" });
    await renderSettingsPage();
    expect((await screen.findByTestId("project-name-value")).textContent).toBe("الاسم القديم");
    fireEvent.click(screen.getByRole("button", { name: "عدّل اسم المشروع" }));
    const field = screen.getByTestId("project-name-input") as HTMLInputElement;
    expect(field.value).toBe("الاسم القديم");
    fireEvent.change(field, { target: { value: "  الاسم الجديد  " } });
    fireEvent.click(screen.getByRole("button", { name: "احفظ الاسم" }));
    await waitFor(() => expect(renameApi).toHaveBeenCalledWith("الاسم الجديد"));
    /* بعد الحفظ: الإعدادات (المرجع ف36) — الاسم الجديد ظاهر، والجلسة تُحدَّث. */
    await waitFor(() => expect(screen.getByTestId("project-name-value").textContent).toBe("الاسم الجديد"));
    expect(sessionState.refresh).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("اسم فارغ: الخطأ تحت الحقل بلا نداء للخادم", async () => {
    await renderSettingsPage();
    fireEvent.click(await screen.findByRole("button", { name: "عدّل اسم المشروع" }));
    const field = screen.getByTestId("project-name-input") as HTMLInputElement;
    fireEvent.change(field, { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: "احفظ الاسم" }));
    const error = await screen.findByText("اسم المشروع: اكتب اسم مشروعك، أو ألغِ التعديل.");
    expect(error.textContent).toContain("اسم المشروع: اكتب اسم مشروعك، أو ألغِ التعديل.");
    expect(renameApi).not.toHaveBeenCalled();
  });

  it("فشل الحفظ على الخادم: نص خطأ مانج القائم تحت المحرر، والاسم المعروض لم يتغير", async () => {
    const offline = new TypeError("Failed to fetch");
    renameApi.mockRejectedValue(offline);
    await renderSettingsPage();
    fireEvent.click(await screen.findByRole("button", { name: "عدّل اسم المشروع" }));
    fireEvent.change(screen.getByTestId("project-name-input"), { target: { value: "الاسم الجديد" } });
    sessionState.refresh.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "احفظ الاسم" }));
    await waitFor(() =>
      expect(screen.getByTestId("rename-failed-note").textContent).toBe(manageErrorText(offline)),
    );
    /* المحرر مفتوح والاسم المكتوب باقٍ — لا يُقال إن شيئاً حُفظ. */
    expect((screen.getByTestId("project-name-input") as HTMLInputElement).value).toBe("الاسم الجديد");
    expect(screen.queryByTestId("project-name-value")).toBeNull();
    expect(sessionState.refresh).not.toHaveBeenCalled();
  });

  it("تدقيق (§1.2 — فئة L10): «رجوع» يخرج للبداية بلا إعادة تسمية — الحفظ لم يكن المخرج الوحيد", async () => {
    await renderSettingsPage();
    fireEvent.click(screen.getByRole("button", { name: /الرئيسية|رجوع/ }));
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
