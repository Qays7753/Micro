/** @vitest-environment jsdom */
/**
 * مركز التحكم (أمر 2/1/2027 — الوكيل 2): شاشة الصفحة الواحدة.
 *  - تُرسم من رد الخادم وحده: إعداد مصطنع في الرد يظهر باسمه وشرحه
 *    وقيمته الحالية بلا أي تغيير في الصفحة.
 *  - الحفظ يفتح ورقة «قبل/بعد» بالسبب الإلزامي، ويرسل القيمة التي رآها
 *    المدير مع القيمة الجديدة.
 *  - إن رفض الخادم لأن أحداً غيّر الإعداد، تعرض الصفحة القيمة الجديدة
 *    ولا تحفظ شيئاً.
 *  - «للجميع» في التوصيل تحتاج التأكيد الثاني قبل الحفظ.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/application/network/apiClient";
import { useNetworkSession } from "@/app/useNetworkSession";
import AdminControlCenterPage from "@/pages/admin/AdminControlCenterPage";

vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: vi.fn() }));

const serviceMocks = vi.hoisted(() => ({
  fetchControlCenter: vi.fn(),
  saveControlSetting: vi.fn(),
}));

vi.mock("@/application/admin/controlCenterService", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/admin/controlCenterService")>();
  return {
    ...actual,
    fetchControlCenter: serviceMocks.fetchControlCenter,
    saveControlSetting: serviceMocks.saveControlSetting,
  };
});

const mockedUseNetworkSession = vi.mocked(useNetworkSession);

/** رد خادم فيه إعداد حقيقي وإعداد مصطنع — الصفحة لا تعرف أيّهما بنفسها. */
function response(overrides: Partial<Record<string, unknown>> = {}) {
  const madeUp = {
    key: "test.made_up",
    field: null,
    group: "parts",
    name: "إعداد مصطنع",
    description: "وصف الإعداد المصطنع.",
    type: "boolean",
    default: false,
    value: false,
    unit: null,
    min: null,
    max: null,
    maxLength: null,
    options: null,
    confirmText: null,
    confirmValues: [],
    labels: { true: "مفتوح", false: "مغلق" },
    history: [],
  };
  const delivery = {
    key: "delivery_v2",
    field: null,
    group: "parts",
    name: "التوصيل",
    description: "مغلق أو للمختبرين فقط أو للجميع.",
    type: "enum",
    default: "testers",
    value: "testers",
    unit: null,
    min: null,
    max: null,
    maxLength: null,
    options: [
      { value: "closed", label: "مغلق" },
      { value: "testers", label: "للمختبرين فقط" },
      { value: "everyone", label: "للجميع" },
    ],
    confirmText: "التوصيل الجديدة غير مكتملة بعد.",
    confirmValues: ["everyone"],
    labels: null,
    history: [],
  };
  const images = {
    key: "rate.limits",
    field: "imagesPerDay",
    group: "limits",
    name: "صور اليوم لكل حساب",
    description: "أعلى عدد صور يرفعه الحساب في اليوم.",
    type: "number",
    default: 60,
    value: 60,
    unit: "صورة في اليوم",
    min: 5,
    max: 1000,
    maxLength: null,
    options: null,
    confirmText: null,
    confirmValues: [],
    labels: null,
    history: [],
  };
  const settings = [madeUp, delivery, images].map(setting =>
    setting.key === overrides.key ? { ...setting, ...(overrides.patch as object) } : setting,
  );
  return {
    groups: [
      { id: "parts", name: "فتح الأقسام وإغلاقها" },
      { id: "limits", name: "الحدود" },
    ],
    settings,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchControlCenter.mockResolvedValue(response());
  serviceMocks.saveControlSetting.mockResolvedValue({ value: true, before: false });
  mockedUseNetworkSession.mockReturnValue({
    session: { authenticated: true, isAdmin: true },
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  } as unknown as ReturnType<typeof useNetworkSession>);
});

afterEach(() => {
  cleanup();
});

function settingCard(key: string): HTMLElement {
  const cards = screen.getAllByTestId("admin-control-setting");
  const card = cards.find(element => element.getAttribute("data-key") === key);
  if (card === undefined) throw new Error(`no card ${key}`);
  return card;
}

describe("مركز التحكم — الشاشة", () => {
  it("يرسم المجموعات والإعدادات من رد الخادم، ومنها إعداد مصطنع لا تعرفه الصفحة", async () => {
    render(<AdminControlCenterPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-control-setting").length).toBe(3));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("مركز التحكم");
    expect(screen.getByText("فتح الأقسام وإغلاقها")).toBeTruthy();
    expect(screen.getByText("الحدود")).toBeTruthy();
    const madeUp = settingCard("test.made_up");
    expect(madeUp.querySelector("h3")?.textContent).toBe("إعداد مصطنع");
    expect(madeUp.textContent).toContain("وصف الإعداد المصطنع.");
    expect(madeUp.querySelector('[data-testid="admin-control-value"]')?.textContent).toBe("مغلق");
    expect(screen.getByTestId("admin-control-link-testers").textContent).toBe("مختبرو التوصيل");
    expect(screen.getByTestId("admin-control-link-ask").textContent).toBe("إعدادات المساعد الذكي");
    /* حقل العدد يحمل المدى الآمن من الخادم. */
    const images = settingCard("rate.limits");
    const input = images.querySelector('[data-testid="admin-control-input"]') as HTMLInputElement;
    expect(input.type).toBe("number");
    expect(input.min).toBe("5");
    expect(input.max).toBe("1000");
  });

  it("الحفظ يمرّ بورقة قبل/بعد وسبب، ويرسل القيمة التي رآها المدير", async () => {
    render(<AdminControlCenterPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-control-setting").length).toBe(3));
    const madeUp = settingCard("test.made_up");
    fireEvent.change(madeUp.querySelector('[data-testid="admin-control-input"]')!, {
      target: { value: "true" },
    });
    fireEvent.click(madeUp.querySelector('[data-testid="admin-control-save"]')!);
    const sheet = screen.getByTestId("admin-control-sheet");
    expect(screen.getByTestId("admin-control-before-after").textContent).toContain("قبل: مغلق");
    expect(screen.getByTestId("admin-control-before-after").textContent).toContain("بعد: مفتوح");
    /* بلا سبب لا حفظ. */
    expect((screen.getByTestId("admin-control-confirm-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("admin-control-reason"), { target: { value: "تجربة" } });
    fireEvent.click(screen.getByTestId("admin-control-confirm-save"));
    await waitFor(() =>
      expect(serviceMocks.saveControlSetting).toHaveBeenCalledWith({
        key: "test.made_up",
        field: null,
        value: true,
        expected: false,
        reason: "تجربة",
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("admin-control-saved").textContent).toContain("إعداد مصطنع"),
    );
    expect(serviceMocks.fetchControlCenter).toHaveBeenCalledTimes(2);
    void sheet;
  });

  it("إن رفض الخادم لأن أحداً غيّر الإعداد: تظهر القيمة الجديدة ولا يُحفظ شيء", async () => {
    serviceMocks.saveControlSetting.mockRejectedValue(
      new ApiError(409, {
        code: "conflict",
        message: "تغيّرت البيانات.",
        details: { reason: "setting_changed", currentValue: true },
      }),
    );
    serviceMocks.fetchControlCenter
      .mockResolvedValueOnce(response())
      .mockResolvedValueOnce(response({ key: "test.made_up", patch: { value: true } }));
    render(<AdminControlCenterPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-control-setting").length).toBe(3));
    const madeUp = settingCard("test.made_up");
    fireEvent.change(madeUp.querySelector('[data-testid="admin-control-input"]')!, {
      target: { value: "true" },
    });
    fireEvent.click(madeUp.querySelector('[data-testid="admin-control-save"]')!);
    fireEvent.change(screen.getByTestId("admin-control-reason"), { target: { value: "تجربة" } });
    fireEvent.click(screen.getByTestId("admin-control-confirm-save"));
    await waitFor(() =>
      expect(screen.getByTestId("admin-control-changed").textContent).toContain("غيّر مدير آخر"),
    );
    /* القيمة الجديدة معروضة، والورقة مغلقة. */
    await waitFor(() =>
      expect(
        settingCard("test.made_up").querySelector('[data-testid="admin-control-value"]')?.textContent,
      ).toBe("مفتوح"),
    );
    expect(screen.queryByTestId("admin-control-sheet")).toBeNull();
    expect(screen.queryByTestId("admin-control-saved")).toBeNull();
  });

  it("«للجميع» للتوصيل تحتاج التأكيد الثاني: الزر معطّل حتى يُؤكد المدير", async () => {
    render(<AdminControlCenterPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-control-setting").length).toBe(3));
    const delivery = settingCard("delivery_v2");
    fireEvent.change(delivery.querySelector('[data-testid="admin-control-input"]')!, {
      target: { value: "everyone" },
    });
    fireEvent.click(delivery.querySelector('[data-testid="admin-control-save"]')!);
    expect(screen.getByTestId("admin-control-confirm-text").textContent).toBe(
      "التوصيل الجديدة غير مكتملة بعد.",
    );
    fireEvent.change(screen.getByTestId("admin-control-reason"), { target: { value: "فتح للجميع" } });
    const confirmSave = screen.getByTestId("admin-control-confirm-save") as HTMLButtonElement;
    expect(confirmSave.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("admin-control-confirm"));
    await waitFor(() => expect(confirmSave.disabled).toBe(false));
    fireEvent.click(confirmSave);
    await waitFor(() =>
      expect(serviceMocks.saveControlSetting).toHaveBeenCalledWith({
        key: "delivery_v2",
        field: null,
        value: "everyone",
        expected: "testers",
        reason: "فتح للجميع",
        confirm: true,
      }),
    );
  });

  it("التاريخ يعرض القيمة والشخص والوقت والسبب، و«إعادة القيمة السابقة» و«إعادة القيمة الأصلية» تحفظان بالطريق نفسه", async () => {
    /* إعداد مصطنع: قيمته الحالية true (غير الأصلية false) وفي تاريخه تغيير واحد من false. */
    serviceMocks.fetchControlCenter.mockResolvedValue(
      response({
        key: "test.made_up",
        patch: {
          value: true,
          history: [
            {
              value: true,
              before: false,
              actorName: "مدير أول",
              at: Date.UTC(2027, 0, 2, 10, 0),
              reason: "سبب أول",
            },
          ],
        },
      }),
    );
    render(<AdminControlCenterPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-control-setting").length).toBe(3));
    const madeUp = settingCard("test.made_up");
    const history = madeUp.querySelector('[data-testid="admin-control-history"]')!;
    expect(history.textContent).toContain("مفتوح · مدير أول");
    expect(history.textContent).toContain("السبب: سبب أول");
    expect(history.textContent).toMatch(/2027/);
    /* إعادة القيمة السابقة: الورقة تعرض قبل true وبعد false، والحفظ يرسل false مع القيمة التي رآها المدير (true). */
    const undo = madeUp.querySelector('[data-testid="admin-control-undo"]') as HTMLButtonElement;
    const restoreDefault = madeUp.querySelector('[data-testid="admin-control-default"]') as HTMLButtonElement;
    expect(undo.disabled).toBe(false);
    expect(restoreDefault.disabled).toBe(false);
    fireEvent.click(undo);
    expect(screen.getByTestId("admin-control-before-after").textContent).toContain("بعد: مغلق");
    fireEvent.change(screen.getByTestId("admin-control-reason"), { target: { value: "رجوع" } });
    fireEvent.click(screen.getByTestId("admin-control-confirm-save"));
    await waitFor(() =>
      expect(serviceMocks.saveControlSetting).toHaveBeenCalledWith({
        key: "test.made_up",
        field: null,
        value: false,
        expected: true,
        reason: "رجوع",
      }),
    );
    await waitFor(() => expect(screen.queryByTestId("admin-control-sheet")).toBeNull());
    /* إعادة القيمة الأصلية: نفس الطريق بالقيمة الافتراضية. */
    serviceMocks.saveControlSetting.mockClear();
    fireEvent.click(restoreDefault);
    fireEvent.change(screen.getByTestId("admin-control-reason"), { target: { value: "أصلي" } });
    fireEvent.click(screen.getByTestId("admin-control-confirm-save"));
    await waitFor(() =>
      expect(serviceMocks.saveControlSetting).toHaveBeenCalledWith({
        key: "test.made_up",
        field: null,
        value: false,
        expected: true,
        reason: "أصلي",
      }),
    );
  });

  it("بلا تاريخ يُعطّل زر إعادة القيمة السابقة، ومع القيمة الأصلية يُعطّل زر إعادتها", async () => {
    render(<AdminControlCenterPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-control-setting").length).toBe(3));
    const madeUp = settingCard("test.made_up");
    expect(madeUp.textContent).toContain("لم يُغيَّر هذا الإعداد بعد.");
    expect((madeUp.querySelector('[data-testid="admin-control-undo"]') as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (madeUp.querySelector('[data-testid="admin-control-default"]') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("معاينة رسالة المستخدمين: نص فارغ لا يظهر، ونص بلا وقت يظهر الآن، ونص قبل بدايته لا يظهر الآن", async () => {
    const announcement = (
      key: string,
      type: string,
      value: unknown,
      extra: Record<string, unknown> = {},
    ) => ({
      key,
      field: null,
      group: "announcement",
      name: key,
      description: "",
      type,
      default: value,
      value,
      unit: null,
      min: null,
      max: null,
      maxLength: key === "announcement.text" ? 200 : null,
      options: null,
      confirmText: null,
      confirmValues: [],
      labels: null,
      history: [],
      ...extra,
    });
    serviceMocks.fetchControlCenter.mockResolvedValue({
      groups: [{ id: "announcement", name: "رسالة للمستخدمين" }],
      settings: [
        announcement("announcement.text", "text", "صيانة يوم الجمعة."),
        announcement("announcement.window", "window", { startAt: null, endAt: null }),
      ],
    });
    render(<AdminControlCenterPage />);
    await waitFor(() => expect(screen.getByTestId("admin-control-preview")).toBeTruthy());
    expect(screen.getByTestId("admin-control-preview-text").textContent).toBe("صيانة يوم الجمعة.");
    expect(screen.getByTestId("admin-control-preview-status").textContent).toBe("تظهر الآن أعلى التطبيق.");
    /* بكتابة وقت بداية في المستقبل: المعاينة تقول إنها لا تظهر الآن. */
    const future = new Date(Date.now() + 86_400_000);
    const pad = (n: number): string => String(n).padStart(2, "0");
    const amman = new Date(future.getTime() + 3 * 3600_000);
    const startText = `${amman.getUTCFullYear()}-${pad(amman.getUTCMonth() + 1)}-${pad(amman.getUTCDate())}T${pad(amman.getUTCHours())}:${pad(amman.getUTCMinutes())}`;
    fireEvent.change(screen.getByTestId("admin-control-window-start"), { target: { value: startText } });
    await waitFor(() =>
      expect(screen.getByTestId("admin-control-preview-status").textContent).toBe(
        "لا تظهر الآن: قبل وقت البداية.",
      ),
    );
    fireEvent.change(screen.getByTestId("admin-control-input"), { target: { value: "" } });
    await waitFor(() =>
      expect(screen.getByTestId("admin-control-preview-status").textContent).toBe("لا تظهر: النص فارغ."),
    );
  });

  it("غير المدير يرى الرفض ولا يُحمَّل شيء", async () => {
    mockedUseNetworkSession.mockReturnValue({
      session: { authenticated: true, isAdmin: false },
      loading: false,
      failed: false,
      refresh: vi.fn(),
      signIn: vi.fn(),
      signOutAndRefresh: vi.fn(),
    } as unknown as ReturnType<typeof useNetworkSession>);
    render(<AdminControlCenterPage />);
    expect(screen.getByTestId("admin-control-refused")).toBeTruthy();
    expect(serviceMocks.fetchControlCenter).not.toHaveBeenCalled();
  });
});
