/** @vitest-environment jsdom */
/*
 * ف36 (أمر «أقسام خارج نماذج المال» 2/1/2027) — صفحة الإعدادات الواحدة.
 *
 * القبول من الأمر:
 *  - اختبار يمرّ على كل خيار في جدول الخيارات (سجل العمل) ويفتحه: كل خيار
 *    ظاهر في مجموعته دون فهرس يُفتح، وخيارات الصفحة التقنية في صفحتها.
 *  - اختبار للاسم الواحد: للمسجَّل اسم مشروعه على الخادم هو الاسم الظاهر
 *    في الإعدادات، ولا يظهر اسم محلي ثانٍ.
 *  - الروابط القديمة (/manage/settings و/profile) تصل إلى الصفحة — في
 *    ReturnFlow.dom.test.tsx.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPrototypeLocalStore, usePrototypeServices } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import { OwnerProfileService } from "@/application/owner/ownerProfileService";
import * as manageApi from "@/application/manage/api";
import Settings from "@/pages/Settings";
import SettingsTechnicalPage from "@/pages/SettingsTechnicalPage";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import { NetworkSessionProviderContext } from "@/app/NetworkSessionContext";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
  getPrototypeLocalStore: vi.fn(),
}));

const wouterMocks = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("wouter", () => ({
  useSearch: () => "",
  useLocation: () => ["/settings", wouterMocks.navigate],
  useParams: () => ({}),
}));

/* جلسة مسجَّل له مشروع على الخادم اسمه «ورشة الخادم» — والمحلي اسمه آخر. */
const sessionState = vi.hoisted(() => ({
  loading: false,
  failed: false,
  session: {
    authenticated: true,
    identity: { email: "owner@example.com", displayName: "مالك" },
    project: { name: "ورشة الخادم", manageReady: true },
  },
  refresh: vi.fn(async () => undefined),
  signIn: vi.fn(),
  signOutAndRefresh: vi.fn(),
}));
vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: () => sessionState }));
vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return { ...actual, fetchManageProject: vi.fn() };
});

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const mockedGetStore = vi.mocked(getPrototypeLocalStore);
const NOW = "2027-01-02T09:00:00.000Z";

/* مزوّد الجلسة القشري — «أبلغ عن مشكلة» يقرأ منه مباشرة (للمسجَّل وحده). */
const shellSession = { ...sessionState, session: sessionState.session };
let store: MemoryLocalStore;
function useServices() {
  mockedGetStore.mockReturnValue(store);
  mockedUsePrototypeServices.mockReturnValue({
    formDrafts: { clearAll: vi.fn(async () => ({ ok: true })) },
    preferences: new PreferenceService(store, () => NOW),
    profiles: new ProfileService(store, () => NOW),
    ownerProfile: new OwnerProfileService(store),
    transfers: undefined,
    dataVersion: 0,
    notifyDataChanged: vi.fn(),
  } as unknown as ReturnType<typeof usePrototypeServices>);
}

async function renderSettings() {
  render(
    <ThemeProvider defaultTheme="system" switchable>
      <MoneyVisibilityProvider>
        <NetworkSessionProviderContext.Provider value={shellSession as never}>
          <Settings />
        </NetworkSessionProviderContext.Provider>
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
  await screen.findByTestId("settings-page");
}

type Option = {
  option: string;
  group:
    "settings-group-project" | "settings-group-usage" | "settings-group-assistant" | "settings-group-problem";
  open: () => HTMLElement;
};

/* جدول الخيارات في صفحة الإعدادات — كل سطر: الخيار، مجموعته، وكيف يُفتح. */
const SETTINGS_OPTIONS: readonly Option[] = [
  {
    option: "اسم المشروع (تعديل)",
    group: "settings-group-project",
    open: () => screen.getByRole("button", { name: "عدّل اسم المشروع" }),
  },
  {
    option: "ما يقدّمه مشروعك",
    group: "settings-group-project",
    open: () => screen.getByRole("heading", { name: "ما يقدّمه مشروعك غالبًا؟" }),
  },
  {
    option: "طريقة العمل",
    group: "settings-group-project",
    open: () => screen.getByRole("heading", { name: "ما العامل الأهم في عملك؟" }),
  },
  {
    option: "النسخ الاحتياطي والاستعادة",
    group: "settings-group-project",
    open: () => screen.getByRole("heading", { name: "النسخ الاحتياطي والاستعادة" }),
  },
  {
    option: "نزّل نسخة من بيانات مشروعك (الخادم)",
    group: "settings-group-project",
    open: () => screen.getByRole("button", { name: "نزّل نسخة من بيانات مشروعك" }),
  },
  {
    option: "استرجاع المشروع من نسخة",
    group: "settings-group-project",
    open: () => screen.getByTestId("project-restore-row"),
  },
  {
    option: "ابدأ من جديد (مسح بيانات المشروع)",
    group: "settings-group-project",
    open: () => screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }),
  },
  {
    option: "إخفاء المبالغ",
    group: "settings-group-usage",
    open: () =>
      within(screen.getByLabelText("إخفاء المبالغ")).getByRole("heading", { name: "إخفاء المبالغ" }),
  },
  {
    option: "المظهر",
    group: "settings-group-usage",
    open: () => within(screen.getByLabelText("إعدادات المظهر")).getByRole("button"),
  },
  {
    option: "بياناتك الشخصية (اسمك وبريدك)",
    group: "settings-group-usage",
    open: () => screen.getByRole("button", { name: "عدّل ملفك" }),
  },
  {
    option: "حذف الحساب",
    group: "settings-group-usage",
    open: () => screen.getByTestId("micro-account-bridge"),
  },
  {
    option: "التفاصيل التقنية (صفحة داخلية)",
    group: "settings-group-usage",
    open: () => screen.getByTestId("settings-technical-entry"),
  },
  {
    option: "المساعد الذكي",
    group: "settings-group-assistant",
    open: () => screen.getByTestId("settings-assistant"),
  },
  {
    option: "أبلغ عن مشكلة",
    group: "settings-group-problem",
    open: () => screen.getByTestId("settings-problem-report-entry"),
  },
  {
    option: "الأدوات",
    group: "settings-group-problem",
    open: () => screen.getByTestId("settings-tools-entry"),
  },
  {
    option: "سياسة الخصوصية",
    group: "settings-group-problem",
    open: () => screen.getByTestId("settings-link-privacy"),
  },
  {
    option: "الدعم",
    group: "settings-group-problem",
    open: () => screen.getByTestId("settings-link-support"),
  },
];

/* خيارات الصفحة التقنية الداخلية (/settings/technical). */
const TECHNICAL_OPTIONS: readonly { option: string; open: () => HTMLElement }[] = [
  {
    option: "مكان حفظ البيانات",
    open: () =>
      screen.getByText(
        "تُفقد البيانات المحفوظة على الجهاز عند مسح بيانات المتصفح. احفظ نسخة منها قبل تغيير الهاتف.",
      ),
  },
  { option: "معرّف المالك المحلي", open: () => screen.getByTestId("settings-technical-owner-id") },
  { option: "معرّف المشروع المحلي", open: () => screen.getByTestId("settings-technical-project-id") },
  { option: "جلسات الأجهزة", open: () => screen.getByTestId("device-sessions") },
  { option: "سجل الأمان", open: () => screen.getByRole("heading", { name: "سجل الأمان" }) },
];

beforeEach(async () => {
  store = new MemoryLocalStore();
  useServices();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  /* رد محايد لكل طلب شبكة من أقسام الحساب (لا جلسات ولا مشروع مانج). */
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: "not_found", message: "غير موجود" } }), { status: 404 }),
    ),
  );
  /* للمسجَّل مشروع مانج على الخادم — فيظهر زر نسخة الخادم. */
  vi.mocked(manageApi.fetchManageProject).mockResolvedValue({
    projectId: "p1",
    name: "ورشة الخادم",
    openAbsence: null,
  });
  await new ProfileService(store, () => NOW).create("ورشة محلية");
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  wouterMocks.navigate.mockReset();
});

describe("ف36 — صفحة الإعدادات الواحدة: كل خيار في الجدول ظاهر في مجموعته بلا فهرس", () => {
  it("المجموعات الأربع بترتيب المرجع: مشروعي، بياناتي، المساعد، المساعدة", async () => {
    await renderSettings();
    const titles = [
      "settings-group-project",
      "settings-group-usage",
      "settings-group-assistant",
      "settings-group-problem",
    ];
    const groups = titles.map(id => screen.getByTestId(id));
    for (let index = 1; index < groups.length; index += 1) {
      expect(
        groups[index - 1]!.compareDocumentPosition(groups[index]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(groups.map(group => group.querySelector("h2")?.textContent)).toEqual([
      "مشروعي",
      "بياناتي",
      "المساعد",
      "المساعدة",
    ]);
    /* لا فهرس ولا زر «كل الإعدادات» بعد اليوم. */
    expect(screen.queryByTestId("settings-back-to-index")).toBeNull();
  });

  it.each(SETTINGS_OPTIONS)("الخيار «$option» يُفتح في مجموعته دون فهرس", async option => {
    await renderSettings();
    const element = option.open();
    expect(element.closest(`[data-testid="${option.group}"]`), option.group).not.toBeNull();
  });

  it("كل خيار صفحة الإعدادات في الجدول مغطى (لا خيار بلا مجموعة)", () => {
    for (const option of SETTINGS_OPTIONS) {
      expect([
        "settings-group-project",
        "settings-group-usage",
        "settings-group-assistant",
        "settings-group-problem",
      ]).toContain(option.group);
    }
  });

  it.each(TECHNICAL_OPTIONS)("الخيار التقني «$option» يُفتح في الصفحة التقنية الداخلية", async option => {
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <SettingsTechnicalPage />
      </ThemeProvider>,
    );
    await waitFor(() => expect(option.open()).toBeTruthy());
    expect(screen.getByRole("button", { name: /الإعدادات/ })).toBeTruthy();
  });

  it("مدخل التفاصيل التقنية ينقل إلى /settings/technical، والأدوات إلى أدواتها برجوع إلى الإعدادات", async () => {
    await renderSettings();
    fireEvent.click(screen.getByTestId("settings-technical-entry"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/settings/technical");
    fireEvent.click(screen.getByTestId("settings-tools-entry"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/tools?returnTo=%2Fsettings");
  });
});

describe("ف36 — اسم مشروع واحد", () => {
  it("للمسجَّل: الاسم الظاهر في الإعدادات هو اسم الخادم، ولا يظهر الاسم المحلي ولا معرّفه في الصفحة", async () => {
    await renderSettings();
    expect((await screen.findByTestId("project-name-value")).textContent).toBe("ورشة الخادم");
    expect(screen.queryByText("ورشة محلية")).toBeNull();
    expect(screen.queryByText("معرّف المشروع المحلي")).toBeNull();
    expect(screen.queryByText("معرّف المالك المحلي")).toBeNull();
    /* الاسم نفسه في سطر المشروع داخل «بياناتي» — لا اسم ثانٍ. */
    expect(screen.getByText(/مشروعك: ورشة الخادم/)).toBeTruthy();
    /* الاسم المجرد يظهر مرة واحدة (في «مشروعي»)، وسطر المشروع في «بياناتي» بالاسم نفسه. */
    expect(screen.getAllByText("ورشة الخادم")).toHaveLength(1);
    expect(screen.getAllByText(/ورشة الخادم/).map(node => node.textContent)).toEqual([
      "ورشة الخادم",
      "مشروعك: ورشة الخادم",
    ]);
  });

  it("لغير المسجَّل: الاسم المحلي هو الظاهر في «مشروعي»، ومعرّفاته في الصفحة التقنية", async () => {
    sessionState.session = { authenticated: false } as typeof sessionState.session;
    try {
      await renderSettings();
      expect((await screen.findByTestId("project-name-value")).textContent).toBe("ورشة محلية");
      expect(screen.getByText("معرّف المشروع المحلي")).toBeTruthy();
    } finally {
      sessionState.session = {
        authenticated: true,
        identity: { email: "owner@example.com", displayName: "مالك" },
        project: { name: "ورشة الخادم", manageReady: true },
      };
    }
  });
});
