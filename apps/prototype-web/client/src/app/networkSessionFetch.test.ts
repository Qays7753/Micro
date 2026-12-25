/** @vitest-environment jsdom */
/**
 * المرحلة 1 (M-01 — أمر المالك 25/12/2026): اختبارات منطق جلب الجلسة في
 * موضعه الواحد (networkSessionFetch) — إعادة المحاولة عند خطأ الشبكة أو
 * 5xx مرتين (بعد 500 ثم 1500 مللي)، ولا إعادة محاولة عند 4xx، والنجاح
 * بأي محاولة يعيد جلسة الخادم الفعلية، والفشل الكامل يعاد كحالة فشل فقط
 * (بقاء آخر جلسة معروفة قرار المنادي — يُثبت في اختبار المزوّد القشري).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshNetworkSession, SESSION_RETRY_DELAYS_MS } from "@/app/networkSessionFetch";
import { ApiError, fetchSession } from "@/application/network";

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  /* ApiError الحقيقي ضروري للاختبار — instanceof يفحصه المنطق تحت الاختبار. */
  return { ...actual, fetchSession: vi.fn() };
});

const mockedFetch = vi.mocked(fetchSession);

afterEach(() => {
  vi.clearAllMocks();
});

describe("M-01 — refreshNetworkSession (منطق المكان الواحد)", () => {
  it("النجاح من أول محاولة: جلسة الخادم كما هي — لا إعادة محاولة", async () => {
    mockedFetch.mockResolvedValue({ authenticated: false });
    const outcome = await refreshNetworkSession();
    expect(outcome).toEqual({ ok: true, session: { authenticated: false } });
    expect(mockedFetch).toHaveBeenCalledTimes(1);
  });

  it("خطأ شبكة: إعادتان (بعد نصف ثانية ثم ثانية ونصف) ثم فشل — 3 محاولات", async () => {
    mockedFetch.mockRejectedValue(new TypeError("network down"));
    const startedAt = Date.now();
    const outcome = await refreshNetworkSession();
    expect(outcome).toEqual({ ok: false });
    expect(mockedFetch).toHaveBeenCalledTimes(3);
    const elapsed = Date.now() - startedAt;
    const minimum = SESSION_RETRY_DELAYS_MS[0]! + SESSION_RETRY_DELAYS_MS[1]!;
    expect(elapsed).toBeGreaterThanOrEqual(minimum);
  });

  it("رد 5xx قابل لإعادة المحاولة: ثلاث محاولات ثم فشل", async () => {
    mockedFetch.mockRejectedValue(new ApiError(503, { code: "unavailable", message: "تعذر" }));
    const outcome = await refreshNetworkSession();
    expect(outcome).toEqual({ ok: false });
    expect(mockedFetch).toHaveBeenCalledTimes(3);
  });

  it("رد 4xx نهائي: لا إعادة محاولة إطلاقاً — محاولة واحدة وفشل", async () => {
    mockedFetch.mockRejectedValue(new ApiError(403, { code: "forbidden", message: "ممنوع" }));
    const outcome = await refreshNetworkSession();
    expect(outcome).toEqual({ ok: false });
    expect(mockedFetch).toHaveBeenCalledTimes(1);
  });

  it("النجاح بعد الإعادتين يعيد الجلسة — 503 ثم 503 ثم 200", async () => {
    mockedFetch
      .mockRejectedValueOnce(new ApiError(503, { code: "unavailable", message: "تعذر" }))
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockResolvedValueOnce({ authenticated: true, identity: { email: "o@e.test", displayName: "O" } });
    const outcome = await refreshNetworkSession();
    expect(outcome).toEqual({
      ok: true,
      session: { authenticated: true, identity: { email: "o@e.test", displayName: "O" } },
    });
    expect(mockedFetch).toHaveBeenCalledTimes(3);
  });
});
