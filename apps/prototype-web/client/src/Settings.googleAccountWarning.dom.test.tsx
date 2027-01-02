/** @vitest-environment jsdom */

/**
 * ش4 acceptance (أمر المالك 31/12/2026 — تنبيه حساب Google، DOC-074): «من
 * يفقد حساب Google يفقد بياناته» — نص واحد من كتالوج النصوص بلا نافذة ولا
 * إشعار، في ثلاثة أماكن:
 *  - Settings.tsx قرب زر «نزّل نسخة من بيانات مشروعك»، والمكان موسوم بمرساة.
 *  - صفحة الحساب قرب «جلسات الأجهزة» مع رابط إلى مكان الزر (المرساة نفسها).
 *  - Privacy.tsx في قسم «الدخول بحساب Google» مع تحديث تاريخ الصفحة.
 * القبول: النص في الأماكن الثلاثة حرفيًا كما في كتالوج pf.*، والرابط يصل
 * إلى الزر (يفتح مجموعة البيانات ويوصِل إلى المرساة)، ولا وعد بالاستعادة
 * (لا «يُرجع» ولا «استعادة» في النص).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices, getPrototypeLocalStore } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import { OwnerProfileService } from "@/application/owner/ownerProfileService";
import Settings from "@/pages/Settings";
import Privacy from "@/pages/Privacy";
import { DeviceSessionsSection } from "@/components/profile/DeviceSessionsSection";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import { t } from "@/application/profile/strings";
import {
  SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR,
  SETTINGS_DOWNLOAD_PROJECT_COPY_HREF,
} from "@/lib/settingsAnchors";

const WARNING =
  "مايكرو مرتبط بحساب Google الذي دخلت به. إن فقدت هذا الحساب فلن تستطيع فتح بياناتك. نزّل نسخة من بيانات مشروعك من وقت إلى آخر، واحفظها خارج هذا الهاتف.";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
  getPrototypeLocalStore: vi.fn(),
}));

vi.mock("wouter", () => ({
  useSearch: () => "",
  useLocation: () => ["/settings", vi.fn()],
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetchManageProject: vi.fn(),
  fetchDeviceSessions: vi.fn(),
  revokeDeviceSession: vi.fn(),
  signOutAllDevices: vi.fn(),
  signOutOtherDevices: vi.fn(),
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return { ...actual, fetchManageProject: serviceMocks.fetchManageProject };
});

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    fetchDeviceSessions: serviceMocks.fetchDeviceSessions,
    revokeDeviceSession: serviceMocks.revokeDeviceSession,
    signOutAllDevices: serviceMocks.signOutAllDevices,
    signOutOtherDevices: serviceMocks.signOutOtherDevices,
  };
});

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const mockedGetStore = vi.mocked(getPrototypeLocalStore);
const NOW = "2026-12-31T09:00:00.000Z";

function buildServices(store: MemoryLocalStore) {
  mockedGetStore.mockReturnValue(store);
  return {
    formDrafts: { clearAll: vi.fn(async () => ({ ok: true })) },
    preferences: new PreferenceService(store, () => NOW),
    profiles: new ProfileService(store, () => NOW),
    /* ف36: الصفحة الواحدة تركّب «بياناتي» أيضًا — خدمة ملف المالك مطلوبة. */
    ownerProfile: new OwnerProfileService(store),
    transfers: undefined,
    dataVersion: 0,
    notifyDataChanged: vi.fn(),
  } as unknown as ReturnType<typeof usePrototypeServices>;
}

function renderSettings() {
  return render(
    <ThemeProvider defaultTheme="system" switchable>
      <MoneyVisibilityProvider>
        <Settings />
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
}

async function openDataSection() {
  renderSettings();
  fireEvent.click(await screen.findByTestId("settings-group-data"));
}

beforeEach(() => {
  const store = new MemoryLocalStore();
  mockedUsePrototypeServices.mockReturnValue(buildServices(store));
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  serviceMocks.fetchManageProject.mockReset();
  serviceMocks.fetchDeviceSessions.mockReset();
  serviceMocks.revokeDeviceSession.mockReset();
  serviceMocks.signOutAllDevices.mockReset();
  serviceMocks.signOutOtherDevices.mockReset();
  window.location.hash = "";
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  cleanup();
  window.location.hash = "";
});

describe("كتالوج pf.* — نص تنبيه حساب Google", () => {
  it("النص في الكتالوج حرفيًا كما في أمر المالك، ولا وعد بالاستعادة", () => {
    expect(t("pf.google_account_warning")).toBe(WARNING);
    expect(t("pf.google_account_download_link")).toBe("نزّل نسخة من بيانات مشروعك");
    expect(/يُرجع|استعادة|استعاد/.test(t("pf.google_account_warning"))).toBe(false);
  });
});

describe("ش4 — Settings: النص قرب زر «نزّل نسخة من بيانات مشروعك»", () => {
  it("النص يظهر تحت الزر مباشرة، والمكان موسوم بمرساة الزر", async () => {
    serviceMocks.fetchManageProject.mockResolvedValue({ projectId: "p1", name: "مشروع النسخة" });
    await openDataSection();
    const button = await screen.findByRole("button", { name: "نزّل نسخة من بيانات مشروعك" });
    const warning = screen.getByText(WARNING);
    /* النص بعد الزر في ترتيب الصفحة، وداخل المرساة نفسها. */
    const anchor = document.getElementById(SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR);
    expect(anchor).not.toBeNull();
    expect(anchor!.contains(button)).toBe(true);
    expect(anchor!.contains(warning)).toBe(true);
    expect(button.compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    /* بلا نافذة ولا إشعار: نص عادي في القسم. */
    expect(warning.closest('[role="dialog"], [role="alert"], [role="status"]')).toBeNull();
    /* لا وعد بالاستعادة في النص ولا في زر النسخ (النصوص القائمة الأخرى في
     * القسم عن «ابدأ من جديد» خارجة عن هذا الاختبار — وهي صادقة أصلاً). */
    expect(warning.textContent).not.toMatch(/يُرجع|استعاد/);
    expect(button.textContent).not.toMatch(/يُرجع|استعاد/);
  });

  it("الرابط يصل إلى الزر: فتح الإعدادات بمرساة الزر يصل إلى القسم ويومض إلى المرساة", async () => {
    serviceMocks.fetchManageProject.mockResolvedValue({ projectId: "p1", name: "مشروع النسخة" });
    window.location.hash = `#${SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR}`;
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    renderSettings();
    const button = await screen.findByRole("button", { name: "نزّل نسخة من بيانات مشروعك" });
    /* ف36: الصفحة الواحدة — قسم البيانات ظاهر بلا فهرس يُفتح، والمرساة تعمل
     * معه (كان الاختبار يتحقق من فتح المجموعة من الفهرس؛ الفهرس أُلغي). */
    expect(screen.getByTestId("settings-group-data")).toBeTruthy();
    expect(button).toBeTruthy();
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    expect(scrolled.mock.instances[0]).toBe(document.getElementById(SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR));
    /* المرساة بلا زر (من لا مشروع له): تبقى المراساة موجودة والفهرس يُفتح بلا خطأ. */
  });

  it("الرابط هدفه مسار الإعدادات بمرساة الزر", () => {
    expect(SETTINGS_DOWNLOAD_PROJECT_COPY_HREF).toBe(`/settings#${SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR}`);
  });
});

describe("ش4 — صفحة الحساب: النص قرب «جلسات الأجهزة» مع رابط إلى مكان الزر", () => {
  it("النص في قسم الجلسات تحت عنوانه، ورابط «نزّل نسخة من بيانات مشروعك» إلى مرساة الزر", async () => {
    serviceMocks.fetchDeviceSessions.mockResolvedValue([]);
    render(<DeviceSessionsSection onSignedOut={vi.fn()} />);
    await screen.findByRole("heading", { level: 2, name: "جلسات الأجهزة" });
    const warning = screen.getByText(WARNING);
    const section = screen.getByTestId("device-sessions");
    expect(section.contains(warning)).toBe(true);
    const link = screen.getByRole("link", { name: "نزّل نسخة من بيانات مشروعك" });
    expect(link.getAttribute("href")).toBe(SETTINGS_DOWNLOAD_PROJECT_COPY_HREF);
    expect(section.contains(link)).toBe(true);
    expect(warning.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("ش4 — Privacy: النص في قسم «الدخول بحساب Google» مع تحديث تاريخ الصفحة", () => {
  /* مركز التحكم (أمر 2/1/2027 — البند 8): تقدّم تاريخ آخر تحديث إلى 2 يناير 2027 مع جملة حذف الحساب الجديدة؛ نص تنبيه Google كما هو. */
  it("النص داخل القسم، وتاريخ آخر تحديث 2 يناير 2027", () => {
    render(<Privacy />);
    const heading = screen.getByRole("heading", { level: 2, name: "الدخول بحساب Google" });
    const warning = screen.getByText(WARNING);
    const section = heading.closest("div")!.parentElement!;
    expect(section.contains(warning)).toBe(true);
    expect(screen.getByText("آخر تحديث: 2 يناير 2027.")).toBeTruthy();
    expect(screen.queryByText("آخر تحديث: 31 ديسمبر 2026.")).toBeNull();
  });
});
