/** @vitest-environment jsdom */
/**
 * مركز التحكم (أمر 2/1/2027 — البند 5): ما كتبه المستخدم أثناء الصيانة.
 * الحفظ يرفضه الخادم (503 maintenance_mode) برسالة المالك: النص يظهر،
 * وما كتبه المستخدم يبقى في الحقول، وبعد انتهاء الصيانة يعيد الضغط على
 * «ابدأ» فيُحفظ مرة واحدة بنفس معرّف الطلب (لا حفظ مزدوج).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StartPage from "@/pages/manage/StartPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import { ApiError } from "@/application/network/apiClient";
import * as api from "@/application/manage/api";

vi.mock("wouter", () => ({
  useLocation: () => ["/manage/start", vi.fn()],
}));

vi.mock("@/application/manage/api", () => ({
  setupProject: vi.fn(),
}));

const setupProject = vi.mocked(api.setupProject);

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    session: { authenticated: true },
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("البند 5 — الصيانة: ما كتبه المستخدم يبقى ويُحفظ مرة واحدة بعد الانتهاء", () => {
  it("الرفض يظهر برسالة المالك والحقول كما كتبها، ثم الحفظ مرة واحدة بمعرّف الطلب نفسه", async () => {
    const maintenance = new ApiError(503, {
      code: "maintenance_mode",
      message: "نحن في صيانة حتى الساعة 11.",
      details: { message: "نحن في صيانة حتى الساعة 11." },
    });
    setupProject.mockRejectedValueOnce(maintenance).mockResolvedValueOnce({ ok: true } as never);
    render(<StartPage />);
    fireEvent.change(screen.getByTestId("manage-start-name"), { target: { value: "مطبخ أم ليث" } });
    fireEvent.change(screen.getByTestId("manage-start-cash"), { target: { value: "85" } });
    const start = screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.start"] });
    fireEvent.click(start);
    await waitFor(() => expect(setupProject).toHaveBeenCalledTimes(1));
    /* رسالة المالك تظهر، وما كتبه باقٍ في الحقول. */
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("نحن في صيانة حتى الساعة 11."),
    );
    expect((screen.getByTestId("manage-start-name") as HTMLInputElement).value).toBe("مطبخ أم ليث");
    expect((screen.getByTestId("manage-start-cash") as HTMLInputElement).value).toBe("85");
    const firstRequest = setupProject.mock.calls[0]![0] as { requestId: string; projectName: string };
    /* بعد انتهاء الصيانة: الضغط مرة أخرى يحفظ بنفس معرّف الطلب — لا حفظ مزدوج. */
    await waitFor(() => expect((start as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(start);
    await waitFor(() => expect(setupProject).toHaveBeenCalledTimes(2));
    const secondRequest = setupProject.mock.calls[1]![0] as { requestId: string; projectName: string };
    expect(secondRequest.requestId).toBe(firstRequest.requestId);
    expect(secondRequest.projectName).toBe("مطبخ أم ليث");
    /* نجح الحفظ مرة (النداء الثاني) ولم يبقَ تنبيه الصيانة. */
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
