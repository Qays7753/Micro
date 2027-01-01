/** @vitest-environment jsdom */
/**
 * مركز التحكم (أمر 2/1/2027 — البند 5): عميل الشبكة يعرض نص المالك من
 * رفض الصيانة، ويبقي النص العام لغيره من ردود 503.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "@/application/network/apiClient";

afterEach(() => vi.unstubAllGlobals());

describe("apiFetch — رسالة الصيانة", () => {
  it("503 maintenance_mode: نص المالك من details.message هو نص الخطأ", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "maintenance_mode",
              message: "مايكرو في صيانة الآن — لم يُحفظ ما أرسلته.",
              details: { message: "نحن في صيانة حتى الساعة 11." },
            },
          }),
          { status: 503, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    const cause = await apiFetch("/api/notification-preferences", { method: "POST", body: "{}" }).catch(
      (error: unknown) => error,
    );
    expect(cause).toBeInstanceOf(ApiError);
    expect((cause as ApiError).code).toBe("maintenance_mode");
    expect((cause as ApiError).message).toBe("نحن في صيانة حتى الساعة 11.");
  });

  it("503 آخر: النص العام يبقى كما هو", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "module_globally_disabled", message: "قسم متوقف." } }), {
          status: 503,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const cause = await apiFetch("/api/x").catch((error: unknown) => error);
    expect((cause as ApiError).message).toBe("قسم متوقف.");
  });
});
