/** @vitest-environment jsdom */
/* 4ج — قبول شرط الإطلاق (خطة التنفيذ §الجزء 4ج): زر «ابدأ من جديد» يمسح
 * بيانات مانج **على الخادم** — مسار البوابة كاملاً في الإعدادات: بدء
 * المسار يصدّر المحلي المُتحقق **ويصدّر بيانات مانج الخادمية ويُنزّلها**
 * (لا يبدأ المسح قبل تصدير ناجح لكلتيهما)، ثم التأكيد المكتوب «ابدأ من
 * جديد» يمسح الخادم أولاً (الكلمة الحرفية + الهضم الذي قفل المسح على
 * الحالة المُصدَّرة) ثم مسح الجهاز — وفشل الخادم يوقف كل شيء صادقاً
 * فلا يُمس الجهاز. */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices, getPrototypeLocalStore } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import Settings from "@/pages/Settings";
import { ThemeProvider } from "@/contexts/ThemeContext";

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

  it("الدورة الكاملة: تصدير الخادم يُنزّل، والتأكيد المكتوب يمسح الخادم (الكلمة+الهضم) ثم الجهاز", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <Settings />
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));

    /* بدء المسار — التصدير المحلي المُتحقق ثم تصدير الخادم (كلاهما قبل أي مسح). */
    fireEvent.click(screen.getByRole("button", { name: "بدء مسار المشروع الجديد" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة ومُتحقق منها")).toBeTruthy());
    expect(transfersMock.createVerifiedExport).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fetchCalls).toContain("/api/account/mange/export"));

    /* التأكيد المكتوب حرفياً — الكلمة نفسها التي يقفل بها الخادم المسح. */
    const confirmInput = screen.getByPlaceholderText("ابدأ من جديد");
    fireEvent.change(confirmInput, { target: { value: "ابدأ من جديد" } });
    fireEvent.click(screen.getByRole("button", { name: "امسح وابدأ من جديد" }));

    /* مسح الخادم أولاً: الكلمة والهضم الحرفيان. */
    await waitFor(() => expect(mangeResetBodies).toHaveLength(1));
    expect(mangeResetBodies[0]).toEqual({ confirm: "ابدأ من جديد", exportDigest: DIGEST });

    /* ثم مسح الجهاز — بعد نظافة الخادم. */
    await waitFor(() => expect(transfersMock.resetAll).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(clearAll).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/"));
  });

  it("فشل مسح الخادم يوقف البوابة كلها: الجهاز لا يُمس ولا يُمسح شيء محلياً", async () => {
    await new ProfileService(store, () => NOW).create("ورشة اختبار");
    render(
      <ThemeProvider defaultTheme="system" switchable>
        <Settings />
      </ThemeProvider>,
    );
    fireEvent.click(await screen.findByTestId("settings-group-data"));
    fireEvent.click(screen.getByRole("button", { name: "بدء مسار المشروع الجديد" }));
    await waitFor(() => expect(screen.getByText("النسخة الاحتياطية جاهزة ومُتحقق منها")).toBeTruthy());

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

    const confirmInput = screen.getByPlaceholderText("ابدأ من جديد");
    fireEvent.change(confirmInput, { target: { value: "ابدأ من جديد" } });
    fireEvent.click(screen.getByRole("button", { name: "امسح وابدأ من جديد" }));

    await waitFor(() => expect(mangeResetBodies).toHaveLength(1));
    /* لا مسح للجهاز إطلاقاً — البوابة توقفت عند رفض الخادم. */
    expect(transfersMock.resetAll).not.toHaveBeenCalled();
    expect(clearAll).not.toHaveBeenCalled();
    expect(wouterMocks.navigate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/بيانات جهازك كما هي ولم يُمس شيء منها/)).toBeTruthy());
  });
});
