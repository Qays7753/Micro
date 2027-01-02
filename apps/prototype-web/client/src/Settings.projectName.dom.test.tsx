/** @vitest-environment jsdom */
/*
 * M5.2 — P-11 الإعدادات (R-17) بعد ف36 (أمر «أقسام خارج نماذج المال»
 * 2/1/2027): صفحة إعدادات مانج القديمة (/manage/settings) صارت تحويلاً إلى
 * صفحة الإعدادات الواحدة (/settings)، وفيها محرر الاسم نفسه للمسجَّل —
 * اسم الخادم هو الظاهر، والحفظ يعيد التسمية على الخادم. قبول P-11 نفسه:
 * الاسم الحالي معبّى، والحفظ يعيد التسمية، والاسم الفارغ مرفوض بلا نداء،
 * والرجوع بلا تسمية. (نُقل من ReturnFlow.dom.test.tsx.)
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "@/pages/Settings";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import { getPrototypeLocalStore, usePrototypeServices } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import { OwnerProfileService } from "@/application/owner/ownerProfileService";
import { manageErrorText } from "@/application/manage/presentation";
import * as api from "@/application/manage/api";

const navigate = vi.fn();
let locationValue = "/settings";
vi.mock("wouter", async importOriginal => {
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
  return { ...actual, fetchManageProject: vi.fn(), renameProject: vi.fn() };
});
const projectApi = vi.mocked(api.fetchManageProject);
const renameApi = vi.mocked(api.renameProject);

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

const NOW = "2027-01-02T09:00:00.000Z";

beforeEach(() => {
  navigate.mockReset();
  projectApi.mockReset();
  renameApi.mockReset();
  locationValue = "/settings";
  sessionState.session.project = { name: "الاسم القديم", manageReady: true };
  /* لا مشروع مانج على الخادم في هذه الاختبارات (زر نسخة الخادم لا يظهر). */
  projectApi.mockRejectedValue(new Error("not_found"));
  /* صفحة الإعدادات الواحدة تركّب أقسام الحساب التي تقرأ من الشبكة — رد
   * محايد لكل طلب (لا جلسات) كما في اختباراتها. */
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: "not_found", message: "غير موجود" } }), { status: 404 }),
    ),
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
