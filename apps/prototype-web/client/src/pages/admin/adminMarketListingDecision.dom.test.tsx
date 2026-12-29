/** @vitest-environment jsdom */
/**
 * ص11 (أمر 29/12/2026): الإدارة بلا اتصال — فشل الشبكة في قرار الإعلان
 * يعرض «أنت غير متصل. لم يُحفظ شيء.» (mk.adm.offline) لا «تعذر التحميل
 * الآن — أعد المحاولة.» التي كانت رسالة تحميل لفعل قرار، وخطأ السيرفر
 * يبقي رسالته كما هي، و409 يبقى بنصيه الخاصين (سوق-21). زر «اقبل» يبقى
 * بلا نتيجة والقرار لم يُحفظ.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/application/network/apiClient";
import { AdminMarketListingDecision } from "./adminMarketListingDecision";
import type { AdminListingDetail } from "@/application/admin";

const serviceMocks = vi.hoisted(() => ({
  fetchAdminListingDetail: vi.fn(),
  postAdminListingDecision: vi.fn(),
  postAdminListingSuspend: vi.fn(),
  postAdminListingUnsuspend: vi.fn(),
}));

vi.mock("@/application/admin", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/admin")>();
  return {
    ...actual,
    fetchAdminListingDetail: serviceMocks.fetchAdminListingDetail,
    postAdminListingDecision: serviceMocks.postAdminListingDecision,
    postAdminListingSuspend: serviceMocks.postAdminListingSuspend,
    postAdminListingUnsuspend: serviceMocks.postAdminListingUnsuspend,
  };
});

/* المعاينة ليست موضوع هذا الاختبار — سطح ثابت يكفي. */
vi.mock("./adminMarketListingPreview", () => ({
  AdminMarketListingPreview: () => <div data-testid="admin-market-preview-stub" />,
}));

function detailPayload(): AdminListingDetail {
  return {
    listing: {} as AdminListingDetail["listing"],
    vendor: {
      id: "ven_1",
      displayName: "شركة النور للتغليف",
      vendorType: "manufacturer",
      trustLevel: "new",
      verifiedStatus: "none",
      acceptedListings: 0,
      memberSince: 1_735_000_000_000,
    },
    contactPhone: { phone: "0790000000", newUnverified: false },
    whatsappPhone: null,
    status: "review",
    revisionStatus: "none",
    changes: null,
    statusReason: null,
    publishedAt: null,
    submittedAt: 1_735_000_000_000,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchAdminListingDetail.mockResolvedValue(detailPayload());
});

afterEach(() => {
  cleanup();
});

describe("ص11 — قرار الإعلان بلا اتصال", () => {
  it("انقطاع الشبكة عند «اقبل»: «أنت غير متصل. لم يُحفظ شيء.» لا رسالة التحميل", async () => {
    serviceMocks.postAdminListingDecision.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AdminMarketListingDecision listingId="lst_r" subTab="pending" onDecided={() => undefined} />);
    const accept = await screen.findByTestId("admin-market-accept", {}, { timeout: 3000 });
    fireEvent.click(accept);
    const notice = await screen.findByTestId("admin-market-decision-error", {}, { timeout: 3000 });
    expect(notice.textContent).toContain("أنت غير متصل. لم يُحفظ شيء.");
    expect(notice.textContent).not.toContain("تعذر التحميل الآن");
    /* القرار لم يُحفظ — الزر باق ولم تُعلن النتيجة. */
    expect(screen.queryByText("تم")).toBeNull();
  });

  it("خطأ السيرفر عند «اقبل» يبقي رسالته كما هي ولا رسالة انقطاع", async () => {
    serviceMocks.postAdminListingDecision.mockRejectedValue(
      new ApiError(500, { code: "server_error", message: "خطأ" }),
    );
    render(<AdminMarketListingDecision listingId="lst_r" subTab="pending" onDecided={() => undefined} />);
    const accept = await screen.findByTestId("admin-market-accept", {}, { timeout: 3000 });
    fireEvent.click(accept);
    const notice = await screen.findByTestId("admin-market-decision-error", {}, { timeout: 3000 });
    expect(notice.textContent).toContain("تعذر التحميل الآن — أعد المحاولة.");
    expect(notice.textContent).not.toContain("أنت غير متصل");
  });
});
