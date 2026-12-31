/** @vitest-environment jsdom */
/**
 * سوق-10 (أمر المالك 25/12/2026 — المرحلة 1-ب): فشل الحفظ أو النشر صامت —
 * الجذر كما في الأمر: marketEditorState كان يحوّل كل خطأ إلى {kind:"offline"}،
 * وMarketEditor بلا فرع له، وnext فيه catch {} فارغ، وsaveDraftAndClose بلا
 * catch، وأفعال إعلاناتي (أُكّد بالتشغيل لزر «أكّد التوفر») والتحديث السريع
 * وبيانات المورد والبلاغ و«هل وصلت للمورد؟» كلها try/finally بلا catch فلا
 * يظهر من رد 400 أو 500 شيء. الإصلاح: validation (400) بأخطاء الحقول تحت
 * الحقول والانتقال لخطوتها، وfailed/offline بإعلان role=alert، ولا إغلاق
 * ولا انتقال عند الفشل — والقاعدة نفسها في كل فعل صامت.
 *
 * القبول كما في الأمر: لكل فعل: رد 400 و500 يُظهر رسالة، ولا تنتقل الشاشة.
 *
 * تكملة (مراجعة Manus 26/12/2026): ورقة التوثيق (S-04) كانت آخر فعل صامت —
 * catch في submit يمسح الخطأ (setSubmitting(false); setFieldError(null)) ولا
 * يعرض شيئاً. القبول: 400 و500 إعلان role=alert «تعذّر الإرسال.» فوق زر
 * الإرسال (نفس مكوّن Notice ومكان إعلان المحرر)، والانقطاع نص الانقطاع نفسه
 * الذي يستخدمه المحرر (mk.ed.offline_banner) — والورقة لا تُغلق ونوع الوثيقة
 * والصورة يبقيان كما هما والرسالة تختفي عند إعادة المحاولة.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarketEditor from "@/pages/market/MarketEditor";
import MarketMyListings from "@/pages/market/MarketMyListings";
import { ReportSheet, ReachabilitySheet } from "@/components/market/ActionSheets";
import { QuickUpdateSheet } from "@/pages/market/marketMyListingsQuick";
import { EditorProfileSheet } from "@/pages/market/marketEditorProfile";
import { VerificationSheet } from "@/pages/market/marketVerificationSheet";
import type { MyListingRowDto, VendorProfileViewDto } from "@/application/market";

const wouterState = vi.hoisted(() => ({ path: "/market/vendor/new", params: {} as Record<string, string> }));
vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => wouterState.params,
  useSearch: () => {
    const queryAt = wouterState.path.indexOf("?");
    return queryAt === -1 ? "" : wouterState.path.slice(queryAt + 1);
  },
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

function draftListing() {
  return {
    id: "lst_9",
    listingNo: 20931,
    status: "draft",
    revisionStatus: "none",
    rejectionReason: null,
    publishedAt: null,
    hasPendingRevision: false,
    title: "كراتين شحن مضلعة 40×30 سم",
    description: "كراتين شحن قوية بمقاسات متعددة تناسب التغليف الصناعي.",
    categoryId: 1,
    subcategoryId: 10,
    kind: null,
    condition: "new",
    madeInJordan: true,
    propertyValueIds: [],
    priceMode: "fixed",
    price: "12.500",
    priceNote: null,
    unitId: "carton",
    unitOther: null,
    minQty: "10",
    multiplier: "1",
    tiers: [],
    availability: "available",
    options: [],
    cityId: 1,
    areaId: 11,
    deliveryMode: "deliver",
    deliverCityIds: [1],
    servesCityIds: [],
    paymentMethods: ["cash"],
    contactPhone: "0791234567",
    whatsappMode: "none",
    whatsappPhone: null,
    preferredChannel: "call",
    contactHours: { always: true, days: null, from: null, to: null },
  };
}

const GALLERY = [{ mediaId: "md_1", sort: 1, kind: "cover", url: "/media/cover.jpg" }];

/** موجّه المحرر: تعديل مسودة جاهزة، مع تحكم في ردود الحفظ والإرسال. */
function editorRoutes(opts: { saveStatus?: number; submitStatus?: number; submitBody?: unknown } = {}) {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url === "/api/market/v2/vendor/profile" && method === "GET") {
      return jsonResponse(profilePayload());
    }
    if (url === "/api/market/v2/categories") return jsonResponse({ categories: CATEGORIES });
    if (url === "/api/market/ref/categories") return jsonResponse(REF_CATEGORIES);
    if (url === "/api/market/ref/cities") return jsonResponse(CITIES);
    if (url === "/api/market/v2/vendor/listings/lst_9" && method === "GET") {
      return jsonResponse({ listing: draftListing(), gallery: GALLERY });
    }
    if (url === "/api/market/v2/vendor/listings/lst_9" && method === "POST") {
      if (opts.saveStatus !== undefined) {
        return jsonResponse({ error: { code: "server_error" } }, opts.saveStatus);
      }
      return jsonResponse({ listing: draftListing(), gallery: GALLERY });
    }
    if (url === "/api/market/v2/vendor/listings/lst_9/submit" && method === "POST") {
      if (opts.submitStatus !== undefined) {
        return jsonResponse(opts.submitBody ?? { error: { code: "server_error" } }, opts.submitStatus);
      }
      return jsonResponse({
        listing: {
          id: "lst_9",
          listingNo: 20931,
          status: "pending",
          revisionStatus: "none",
          publishedAt: null,
        },
      });
    }
    return jsonResponse({ error: { code: "not_implemented" } }, 404);
  };
}

/** فتح المحرر على التعديل والوصول إلى المعاينة (الخطوة 4). */
async function reachPreview(routes: ReturnType<typeof editorRoutes>) {
  fetchMock.mockImplementation(routes);
  wouterState.path = "/market/vendor/listing/lst_9/edit";
  wouterState.params = { id: "lst_9" };
  render(<MarketEditor />);
  await screen.findByTestId("market-editor-step-1", {}, { timeout: 3000 });
  fireEvent.click(screen.getByTestId("market-editor-next"));
  await screen.findByTestId("market-editor-step-2", {}, { timeout: 3000 });
  fireEvent.click(screen.getByTestId("market-editor-next"));
  await screen.findByTestId("market-editor-step-3", {}, { timeout: 3000 });
  fireEvent.click(screen.getByTestId("market-editor-next"));
  /* الخطوة 4 هي المعاينة — سطحها market-editor-preview. */
  await screen.findByTestId("market-editor-preview", {}, { timeout: 3000 });
}

function myRow(id: string, status: string): MyListingRowDto {
  return {
    id,
    listingNo: 20901,
    title: `كراتين ${id}`,
    status: status as MyListingRowDto["status"],
    priceMode: "fixed",
    price: "12.500",
    priceNote: null,
    tiers: [],
    unitId: "carton",
    unitOther: null,
    minQty: "10",
    multiplier: "1",
    availability: "available",
    areaName: "خلدا",
    cityName: "عمان",
    publishedAt: 1_735_000_000_000,
    stats30: { views: 320, contacts: 21 },
    freshness: null,
    rejectionReason: null,
    revisionStatus: "none",
  } as unknown as MyListingRowDto;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  /* jsdom يفتقر إلى matchMedia — كما في اختبار الموجة 5. */
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("سوق-10: فشل الحفظ أو النشر لم يعد صامتاً — المحرر", () => {
  it("رد 400 عند النشر: أخطاء الحقول تحت الحقول والانتقال لخطوتها ولا تنتقل الشاشة", async () => {
    await reachPreview(
      editorRoutes({
        submitStatus: 400,
        submitBody: {
          error: { code: "bad_request", details: { errors: [{ field: "minQty", code: "required" }] } },
        },
      }),
    );
    fireEvent.click(screen.getByTestId("market-editor-publish"));
    /* الانتقال إلى خطوة الحقل الأول (minQty → الخطوة 2) والخطأ تحت الحقل */
    await screen.findByTestId("market-editor-step-2", {}, { timeout: 3000 });
    await waitFor(
      () => {
        expect(screen.getByText("أدخل الحد الأدنى للطلب.")).toBeTruthy();
      },
      { timeout: 3000 },
    );
    /* ولا مغادرة للمحرر — سوق-56: الرابط يحمل خطوة الحقل (2) */
    expect(wouterState.path).toBe("/market/vendor/listing/lst_9/edit?step=2");
    expect(screen.queryByTestId("market-editor-action-notice")).toBeNull();
  });

  it("تكملة — رد 400 بخطأ السعر (price.invalid): «اكتب السعر.» تحت حقل السعر والانتقال لخطوته", async () => {
    await reachPreview(
      editorRoutes({
        submitStatus: 400,
        submitBody: {
          error: { code: "bad_request", details: { errors: [{ field: "price", code: "invalid" }] } },
        },
      }),
    );
    fireEvent.click(screen.getByTestId("market-editor-publish"));
    /* الانتقال إلى خطوة السعر (الخطوة 2) والرسالة تحت الحقل — كان رمز invalid
     * بلا مدخل لسعر في جدول الرسائل فلا يظهر من خطأ السعر شيء. */
    await screen.findByTestId("market-editor-step-2", {}, { timeout: 3000 });
    await waitFor(
      () => {
        expect(screen.getByText("أدخل السعر.")).toBeTruthy();
      },
      { timeout: 3000 },
    );
    expect(wouterState.path).toBe("/market/vendor/listing/lst_9/edit?step=2");
    expect(screen.queryByTestId("market-editor-action-notice")).toBeNull();
  });

  it("رد 500 عند النشر: إعلان role=alert فوق شريط الأزرار ولا تنتقل الشاشة", async () => {
    await reachPreview(editorRoutes({ submitStatus: 500 }));
    fireEvent.click(screen.getByTestId("market-editor-publish"));
    const notice = await screen.findByTestId("market-editor-action-notice", {}, { timeout: 3000 });
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain("تعذّر الإرسال. حاول مرة أخرى.");
    expect(wouterState.path).toBe("/market/vendor/listing/lst_9/edit?step=4"); /* سوق-56: الخطوة في الرابط */
    expect(screen.getByTestId("market-editor-preview")).toBeTruthy();
  });

  it("رد 500 عند «احفظ كمسودة»: إعلان ولا إغلاق ولا انتقال", async () => {
    fetchMock.mockImplementation(editorRoutes({ saveStatus: 500 }));
    wouterState.path = "/market/vendor/listing/lst_9/edit";
    wouterState.params = { id: "lst_9" };
    render(<MarketEditor />);
    await screen.findByTestId("market-editor-step-1", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-editor-save-draft"));
    const notice = await screen.findByTestId("market-editor-action-notice", {}, { timeout: 3000 });
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain("تعذّر الحفظ. حاول مرة أخرى.");
    expect(wouterState.path).toBe("/market/vendor/listing/lst_9/edit");
    expect(screen.getByTestId("market-editor-step-1")).toBeTruthy();
  });
});

describe("سوق-10: فشل أفعال إعلاناتي والتحديث السريع وبيانات المورد", () => {
  it("«أكّد التوفر» برد 500: إعلان role=alert ولا تنتقل الشاشة", async () => {
    const view = {
      vendor: {
        displayName: "شركة النور للتغليف",
        vendorType: "شركة",
        verifiedStatus: "verified",
        verifiedReason: null,
      },
      activeListings: 2,
      activeListingsLimit: 50,
      stats30: { published: 12, views: 345, contacts: 21 },
      tabs: { published: 0, needsAction: 1, review: 0, drafts: 0, paused: 0 },
      rows: [myRow("lst_c", "needs_confirm")],
    };
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (path.startsWith("/api/market/v2/vendor/listings") && method === "GET") {
        return jsonResponse(view);
      }
      if (path.startsWith("/api/market/v2/vendor/profile")) return jsonResponse(profilePayload());
      if (path.endsWith("/confirm") && method === "POST") {
        return jsonResponse({ error: { code: "server_error" } }, 500);
      }
      return jsonResponse({}, 404);
    });
    wouterState.path = "/market/vendor?tab=needsAction";
    render(<MarketMyListings />);
    const button = await screen.findByTestId("market-order-action-lst_c", {}, { timeout: 3000 });
    fireEvent.click(button);
    const notice = await screen.findByTestId("market-ml-action-error", {}, { timeout: 3000 });
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain("تعذّر إتمام الإجراء. حاول مرة أخرى.");
    /* ولا انتقال — الصفحة كما هي والصف باق */
    expect(wouterState.path).toBe("/market/vendor?tab=needsAction");
    expect(screen.getByTestId("market-ml-row-lst_c")).toBeTruthy();
  });

  /* ص10 (أمر 29/12/2026): «أعد الإظهار» عند 409 حد الإعلانات يعرض رسالة
   * الحد الصادقة من الخادم («بلغت حد الإعلانات المسموح لحسابك حالياً.»)
   * لا الرسالة العامة — إعادة المحاولة لن تنفع والإعلان يبقى موقوفاً. */
  it("«أعد الإظهار» عند 409 حد الإعلانات: رسالة الحد لا الرسالة العامة", async () => {
    const view = {
      vendor: {
        displayName: "شركة النور للتغليف",
        vendorType: "شركة",
        verifiedStatus: "verified",
        verifiedReason: null,
      },
      activeListings: 1,
      activeListingsLimit: 1,
      stats30: { published: 12, views: 345, contacts: 21 },
      tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 1 },
      rows: [myRow("lst_p", "paused")],
    };
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (path.startsWith("/api/market/v2/vendor/listings") && method === "GET") {
        return jsonResponse(view);
      }
      if (path.startsWith("/api/market/v2/vendor/profile")) return jsonResponse(profilePayload());
      if (path.endsWith("/restore") && method === "POST") {
        return jsonResponse(
          {
            error: {
              code: "listing_limit_reached",
              message: "بلغت حد الإعلانات المسموح لحسابك حالياً.",
              details: { limit: "active" },
            },
          },
          409,
        );
      }
      return jsonResponse({}, 404);
    });
    wouterState.path = "/market/vendor?tab=paused";
    render(<MarketMyListings />);
    const button = await screen.findByTestId("market-order-action-lst_p", {}, { timeout: 3000 });
    expect(button.textContent).toContain("أعد الإظهار");
    fireEvent.click(button);
    const notice = await screen.findByTestId("market-ml-action-error", {}, { timeout: 3000 });
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain("بلغت حد الإعلانات المسموح لحسابك حالياً.");
    expect(notice.textContent).not.toContain("حاول مرة أخرى");
    /* الإعلان يبقى موقوفاً — ولا انتقال من الشاشة */
    expect(wouterState.path).toBe("/market/vendor?tab=paused");
    expect(screen.getByTestId("market-ml-row-lst_p")).toBeTruthy();
  });

  it("التحديث السريع برد 500: إعلان داخل الورقة ولا تُغلق", async () => {
    const owner = {
      listing: {
        ...draftListing(),
        id: "lst_q",
        status: "published",
        gallery: [],
        options: [],
      },
      status: "published",
      statusReason: null,
      stats: {
        days7: { views: 90, calls: 5, whatsapp: 3, saves: 2 },
        days30: { views: 320, calls: 18, whatsapp: 9, saves: 11 },
      },
    };
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (path.endsWith("/owner")) return jsonResponse(owner);
      if (path.endsWith("/quick-update") && method === "POST") {
        return jsonResponse({ error: { code: "server_error" } }, 500);
      }
      return jsonResponse({}, 404);
    });
    const onSaved = vi.fn();
    render(
      <QuickUpdateSheet
        open
        row={myRow("lst_q", "published")}
        onDismiss={() => undefined}
        onSaved={onSaved}
      />,
    );
    await screen.findByTestId("market-ml-quick-save", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-ml-quick-save"));
    const error = await screen.findByTestId("market-ml-quick-save-error", {}, { timeout: 3000 });
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("تعذّر الحفظ. حاول مرة أخرى.");
    /* الورقة لم تُغلق ولم يُستدع onSaved */
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByTestId("market-ml-quick")).toBeTruthy();
  });

  it("حفظ بيانات المورد برد 500: إعلان داخل الورقة ولا تُغلق", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (path.startsWith("/api/market/v2/vendor/profile") && method === "POST") {
        return jsonResponse({ error: { code: "server_error" } }, 500);
      }
      return jsonResponse({}, 404);
    });
    const onSaved = vi.fn();
    const profile = profilePayload() as unknown as VendorProfileViewDto;
    const { rerender } = render(
      <EditorProfileSheet profile={profile} open onDismiss={() => undefined} onSaved={onSaved} />,
    );
    await screen.findByTestId("market-vendor-profile-save", {}, { timeout: 3000 });
    /* الاسم موجود مسبقاً من suggestedDisplayName — اختر النوع ووافق على الشروط */
    fireEvent.click(screen.getByTestId("market-vendor-type-manufacturer"));
    fireEvent.click(screen.getByTestId("market-vendor-terms-check"));
    fireEvent.click(screen.getByTestId("market-vendor-profile-save"));
    const error = await screen.findByTestId("market-vendor-profile-save-error", {}, { timeout: 3000 });
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("تعذّر حفظ الملف. حاول مرة أخرى.");
    expect(onSaved).not.toHaveBeenCalled();
    void rerender;
  });
});

describe("سوق-10: فشل البلاغ و«هل وصلت للمورد؟»", () => {
  it("إرسال البلاغ برد 500: إعلان داخل الورقة ولا تُغلق", async () => {
    const onDismiss = vi.fn();
    render(
      <ReportSheet
        open
        onDismiss={onDismiss}
        listingCaption="الإعلان 20931 · كراتين"
        onSubmit={async () => {
          throw new Error("server");
        }}
      />,
    );
    fireEvent.click(screen.getByTestId("market-report-reason-spam"));
    fireEvent.click(screen.getByTestId("market-report-submit"));
    const error = await screen.findByTestId("market-report-submit-error", {}, { timeout: 3000 });
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("تعذّر إرسال البلاغ. حاول مرة أخرى.");
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByTestId("market-report-sheet")).toBeTruthy();
  });

  it("إجابة «هل وصلت للمورد؟» برد 500: إعلان داخل الورقة ولا تُغلق", async () => {
    const onDismiss = vi.fn();
    render(
      <ReachabilitySheet
        open
        onDismiss={onDismiss}
        listingTitle="كراتين شحن"
        onSubmit={async () => {
          throw new Error("server");
        }}
      />,
    );
    fireEvent.click(screen.getByTestId("market-reachability-no"));
    fireEvent.click(screen.getByTestId("market-reachability-reason-no_answer"));
    fireEvent.click(screen.getByTestId("market-reachability-submit"));
    const error = await screen.findByTestId("market-reachability-submit-error", {}, { timeout: 3000 });
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("تعذّر إرسال الإجابة. حاول مرة أخرى.");
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByTestId("market-reachability-sheet")).toBeTruthy();
  });
});

describe("سوق-10 (تكملة — مراجعة Manus): فشل إرسال ورقة التوثيق لم يعد صامتاً", () => {
  /** التقاط صورة الوثيقة عبر الرافع — تنتظر اكتمال الرفع (مؤشر التقدم يختفي). */
  async function pickVerificationPhoto() {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([137, 80, 78, 71])], "doc.jpg", { type: "image/jpeg" })] },
    });
    await waitFor(
      () => {
        expect(screen.queryByTestId("market-photo-progress")).toBeNull();
      },
      { timeout: 3000 },
    );
    expect(screen.getByTestId("market-photo-tile").getAttribute("data-name")).toBe("doc.jpg");
  }

  /** موجّه ورقة التوثيق: رفع الصورة ينجح دائماً، والإرسال يُتحكم به. */
  function verificationRoutes(onSubmit: () => Response | Promise<Response>) {
    return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (path.startsWith("/api/media") && method === "POST") {
        return jsonResponse({ media: { id: "med_vf_1" } });
      }
      if (path.startsWith("/api/market/v2/vendor/verification") && method === "POST") {
        return onSubmit();
      }
      return jsonResponse({}, 404);
    };
  }

  it("رد 400 عند الإرسال: إعلان role=alert «تعذّر الإرسال.» فوق زر الإرسال — والورقة مفتوحة ونوع الوثيقة والصورة كما هما والرسالة تختفي عند إعادة المحاولة", async () => {
    let fail = true;
    fetchMock.mockImplementation(
      verificationRoutes(() =>
        fail
          ? jsonResponse({ error: { code: "bad_request", message: "خطأ" } }, 400)
          : jsonResponse({
              verification: { docType: "commercial_registry", status: "pending", reason: null },
            }),
      ),
    );
    const onDismiss = vi.fn();
    const onSubmitted = vi.fn();
    render(
      <VerificationSheet
        open
        status="none"
        rejectedReason={null}
        onDismiss={onDismiss}
        onSubmitted={onSubmitted}
      />,
    );
    fireEvent.click(screen.getByTestId("market-vf-doc-commercial_registry"));
    await pickVerificationPhoto();
    fireEvent.click(screen.getByTestId("market-vf-submit"));
    const notice = await screen.findByTestId("market-vf-submit-notice", {}, { timeout: 3000 });
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain("تعذّر الإرسال. حاول مرة أخرى.");
    /* الورقة لم تُغلق ونوع الوثيقة والصورة كما هما ولا إرسال ناجح */
    expect(screen.getByTestId("market-vf-form")).toBeTruthy();
    expect((screen.getByTestId("market-vf-doc-commercial_registry") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTestId("market-photo-tile").getAttribute("data-name")).toBe("doc.jpg");
    expect(screen.getByTestId("market-vf-submit").textContent).not.toBe("تم");
    expect(onSubmitted).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
    /* إعادة المحاولة: الرسالة تختفي وينجح الإرسال */
    fail = false;
    fireEvent.click(screen.getByTestId("market-vf-submit"));
    await waitFor(
      () => {
        expect(screen.queryByTestId("market-vf-submit-notice")).toBeNull();
      },
      { timeout: 3000 },
    );
    await waitFor(
      () => {
        expect(onSubmitted).toHaveBeenCalledWith("pending");
      },
      { timeout: 3000 },
    );
  });

  it("رد 500 عند الإرسال: الإعلان نفسه بـrole=alert ولا إغلاق", async () => {
    fetchMock.mockImplementation(
      verificationRoutes(() => jsonResponse({ error: { code: "server_error" } }, 500)),
    );
    const onDismiss = vi.fn();
    const onSubmitted = vi.fn();
    render(
      <VerificationSheet
        open
        status="none"
        rejectedReason={null}
        onDismiss={onDismiss}
        onSubmitted={onSubmitted}
      />,
    );
    fireEvent.click(screen.getByTestId("market-vf-doc-commercial_registry"));
    await pickVerificationPhoto();
    fireEvent.click(screen.getByTestId("market-vf-submit"));
    const notice = await screen.findByTestId("market-vf-submit-notice", {}, { timeout: 3000 });
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain("تعذّر الإرسال. حاول مرة أخرى.");
    expect(screen.getByTestId("market-vf-form")).toBeTruthy();
    expect(screen.getByTestId("market-photo-tile").getAttribute("data-name")).toBe("doc.jpg");
    expect(onSubmitted).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("انقطاع الشبكة عند الإرسال: نص الانقطاع نفسه الذي يستخدمه المحرر ولا إغلاق", async () => {
    fetchMock.mockImplementation(
      verificationRoutes(() => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const onDismiss = vi.fn();
    const onSubmitted = vi.fn();
    render(
      <VerificationSheet
        open
        status="none"
        rejectedReason={null}
        onDismiss={onDismiss}
        onSubmitted={onSubmitted}
      />,
    );
    fireEvent.click(screen.getByTestId("market-vf-doc-commercial_registry"));
    await pickVerificationPhoto();
    fireEvent.click(screen.getByTestId("market-vf-submit"));
    const notice = await screen.findByTestId("market-vf-submit-notice", {}, { timeout: 3000 });
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain(
      "أنت غير متصل. نحفظ إعلانك على هذا الجهاز، ونرفعه عند عودة الاتصال.",
    );
    expect(screen.getByTestId("market-vf-form")).toBeTruthy();
    expect(screen.getByTestId("market-photo-tile").getAttribute("data-name")).toBe("doc.jpg");
    expect(onSubmitted).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
