/** @vitest-environment jsdom */
/**
 * المرحلة 1 (M-01 — أمر المالك 25/12/2026): فشل فحص الجلسة لا يظهر كأنه
 * خروج — على مستوى المزوّد القشري الحقيقي (NetworkSessionProvider + الخطاف
 * + البوابة) مع fetchSession محاكاة عند حد الشبكة نفسه:
 *
 * - رد 503 دائم بعد دخول ناجح: الجلسة المعروفة تبقى (failed=true والمحتوى
 *   المحمي لا يضيع — خطوة 5).
 * - إعادة الفحص تلقائياً عند عودة الاتصال (حدث online) تنجح فتعود الحياة.
 * - الخروج الناجح يُخرج فعلاً حتى لو فشل الفحص بعده (نجاح signOut حقيقة
 *   قاطعة تسقط authenticated فوراً).
 * - رد authenticated:false فعلياً هو وحده الذي يعرض شاشة الدخول.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NetworkSessionProvider } from "@/app/NetworkSessionContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { NetworkSessionGate } from "@/app/RequireNetworkSession";
import { fetchSession, signOut } from "@/application/network";
import { ApiError } from "@/application/network/apiClient";

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    fetchSession: vi.fn(),
    signOut: vi.fn(),
  };
});

const mockedFetch = vi.mocked(fetchSession);
const mockedSignOut = vi.mocked(signOut);

const unavailable = () => new ApiError(503, { code: "unavailable", message: "تعذر الوصول" });
const signedIn = { authenticated: true, identity: { email: "owner@example.test", displayName: "Owner" } };

/** مستهلك يعرض حالته ويعرّض زر فحص يدوي وزر خروج لقيادة السيناريوهات. */
function Probe() {
  const { loading, failed, session, refresh, signOutAndRefresh } = useNetworkSession();
  return (
    <NetworkSessionGate>
      <section data-testid="m01-probe">
        <span data-testid="m01-state">{`loading=${loading} failed=${failed} auth=${session.authenticated}`}</span>
        <button type="button" onClick={() => void refresh()}>
          فحص
        </button>
        <button type="button" onClick={() => void signOutAndRefresh()}>
          خروج
        </button>
      </section>
    </NetworkSessionGate>
  );
}

function renderApp() {
  return render(
    <NetworkSessionProvider>
      <Probe />
    </NetworkSessionProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("M-01 — فشل فحص الجلسة ليس خروجاً (المزوّد القشري)", () => {
  it("دخول ناجح ثم 503 دائم: الجلسة المعروفة تبقى والمحتوى لا يضيع (failed=true)", async () => {
    mockedFetch.mockResolvedValueOnce(signedIn);
    renderApp();
    await waitFor(() => expect(screen.getByTestId("m01-probe")).toBeTruthy());
    expect(screen.getByTestId("m01-state").textContent).toBe("loading=false failed=false auth=true");
    /* انقطاع دائم: كل محاولات الفحص تفشل (3 محاولات مع الإعادتين). */
    mockedFetch.mockRejectedValue(unavailable());
    fireEvent.click(screen.getByRole("button", { name: "فحص" }));
    await waitFor(
      () => expect(screen.getByTestId("m01-state").textContent).toBe("loading=false failed=true auth=true"),
      { timeout: 5000 },
    );
    /* خطوة 5: المحتوى المحمي باقٍ — لا شاشة فشل ولا شاشة دخول. */
    expect(screen.getByTestId("m01-probe")).toBeTruthy();
    expect(screen.queryByTestId("network-session-gate-failed")).toBeNull();
    expect(screen.queryByTestId("network-session-gate")).toBeNull();
  });

  it("الخروج الناجح يُخرج فعلاً حتى لو فشل الفحص بعده", async () => {
    mockedFetch.mockResolvedValueOnce(signedIn);
    renderApp();
    await waitFor(() =>
      expect(screen.getByTestId("m01-state").textContent).toBe("loading=false failed=false auth=true"),
    );
    mockedSignOut.mockResolvedValue(undefined);
    /* نجاح الخروج ثم فشل الفحص اللاحق — الداخل يسقط فوراً بنجاح الخروج. */
    mockedFetch.mockRejectedValue(unavailable());
    fireEvent.click(screen.getByRole("button", { name: "خروج" }));
    /* بلا جلسة معروفة بعد الخروج الناجح: بوابة الجلسة تعرض فشل التحقق
     * (لا بقاء كاذب في المحتوى ولا شاشة دخول كاذبة). */
    await waitFor(() => expect(screen.getByTestId("network-session-gate-failed")).toBeTruthy(), {
      timeout: 5000,
    });
    expect(screen.queryByTestId("m01-probe")).toBeNull();
    expect(screen.queryByTestId("network-session-gate")).toBeNull();
  });

  /* مهلة صريحة على CI (رُصد في تشغيلة 52839306911 على PR #497 بعد الدمج الثالث لmain): إعادتا جلسة حقيقيتان (نصف ثانية ثم ثانية ونصف) مع انتظارَي waitFor تحت الحمل المتوازي للأجزاء الثلاثة يتجاوزان المهلة الافتراضية 5ث لاختبار (5010ms) لا لخلل سلوكي — مهلة 30ث ميزانية وقت لا تخفيفًا لسلوك مثبَّت: التوكيدات كما هي حرفيًا لم تُمس (مرت محليًا 4/4). */
  it(
    "رد 503 دائم من الإقلاع: «تعذّر الاتصال» في البوابة، وعودة الاتصال (online) تعيد الفحص تلقائياً فتنجح",
    { timeout: 30_000 },
    async () => {
      mockedFetch.mockRejectedValue(unavailable());
      renderApp();
      /* 3 محاولات (الأصلية + إعادتان) ثم شاشة الفشل — لا شاشة دخول. */
      await waitFor(() => expect(screen.getByTestId("network-session-gate-failed")).toBeTruthy(), {
        timeout: 5000,
      });
      expect(screen.queryByRole("button", { name: "الدخول عبر Google" })).toBeNull();
      expect(mockedFetch).toHaveBeenCalledTimes(3);
      /* عودة الاتصال: إعادة الفحص التلقائية (M-01 خطوة 4) تنجح وتفتح المحتوى. */
      mockedFetch.mockResolvedValue(signedIn);
      window.dispatchEvent(new Event("online"));
      await waitFor(() => expect(screen.getByTestId("m01-probe")).toBeTruthy(), { timeout: 5000 });
      expect(screen.getByTestId("m01-state").textContent).toBe("loading=false failed=false auth=true");
    },
  );

  it("رد authenticated:false فعلي هو وحده الذي يعرض شاشة الدخول", async () => {
    mockedFetch.mockResolvedValue({ authenticated: false });
    renderApp();
    await waitFor(() => expect(screen.getByTestId("network-session-gate")).toBeTruthy());
    expect(screen.getByRole("button", { name: "الدخول عبر Google" })).toBeTruthy();
    expect(screen.queryByTestId("m01-probe")).toBeNull();
  });
});
