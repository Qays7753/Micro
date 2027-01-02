/** @vitest-environment jsdom */
/* 4ج — قبول شرط الإطلاق (خطة التنفيذ §الجزء 4ج) ثم أمر دفعة السيرفر
 * 30/12/2026 — س1: «امسح بيانات المشروع» يمسح بيانات المشروع **على
 * الخادم** ويُبقي المشروع واسمه. مسار البوابة كاملاً في الإعدادات: بدء
 * المسار يصدّر المحلي المُتحقق **ويصدّر بيانات المشروع الخادمية ويُنزّلها**
 * (لا يبدأ المسح قبل تصدير ناجح لكلتيهما)، ثم التأكيد باسم المشروع
 * المكتوب (يتحقق منه الخادم داخل قفل الصف) + الهضم يمسح الخادم أولاً ثم
 * الجهاز — وفشل الخادم يوقف كل شيء صادقاً فلا يُمس الجهاز.
 *
 * تعديل موثق (قاعدة الأمر 5): الاختبار القديم كان يثبت تأكيد عبارة
 * «ابدأ من جديد» الثابتة — وقرار المالك في أمر دفعة السيرفر غيّر التأكيد
 * إلى اسم المشروع المكتوب، فعدُّلت الحالتان المعنيتان وذكر سببه هنا. */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices, getPrototypeLocalStore } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import { OwnerProfileService } from "@/application/owner/ownerProfileService";
import Settings from "@/pages/Settings";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
  getPrototypeLocalStore: vi.fn(),
}));

const wouterMocks = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("wouter", () => ({
  useSearch: () => "",
  useLocation: () => ["/settings", wouterMocks.navigate],
  useParams: () => ({}),
}));

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const mockedGetStore = vi.mocked(getPrototypeLocalStore);
const NOW = "2026-12-08T09:00:00.000Z";
const DIGEST = "d1g3st".padEnd(64, "0");

/* نداءات الشبكة المرصودة — الخادم الجديد لبيانات مانج (تصدير ومسح). */
const mangeResetBodies: Array<Record<string, unknown>> = [];
const fetchCalls: string[] = [];

function stubFetch(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      fetchCalls.push(url);
      if (url === "/api/account/mange/export") {
        return new Response(
          JSON.stringify({
            exists: true,
            digest: DIGEST,
            envelope: { format: "micro-manage-export", version: 2, project: { id: "p1" }, boxes: [] },
          }),
          { status: 200 },
        );
      }
      if (url === "/api/account/mange/reset") {
        mangeResetBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true, deleted: { box: 1, project: 1 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { code: "not_found", message: "غير موجود" } }), {
        status: 404,
      });
    }),
  );
}

describe("4ج Settings — بوابة «ابدأ من جديد»: مسح الخادم قبل الجهاز", () => {
  let store: MemoryLocalStore;
  /* تنزيل النسخ (المحلية والخادمية) ينقر مرساة blob — وjsdom يررب نداء
   * click بملاحة غير مدعومة؛ الاعتراض هنا يكفي: المطلوب من الاختبار إثبات
   * النداءات لا الملاحة. */
  let anchorClickSpy: ReturnType<typeof vi.spyOn>;
  const transfersMock = {
    createExport: vi.fn(async () => ({ ok: true, value: { exportedAt: NOW } })),
    prepareImport: vi.fn(() => ({ ok: true, value: { summary: {} } })),
    readRestoreStatus: vi.fn(async () => ({
      ok: true,
      value: { generation: 0, rollbackCreatedAt: null, unresolvedIntent: false },
    })),
    createVerifiedExport: vi.fn(async () => ({
      ok: true,
      value: { file: { exportedAt: NOW }, summary: {} },
    })),
    resetAll: vi.fn(async () => ({ ok: true, value: null })),
  };
  const clearAll = vi.fn(async () => ({ ok: true }));

  beforeEach(() => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    );
    /* jsdom بلا blob URL — إرساء ثابت للتنزيلين. */
    vi.stubGlobal(
      "URL",
      Object.assign(class MockURL extends URL {}, {
        createObjectURL: vi.fn(() => "blob:mock"),
        revokeObjectURL: vi.fn(),
      }),
    );
    stubFetch();
    anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    mangeResetBodies.length = 0;
    fetchCalls.length = 0;
    transfersMock.createVerifiedExport.mockClear();
    transfersMock.resetAll.mockClear();
    clearAll.mockClear();

    store = new MemoryLocalStore();
    mockedGetStore.mockReturnValue(store);
    mockedUsePrototypeServices.mockReturnValue({
      formDrafts: { clearAll },
      preferences: new PreferenceService(store, () => NOW),
      profiles: new ProfileService(store, () => NOW),
      /* ف36: الصفحة الواحدة تركّب «بياناتي» أيضًا — خدمة ملف المالك مطلوبة. */
      ownerProfile: new OwnerProfileService(store),
      transfers: transfersMock,
      dataVersion: 0,
      notifyDataChanged: vi.fn(),
    } as unknown as ReturnType<typeof usePrototypeServices>);
  });

  afterEach(() => {
    anchorClickSpy.mockRestore();
    vi.unstubAllGlobals();
    cleanup();
    wouterMocks.navigate.mockReset();
  });

  it("الدورة الكاملة: تصدير الخادم يُنزّل، والتأكيد باسم المشروع يمسح الخادم (الاسم+الهضم) ثم الجهاز", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <MoneyVisibilityProvider>
          <Settings />
        </MoneyVisibilityProvider>
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));

    /* بدء المسار — التصدير المحلي المُتحقق ثم تصدير الخادم (كلاهما قبل أي مسح). */
    fireEvent.click(screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة")).toBeTruthy());
    expect(transfersMock.createVerifiedExport).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fetchCalls).toContain("/api/account/mange/export"));

    /* التأكيد باسم المشروع المكتوب — والزر لا يعمل قبل كتابته. */
    const confirmInput = screen.getByPlaceholderText("اسم المشروع");
    expect((screen.getByRole("button", { name: "امسح بيانات المشروع" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.change(confirmInput, { target: { value: "ورشة اختبار" } });
    fireEvent.click(screen.getByRole("button", { name: "امسح بيانات المشروع" }));

    /* مسح الخادم أولاً: الاسم والهضم. */
    await waitFor(() => expect(mangeResetBodies).toHaveLength(1));
    expect(mangeResetBodies[0]).toEqual({ confirmName: "ورشة اختبار", exportDigest: DIGEST });

    /* ثم مسح الجهاز — بعد نظافة الخادم. */
    await waitFor(() => expect(transfersMock.resetAll).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(clearAll).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/"));
  });

  it("فشل مسح الخادم يوقف البوابة كلها: الجهاز لا يُمس ولا يُمسح شيء محلياً", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <MoneyVisibilityProvider>
          <Settings />
        </MoneyVisibilityProvider>
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));
    fireEvent.click(screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة")).toBeTruthy());

    /* الخادم يرفض المسح (409 export_required بعد تغيّر البيانات) — صادقة. */
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/account/mange/export") {
          return new Response(JSON.stringify({ exists: true, digest: DIGEST, envelope: {} }), {
            status: 200,
          });
        }
        if (url === "/api/account/mange/reset") {
          mangeResetBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              error: {
                code: "conflict",
                message: "صدّر بيانات مانج الخادمية أولًا ثم أكّد المسح — لا مسح بلا تصدير مسبق.",
              },
            }),
            { status: 409 },
          );
        }
        return new Response(JSON.stringify({ error: { code: "not_found", message: "غير موجود" } }), {
          status: 404,
        });
      }),
    );

    const confirmInput = screen.getByPlaceholderText("اسم المشروع");
    fireEvent.change(confirmInput, { target: { value: "ورشة اختبار" } });
    fireEvent.click(screen.getByRole("button", { name: "امسح بيانات المشروع" }));

    await waitFor(() => expect(mangeResetBodies).toHaveLength(1));
    /* لا مسح للجهاز إطلاقاً — البوابة توقفت عند رفض الخادم. */
    expect(transfersMock.resetAll).not.toHaveBeenCalled();
    expect(clearAll).not.toHaveBeenCalled();
    expect(wouterMocks.navigate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/لم تتغير بيانات جهازك/)).toBeTruthy());
  });

  it("س1: النص يذكر أن المشروع واسمه يبقيان، وأن المسح لا يشمل السوق ولا التوصيل، وأن البيانات لا يمكن استعادتها داخل مايكرو", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <MoneyVisibilityProvider>
          <Settings />
        </MoneyVisibilityProvider>
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));
    expect(screen.getByRole("heading", { name: "امسح بيانات المشروع" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة")).toBeTruthy());
    const panel = screen.getByText(/يبقى المشروع واسمه/);
    expect(panel.textContent).toContain("يبقى المشروع واسمه");
    expect(panel.textContent).toContain("لا يشمل المسح السوق ولا التوصيل");
    /* أمر «استرجاع المشروع» (1/1/2027): النص يقول الآن إن بيانات المشروع تُسترجع من نسخة الخادم. */
    expect(panel.textContent).toContain("يمكنك استرجاع بيانات المشروع من نسخة الخادم التي نُزّلت إلى جهازك");
  });

  it("س1: changed_since_export يعرض نصّه الحرفي ولا يمسح الجهاز", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <MoneyVisibilityProvider>
          <Settings />
        </MoneyVisibilityProvider>
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));
    fireEvent.click(screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة")).toBeTruthy());
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/account/mange/export") {
          return new Response(JSON.stringify({ exists: true, digest: DIGEST, envelope: {} }), {
            status: 200,
          });
        }
        if (url === "/api/account/mange/reset") {
          void init;
          return new Response(
            JSON.stringify({
              error: {
                code: "conflict",
                message: "سُجّلت عملية بعد النسخة. نزّل نسخة جديدة ثم أعد المسح.",
                details: { reason: "changed_since_export" },
              },
            }),
            { status: 409 },
          );
        }
        return new Response(JSON.stringify({ error: { code: "not_found", message: "غير موجود" } }), {
          status: 404,
        });
      }),
    );
    fireEvent.change(screen.getByPlaceholderText("اسم المشروع"), { target: { value: "ورشة اختبار" } });
    fireEvent.click(screen.getByRole("button", { name: "امسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText(/سُجّلت عملية بعد النسخة/)).toBeTruthy());
    expect(transfersMock.resetAll).not.toHaveBeenCalled();
    expect(wouterMocks.navigate).not.toHaveBeenCalled();
  });

  it("س1: نجح مسح الخادم وفشل تنظيف الهاتف — رسالة صادقة وزر إعادة محاولة لا يُعيد مسح الخادم", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    transfersMock.resetAll.mockResolvedValueOnce({ ok: false, message: "تعذر مسح بيانات الجهاز." } as never);
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <MoneyVisibilityProvider>
          <Settings />
        </MoneyVisibilityProvider>
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));
    fireEvent.click(screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة")).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText("اسم المشروع"), { target: { value: "ورشة اختبار" } });
    fireEvent.click(screen.getByRole("button", { name: "امسح بيانات المشروع" }));
    await waitFor(() => expect(mangeResetBodies).toHaveLength(1));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          name: "مُسحت بيانات المشروع من الخادم، ولم يكتمل المسح من هذا الهاتف.",
        }),
      ).toBeTruthy(),
    );
    expect(
      screen.getAllByText("مُسحت بيانات المشروع من الخادم، ولم يكتمل المسح من هذا الهاتف."),
    ).toHaveLength(2);

    /* إعادة المحاولة تعيد تنظيف الهاتف وحده — الخادم لا يُمسح مرتين. */
    fireEvent.click(screen.getByRole("button", { name: "إكمال المسح من الهاتف" }));
    await waitFor(() => expect(transfersMock.resetAll).toHaveBeenCalledTimes(2));
    expect(mangeResetBodies).toHaveLength(1);
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/"));
  });

  /* تعديل موثق (تصحيح ت4 — أمر التصحيحات 31/12/2026): هذا الاختبار كان
   * يثبت أن مسح الهاتف بلا مشروع خادمي يقبل اسم المشروع كأي نص — والأمر
   * غيّر التأكيد في هذه الحالة وحدها إلى العبارة الثابتة «امسح بيانات
   * الهاتف». عُدّل ليكتب العبارة، وبقي توكيده الجوهري (لا نداء مسح خادمي
   * ومسح الجهاز وحده) كما هو. */
  it("س1/ت4: حساب بلا مشروع على الخادم — العبارة الثابتة تمسح الهاتف وحده (لا نداء مسح خادمي)", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/account/mange/export") {
          return new Response(JSON.stringify({ exists: false }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: { code: "not_found", message: "غير موجود" } }), {
          status: 404,
        });
      }),
    );
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <MoneyVisibilityProvider>
          <Settings />
        </MoneyVisibilityProvider>
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));
    fireEvent.click(screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة")).toBeTruthy());
    /* تسمية الحقل وشرحه في حالة بلا مشروع خادمي تطلبان العبارة الثابتة. */
    const input = screen.getByPlaceholderText("امسح بيانات الهاتف");
    expect(screen.getByText("اكتب «امسح بيانات الهاتف» للتأكيد")).toBeTruthy();
    fireEvent.change(input, { target: { value: "امسح بيانات الهاتف" } });
    fireEvent.click(screen.getByRole("button", { name: "امسح بيانات المشروع" }));
    /* لا نداء مسح خادمي أصلاً — مسح الجهاز وحده. */
    await waitFor(() => expect(transfersMock.resetAll).toHaveBeenCalledTimes(1));
    expect(mangeResetBodies).toHaveLength(0);
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/"));
  });

  it("تصحيح ت4: بلا مشروع على الخادم — نص مختلف لا يفعّل الزر ولا يمسح شيئاً، والعبارة الصحيحة تمسح الهاتف", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/account/mange/export") {
          return new Response(JSON.stringify({ exists: false }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: { code: "not_found", message: "غير موجود" } }), {
          status: 404,
        });
      }),
    );
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <MoneyVisibilityProvider>
          <Settings />
        </MoneyVisibilityProvider>
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));
    fireEvent.click(screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة")).toBeTruthy());
    const wipeButton = () => screen.getByRole("button", { name: "امسح بيانات المشروع" }) as HTMLButtonElement;
    const input = screen.getByPlaceholderText("امسح بيانات الهاتف");
    /* الزر لا يعمل قبل كتابة العبارة. */
    expect(wipeButton().disabled).toBe(true);
    /* نص مختلف (اسم المشروع — الذي كان يُقبل قبل التصحيح) لا يفعّل الزر. */
    fireEvent.change(input, { target: { value: "ورشة اختبار" } });
    expect(wipeButton().disabled).toBe(true);
    /* نص قريب لكنه ليس العبارة (كلمة ناقصة) لا يفعّله كذلك — والفراغ في
     * الطرفين يُقص كما في تأكيد الاسم (resetNameConfirmation.trim()). */
    fireEvent.change(input, { target: { value: "امسح بيانات" } });
    expect(wipeButton().disabled).toBe(true);
    /* العبارة الصحيحة تفعّله وتمسح الهاتف — ولا نداء مسح خادمي. */
    fireEvent.change(input, { target: { value: "امسح بيانات الهاتف" } });
    await waitFor(() => expect(wipeButton().disabled).toBe(false));
    fireEvent.click(wipeButton());
    await waitFor(() => expect(transfersMock.resetAll).toHaveBeenCalledTimes(1));
    expect(mangeResetBodies).toHaveLength(0);
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/"));
  });

  it("تصحيح ت4: مع مشروع على الخادم — التأكيد يبقى باسم المشروع والسيرفر يتحقق منه كما هو", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <MoneyVisibilityProvider>
          <Settings />
        </MoneyVisibilityProvider>
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));
    fireEvent.click(screen.getByRole("button", { name: "بدء مسح بيانات المشروع" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة")).toBeTruthy());
    /* الحقل باسم المشروع (لا عبارة ثابتة) والزر مقفول حتى يُكتب. */
    const input = screen.getByPlaceholderText("اسم المشروع");
    expect(screen.queryByPlaceholderText("امسح بيانات الهاتف")).toBeNull();
    const wipeButton = () => screen.getByRole("button", { name: "امسح بيانات المشروع" }) as HTMLButtonElement;
    expect(wipeButton().disabled).toBe(true);
    /* أي نص غير فارغ يفعّل الزر — التحقق من الاسم مسؤولية الخادم لا
     * العميل (كما كان): النداء يحمل الاسم المكتوب كما هو. */
    fireEvent.change(input, { target: { value: "اسم مختلف تماماً" } });
    expect(wipeButton().disabled).toBe(false);
    fireEvent.click(wipeButton());
    await waitFor(() => expect(mangeResetBodies).toHaveLength(1));
    expect(mangeResetBodies[0]).toMatchObject({ confirmName: "اسم مختلف تماماً", exportDigest: DIGEST });
  });
});
