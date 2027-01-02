/**
 * أمر حدود الخطة المجانية (البند 5): طلبا الجلسة المتزامنان يوقظان
 * القاعدة مرة واحدة لا مرتين. عند الإقلاع يسأل مزوّد الجلسة وحارس وضع
 * القطع «/api/auth/session» في اللحظة نفسها؛ كانا يرسلان طلبين. الآن
 * يُرسل طلب واحد ويشاركانه. وليس هذا تخزينًا مؤقتًا: بعد الجواب يسأل
 * كل طلب لاحق الخادم من جديد.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchSession } from "./sessionService";

const apiFetchMock = vi.hoisted(() => vi.fn());

vi.mock("./apiClient", () => ({
  ApiError: class ApiError extends Error {},
  apiFetch: apiFetchMock,
}));

function deferredSession() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise(resolvePromise => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("free-limits: concurrent session fetches are one request", () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("two callers asking at the same time share one server request", async () => {
    const first = deferredSession();
    apiFetchMock.mockReturnValue(first.promise);

    const callerA = fetchSession();
    const callerB = fetchSession();
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    first.resolve({ authenticated: true });
    const [a, b] = await Promise.all([callerA, callerB]);
    expect(a).toEqual({ authenticated: true });
    expect(b).toEqual({ authenticated: true });

    /* بعد الجواب لا يبقى شيء محفوظًا: سؤال جديد = طلب جديد. */
    apiFetchMock.mockResolvedValue({ authenticated: true });
    await fetchSession();
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
  });

  it("a request with an abort signal stays independent", async () => {
    const controller = new AbortController();
    apiFetchMock.mockResolvedValue({ authenticated: false });
    await Promise.all([fetchSession(), fetchSession(controller.signal)]);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
  });

  it("a failed request is not kept: the next caller asks again", async () => {
    apiFetchMock.mockRejectedValueOnce(new Error("network"));
    await expect(fetchSession()).rejects.toThrow("network");
    apiFetchMock.mockResolvedValue({ authenticated: false });
    await expect(fetchSession()).resolves.toEqual({ authenticated: false });
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
  });
});
