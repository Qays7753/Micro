/** @vitest-environment jsdom */
/* أمر ما قبل الإطلاق 6.5 (SYS-58/49/92): عنوان الصفحة من مصدر واحد —
 * الصفحة المعرّفة تسجل ملكية عنوان مسارها فلا تكتب القشرة فوقه، وتعود
 * للتسمية الكنونية متى لا مالك للمسار الجديد؛ وجملة حفظ البيانات حسب
 * السياق (مشروع مانج محلي؛ الحساب والسوق والتوصيل سحابية) في ملاحظة
 * قائمة الشعار على الترويسة. */
import React, { useEffect } from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { MicroAppShell } from "@/components/layout/MicroAppShell";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { claimPageTitle, getNavigationLabel, storageTruthNoteFor } from "@/app/navigation";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));
const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const mockedUseNetworkSession = vi.mocked(useNetworkSession);

const wouterMocks = vi.hoisted(() => ({
  location: "/market/saved",
}));
vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, vi.fn()],
  useParams: () => ({}),
  useSearch: () => "",
}));

beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

function mockShellContexts() {
  mockedUsePrototypeServices.mockReturnValue({
    ownerProfile: { read: async () => ({ ok: true, value: null }) },
    profiles: { load: async () => ({ ok: true, value: null }) },
    preferences: {
      load: async () => ({ ok: true, preference: { theme: "light" } }),
      save: async () => ({ ok: true }),
      readInstallBannerDismissal: async () => ({ ok: true, value: true }),
      saveInstallBannerDismissal: async () => ({ ok: true }),
    },
    dataVersion: 0,
  } as unknown as ReturnType<typeof usePrototypeServices>);
  mockedUseNetworkSession.mockReturnValue({
    session: { authenticated: true },
    loading: false,
    failed: false,
    refresh: async () => undefined,
    signIn: () => undefined,
    signOutAndRefresh: async () => undefined,
  } as unknown as ReturnType<typeof useNetworkSession>);
}

/* صفحة معرّفة تسجل ملكية عنوانها في أثر التحميل — مثل صفحات السوق
 * المحوّلة (نمط MarketSaved الحي). */
function ClaimingPage() {
  useEffect(() => {
    claimPageTitle("/market/saved", "عنوان الصفحة المعرّفة");
  }, []);
  return <p>سطح الاختبار</p>;
}

afterEach(() => {
  cleanup();
  wouterMocks.location = "/market/saved";
  document.title = "";
});

describe("أمر ما قبل الإطلاق 6.5 — عنوان الصفحة من مصدر واحد (SYS-58)", () => {
  it("الصفحة المعرّفة تملك عنوان مسارها — القشرة لا تكتب فوقه", () => {
    mockShellContexts();
    wouterMocks.location = "/market/saved";
    render(
      <ThemeProvider>
        <MicroAppShell>{<ClaimingPage />}</MicroAppShell>
      </ThemeProvider>,
    );
    /* أثر الصفحة (الابن) يسبق أثر القشرة (الأب) — الملكية تحمي العنوان. */
    expect(document.title).toBe("عنوان الصفحة المعرّفة");
  });

  it("بلا مالك: القشرة تعود للتسمية الكنونية للمسار الجديد", () => {
    mockShellContexts();
    wouterMocks.location = "/market";
    const { rerender } = render(
      <ThemeProvider>
        <MicroAppShell>{<p>سطح بلا عنوان</p>}</MicroAppShell>
      </ThemeProvider>,
    );
    expect(document.title).toBe(getNavigationLabel("/market"));
    /* ومسار مركز إشعارات المالك: «الإشعارات» للمستخدم (لا «بانتظارك»). */
    wouterMocks.location = "/notifications";
    rerender(
      <ThemeProvider>
        <MicroAppShell>{<p>سطح بلا عنوان</p>}</MicroAppShell>
      </ThemeProvider>,
    );
    expect(document.title).toBe("الإشعارات");
    /* ومسار مانج: تسمية كنونية كما كانت. */
    wouterMocks.location = "/manage/products";
    rerender(
      <ThemeProvider>
        <MicroAppShell>{<p>سطح بلا عنوان</p>}</MicroAppShell>
      </ThemeProvider>,
    );
    expect(document.title).toBe(getNavigationLabel("/manage/products"));
  });

  it("جملة حفظ البيانات حسب السياق في ملاحظة قائمة الشعار (SYS-49/92 + M-07 — بيانات مانج المالية على الخادم)", () => {
    expect(storageTruthNoteFor("/manage/products")).toBe(
      "بيانات مشروعك المالية محفوظة في حسابك على خادم Micro. محفوظات الحاسبة تبقى على هذا الجهاز.",
    );
    expect(storageTruthNoteFor("/market")).toBe(
      "حسابك والسوق والتوصيل سحابية — وبيانات مشروعك المالية في حسابك على خادم Micro.",
    );
    expect(storageTruthNoteFor("/profile")).toBe(
      "حسابك والسوق والتوصيل سحابية — وبيانات مشروعك المالية في حسابك على خادم Micro.",
    );
    /* وتُعرض فعلًا داخل القائمة على ترويسة سياق سحابي. */
    mockShellContexts();
    wouterMocks.location = "/market";
    const { container } = render(
      <ThemeProvider>
        <MicroAppShell>{<p>سطح الاختبار</p>}</MicroAppShell>
      </ThemeProvider>,
    );
    fireEvent.click(container.querySelector(".micro-logo-button") as HTMLButtonElement);
    const note = container.querySelector(".micro-logo-menu-note");
    expect(note?.textContent).toBe(
      "حسابك والسوق والتوصيل سحابية — وبيانات مشروعك المالية في حسابك على خادم Micro.",
    );
  });
});
