/** @vitest-environment jsdom */
/**
 * سوق-8 (أمر المالك 25/12/2026 — المرحلة 1-ب): رفع عدة صور معاً كان ينشئ
 * مسودة لكل صورة — الجذر كما في الأمر: ensureDraft في marketEditorState
 * يقرأ info من إغلاق قديم داخل حلقة pickFiles، فينشئ كل تكرار مسودة
 * جديدة ويلحق صورته بها، والمحرر يعرض صورة واحدة. الإصلاح بالكود الحرفي
 * من الأمر: مرجع draftId ووعد creating مشترك واحد، وinputRef للحقول،
 * وتعبئة المرجع عند تحميل التعديل، وremovePhoto/movePhoto به، ومفتاح
 * فريد لكل بلاطة (الأسماء المتطابقة image.jpg كانت تتصادم).
 *
 * القبول كما في الأمر: 3 ملفات بالاسم نفسه: طلب إنشاء واحد، وثلاث
 * إلحاقات للإعلان نفسه، وثلاث بلاطات. الـAPI محاكى عند حد النقل (فحص
 * دوم — سلوك العميل هو المفحوص).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarketEditor from "@/pages/market/MarketEditor";

const wouterState = vi.hoisted(() => ({ path: "/market/vendor/new", params: {} as Record<string, string> }));
vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => wouterState.params,
  useSearch: () => "",
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionState,
}));
const sessionState = vi.hoisted(() => ({
  session: { authenticated: true },
  loading: false,
  failed: false,
  refresh: async () => undefined,
  signIn: (returnTo: string) => {
    window.location.assign(`/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`);
  },
  signOutAndRefresh: async () => undefined,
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

const CATEGORIES = [
  {
    id: 1,
    parentId: null,
    nameFull: "التغليف والتعبئة",
    nameShort: "التغليف",
    icon: "Package",
    kind: "product",
    sort: 1,
    listingCount: 5,
  },
  {
    id: 10,
    parentId: 1,
    nameFull: "علب وصناديب كرتون",
    nameShort: "علب كرتون",
    icon: "Package",
    kind: "product",
    sort: 1,
    listingCount: 3,
  },
];

const REF_CATEGORIES = {
  categories: [
    { id: 1, properties: [] },
    { id: 10, properties: [] },
  ],
};
const CITIES = {
  cities: [{ id: 1, nameAr: "عمان", nameLatin: "Amman", areas: [{ id: 11, nameAr: "خلدا" }] }],
};

function profilePayload() {
  return {
    vendor: {
      displayName: "شركة النور للتغليف",
      vendorType: "manufacturer",
      termsVersion: "2026-12-16",
      verifiedStatus: "none",
      verifiedReason: null,
      trustLevel: "new",
      memberSince: 1_735_000_000_000,
    },
    suggestedDisplayName: "مشروعي الأول",
    terms: {
      version: "2026-12-16",
      sections: [{ title: "ما هذا السوق", body: "سوق Micro يعرض إعلانات الموردين." }],
    },
    activeListings: 0,
    activeListingsLimit: 50,
    lastListingTemplate: null,
  };
}

/* عدادات المسار: إنشاء المسودة والرفعات والإلحاقات. */
let createCalls = 0;
let uploadCounter = 0;
const attachedByListing = new Map<string, string[]>();

function editorRoutes() {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url === "/api/market/v2/vendor/profile" && method === "GET") {
      return jsonResponse(profilePayload());
    }
    if (url === "/api/market/v2/categories") return jsonResponse({ categories: CATEGORIES });
    if (url === "/api/market/ref/categories") return jsonResponse(REF_CATEGORIES);
    if (url === "/api/market/ref/cities") return jsonResponse(CITIES);
    if (url === "/api/market/v2/vendor/listings" && method === "POST") {
      createCalls += 1;
      return jsonResponse(
        {
          listing: {
            id: "lst_new",
            listingNo: 1,
            status: "draft",
            revisionStatus: "none",
            rejectionReason: null,
            publishedAt: null,
            hasPendingRevision: false,
          },
          gallery: [],
        },
        201,
      );
    }
    if (url === "/api/media?purpose=market_listing_media" && method === "POST") {
      uploadCounter += 1;
      return jsonResponse({ media: { id: `md_${uploadCounter}` } });
    }
    const attachMatch = url.match(/^\/api\/market\/v2\/vendor\/listings\/([^/]+)\/media$/);
    if (attachMatch !== null && method === "POST") {
      const listingId = attachMatch[1]!;
      const body = JSON.parse(String(init?.body ?? "{}")) as { mediaId?: string };
      const attached = attachedByListing.get(listingId) ?? [];
      if (typeof body.mediaId === "string" && !attached.includes(body.mediaId)) attached.push(body.mediaId);
      attachedByListing.set(listingId, attached);
      return jsonResponse({
        gallery: attached.map((mediaId, index) => ({
          mediaId,
          sort: index + 1,
          kind: index === 0 ? "cover" : "gallery",
          url: `/api/media/${mediaId}`,
        })),
      });
    }
    return jsonResponse({ error: { code: "not_implemented" } }, 404);
  };
}

beforeEach(() => {
  fetchMock.mockReset();
  createCalls = 0;
  uploadCounter = 0;
  attachedByListing.clear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("سوق-8: رفع عدة صور معاً", () => {
  it("ثلاثة ملفات بالاسم نفسه: طلب إنشاء واحد وثلاث إلحاقات للإعلان نفسه وثلاث بلاطات", async () => {
    fetchMock.mockImplementation(editorRoutes());
    wouterState.path = "/market/vendor/new";
    wouterState.params = {};
    render(<MarketEditor />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    /* ثلاثة ملفات بالاسم نفسه — كالهواتف التي تسمي كل الصور image.jpg */
    fireEvent.change(input, {
      target: {
        files: [
          new File([new Uint8Array([137, 80, 78, 71, 1])], "image.jpg", { type: "image/jpeg" }),
          new File([new Uint8Array([137, 80, 78, 71, 2])], "image.jpg", { type: "image/jpeg" }),
          new File([new Uint8Array([137, 80, 78, 71, 3])], "image.jpg", { type: "image/jpeg" }),
        ],
      },
    });

    await waitFor(
      () => {
        expect(screen.getAllByTestId("market-photo-tile")).toHaveLength(3);
      },
      { timeout: 5000 },
    );

    /* طلب إنشاء واحد — لا مسودة لكل صورة */
    expect(createCalls).toBe(1);
    /* ثلاث إلحاقات كلها للإعلان نفسه */
    expect(attachedByListing.get("lst_new")).toEqual(["md_1", "md_2", "md_3"]);
    expect(attachedByListing.size).toBe(1);
    /* وثلاث بلاطات ظاهرة — أسماء المعرض من عناوين الوسائط كما اليوم */
    expect(screen.getAllByTestId("market-photo-tile").map(tile => tile.getAttribute("data-name"))).toEqual([
      "md_1",
      "md_2",
      "md_3",
    ]);
  });
});
