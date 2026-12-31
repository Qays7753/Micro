/** @vitest-environment jsdom */
/**
 * أمر ما قبل الإطلاق 3.1 (SYS-09 + امتداده) — رحلة الزائر عبر بوابة
 * ديليفري v2: قراءة الحالة بلا جلسة (الحالة العامة) تفتح البوابة للزائر،
 * فيفتح الدليل وصفحة الدخول بلا error؛ والمفتاح العام المغلق يعطي الزائر
 * الحالة الصادقة «غير مفعّل بعد» (لا error)، وعطل الشبكة يبقى error كما
 * هو (وثّقته حالة الاختبار الثالثة في ملف البوابة الأساسي).
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeliveryV2Gate } from "@/pages/delivery/DeliveryV2Gate";
import { DeliveryDirectoryPage } from "@/pages/delivery/DeliveryDirectoryPage";
import { DirectoryLoginPage } from "@/pages/delivery/QuickProjectPages";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/directory",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetchState: vi.fn(),
  projects: vi.fn(),
  directory: vi.fn(),
  favorite: vi.fn(),
  routeRequest: vi.fn(),
}));

/* المرحلة 1 (M-01 — أمر 25/12/2026): الدليل يستهلك الخطاف القشري —
 * المحاكاة انتقلت إليه (بمحاكاة الخطاف بلا إضعاف توكيدات). */
const sessionMocks = vi.hoisted(() => ({
  state: {
    session: { authenticated: false } as { authenticated: boolean },
    loading: false,
    failed: false,
    refresh: vi.fn(async () => {}),
  },
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryV2State: serviceMocks.fetchState,
    fetchDeliveryV2Projects: serviceMocks.projects,
    fetchDirectory: serviceMocks.directory,
    toggleDirectoryFavorite: serviceMocks.favorite,
    sendRouteRequest: serviceMocks.routeRequest,
  };
});

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionMocks.state,
}));

const PUBLIC_STATE = {
  enabled: true,
  settings: {
    evidenceExpiryWarnDays: 7,
    maxFareMinor: 10_000_000,
    notifyNoReplyHours: 24,
    notificationsRetentionDays: 30,
  },
};

const directoryResult = () => ({
  total: 1,
  levels: [
    {
      level: "line_that_day",
      drivers: [
        {
          driverProfileId: "d1",
          driverNo: 1042,
          displayName: "أحمد الخطيب",
          photoMediaId: null,
          vehicleType: "sedan",
          homeGovernorate: "عمان",
          homeArea: "ماركا",
          effectiveRating: 5,
          ownRating: 0,
          isNewDriver: false,
          completedCount: 12,
          favorite: false,
          isSelf: false,
        },
      ],
    },
  ],
  suspension: { suspended: false, reason: null, suspendedAt: null },
});

beforeEach(() => {
  vi.clearAllMocks();
  sessionMocks.state.session = { authenticated: false };
  sessionMocks.state.loading = false;
  sessionMocks.state.failed = false;
});

afterEach(() => cleanup());

describe("أمر ما قبل الإطلاق 3.1 (SYS-09) — الزائر عبر البوابة", () => {
  it("الزائر يفتح الدليل: الحالة العامة تفتح البوابة والبطاقات تظهر بلا error", async () => {
    serviceMocks.fetchState.mockResolvedValue(PUBLIC_STATE);
    sessionMocks.state.session = { authenticated: false };
    /* رفض مشروعات الزائر (401 بلا جلسة) متوقع ولا يمنع الدليل. */
    serviceMocks.projects.mockRejectedValue(new Error("unauthorized"));
    serviceMocks.directory.mockResolvedValue(directoryResult());
    render(
      <DeliveryV2Gate>
        <DeliveryDirectoryPage />
      </DeliveryV2Gate>,
    );
    await waitFor(() => expect(screen.getByTestId("o01-count").textContent).toBe("1 سائقاً"));
    expect(screen.getByTestId("v01-banner").textContent).toContain("التوصيل لأصحاب المشاريع.");
    expect(screen.getByText("سجّل الدخول")).toBeTruthy();
    /* لا error ولا حالة مغلقة — رحلة الزائر سالمة. */
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    expect(screen.queryByText("التوصيل الجديد غير مفعّل بعد")).toBeNull();
  });

  it("الزائر يفتح صفحة دخول الدليل: تُعرض بلا error ورفض فحص الجلسة لا يكسرها", async () => {
    serviceMocks.fetchState.mockResolvedValue(PUBLIC_STATE);
    serviceMocks.projects.mockRejectedValue(new Error("unauthorized"));
    render(
      <DeliveryV2Gate>
        <DirectoryLoginPage />
      </DeliveryV2Gate>,
    );
    await waitFor(() => expect(screen.getByTestId("v03-login")).toBeTruthy());
    expect(screen.getByText("سجّل الدخول لتحجز")).toBeTruthy();
    expect(screen.getByText("المتابعة بحساب Google")).toBeTruthy();
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    expect(screen.queryByText("التوصيل الجديد غير مفعّل بعد")).toBeNull();
  });

  it("الزائر والمفتاح العام مغلق: الحالة الصادقة «غير مفعّل بعد» — لا error", async () => {
    serviceMocks.fetchState.mockResolvedValue({
      enabled: false,
      settings: PUBLIC_STATE.settings,
    });
    render(
      <DeliveryV2Gate>
        <DirectoryLoginPage />
      </DeliveryV2Gate>,
    );
    await waitFor(() => expect(screen.getByText("التوصيل الجديد غير مفعّل بعد")).toBeTruthy());
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    expect(screen.queryByTestId("v03-login")).toBeNull();
  });
});
