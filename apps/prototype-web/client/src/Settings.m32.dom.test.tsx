/** @vitest-environment jsdom */
/* M-32 (أمر حماية البيانات والتوصيل 26/12/2026): زر «نزّل نسخة من بيانات
 * مشروعك» في قسم البيانات والنسخ الاحتياطي — زر مستقل يستخدم تصدير الخادم
 * الموجود (exportAccountMange) بلا مسح وبلا أي خطوة بعده، والجملة تحته
 * صادقة («للاحتفاظ فقط. لا يمكن استعادتها داخل Micro حالياً.»)، ولا يظهر
 * لمن لا مشروع مانج له على الخادم. القبول: الضغط ينزّل الملف وتظهر رسالة
 * إتمام وبيانات المستخدم وجلسته كما هي؛ والضغط بلا إنترنت يظهر رسالة ولا
 * ينزل ملفاً فارغاً (لا Blob قبل رد ناجح). */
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

const serviceMocks = vi.hoisted(() => ({
  fetchManageProject: vi.fn(),
  exportAccountMange: vi.fn(),
}));

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return { ...actual, fetchManageProject: serviceMocks.fetchManageProject };
});

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    exportAccountMange: serviceMocks.exportAccountMange,
    resetAccountMange: actual.resetAccountMange,
  };
});

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const NOW = "2026-12-27T09:00:00.000Z";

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

const mockedGetStore = vi.mocked(getPrototypeLocalStore);
let store: MemoryLocalStore;
let createObjectUrlSpy: ReturnType<typeof vi.fn>;
let revokeObjectUrlSpy: ReturnType<typeof vi.fn>;
/* M-32: نسخة مطبوعة صريحة من الجاسوس — `ReturnType<typeof vi.fn>` العمياء
 * تعطي `Mock<Procedure | Constructable>` فترفض mockImplementation (خطأ
 * typecheck حقيقي كان سيكسر CI). */
let anchorClickSpy: ReturnType<typeof vi.fn<(this: HTMLAnchorElement) => void>>;
let clickedAnchor: HTMLAnchorElement | null;
let originalCreateObjectURL: unknown;
let originalRevokeObjectURL: unknown;

beforeEach(() => {
  store = new MemoryLocalStore();
  mockedUsePrototypeServices.mockReturnValue(buildServices(store));
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  serviceMocks.fetchManageProject.mockReset();
  serviceMocks.exportAccountMange.mockReset();
  /* jsdom لا تنفّذ URL.createObjectURL ولا تنزيل الرابط — نستبدل الدالتين
   * فقط (لا الصنف كله) للتحقق من القبول: الملف يُنشأ فقط بعد رد ناجح،
   * والاسم واللاحقة صادقان من الرابط الذي نُقر. */
  createObjectUrlSpy = vi.fn(() => "blob:mock-m32");
  revokeObjectUrlSpy = vi.fn();
  originalCreateObjectURL = (URL as { createObjectURL?: unknown }).createObjectURL;
  originalRevokeObjectURL = (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
  (URL as { createObjectURL?: unknown }).createObjectURL = createObjectUrlSpy;
  (URL as { revokeObjectURL?: unknown }).revokeObjectURL = revokeObjectUrlSpy;
  clickedAnchor = null;
  anchorClickSpy = vi.fn(function (this: HTMLAnchorElement) {
    clickedAnchor = this;
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(anchorClickSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  (URL as { createObjectURL?: unknown }).createObjectURL = originalCreateObjectURL;
  (URL as { revokeObjectURL?: unknown }).revokeObjectURL = originalRevokeObjectURL;
  cleanup();
  wouterMocks.navigate.mockReset();
});

const ENVELOPE = {
  format: "micro-manage-export",
  version: 3,
  exportedAt: "2026-12-27T09:05:00.000Z",
  digest: "0".repeat(64),
  project: { id: "p1", name: "مشروع النسخة" },
  paymentSchedules: [],
  paymentOccurrences: [],
};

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

describe("M-32 — نزّل نسخة من بيانات مشروعك (زر مستقل بلا مسح)", () => {
  it("يظهر الزر والجملة تحته لمن له مشروع مانج على الخادم، والضغط ينزّل الملف بلا مسح ولا خطوة بعده", async () => {
    serviceMocks.fetchManageProject.mockResolvedValue({ projectId: "p1", name: "مشروع النسخة" });
    serviceMocks.exportAccountMange.mockResolvedValue({
      exists: true,
      digest: "0".repeat(64),
      envelope: ENVELOPE,
    });
    await openDataSection();

    const button = await screen.findByRole("button", { name: "نزّل نسخة من بيانات مشروعك" });
    /* أمر «استرجاع المشروع» (1/1/2027): الجملة صادقة الآن — النسخة تُسترجع من القسم نفسه. */
    expect(
      screen.getByText("احفظها في مكان آمن خارج هذا الجهاز؛ يمكنك استرجاعها من هذا القسم."),
    ).toBeTruthy();
    fireEvent.click(button);

    await waitFor(() => expect(serviceMocks.exportAccountMange).toHaveBeenCalledTimes(1));
    /* الملف نُزل من رد الخادم الناجح — لا مسح ولا resetAccountMange ولا
     * أي خطوة بعده (استدعاء واحد للتصدير فقط). */
    await waitFor(() => expect(createObjectUrlSpy).toHaveBeenCalledTimes(1));
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(clickedAnchor).not.toBeNull();
    expect(clickedAnchor!.download).toContain("micro-manage-server-");
    expect(clickedAnchor!.download).toMatch(/\.json$/);
    /* رسالة الإتمام الصادقة — البيانات والجلسة كما هي. */
    await waitFor(() => expect(screen.getByText(/نُزّلت نسخة من بيانات مشروعك/)).toBeTruthy());
    /* بوابة «ابدأ من جديد» لم تُفتح — الزر مستقل بلا خطوة بعده. */
    expect(screen.queryByText(/اكتب «ابدأ من جديد» للتأكيد/)).toBeNull();
  });

  it("الضغط بلا اتصال (فشل التصدير) يظهر رسالة ولا ينزّل ملفاً فارغاً", async () => {
    serviceMocks.fetchManageProject.mockResolvedValue({ projectId: "p1", name: "مشروع النسخة" });
    serviceMocks.exportAccountMange.mockRejectedValue(new Error("network unreachable"));
    await openDataSection();

    const button = await screen.findByRole("button", { name: "نزّل نسخة من بيانات مشروعك" });
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText(/تعذّر تنزيل النسخة/)).toBeTruthy());
    /* لا Blob ولا رابط — لم يُنزّل ملف فارغ. */
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    expect(anchorClickSpy).not.toHaveBeenCalled();
  });

  it("من لا مشروع مانج له على الخادم (404) لا يرى الزر أصلاً", async () => {
    serviceMocks.fetchManageProject.mockRejectedValue(Object.assign(new Error("not found"), { status: 404 }));
    await openDataSection();
    /* القسم يُفتح ويعمل؛ الزر غائب. */
    await screen.findByText("النسخ الاحتياطي والاستعادة");
    expect(screen.queryByRole("button", { name: "نزّل نسخة من بيانات مشروعك" })).toBeNull();
    expect(serviceMocks.exportAccountMange).not.toHaveBeenCalled();
  });

  it("رد الخادم بلا مشروع (exists=false) يظهر رسالة صادقة ولا ينزّل ملفاً", async () => {
    serviceMocks.fetchManageProject.mockResolvedValue({ projectId: "p1", name: "مشروع النسخة" });
    serviceMocks.exportAccountMange.mockResolvedValue({ exists: false });
    await openDataSection();

    fireEvent.click(await screen.findByRole("button", { name: "نزّل نسخة من بيانات مشروعك" }));
    await waitFor(() => expect(screen.getByText(/لا توجد بيانات مالية محفوظة في هذا الحساب/)).toBeTruthy());
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
  });
});
