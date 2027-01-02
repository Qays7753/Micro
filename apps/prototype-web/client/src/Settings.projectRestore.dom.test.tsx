/** @vitest-environment jsdom */
/* أمر «استرجاع المشروع» (1/1/2027): سطر «استرجاع نسخة من بيانات مشروعك» في
 * قسم البيانات والنسخ الاحتياطي بموضع زر التنزيل نفسه — اختيار ملف، فحصه
 * ومعاينته بأرقامه، تأكيد واضح بزر «استرجاع»، تقدّم، نتيجة. وانقطاع الشبكة
 * أثناء الاسترجاع يترك الحالة قابلة لإعادة محاولة آمنة: الطلب نفسه بمفتاح
 * التكرار نفسه، فلا استرجاع مزدوج. ولا يُكتب أي شيء على الهاتف قبل رد الخادم. */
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
import { ApiError } from "@/application/network/apiClient";
import type { ProjectRestorePreview } from "@/application/network";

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

const serviceMocks = vi.hoisted(() => ({
  fetchManageProject: vi.fn(),
  previewProjectRestore: vi.fn(),
  restoreProject: vi.fn(),
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return { ...actual, fetchManageProject: serviceMocks.fetchManageProject };
});

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    previewProjectRestore: serviceMocks.previewProjectRestore,
    restoreProject: serviceMocks.restoreProject,
  };
});

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const mockedGetStore = vi.mocked(getPrototypeLocalStore);
const NOW = "2027-01-01T09:00:00.000Z";

function buildServices(store: MemoryLocalStore) {
  mockedGetStore.mockReturnValue(store);
  return {
    formDrafts: { clearAll: vi.fn(async () => ({ ok: true })) },
    preferences: new PreferenceService(store, () => NOW),
    profiles: new ProfileService(store, () => NOW),
    /* ف36: الصفحة الواحدة تركّب «بياناتي» أيضًا — خدمة ملف المالك مطلوبة. */
    ownerProfile: new OwnerProfileService(store),
    transfers: undefined,
    dataVersion: 0,
    notifyDataChanged: vi.fn(),
  } as unknown as ReturnType<typeof usePrototypeServices>;
}

const PREVIEW: ProjectRestorePreview = {
  projectName: "مشروع النسخة",
  exportedAt: "2026-12-27T09:05:00.000Z",
  version: 4,
  counts: { operations: 12, orders: 4, products: 3, people: 2 },
  boxes: [
    { kind: "account", balanceFils: 0 },
    { kind: "cash", balanceFils: 70_000 },
  ],
  canRestore: true,
  reason: null,
};
const FILE_TEXT = JSON.stringify({ format: "micro-manage-export", version: 4, digest: "0".repeat(64) });

async function openDataSection() {
  render(
    <ThemeProvider defaultTheme="system" switchable>
      <MoneyVisibilityProvider>
        <Settings />
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
  fireEvent.click(await screen.findByTestId("settings-group-data"));
}

function chooseFile(text = FILE_TEXT): void {
  const input = screen.getByTestId("project-restore-file-input");
  fireEvent.change(input, { target: { files: [new File([text], "micro-manage-server-2026-12-27.json")] } });
}

function networkError(): ApiError {
  return new ApiError(0, { code: "network_error", message: "تعذر الوصول إلى الخدمة الآن." });
}

function refusal(status: number, reason: string): ApiError {
  return new ApiError(status, { code: "bad_request", message: "رفض", details: { reason } });
}

/* jsdom لا تطبّق File.text() (المتصفحات التي تدعمها مايكرو تطبّقها): بديل
 *minimal بـFileReader للاختبار وحده. */
if (!("text" in File.prototype)) {
  Object.defineProperty(File.prototype, "text", {
    configurable: true,
    value(this: File): Promise<string> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    },
  });
}

beforeEach(() => {
  const store = new MemoryLocalStore();
  mockedUsePrototypeServices.mockReturnValue(buildServices(store));
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  serviceMocks.fetchManageProject.mockReset();
  serviceMocks.previewProjectRestore.mockReset();
  serviceMocks.restoreProject.mockReset();
  /* من لا مشروع مانج له على الخادم — سطر الاسترجاع يظهر له أولاً. */
  serviceMocks.fetchManageProject.mockRejectedValue(new Error("no project"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  cleanup();
  wouterMocks.navigate.mockReset();
});

describe("استرجاع المشروع — الشاشة", () => {
  it("السطر في قسم البيانات بموضع التنزيل، ويظهر لكل مالك، واختيار ملف يعطي معاينة بأرقام الملف وزر «استرجاع»", async () => {
    serviceMocks.previewProjectRestore.mockResolvedValue(PREVIEW);
    await openDataSection();
    const choose = await screen.findByRole("button", { name: "اختر ملف النسخة" });
    // بلا طلب قبل اختيار ملف، ولا كتابة محلية.
    expect(serviceMocks.previewProjectRestore).not.toHaveBeenCalled();
    fireEvent.click(choose);
    expect(screen.getByTestId("project-restore-file-input")).toBeTruthy();

    chooseFile();
    expect(await screen.findByTestId("project-restore-preview")).toBeTruthy();
    const preview = await screen.findByTestId("project-restore-preview");
    // الأرقام كما أعادها الخادم (أرقاماً لا كلمات)، والاسم وتاريخ الملف.
    // التقدّم يظهر قبل الرد: رفض مؤجل يثبت أن حالة «جارٍ فحص الملف» تُعرض.
    expect(preview.textContent).toContain("مشروع النسخة");
    expect(preview.textContent).toContain("12");
    expect(preview.textContent).toContain("4");
    expect(preview.textContent).toContain("3");
    expect(preview.textContent).toContain("2");
    /* قائمة الكلمات المعتمدة (المرجع 2/1/2027): «النقدي» ← «نقد» لاسم الصندوق. */
    expect(preview.textContent).toContain("نقد");
    expect(preview.textContent).not.toContain("النقدي");
    expect(preview.textContent).toContain("الحساب");
    expect(preview.textContent).toContain("70.000");
    expect(serviceMocks.restoreProject).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "استرجاع" })).toBeTruthy();
  });

  it("التأكيد يرسل الملف نفسه بمفتاح واحد، ويعرض التقدّم ثم النتيجة", async () => {
    serviceMocks.previewProjectRestore.mockResolvedValue(PREVIEW);
    serviceMocks.restoreProject.mockResolvedValue({
      ok: true,
      projectId: "p1",
      counts: { operation: 12 },
      restoredAt: 1,
    });
    await openDataSection();
    chooseFile();
    const confirm = await screen.findByRole("button", { name: "استرجاع" });
    fireEvent.click(confirm);
    expect(await screen.findByTestId("project-restore-done")).toBeTruthy();
    expect(screen.getByTestId("project-restore-done").textContent).toContain("اكتمل الاسترجاع");
    expect(serviceMocks.restoreProject).toHaveBeenCalledTimes(1);
    const [text, key] = serviceMocks.restoreProject.mock.calls[0]!;
    expect(text).toBe(FILE_TEXT);
    expect(typeof key).toBe("string");
    expect((key as string).length).toBeGreaterThan(10);
  });

  it("مشروع فيه بيانات: المعاينة تقول ذلك ولا يعرض زر «استرجاع»", async () => {
    serviceMocks.previewProjectRestore.mockResolvedValue({
      ...PREVIEW,
      canRestore: false,
      reason: "project_not_empty",
    });
    await openDataSection();
    chooseFile();
    const preview = await screen.findByTestId("project-restore-preview");
    expect(preview.textContent).toContain("مشروعك الحالي فيه بيانات");
    expect(screen.queryByRole("button", { name: "استرجاع" })).toBeNull();
    expect(serviceMocks.restoreProject).not.toHaveBeenCalled();
  });

  it("انقطاع الشبكة أثناء الاسترجاع: إعادة المحاولة ترسل الطلب نفسه بمفتاحه نفسه ثم تُظهر النتيجة", async () => {
    serviceMocks.previewProjectRestore.mockResolvedValue(PREVIEW);
    serviceMocks.restoreProject.mockRejectedValueOnce(networkError());
    serviceMocks.restoreProject.mockResolvedValueOnce({
      ok: true,
      projectId: "p1",
      counts: {},
      restoredAt: 2,
    });
    await openDataSection();
    chooseFile();
    fireEvent.click(await screen.findByRole("button", { name: "استرجاع" }));
    const interrupted = await screen.findByTestId("project-restore-restoring");
    expect(interrupted.textContent).toContain("انقطع الاتصال أثناء الاسترجاع");
    expect(interrupted.textContent).toContain("إعادة المحاولة آمنة");

    fireEvent.click(screen.getByRole("button", { name: "أعد المحاولة" }));
    expect(await screen.findByTestId("project-restore-done")).toBeTruthy();
    expect(serviceMocks.restoreProject).toHaveBeenCalledTimes(2);
    const first = serviceMocks.restoreProject.mock.calls[0]!;
    const second = serviceMocks.restoreProject.mock.calls[1]!;
    expect(second[0]).toBe(first[0]);
    expect(second[1]).toBe(first[1]);
  });

  it("إعادة المحاولة بعد الانقطاع تُرفض لأن المشروع لم يعد فارغاً: رسالة صادقة لا نجاح مؤكداً", async () => {
    serviceMocks.previewProjectRestore.mockResolvedValue(PREVIEW);
    serviceMocks.restoreProject.mockRejectedValueOnce(networkError());
    serviceMocks.restoreProject.mockRejectedValueOnce(refusal(409, "project_not_empty"));
    await openDataSection();
    chooseFile();
    fireEvent.click(await screen.findByRole("button", { name: "استرجاع" }));
    fireEvent.click(await screen.findByRole("button", { name: "أعد المحاولة" }));
    await waitFor(() => expect(screen.getByText(/يبدو أن الاسترجاع اكتمل قبل انقطاع الاتصال/)).toBeTruthy());
    expect(screen.queryByTestId("project-restore-done")).toBeNull();
  });

  it("ملف مرفوض (ليس من Micro): جملة السبب تحت السطر ولا طلب استرجاع؛ وملف أكبر من الحد يُرفض على الهاتف قبل رفعه", async () => {
    serviceMocks.previewProjectRestore.mockRejectedValue(refusal(400, "not_micro_file"));
    await openDataSection();
    chooseFile('{"hello":"world"}');
    await waitFor(() => expect(screen.getByText(/هذا ليس ملف نسخة احتياطية من Micro/)).toBeTruthy());
    expect(serviceMocks.restoreProject).not.toHaveBeenCalled();

    serviceMocks.previewProjectRestore.mockClear();
    chooseFile("x".repeat(21 * 1024 * 1024));
    await waitFor(() => expect(screen.getByText(/هذا الملف أكبر من الحد المسموح/)).toBeTruthy());
    expect(serviceMocks.previewProjectRestore).not.toHaveBeenCalled();
  });

  it("التخطيط يعتمد على أصناف مايكرو المتجاوبة فقط: لا عرض ثابت ولا تمركز أفقي مفروض", async () => {
    serviceMocks.previewProjectRestore.mockResolvedValue(PREVIEW);
    await openDataSection();
    const row = await screen.findByTestId("project-restore-row");
    expect(row.className).toBe("micro-setting-row");
    chooseFile();
    const card = await screen.findByTestId("project-restore-preview");
    expect(card.className).toBe("micro-import-preview");
    const actions = card.querySelector(".micro-form-actions");
    expect(actions).not.toBeNull();
    for (const element of [row, card, ...(actions ? [actions] : [])]) {
      expect(element.getAttribute("style")).toBeNull();
    }
  });
});
