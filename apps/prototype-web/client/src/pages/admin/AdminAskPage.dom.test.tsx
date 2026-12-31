/** @vitest-environment jsdom */
/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ8: صفحة إدارة «المساعد الذكي»
 * /admin/ask.
 *
 *  - الحالة الصادقة: مطفأ يقول «مطفأ»، والتشغيل بلا ربط AI يقول السبب ولا
 *    يقول «يعمل الآن»، والترحيل غير المطبَّق يعطّل الحفظ.
 *  - الحفظ يمرّ بورقة السبب: القيمة قبل وبعد، والسبب إلزامي، ولا طلب إلا
 *    بالحقول المتغيرة فقط.
 *  - الاستهلاك بالأعداد وبرموز الرفض بلغة المدير، وأسئلة التحسين مع
 *    «تمت المعالجة» والتراجع عنه.
 *  - غير المدير يرى الرفض، والرفض الخادمي (403) يظهر كرفض.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminShell } from "@/components/layout/AdminShell";
import AdminAskPage from "@/pages/admin/AdminAskPage";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));

const networkMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  update: vi.fn(),
  setHandled: vi.fn(),
}));

vi.mock("@/application/admin", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/admin")>();
  return {
    ...actual,
    fetchAdminAskOverview: networkMocks.fetch,
    updateAdminAskSettings: networkMocks.update,
    setAdminAskImprovementHandled: networkMocks.setHandled,
  };
});

const mockedUseNetworkSession = vi.mocked(useNetworkSession);

function sessionState(overrides: Record<string, unknown> = {}) {
  return {
    session: {
      authenticated: true,
      isAdmin: true,
      identity: { email: "admin@example.test", displayName: "قيس" },
    },
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useNetworkSession>;
}

const NOW = Date.UTC(2026, 11, 31, 10, 0, 0);

function overview(overrides: Record<string, unknown> = {}) {
  return {
    settings: {
      assistantEnabled: false,
      voiceEnabled: false,
      modelUnderstand: "@cf/ibm-granite/granite-4.0-h-micro",
      modelExplain: "@cf/ibm-granite/granite-4.0-h-micro",
      modelFallback: "@cf/zai-org/glm-4.7-flash",
      modelVoice: "@cf/openai/whisper-large-v3-turbo",
      dailyNeuronsCap: 9000,
      userDailyAdvice: 20,
      userDailyUnderstand: 200,
      userDailyVoice: 60,
      updatedAt: 0,
      updatedBy: null,
    },
    state: { assistant: "off", voice: "off" },
    aiBound: true,
    migrationApplied: true,
    models: [
      "@cf/ibm-granite/granite-4.0-h-micro",
      "@cf/zai-org/glm-4.7-flash",
      "@cf/google/gemma-4-26b-a4b-it",
    ],
    voiceModels: ["@cf/openai/whisper-large-v3-turbo"],
    usage: {
      days: 30,
      requests: 6,
      ok: 4,
      rejected: 2,
      failed: 0,
      neurons: 94,
      outcomes: { ok: 4, "rejected:number_in_text": 2 },
      tasks: { consult: 6 },
      today: { cap: 9000, used: 94, reserved: 0 },
      series: [],
    },
    improvements: [
      { id: "imp-1", text: "الجواب ذكر رقماً غير موجود", createdAt: NOW, handledAt: null },
      { id: "imp-2", text: "الجواب كان طويلاً", createdAt: NOW - 1000, handledAt: NOW - 500 },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseNetworkSession.mockReturnValue(sessionState());
  window.history.pushState({}, "", "/admin/ask");
});

afterEach(() => {
  cleanup();
});

describe("صفحة إدارة «المساعد الذكي»", () => {
  it("البند في القائمة، والحالة «مطفأ» صادقة، والمفاتيح مطفأة", async () => {
    networkMocks.fetch.mockResolvedValue(overview());
    render(<AdminAskPage />);
    expect(screen.getByTestId("admin-ask-page")).toBeTruthy();
    expect((await screen.findByTestId("admin-ask-state-assistant")).textContent).toContain("مطفأ");
    expect(screen.getByTestId("admin-ask-state-assistant").textContent).not.toContain("يعمل الآن");
    expect(screen.getByTestId("admin-ask-state-voice").textContent).toContain("الصوت مطفأ");
    expect((screen.getByTestId("admin-ask-switch-assistant") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("admin-ask-switch-voice") as HTMLInputElement).checked).toBe(false);
    // بلا تغيير لا يُفعَّل الحفظ.
    expect((screen.getByTestId("admin-ask-save") as HTMLButtonElement).disabled).toBe(true);
  });

  it("التشغيل بلا ربط AI يُحفظ مفتاحاً مُشغَّلاً ويقول السبب ولا يقول «يعمل الآن»", async () => {
    networkMocks.fetch.mockResolvedValue(
      overview({ state: { assistant: "no_binding", voice: "off" }, aiBound: false }),
    );
    render(<AdminAskPage />);
    const state = await screen.findByTestId("admin-ask-state-assistant");
    expect(state.textContent).toContain("لا يعمل");
    expect(state.textContent).toContain("ربط الذكاء الاصطناعي غير موجود");
    expect(state.textContent).not.toContain("يعمل الآن");
    expect((screen.getByTestId("admin-ask-switch-assistant") as HTMLInputElement).checked).toBe(false);
  });

  it("الحفظ يمرّ بورقة السبب بالقيمة قبل وبعد، ولا يُرسل إلا المتغير ومعه السبب، ثم يقول «يعمل الآن»", async () => {
    networkMocks.fetch.mockResolvedValue(overview());
    const savedSettings = { ...overview().settings, assistantEnabled: true };
    networkMocks.update.mockResolvedValue({
      ok: true,
      settings: savedSettings,
      state: { assistant: "on", voice: "off" },
      changes: ["assistantEnabled"],
    });
    render(<AdminAskPage />);
    await screen.findByTestId("admin-ask-switch-assistant");
    fireEvent.click(screen.getByTestId("admin-ask-switch-assistant"));
    expect(screen.getByTestId("admin-ask-unsaved").textContent).toContain("1");
    fireEvent.click(screen.getByTestId("admin-ask-save"));
    const changes = screen.getByTestId("admin-ask-sheet-changes");
    expect(changes.textContent).toContain("تشغيل المساعد");
    expect(changes.textContent).toContain("مطفأ ← مُشغَّل");
    // السبب إلزامي: بلا سبب لا يُفعَّل زر الحفظ، ولا طلب يُرسل.
    expect((screen.getByTestId("admin-ask-confirm") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("admin-ask-reason"), { target: { value: "بدء التجربة" } });
    fireEvent.click(screen.getByTestId("admin-ask-confirm"));
    await waitFor(() => expect(networkMocks.update).toHaveBeenCalledTimes(1));
    expect(networkMocks.update).toHaveBeenCalledWith({ assistantEnabled: true }, "بدء التجربة");
    await waitFor(() =>
      expect(screen.getByTestId("admin-ask-state-assistant").textContent).toContain("يعمل الآن"),
    );
    expect(screen.getByTestId("admin-ask-saved").textContent).toContain("تسري على الطلب التالي");
    // لا نص سؤال ولا جواب في الصفحة.
    expect(screen.getByTestId("admin-ask-page").textContent).not.toContain("قديش معي");
  });

  it("تغيير السقف والنموذج يظهران قبل وبعد في الورقة بأرقام منسّقة، وفشل الحفظ يُعلن", async () => {
    networkMocks.fetch.mockResolvedValue(overview());
    networkMocks.update.mockRejectedValue(new Error("network"));
    render(<AdminAskPage />);
    await screen.findByTestId("admin-ask-cap-dailyNeuronsCap");
    fireEvent.change(screen.getByTestId("admin-ask-cap-dailyNeuronsCap"), { target: { value: "5000" } });
    fireEvent.change(screen.getByTestId("admin-ask-model-modelExplain"), {
      target: { value: "@cf/zai-org/glm-4.7-flash" },
    });
    fireEvent.click(screen.getByTestId("admin-ask-save"));
    const changes = screen.getByTestId("admin-ask-sheet-changes").textContent ?? "";
    expect(changes).toContain("9,000 ← 5,000");
    expect(changes).toContain("glm-4.7-flash");
    fireEvent.change(screen.getByTestId("admin-ask-reason"), { target: { value: "تجربة الشرح" } });
    fireEvent.click(screen.getByTestId("admin-ask-confirm"));
    await waitFor(() => expect(networkMocks.update).toHaveBeenCalledTimes(1));
    expect(networkMocks.update).toHaveBeenCalledWith(
      { dailyNeuronsCap: 5000, modelExplain: "@cf/zai-org/glm-4.7-flash" },
      "تجربة الشرح",
    );
    await waitFor(() =>
      expect(screen.getByTestId("admin-ask-page").textContent).toContain("تعذّر حفظ الإعدادات"),
    );
    // الإلغاء يغلق الورقة ويبقي المسودة.
    fireEvent.click(screen.getByTestId("admin-ask-cancel"));
    expect(screen.queryByTestId("admin-ask-sheet-changes")).toBeNull();
  });

  it("الاستهلاك بالأعداد، وأسباب الرفض بلغة المدير لا برموز، وأسئلة التحسين مع «تمت المعالجة» والتراجع", async () => {
    networkMocks.fetch.mockResolvedValue(overview());
    networkMocks.setHandled.mockResolvedValue({ ok: true, handledAt: NOW });
    render(<AdminAskPage />);
    await screen.findByTestId("admin-ask-usage");
    const usage = screen.getByTestId("admin-ask-usage").textContent ?? "";
    expect(usage).toContain("6");
    expect(usage).toContain("94");
    const page = screen.getByTestId("admin-ask-page").textContent ?? "";
    expect(page).toContain("رقم في النص ليس من الحزمة: 2");
    expect(page).not.toContain("rejected:number_in_text");
    expect(page).toContain("الاستشارة: 6");
    expect(screen.getByTestId("admin-ask-today").textContent).toContain("9,000");
    const rows = screen.getAllByTestId("admin-ask-improvement-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.getAttribute("data-handled")).toBe("false");
    expect(rows[1]!.getAttribute("data-handled")).toBe("true");
    fireEvent.click(screen.getAllByTestId("admin-ask-improvement-handled")[0]!);
    await waitFor(() => expect(networkMocks.setHandled).toHaveBeenCalledWith("imp-1", true));
    await waitFor(() =>
      expect(screen.getAllByTestId("admin-ask-improvement-row")[0]!.getAttribute("data-handled")).toBe(
        "true",
      ),
    );
  });

  it("الترحيل غير المطبَّق: السبب ظاهر والحفظ معطَّل", async () => {
    networkMocks.fetch.mockResolvedValue(
      overview({ migrationApplied: false, state: { assistant: "unavailable", voice: "unavailable" } }),
    );
    render(<AdminAskPage />);
    const state = await screen.findByTestId("admin-ask-state-assistant");
    expect(state.textContent).toContain("ترحيل قاعدة البيانات المطلوب غير مطبَّق");
    expect((screen.getByTestId("admin-ask-switch-assistant") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByTestId("admin-ask-save") as HTMLButtonElement).disabled).toBe(true);
  });

  it("غير المدير يرى الرفض، والرفض الخادمي (403) يظهر كرفض", async () => {
    mockedUseNetworkSession.mockReturnValue(
      sessionState({ session: { authenticated: true, isAdmin: false } }),
    );
    const first = render(<AdminAskPage />);
    expect(screen.getByTestId("admin-ask-refused").textContent).toContain("لا يملك صلاحية الإدارة");
    expect(networkMocks.fetch).not.toHaveBeenCalled();
    first.unmount();
    mockedUseNetworkSession.mockReturnValue(sessionState());
    networkMocks.fetch.mockRejectedValue(
      new ApiError(403, { code: "forbidden", message: "حسابك لا يملك صلاحية الإدارة.", details: {} }),
    );
    render(<AdminAskPage />);
    expect((await screen.findByTestId("admin-ask-refused")).textContent).toContain(
      "لا يملك صلاحية إدارة المساعد",
    );
  });

  it("بند القائمة «المساعد الذكي» موجود في إطار الإدارة", async () => {
    networkMocks.fetch.mockResolvedValue(overview());
    window.history.pushState({}, "", "/admin");
    render(
      <AdminShell>
        <AdminAskPage />
      </AdminShell>,
    );
    await screen.findByTestId("admin-ask-page");
    const item = screen.getByTestId("admin-nav-ask");
    expect(item.textContent).toBe("المساعد الذكي");
    // الضغط على البند يوجّه إلى مسار الصفحة.
    fireEvent.click(item);
    expect(window.location.pathname).toBe("/admin/ask");
  });
});
