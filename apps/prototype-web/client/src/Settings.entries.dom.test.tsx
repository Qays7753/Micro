/** @vitest-environment jsdom */
/* أمر ما قبل الإطلاق 6.4 (SYS-90/54/53): مداخل شاشة الإعدادات — صف الأدوات
 * بلا مقعد سادس في الشريط (الرجوع يعود إلى الإعدادات)، وروابط الخصوصية
 * والدعم إلى صفحة الخصوصية الحالية (فيها قسم التواصل) كما قرر المالك.
 * ف36 (2/1/2027): الفهرس أُلغي — الصفحة واحدة بأربع مجموعات والأبواب في
 * مجموعة «المساعدة» ظاهرة دائماً. */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices, getPrototypeLocalStore } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import { OwnerProfileService } from "@/application/owner/ownerProfileService";
import Settings from "@/pages/Settings";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";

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

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const mockedGetStore = vi.mocked(getPrototypeLocalStore);
const NOW = "2026-12-23T09:00:00.000Z";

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

async function renderSettings() {
  render(
    <ThemeProvider defaultTheme="system" switchable>
      <MoneyVisibilityProvider>
        <Settings />
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
  /* مزوّد إظهار المبالغ يعرض شاشة تحميل قصيرة قبل الصفحة — ننتظر أول مجموعة. */
  await screen.findByTestId("settings-group-project");
}

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  const store = new MemoryLocalStore();
  mockedUsePrototypeServices.mockReturnValue(buildServices(store));
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  wouterMocks.navigate.mockReset();
});

describe("أمر ما قبل الإطلاق 6.4 — مداخل الإعدادات (الأدوات والخصوصية والدعم)", () => {
  it("صف الأدوات في «المساعدة» ينقل إلى /tools ورجوعه إلى الإعدادات — بلا مقعد سادس", async () => {
    await renderSettings();
    const tools = screen.getByTestId("settings-tools-entry");
    expect(tools.textContent).toContain("الأدوات");
    expect(tools.closest('[data-testid="settings-group-problem"]')).not.toBeNull();
    fireEvent.click(tools);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/tools?returnTo=%2Fsettings");
  });

  it("روابط الخصوصية والدعم تنقل إلى صفحة الخصوصية الحالية (SYS-54/SYS-53)", async () => {
    await renderSettings();
    fireEvent.click(screen.getByTestId("settings-link-privacy"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/privacy");
    fireEvent.click(screen.getByTestId("settings-link-support"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/privacy");
  });

  it("ف36: لا فهرس بعد اليوم — المجموعات الأربع وأبوابها ظاهرة معًا في الصفحة الواحدة بلا ضغط", async () => {
    await renderSettings();
    for (const group of [
      "settings-group-project",
      "settings-group-usage",
      "settings-group-assistant",
      "settings-group-problem",
    ]) {
      expect(screen.getByTestId(group), group).toBeTruthy();
    }
    /* الأبواب لم تعد تختفي داخل مجموعة — كانت تختفي عند فتح أي مجموعة في الفهرس القديم. */
    expect(screen.getByTestId("settings-tools-entry")).toBeTruthy();
    expect(screen.getByTestId("settings-link-privacy")).toBeTruthy();
    expect(screen.getByTestId("settings-link-support")).toBeTruthy();
    expect(screen.queryByTestId("settings-back-to-index")).toBeNull();
  });
});
