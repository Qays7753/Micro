/** @vitest-environment jsdom */
/* أمر ما قبل الإطلاق 6.4 (SYS-90/54/53): مداخل شاشة الإعدادات — صف الأدوات
 * بلا مقعد سادس في الشريط (الرجوع يعود إلى الإعدادات)، وروابط الخصوصية
 * والدعم إلى صفحة الخصوصية الحالية (فيها قسم التواصل) كما قرر المالك.
 * الصفوف داخل الفهرس وحده — تختفي داخل أي مجموعة. */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices, getPrototypeLocalStore } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import Settings from "@/pages/Settings";
import { ThemeProvider } from "@/contexts/ThemeContext";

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
    transfers: undefined,
    dataVersion: 0,
    notifyDataChanged: vi.fn(),
  } as unknown as ReturnType<typeof usePrototypeServices>;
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
  it("صف الأدوات في الفهرس ينقل إلى /tools ورجوعه إلى الإعدادات — بلا مقعد سادس", async () => {
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <Settings />
      </ThemeProvider>,
    );
    const tools = screen.getByTestId("settings-tools-entry");
    expect(tools.textContent).toContain("الأدوات");
    fireEvent.click(tools);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/tools?returnTo=%2Fsettings");
  });

  it("روابط الخصوصية والدعم تنقل إلى صفحة الخصوصية الحالية (SYS-54/SYS-53)", () => {
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <Settings />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByTestId("settings-link-privacy"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/privacy");
    fireEvent.click(screen.getByTestId("settings-link-support"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/privacy");
  });

  it("الصفوف داخل الفهرس وحده — تختفي عند فتح أي مجموعة", async () => {
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <Settings />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByTestId("settings-group-project"));
    expect(screen.queryByTestId("settings-tools-entry")).toBeNull();
    expect(screen.queryByTestId("settings-link-privacy")).toBeNull();
    expect(screen.queryByTestId("settings-link-support")).toBeNull();
    /* والعودة إلى الفهرس تعيدها. */
    fireEvent.click(screen.getByTestId("settings-back-to-index"));
    expect(screen.getByTestId("settings-tools-entry")).toBeTruthy();
  });
});
