/** @vitest-environment jsdom */
/*
 * EX-D18 (2026-11-12) — فحوص مباشرة لأسطح السوق: محرر إعلان السوق
 * وطابور مراجعة السوق. الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4،
 * 18/12/2026): فحوص «التحديث الرقمي المباشر» لمساحة المورد القديمة
 * حُذفت مع صفحتها المحذوفة (MarketVendorWorkspace — سجل الحذف M1.9/D-10)؛
 * سلوكها الخادمي محروس بفحوص العامل الحية، والتحديث السريع الجديد S-02
 * مفحوص في فحوص إعلاناتي (wave-5 step 5).
 * الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): فحوص أسطح v1
 * الخمسة (تفاصيل الحجز، دليل السائقين، طابور مراجعة التوصيل، إجابة
 * محاولة الاتصال OD15، والموافقة/التعليمات/التعديل OD10/OD11) حُذفت
 * مع صفحاتها المحذوفة — سلوكها الخادمي مُحروس بفحوص v2 الحية في
 * pages/delivery/*.dom.test.tsx؛ الـAPI محاكى عند حد النقل.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UnsavedChangesProvider } from "@/components/forms/UnsavedChangesGuard";
import MarketListingEditor from "@/pages/MarketListingEditor";
import MarketReview from "@/pages/MarketReview";

const wouterMocks = vi.hoisted(() => ({ location: "/delivery", search: "" }));
vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, vi.fn()],
  useParams: () => ({}),
  useSearch: () => wouterMocks.search,
}));

const fetchMock = vi.fn();

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => data,
    text: async () => JSON.stringify(data),
    clone() {
      return this;
    },
  } as unknown as Response;
}

function mockApi(handlers: Record<string, unknown>): void {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), "http://local").pathname;
    for (const [prefix, payload] of Object.entries(handlers)) {
      if (path.startsWith(prefix)) return jsonResponse(payload);
    }
    if (path.startsWith("/api/auth/session")) return jsonResponse({ authenticated: true });
    return jsonResponse({}, 404);
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("market listing editor (direct)", () => {
  it("edit mode loads the existing draft work copy — never a duplicate", async () => {
    wouterMocks.location = "/market/vendor/lst_1";
    mockApi({
      "/api/market/meta": { categories: [], governorates: [] },
      "/api/market/vendor/listings/lst_1": {
        listing: {
          id: "lst_1",
          status: "draft",
          revisionStatus: "none",
          title: "أكواب تغليف",
          category: "packaging",
          governorate: "عمان",
          description: "وصف قائم",
          contact: { type: "phone", value: "+962790000001" },
          pricing: { mode: "fixed", priceMicroJod: "1500000", basis: { units: "12", unit: "حبة" } },
          quantity: { unit: "حبة", minQuantityMilli: "24000", stepMilli: "12000", unpacked: true },
          mediaIds: [],
        },
      },
    });
    render(
      <UnsavedChangesProvider navigate={() => {}}>
        <MarketListingEditor />
      </UnsavedChangesProvider>,
    );
    const title = await screen.findByDisplayValue("أكواب تغليف");
    expect(title).toBeTruthy();
    // the exact reviewed price (1.5 JOD) and quantity (24) come back as strings
    expect(await screen.findByDisplayValue("1.5")).toBeTruthy();
    expect(await screen.findByDisplayValue("24")).toBeTruthy();
    expect(await screen.findByText("تعديل إعلان")).toBeTruthy();
  });
});

describe("market review queue (direct)", () => {
  it("renders labeled profile fields and statuses — never raw JSON", async () => {
    wouterMocks.location = "/market/review";
    mockApi({
      "/api/market/review/queue": {
        profiles: [
          {
            id: "sp_1",
            work_copy_json: JSON.stringify({
              displayName: "مورد التجربة",
              contactPhone: "+962790000009",
              governorate: "إربد",
            }),
            submitted_at: 1,
          },
        ],
        listings: [
          {
            id: "lst_9",
            title: "إعلان قيد المراجعة",
            status: "submitted",
            revision_status: "none",
            work_copy_json: "{}",
          },
        ],
        media: [],
        reports: [{ id: 1, object_id: "lst_9", reason: "misleading", details: null }],
      },
    });
    render(<MarketReview />);
    expect(await screen.findByText(/مورد التجربة/)).toBeTruthy();
    expect(await screen.findByText(/مضلل/)).toBeTruthy();
    // the raw JSON blob must never reach the reviewer
    expect(screen.queryByText(/work_copy_json/)).toBeNull();
    expect(screen.queryByText(/\{/)).toBeNull();
  });
});
