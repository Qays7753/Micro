/** @vitest-environment jsdom */
/**
 * مراجعة الكود على PR #479 (27/12/2026 — الخطأ 1): قسم صورتي الحساب —
 * طلب واحد عند فتح القسم، وطلب إعادة واحد بعد كل رفع أو حذف. كانت
 * refresh تُنشأ في كل رسم وهي نفسها في اعتماديات useEffect فأعاد كل رسم
 * تشغيل التأثير وطلب /api/account/photos بلا توقف.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountPhotosSection } from "@/components/profile/AccountPhotosSection";

const serviceMocks = vi.hoisted(() => ({
  fetchPhotos: vi.fn(),
  setPhoto: vi.fn(),
  removePhoto: vi.fn(),
  resize: vi.fn(),
}));

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    fetchAccountPhotos: serviceMocks.fetchPhotos,
    setAccountPhoto: serviceMocks.setPhoto,
    removeAccountPhoto: serviceMocks.removePhoto,
  };
});

vi.mock("@/application/market", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/market")>();
  return {
    ...actual,
    resizeImageForUpload: serviceMocks.resize,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchPhotos.mockResolvedValue({ identityPhotoMediaId: null, projectPhotoMediaId: "med_1" });
  serviceMocks.setPhoto.mockResolvedValue("med_2");
  serviceMocks.removePhoto.mockResolvedValue(undefined);
  serviceMocks.resize.mockImplementation(async (file: Blob) => ({ blob: file, contentType: file.type }));
});

afterEach(() => cleanup());

/** مهلة هدوء: لو كانت حلقة النداءات حية لتكررت خلالها مرات كثيرة. */
async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 60));
}

describe("مراجعة PR #479 — الخطأ 1: نداء واحد للقسم لا حلقة", () => {
  it("فتح القسم = طلب واحد فقط", async () => {
    render(<AccountPhotosSection />);
    await waitFor(() => expect(screen.getByTestId("account-photos")).toBeTruthy());
    await waitFor(() => expect(serviceMocks.fetchPhotos).toHaveBeenCalledTimes(1));
    await settle();
    expect(serviceMocks.fetchPhotos).toHaveBeenCalledTimes(1);
  });

  it("بعد رفع صورة مشروع = طلب إعادة واحد فقط", async () => {
    render(<AccountPhotosSection />);
    await waitFor(() => expect(serviceMocks.fetchPhotos).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByTestId("account-photo-project-input"), {
      target: { files: [new File([new Uint8Array([137, 80, 78, 71, 1])], "a.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(serviceMocks.setPhoto).toHaveBeenCalledTimes(1));
    await settle();
    expect(serviceMocks.fetchPhotos).toHaveBeenCalledTimes(2);
  });

  it("بعد حذف صورة مشروع = طلب إعادة واحد فقط", async () => {
    render(<AccountPhotosSection />);
    await waitFor(() => expect(screen.getByTestId("account-photo-project-preview")).toBeTruthy());
    fireEvent.click(screen.getByText("احذف الصورة"));
    await waitFor(() => expect(serviceMocks.removePhoto).toHaveBeenCalledTimes(1));
    await settle();
    expect(serviceMocks.fetchPhotos).toHaveBeenCalledTimes(2);
  });
});
