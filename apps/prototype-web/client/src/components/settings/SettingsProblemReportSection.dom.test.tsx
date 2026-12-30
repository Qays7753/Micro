/** @vitest-environment jsdom */
/**
 * أمر «أبلغ عن مشكلة» (30/12/2026) — ب2: سطر الإعدادات وقسم النموذج.
 *
 *  - السطر يظهر للمسجل وحده (الزائر لا يراه) ويفتح النموذج.
 *  - الشاشة المرسلة: قالب الشاشة السابقة إن عُرفت، وإلا فالإعدادات.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NetworkSessionProviderContext } from "@/app/NetworkSessionContext";
import { routeTemplateFor } from "@/application/diagnostics";
import { SettingsProblemReportEntry } from "@/components/settings/SettingsProblemReportEntry";
import {
  problemReportScreenFor,
  SettingsProblemReportSection,
} from "@/components/settings/SettingsProblemReportSection";

const submitMock = vi.hoisted(() => vi.fn());

vi.mock("@/application/diagnostics", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/diagnostics")>();
  return { ...actual, submitProblemReport: submitMock };
});

beforeEach(() => {
  vi.clearAllMocks();
  submitMock.mockResolvedValue({ ok: true });
});

afterEach(cleanup);

describe("ب2: سطر «أبلغ عن مشكلة» في الإعدادات", () => {
  it("الزائر لا يرى السطر — والمسجل يراه ويفتح النموذج", () => {
    const onOpen = vi.fn();
    const { rerender } = render(<SettingsProblemReportEntry onOpen={onOpen} />);
    expect(screen.queryByTestId("settings-problem-report-entry")).toBeNull();
    rerender(
      <NetworkSessionProviderContext.Provider
        value={
          {
            session: { authenticated: true },
            loading: false,
            failed: false,
            refresh: vi.fn(),
            signIn: vi.fn(),
            signOutAndRefresh: vi.fn(),
          } as never
        }
      >
        <SettingsProblemReportEntry onOpen={onOpen} />
      </NetworkSessionProviderContext.Provider>,
    );
    fireEvent.click(screen.getByTestId("settings-problem-report-entry"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("حساب غير مسجل في القشرة: السطر مخفي أيضاً", () => {
    render(
      <NetworkSessionProviderContext.Provider
        value={
          {
            session: { authenticated: false },
            loading: false,
            failed: false,
            refresh: vi.fn(),
            signIn: vi.fn(),
            signOutAndRefresh: vi.fn(),
          } as never
        }
      >
        <SettingsProblemReportEntry onOpen={vi.fn()} />
      </NetworkSessionProviderContext.Provider>,
    );
    expect(screen.queryByTestId("settings-problem-report-entry")).toBeNull();
  });
});

describe("ب2: شاشة البلاغ من الإعدادات", () => {
  it("الشاشة السابقة إن عُرفت تُرسل بقالبها — وإلا فالإعدادات", async () => {
    expect(problemReportScreenFor("/market/listing/123")).toBe(routeTemplateFor("/market/listing/123"));
    expect(problemReportScreenFor("/nope/xyz")).toBe("/settings");
    render(<SettingsProblemReportSection previousScreen="/market/listing/123" />);
    fireEvent.change(screen.getByTestId("problem-report-text"), {
      target: { value: "صفحة الإعلان لا تفتح" },
    });
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(await screen.findByTestId("problem-report-success")).toBeTruthy();
    expect(submitMock).toHaveBeenCalledWith(
      expect.objectContaining({ screen: routeTemplateFor("/market/listing/123") }),
    );
  });

  it("شاشة مجهولة: الشاشة المرسلة هي الإعدادات", async () => {
    render(<SettingsProblemReportSection previousScreen="/nope/xyz" />);
    fireEvent.change(screen.getByTestId("problem-report-text"), {
      target: { value: "مشكلة غريبة" },
    });
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(await screen.findByTestId("problem-report-success")).toBeTruthy();
    expect(submitMock).toHaveBeenCalledWith(expect.objectContaining({ screen: "/settings" }));
  });
});
