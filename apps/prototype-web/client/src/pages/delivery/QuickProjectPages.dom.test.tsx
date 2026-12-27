/** @vitest-environment jsdom */
/**
 * V-04 «مشروع جديد بسرعة» + V-03 «بوابة الدخول» (خطة التسليم 3ب).
 * A-15 «إيقاف المشروع»: حُذفت شاشته المستقلة (M-17، أمر 26/12/2026 —
 * كانت تسرد مشاريع المدير نفسه فتفرغ دائماً) وانتقل اختباره
 * المعدّل إلى AdminProjectSuspend.dom.test.tsx في موقعه الجديد داخل
 * شاشة المشروع الإدارية.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DirectoryLoginPage, QuickProjectPage } from "@/pages/delivery/QuickProjectPages";
import { useNetworkSession } from "@/app/useNetworkSession";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/quick-project?driver=d1",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  create: vi.fn(),
  projects: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    createDeliveryV2Project: serviceMocks.create,
    fetchDeliveryV2Projects: serviceMocks.projects,
  };
});

/* مراجعة الكود على PR #479 (الخطأ 5): الصفحة تستدعي refresh من
 * useNetworkSession بعد نجاح الإنشاء وقبل الانتقال — المحاكاة تحمل حالة
 * React فتُظهر الجلسة المشروع عند refresh كما يفعل الخطاف الحقيقي. */
const sessionMocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  resetStore: () => {},
}));

vi.mock("@/app/useNetworkSession", async () => {
  const React = await import("react");
  /* مخزن مشترك بuseSyncExternalStore — كل مستهلك (الصفحة والمسبر) يرى
   * الجلسة نفسها كما يفعل الخطاف الحقيقي فوق مزوّد القشرة. */
  let session: { authenticated: boolean; project?: { id: string; name: string; manageReady: boolean } } = {
    authenticated: true,
  };
  sessionMocks.resetStore = () => {
    session = { authenticated: true };
    emit();
  };
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  return {
    useNetworkSession: () => {
      const current = React.useSyncExternalStore(
        (listener: () => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        () => session,
      );
      const refresh = React.useCallback(async () => {
        sessionMocks.refresh();
        session = { ...current, project: { id: "p1", name: "ورشتي", manageReady: false } };
        emit();
      }, [current]);
      return {
        session: current,
        refresh,
        loading: false,
        failed: false,
        signIn: () => undefined,
        signOutAndRefresh: async () => undefined,
      };
    },
  };
});

/** مستهلك session.project كصفحات الحساب والحجوزات — يبرهن ظهور المشروع
 * في الجلسة بعد الإنشاء بلا إعادة تحميل. */
function SessionProjectProbe() {
  const { session } = useNetworkSession();
  return <p data-testid="r479-session-project">{session.project?.name ?? "لا مشروع"}</p>;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionMocks.resetStore();
  window.history.pushState({}, "", "/v2/quick-project?driver=d1");
});

afterEach(() => cleanup());

describe("V-04 مشروع جديد بسرعة", () => {
  it("الاسم القصير يرفض بـ«اكتب اسم المشروع.» قبل أي نداء للخادم", async () => {
    render(<QuickProjectPage />);
    await waitFor(() => expect(screen.getByTestId("v04-quick-project")).toBeTruthy());
    fireEvent.change(screen.getByTestId("v04-name"), { target: { value: "و" } });
    fireEvent.click(screen.getByTestId("v04-create"));
    await waitFor(() => expect(screen.getByText("اكتب اسم المشروع.")).toBeTruthy());
    expect(serviceMocks.create).not.toHaveBeenCalled();
  });

  it("الإنشاء يفتح نموذج الحجز للسائق نفسه بمشروعه الجديد", async () => {
    serviceMocks.create.mockResolvedValue({
      id: "p1",
      name: "ورشتي",
      ordinal: 1,
      manageEnabled: false,
      createdAt: 1,
    });
    render(<QuickProjectPage />);
    await waitFor(() => expect(screen.getByText("مشروعك")).toBeTruthy());
    expect(screen.getByText("يكون الحجز باسم مشروع. اكتب اسمه الآن، والباقي لاحقاً.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("v04-name"), { target: { value: "ورشتي" } });
    fireEvent.click(screen.getByTestId("v04-create"));
    await waitFor(() => expect(serviceMocks.create).toHaveBeenCalledWith("ورشتي"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/booking/new?driver=d1&project=p1");
  });

  it("مراجعة PR #479 (الخطأ 5): الإنشاء يحدّث جلسة الشبكة قبل الانتقال — المشروع يظهر بلا إعادة تحميل", async () => {
    serviceMocks.create.mockResolvedValue({
      id: "p1",
      name: "ورشتي",
      ordinal: 1,
      manageEnabled: false,
      createdAt: 1,
    });
    render(
      <>
        <QuickProjectPage />
        <SessionProjectProbe />
      </>,
    );
    await waitFor(() => expect(screen.getByTestId("v04-quick-project")).toBeTruthy());
    expect(screen.getByTestId("r479-session-project").textContent).toBe("لا مشروع");
    fireEvent.change(screen.getByTestId("v04-name"), { target: { value: "ورشتي" } });
    fireEvent.click(screen.getByTestId("v04-create"));
    await waitFor(() => expect(serviceMocks.create).toHaveBeenCalledWith("ورشتي"));
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledTimes(1));
    /* refresh استُدعي مرة واحدة قبل الانتقال (ترتيبه أولاً). */
    expect(sessionMocks.refresh).toHaveBeenCalledTimes(1);
    expect(sessionMocks.refresh.mock.invocationCallOrder[0]!).toBeLessThan(
      wouterMocks.navigate.mock.invocationCallOrder[0]!,
    );
    /* المشروع في الجلسة الآن — بلا إعادة تحميل. */
    await waitFor(() => expect(screen.getByTestId("r479-session-project").textContent).toBe("ورشتي"));
  });
});

describe("V-03 بوابة الدخول", () => {
  it("«ليس الآن» يعود إلى الدليل", async () => {
    serviceMocks.projects.mockResolvedValue([]);
    render(<DirectoryLoginPage />);
    await waitFor(() => expect(screen.getByTestId("v03-login")).toBeTruthy());
    expect(screen.getByText("سجّل الدخول لتحجز")).toBeTruthy();
    expect(screen.getByText("الحجز لأصحاب المشاريع. بعد الدخول تعود إلى السائق نفسه.")).toBeTruthy();
    expect(screen.getByText("المتابعة بحساب Google")).toBeTruthy();
    fireEvent.click(screen.getByTestId("v03-later"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/directory");
  });
});
