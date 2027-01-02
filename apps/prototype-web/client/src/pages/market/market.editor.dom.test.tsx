/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 4 (أمر docs/market/orders/wave-4.md الخطوة 5):
 * فحوص محرر النشر S-05/S-06 (jsdom) — الخطوات الثلاث («التالي» يتحقق ثم
 * يحفظ ثم ينتقل و«احفظ كمسودة» بلا تحقق والأخطاء تحت الحقول والتمرير
 * إلى أولها)، المعاينة (البطاقة وزر العرض الكامل وزر النشر بحسب الثقة
 * وخطه)، S-07 بأزراره الثلاثة، S-08 بالحالتين (الحد والتكرار)، S-03
 * (الاسم المقترح والأنواع السبعة والشروط وورقة «اقرأ الشروط» بإصدارها)،
 * حقول النوع تظهر وتختفي بحسب القسم، الانقطاع (الشعاع والتعطيل والمسودة
 * على الجهاز)، وحذف/إيقاف أثناء التعديل؛ و«320 بلا تمرير أفقي» محروس
 * بفحص CSS. الـAPI محاكى عند حد النقل.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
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

/* ─── بيانات ثابتة متسقة عبر الاختبارات (ذاكرة المراجع وحدة مشتركة) ─── */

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
    nameFull: "علب وصناديق كرتون",
    nameShort: "علب كرتون",
    icon: "Package",
    kind: "product",
    sort: 1,
    listingCount: 3,
  },
  {
    id: 3,
    parentId: null,
    nameFull: "الصيانة والتركيب",
    nameShort: "الصيانة",
    icon: "Wrench",
    kind: "service",
    sort: 3,
    listingCount: 4,
  },
  {
    id: 30,
    parentId: 3,
    nameFull: "صيانة أفران",
    nameShort: "أفران",
    icon: "Wrench",
    kind: "service",
    sort: 1,
    listingCount: 2,
  },
  {
    id: 5,
    parentId: null,
    nameFull: "أخرى",
    nameShort: "أخرى",
    icon: "Package",
    kind: null,
    sort: 5,
    listingCount: 1,
  },
];

const REF_CATEGORIES = {
  categories: [
    {
      id: 1,
      properties: [
        {
          id: 101,
          name: "المادة",
          values: [
            { id: 1011, value: "كرتون مقوى" },
            { id: 1012, value: "كرتون عادي" },
          ],
        },
      ],
    },
    { id: 3, properties: [] },
    { id: 5, properties: [] },
  ],
};

const CITIES = {
  cities: [
    {
      id: 1,
      nameAr: "عمان",
      nameLatin: "Amman",
      areas: [
        { id: 11, nameAr: "خلدا", nameLatin: "Khalda" },
        { id: 12, nameAr: "صويلح", nameLatin: "Sweileh" },
      ],
    },
    { id: 2, nameAr: "الزرقاء", nameLatin: "Zarqa", areas: [{ id: 21, nameAr: "الوسط", nameLatin: null }] },
  ],
};

function profilePayload(overrides: Record<string, unknown> = {}) {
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
    /* سوق-14 (أمر market-part1): أرقام المورد المتحققة في رد الملف — فارغة
     * افتراضاً (مورد جديد برقم غير متحقق). */
    verifiedPhones: [],
    lastListingTemplate: null,
    ...overrides,
  };
}

const GALLERY = [{ mediaId: "md_1", sort: 0, kind: "cover", url: "/media/cover.jpg" }];

function draftListing(overrides: Record<string, unknown> = {}) {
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
    propertyValueIds: [1011],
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
    deliverCityIds: [1, 2],
    servesCityIds: [],
    paymentMethods: ["cash"],
    contactPhone: "0791234567",
    whatsappMode: "none",
    whatsappPhone: null,
    preferredChannel: "call",
    contactHours: { always: true, days: null, from: null, to: null },
    ...overrides,
  };
}

/** موجّه المحاكاة: الردود الافتراضية مع نقاط فشل تمر حسب الاختبار. */
function editorRoutes(
  overrides: {
    profile?: unknown;
    draftStatus?: number;
    submitStatus?: number;
    submitBody?: unknown;
    /* تعبئة السوق (أمر phase4-final): null افتراضياً فلا تعبئة في بقية
     * الاختبارات، والرد المؤجل لاختبار «ما كتبه المستخدم يبقى». */
    setup?: unknown;
    setupResponse?: () => Promise<Response>;
  } = {},
) {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url === "/api/account-setup" && method === "GET") {
      if (overrides.setupResponse !== undefined) return overrides.setupResponse();
      return jsonResponse({ setup: overrides.setup ?? null });
    }
    if (url === "/api/market/v2/vendor/profile" && method === "GET") {
      return jsonResponse(overrides.profile ?? profilePayload());
    }
    /* ف33: حفظ الملف من الخطوة الأولى يرد بالمورد المحفوظ. */
    if (url === "/api/market/v2/vendor/profile" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { displayName: string; vendorType: string };
      const current = (overrides.profile ?? profilePayload()) as {
        vendor: Record<string, unknown> | null;
        terms: { version: string };
      };
      return jsonResponse({
        vendor: {
          ...(current.vendor ?? {
            verifiedStatus: "none",
            verifiedDocType: null,
            verifiedReason: null,
            trustLevel: "new",
            memberSince: 1,
          }),
          displayName: body.displayName,
          vendorType: body.vendorType,
          termsVersion: current.terms.version,
        },
        termsVersion: current.terms.version,
      });
    }
    if (url === "/api/market/v2/categories") return jsonResponse({ categories: CATEGORIES });
    if (url === "/api/market/ref/categories") return jsonResponse(REF_CATEGORIES);
    if (url === "/api/market/ref/cities") return jsonResponse(CITIES);
    if (url === "/api/market/v2/vendor/listings" && method === "POST") {
      return jsonResponse({ listing: draftListing(), gallery: GALLERY }, 201);
    }
    if (url === "/api/market/v2/vendor/listings/lst_9" && method === "GET") {
      if (overrides.draftStatus !== undefined)
        return jsonResponse({ error: { code: "gone" } }, overrides.draftStatus);
      return jsonResponse({ listing: draftListing(), gallery: GALLERY });
    }
    if (url === "/api/market/v2/vendor/listings/lst_9" && method === "POST") {
      return jsonResponse({ listing: draftListing(), gallery: GALLERY });
    }
    if (url === "/api/market/v2/vendor/listings/lst_9/submit" && method === "POST") {
      if (overrides.submitStatus !== undefined) {
        return jsonResponse(
          overrides.submitBody ?? { error: { code: "gone", details: {} } },
          overrides.submitStatus,
        );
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
    if (url.startsWith("/api/market/v2/vendor/listings/") && url.endsWith("/media") && method === "POST") {
      return jsonResponse({ gallery: GALLERY });
    }
    if (url === "/api/media?purpose=market_listing_media" && method === "POST") {
      return jsonResponse({ media: { id: "md_new" } });
    }
    return jsonResponse({ error: { code: "not_implemented" } }, 404);
  };
}

function postCalls(pathPart: string): number {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const url = String(input);
    return url.includes(pathPart) && (init?.method ?? "GET") === "POST";
  }).length;
}

async function renderEditor(at: { path?: string; params?: Record<string, string> } = {}) {
  wouterState.path = at.path ?? "/market/vendor/new";
  wouterState.params = at.params ?? {};
  render(<MarketEditor />);
  await waitFor(() => {
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });
}

/** التقاط صورة واحدة عبر السلسلة الحقيقية (تصغير→رفع→إلحاق). */
async function pickOnePhoto() {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  expect(input).toBeTruthy();
  fireEvent.change(input, {
    target: { files: [new File([new Uint8Array([137, 80, 78, 71])], "cover.jpg", { type: "image/jpeg" })] },
  });
  await waitFor(
    () => {
      expect(screen.getByTestId("market-photo-tile")).toBeTruthy();
    },
    { timeout: 3000 },
  );
}

/** القسم حاضر كقيمة — الأقسام والمراجع حُمّلت كلها. */
async function categoryReady(fragment: string) {
  await waitFor(
    () => {
      expect(screen.getByTestId("market-editor-category").textContent).toContain(fragment);
    },
    { timeout: 3000 },
  );
}

/** الذهاب من خطوة كاملة إلى التيالية عبر «التالي». */
async function advanceFrom(step: 1 | 2 | 3) {
  fireEvent.click(screen.getByTestId("market-editor-next"));
  await waitFor(
    () => {
      expect(screen.getByTestId(`market-editor-step-${step}`)).toBeTruthy();
    },
    { timeout: 3000 },
  );
}

/** الانتقال إلى المعاينة — العنوان h1 «المعاينة» وجسمها جاهز. */
async function advanceToPreview() {
  fireEvent.click(screen.getByTestId("market-editor-next"));
  await waitFor(
    () => {
      expect(screen.getByTestId("market-editor-preview")).toBeTruthy();
    },
    { timeout: 3000 },
  );
}

async function reachPreview(routes = editorRoutes()) {
  fetchMock.mockImplementation(routes);
  await renderEditor({ path: "/market/vendor/listing/lst_9/edit", params: { id: "lst_9" } });
  await waitFor(() => {
    expect((screen.getByTestId("market-editor-title") as HTMLInputElement).value).toContain("كراتين");
  });
  await categoryReady("علب وصناديق كرتون");
  await advanceFrom(2);
  await advanceFrom(3);
  await advanceToPreview();
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  sessionStorage.clear();
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("S-05 المحرر — البنية والخطوات الثلاث", () => {
  it("الضيف: بوابة الدخول (M-12 في موجته)", async () => {
    sessionState.session.authenticated = false;
    await renderEditor();
    expect(screen.getByTestId("market-editor-gate")).toBeTruthy();
    sessionState.session.authenticated = true;
  });

  it("الرأس: «الخطوة 1 من 3» وشريط التقدم بأربعة أجزاء و«التالي» و«احفظ كمسودة»", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    expect(screen.getByTestId("market-editor-step-1")).toBeTruthy();
    /* سوق-85 (إصلاح مراجعة الكود): h1 ثابت وسطر الخطوة «الخطوة 1 من 3» وحده. */
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("أضف إعلاناً");
    expect(screen.getByText("الخطوة 1 من 3")).toBeTruthy();
    expect(screen.getByTestId("market-step-progress")).toBeTruthy();
    expect(screen.getByTestId("market-editor-next")).toBeTruthy();
    expect(screen.getByTestId("market-editor-save-draft")).toBeTruthy();
    expect(screen.getByText("احفظ كمسودة")).toBeTruthy();
    expect(screen.getByText("التالي")).toBeTruthy();
  });

  it("«التالي» يتحقق من الخطوة الحالية وحدها: الأخطاء تحت الحقول والتمرير إلى أولها وبلا حفظ", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    fireEvent.click(screen.getByTestId("market-editor-next"));
    /* الأخطاء الحرفية من الكتالوج — تحت الحقول. */
    expect((await screen.findByTestId("market-field-error-photos")).textContent).toBe(
      "أضف صورة واحدة على الأقل.",
    );
    expect(screen.getByTestId("market-field-error-title").textContent).toBe(
      "اكتب عنواناً من 8 أحرف على الأقل.",
    );
    expect(screen.getByTestId("market-field-error-description").textContent).toBe(
      "اكتب وصفاً من 20 حرفاً على الأقل.",
    );
    expect(screen.getAllByText("اختر القسم.").length).toBeGreaterThanOrEqual(1);
    /* التمرير إلى أول خطأ (23.17). */
    expect(window.HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
    /* بلا حفظ: لا إنشاء مسودة إطلاقاً. */
    expect(postCalls("/api/market/v2/vendor/listings")).toBe(0);
    expect(screen.getByTestId("market-editor-step-1")).toBeTruthy();
  });

  it("«التالي» يحفظ المسودة ثم ينتقل (ح08) — والثالثة تنقل إلى المعاينة", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor({ path: "/market/vendor/listing/lst_9/edit", params: { id: "lst_9" } });
    await waitFor(() => {
      expect((screen.getByTestId("market-editor-title") as HTMLInputElement).value).toContain("كراتين");
    });
    await categoryReady("علب وصناديق كرتون");
    await advanceFrom(2);
    expect(postCalls("/api/market/v2/vendor/listings/lst_9")).toBeGreaterThanOrEqual(1);
    await advanceFrom(3);
    await advanceToPreview();
  });

  it("«احفظ كمسودة» يحفظ بلا تحقق (المسودة تقبل النقص) ثم يغلق إلى S-01 على تبويب مسودات", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    fireEvent.click(screen.getByTestId("market-editor-save-draft"));
    await waitFor(() => {
      /* الموجة 5 (أمر wave-5.md الخطوة 4): الإغلاق إلى S-01 على تبويب
       * «مسودات» بدل مساحة المورد القديمة. */
      expect(wouterState.path).toBe("/market/vendor?tab=drafts");
    });
    /* إنشاء ثم حفظ — والجسم الفارغ مقبول (المسودة تقبل النقص). */
    expect(postCalls("/api/market/v2/vendor/listings")).toBeGreaterThanOrEqual(1);
  });

  it("التعديل يفتح المحرر معبأً: العنوان والوصف والرقم والقيم، وh1 «عدّل الإعلان» وسطر «الخطوة 1 من 3»", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor({ path: "/market/vendor/listing/lst_9/edit", params: { id: "lst_9" } });
    await waitFor(() => {
      expect(screen.getByTestId("market-editor-step-1")).toBeTruthy();
      expect((screen.getByTestId("market-editor-title") as HTMLInputElement).value).toContain("كراتين");
    });
    /* سوق-85: h1 «عدّل الإعلان» وسطر الخطوة «الخطوة 1 من 3» وحده — لا تكرار. */
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("عدّل الإعلان");
    expect(screen.getByText("الخطوة 1 من 3")).toBeTruthy();
    expect(screen.queryByText("عدّل الإعلان · الخطوة 1 من 3")).toBeNull();
    expect((screen.getByTestId("market-editor-title") as HTMLInputElement).value).toBe(
      "كراتين شحن مضلعة 40×30 سم",
    );
    expect((screen.getByTestId("market-editor-description") as HTMLTextAreaElement).value).toContain(
      "كراتين شحن قوية",
    );
    await categoryReady("علب وصناديق كرتون");
  });
});

describe("S-05 — حقول النوع تظهر وتختفي بحسب القسم", () => {
  it("قسم منتجات: الحالة و«صنع في الأردن» في الخطوة 1 والوحدة وأقل طلب في الثانية و«يوصّل إلى» في الثالثة", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    /* اختيار القسم عبر ورقة الأقسام: رئيسي له فرعية → صفحة الفروع. */
    fireEvent.click(screen.getByTestId("market-editor-category"));
    await screen.findByTestId("market-categories-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-category-main-1"));
    await screen.findByTestId("market-category-sub-10", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-category-sub-10"));
    await categoryReady("علب وصناديق كرتون");
    await waitFor(() => {
      expect(screen.queryByTestId("market-categories-sheet")).toBeNull();
    });
    /* منتج: الحالة وصنع في الأردن ظاهران، وسؤال النوع غائب. */
    expect(screen.getByTestId("market-editor-condition-new")).toBeTruthy();
    expect(screen.getByTestId("market-editor-made-in-jordan")).toBeTruthy();
    expect(screen.queryByTestId("market-editor-kind-product")).toBeNull();
    fireEvent.click(screen.getByTestId("market-editor-condition-new"));
    /* بلا الحالة: الخطوة 2 لا الوحدة ولا أقل طلب. */
    expect(screen.queryByTestId("market-editor-unit")).toBeNull();
    /* خصائص القسم (حتى 3): خاصية «المادة» عبر ورقة الاختيار الواحد. */
    fireEvent.click(screen.getByTestId("market-editor-property-101"));
    await screen.findByTestId("market-property-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-choice-1011"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-property-sheet")).toBeNull();
    });
    await pickOnePhoto();
    fireEvent.change(screen.getByTestId("market-editor-title"), {
      target: { value: "كراتين شحن مضلعة 40×30 سم" },
    });
    fireEvent.change(screen.getByTestId("market-editor-description"), {
      target: { value: "كراتين شحن قوية بمقاسات متعددة تناسب التغليف الصناعي." },
    });
    await advanceFrom(2);
    expect(screen.getByTestId("market-editor-unit")).toBeTruthy();
    expect(screen.getByTestId("market-editor-min-qty")).toBeTruthy();
    expect(screen.getByTestId("market-editor-multiplier")).toBeTruthy();
    /* الخطوة 2 تُملأ لتنقلك للثالثة: تسعير ثابت + وحدة + سعر + أقل طلب. */
    fireEvent.click(screen.getByTestId("market-editor-price-mode-fixed"));
    fireEvent.click(screen.getByTestId("market-editor-unit"));
    await screen.findByTestId("market-unit-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-choice-carton"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-unit-sheet")).toBeNull();
    });
    fireEvent.change(screen.getByTestId("market-editor-min-qty"), { target: { value: "10" } });
    fireEvent.change(screen.getByTestId("market-editor-price"), { target: { value: "12.5" } });
    fireEvent.click(screen.getByTestId("market-editor-availability-available"));
    await advanceFrom(3);
    /* الخطوة 3 لمنتج: التوصيل «يوصّل» و«يوصّل إلى» — لا «يخدم في». */
    fireEvent.click(screen.getByTestId("market-editor-delivery-deliver"));
    expect(screen.getByTestId("market-editor-deliver-to")).toBeTruthy();
    expect(screen.queryByTestId("market-editor-serves-in")).toBeNull();
  });

  it("قسم خدمات: بلا حالة ولا وحدة — و«يخدم في» في الثالثة و«متاح/مشغول» في الثانية", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    fireEvent.click(screen.getByTestId("market-editor-category"));
    await screen.findByTestId("market-categories-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-category-main-3"));
    await screen.findByTestId("market-category-sub-30", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-category-sub-30"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-categories-sheet")).toBeNull();
    });
    /* خدمة: لا الحالة ولا صنع في الأردن. */
    expect(screen.queryByTestId("market-editor-condition-new")).toBeNull();
    expect(screen.queryByTestId("market-editor-made-in-jordan")).toBeNull();
    await pickOnePhoto();
    fireEvent.change(screen.getByTestId("market-editor-title"), {
      target: { value: "صيانة أفران غاز داخل عمان" },
    });
    fireEvent.change(screen.getByTestId("market-editor-description"), {
      target: { value: "صيانة أفران الغاز والكهرباء في المنزل خلال يوم عمل واحد." },
    });
    await advanceFrom(2);
    /* الخطوة 2 لخدمة: بلا وحدة ولا أقل طلب؛ والتوفر «متاح/مشغول». */
    expect(screen.queryByTestId("market-editor-unit")).toBeNull();
    expect(screen.queryByTestId("market-editor-min-qty")).toBeNull();
    expect(screen.getByTestId("market-editor-availability-available")).toBeTruthy();
    expect(screen.getByTestId("market-editor-availability-busy")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-editor-price-mode-fixed"));
    fireEvent.change(screen.getByTestId("market-editor-price"), { target: { value: "15" } });
    fireEvent.click(screen.getByTestId("market-editor-availability-available"));
    await advanceFrom(3);
    /* الخطوة 3 لخدمة: «يخدم في» — بلا توصيل ولا «يوصّل إلى». */
    expect(screen.getByTestId("market-editor-serves-in")).toBeTruthy();
    expect(screen.queryByTestId("market-editor-deliver-to")).toBeNull();
    expect(screen.queryByTestId("market-editor-delivery-deliver")).toBeNull();
  });

  it("«أخرى» وحدها تسأل «منتج أم خدمة؟» (قرار 20) — والملء يحدد الحقول", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    fireEvent.click(screen.getByTestId("market-editor-category"));
    await screen.findByTestId("market-categories-sheet", {}, { timeout: 3000 });
    /* «أخرى» بلا فروع: الاختيار يغلق فوراً (2.2.5). */
    fireEvent.click(screen.getByTestId("market-category-main-5"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-categories-sheet")).toBeNull();
    });
    expect(screen.getByTestId("market-editor-kind-product")).toBeTruthy();
    expect(screen.getByTestId("market-editor-kind-service")).toBeTruthy();
  });
});

describe("S-06 المعاينة والنشر", () => {
  it("البطاقة كما ستظهر وزر «اعرض الإعلان كما سيظهر» يفتح M-09 بوضع المعاينة", async () => {
    await reachPreview();
    expect(screen.getByText("هكذا يظهر إعلانك.")).toBeTruthy();
    expect(screen.getByText("في السوق")).toBeTruthy();
    expect(screen.getByTestId("market-card")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-editor-open-full"));
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/listing/lst_9?preview=1");
    });
  });

  it("مورد جديد: زر «أرسل للمراجعة» وخطه؛ والنجاح ✓ ثم الإغلاق إلى S-01 على تبويب قيد المراجعة", async () => {
    await reachPreview();
    /* سوق-14 (أمر market-part1): نص الزر من جدول المواصفة 3.3 «أرسل
     * للمراجعة» — عُدّل التوكيد معه (كان «إرسال للمراجعة»). */
    expect(screen.getByTestId("market-editor-publish").textContent).toContain("أرسل للمراجعة");
    expect(screen.getByText("نراجع الإعلانات عادةً خلال ساعات، وسنبلغك فور النشر.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-editor-publish"));
    await waitFor(() => {
      expect((screen.getByTestId("market-editor-publish") as HTMLButtonElement).textContent).toContain("✓");
    });
    expect(postCalls("/api/market/v2/vendor/listings/lst_9/submit")).toBe(1);
    /* الموجة 5 (أمر wave-5.md الخطوة 4): الإغلاق بعد النجاح إلى S-01 على تبويب
     * الحالة الجديدة — غير الموثوق يرسل للمراجعة ف?tab=review (الخطوة 5
     * أضافت قياسه؛ الموثوق يُقاس في حالته أدناه). */
    await waitFor(
      () => {
        expect(wouterState.path).toBe("/market/vendor?tab=review");
      },
      { timeout: 3000 },
    );
  });

  it("مورد موثوق: زر «انشر» وخطه «سيظهر إعلانك في السوق فوراً»", async () => {
    const trustedRoutes = editorRoutes({
      profile: profilePayload({
        vendor: {
          displayName: "شركة النور للتغليف",
          vendorType: "manufacturer",
          termsVersion: "2026-12-16",
          verifiedStatus: "verified",
          verifiedReason: null,
          trustLevel: "trusted",
          memberSince: 1_735_000_000_000,
        },
        /* سوق-14 (أمر market-part1): الفوري للموثوق «ورقم متحقق منه» — رقم
         * المسودة (0791234567) ضمن متحققات المورد. */
        verifiedPhones: ["0791234567"],
      }),
    });
    await reachPreview(trustedRoutes);
    expect(screen.getByTestId("market-editor-publish").textContent).toContain("انشر");
    expect(screen.getByText("سيظهر إعلانك في السوق فوراً.")).toBeTruthy();
    /* الموجة 5 (الخطوة 5): الموثوق ينشر فوراً فالإغلاق إلى ?tab=published. */
    fireEvent.click(screen.getByTestId("market-editor-publish"));
    await waitFor(
      () => {
        expect(wouterState.path).toBe("/market/vendor?tab=published");
      },
      { timeout: 3000 },
    );
  });

  it("التكرار (S-08): 409 بمعرّفه → «لديك إعلان مطابق.» و«افتح الإعلان»", async () => {
    await reachPreview(
      editorRoutes({
        submitStatus: 409,
        submitBody: {
          error: {
            code: "listing_duplicate",
            details: { listing: { id: "lst_dup", listingNo: 20900, title: "كراتين شحن مضلعة 40×30 سم" } },
          },
        },
      }),
    );
    fireEvent.click(screen.getByTestId("market-editor-publish"));
    expect(await screen.findByTestId("market-duplicate-sheet", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText("لديك إعلان مطابق.")).toBeTruthy();
    /* العنوان المطابق يظهر في الورقة (وقد يظهر أيضاً في بطاقة المعاينة). */
    expect(screen.getAllByText("كراتين شحن مضلعة 40×30 سم").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByTestId("market-duplicate-open"));
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/listing/lst_dup");
    });
  });

  it("الحد (S-08): عند بلوغ حد الإعلانات من الملف → «وصلت إلى حد الإعلانات.» و«افتح إعلاناتي»", async () => {
    fetchMock.mockImplementation(editorRoutes({ profile: profilePayload({ activeListings: 50 }) }));
    /* ف33 (أمر 2/1/2027): الملف يصل والمحرر جاهز معاً، فالورقة تفتح قبل أن
     * يبحث المساعد عن العنوان — والعرض يُفحص مباشرة. */
    wouterState.path = "/market/vendor/new";
    wouterState.params = {};
    render(<MarketEditor />);
    expect(await screen.findByTestId("market-limit-sheet", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText("وصلت إلى حد الإعلانات.")).toBeTruthy();
    expect(screen.getByText(/لديك 50 إعلاناً فعالاً، وهو الحد/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-limit-open-mine"));
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/vendor");
    });
  });

  it("حذف/إيقاف أثناء التعديل: «لم يعد هذا الإعلان متاحاً للتعديل.» وزر «ارجع إلى إعلاناتي»", async () => {
    await reachPreview(editorRoutes({ submitStatus: 410 }));
    fireEvent.click(screen.getByTestId("market-editor-publish"));
    await waitFor(() => {
      expect(screen.getByTestId("market-editor-unavailable")).toBeTruthy();
    });
    expect(screen.getByText("لم يعد هذا الإعلان متاحاً للتعديل.")).toBeTruthy();
    fireEvent.click(screen.getByText("ارجع إلى إعلاناتي"));
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/vendor");
    });
  });

  it("الانقطاع: الشعاع «أنت غير متصل» وتعطيل الإرسال والمسودة تُحفظ على الجهاز", async () => {
    await reachPreview();
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    fireEvent(window, new Event("offline"));
    expect(
      await screen.findByText(/أنت غير متصل\. نحفظ إعلانك على هذا الجهاز/, {}, { timeout: 3000 }),
    ).toBeTruthy();
    expect(screen.getByText("يحتاج اتصالاً بالإنترنت.")).toBeTruthy();
    expect((screen.getByTestId("market-editor-publish") as HTMLButtonElement).disabled).toBe(true);
    /* المسودة على الجهاز (sessionStorage) — يكتبها انتقال الانقطاع نفسه
     * (ح30)، وتُمسح عند عودة الاتصال. */
    await waitFor(() => {
      expect(sessionStorage.getItem("micro.market.editor-draft.v1")).not.toBeNull();
    });
    /* سوق-63 (أمر باقي السوق 27/12/2026): عودة الاتصال تستعيد المسودة بلا
     * مسح — النسخة لا تُمسح إلا بعد نجاح الحفظ في الخادم (كانت تُمسح عند
     * العودة فأي انقطاع ثانٍ قبل الحفظ يضيعها). */
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    fireEvent(window, new Event("online"));
    await waitFor(() => {
      expect(sessionStorage.getItem("micro.market.editor-draft.v1")).not.toBeNull();
    });
    /* ونجاح الحفظ في الخادم هو الذي يمسحها. */
    fireEvent.click(screen.getByTestId("market-editor-save-draft"));
    await waitFor(() => {
      expect(sessionStorage.getItem("micro.market.editor-draft.v1")).toBeNull();
    });
  });
});

describe("S-07 الخروج وS-03 بيانات المورد", () => {
  it("S-07: «✕» بتغييرات غير محفوظة → الأزرار الثلاثة، و«تابع التعديل» يبقي و«تجاهل التغييرات» يغلق", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    /* تغيير واحد يجعل المحرر قذراً. */
    fireEvent.change(screen.getByTestId("market-editor-title"), { target: { value: "كراتين شحن" } });
    fireEvent.click(screen.getByText("إغلاق"));
    expect(await screen.findByTestId("market-exit-sheet", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText("لديك تغييرات لم تُحفظ.")).toBeTruthy();
    expect(screen.getByTestId("market-exit-save")).toBeTruthy();
    expect(screen.getByTestId("market-exit-continue")).toBeTruthy();
    expect(screen.getByTestId("market-exit-discard")).toBeTruthy();
    /* «تابع التعديل»: تُغلق الورقة ويبقى المحرر. */
    fireEvent.click(screen.getByTestId("market-exit-continue"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-exit-sheet")).toBeNull();
    });
    expect(screen.getByTestId("market-editor-step-1")).toBeTruthy();
    /* «تجاهل التغييرات»: يُغلق بلا حفظ. */
    fireEvent.click(screen.getByText("إغلاق"));
    await screen.findByTestId("market-exit-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-exit-discard"));
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/vendor");
    });
    expect(postCalls("/api/market/v2/vendor/listings")).toBe(0);
  });

  it("S-07 + سوق-3: إغلاق ورقة داخل المحرر لا يفتح حوار الخروج — ورجوع المستخدم وحده يفتحه", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    /* تغيير واحد يجعل المحرر قذراً — الحارس يدفع أثره في التاريخ. */
    fireEvent.change(screen.getByTestId("market-editor-title"), { target: { value: "كراتين شحن" } });
    /* ورقة داخل المحرر أُغلقت برمجياً (حفظ شريحة أو خيار): إغلاقها يستهلك
     * أثر تاريخها برجوع مؤجل (نمط MarketSheet من سوق-3) فيسقط الرجوع على
     * أثر الحارس نفسه — هذا ليس رجوع المستخدم فلا حوار «لديك تغييرات
     * لم تُحفظ.» (كان يفتحه السباق الذي كسر CI سوق-9). */
    window.history.pushState({ mkSheet: "mk-sheet-station" }, "");
    window.history.back();
    await waitFor(() => {
      expect((window.history.state as { marketEditorGuard?: boolean } | null)?.marketEditorGuard).toBe(true);
    });
    expect(screen.queryByTestId("market-exit-sheet")).toBeNull();
    /* رجوع المستخدم الحقيقي يعبر أثر الحارس إلى ما تحته → الحوار يفتح
     * والمحرر باقٍ (لم يخرج). */
    window.history.back();
    expect(await screen.findByTestId("market-exit-sheet", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByTestId("market-editor-step-1")).toBeTruthy();
  });

  it("S-03: بلا مورد تفتح الخطوة الأولى — الاسم المقترح والأنواع السبعة والشروط وورقة الشروط بإصدارها", async () => {
    /* ف33 (أمر «أقسام خارج نماذج المال» 2/1/2027): الخطوة الأولى صفحة في
     * المحرر لا ورقة تُغلق — كانت ورقةً يغلقها المستخدم فيصل إلى 409. */
    fetchMock.mockImplementation(editorRoutes({ profile: profilePayload({ vendor: null }) }));
    await renderEditor();
    expect(await screen.findByTestId("market-editor-step-0", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByTestId("market-vendor-profile-sheet")).toBeNull();
    expect(screen.getByText("بيانات المورد")).toBeTruthy();
    expect(screen.getByText("تظهر على كل إعلاناتك.")).toBeTruthy();
    /* الاسم معبأ من المشروع (§14.2). */
    expect((screen.getByTestId("market-vendor-name-input") as HTMLInputElement).value).toBe("مشروعي الأول");
    /* الأنواع السبعة كلها. */
    for (const id of [
      "manufacturer",
      "importer",
      "distributor",
      "wholesaler",
      "shop",
      "local_maker",
      "service_provider",
    ]) {
      expect(screen.getByTestId(`market-vendor-type-${id}`)).toBeTruthy();
    }
    /* «اقرأ الشروط» → الورقة الثانية بالإصدار. */
    fireEvent.click(screen.getByTestId("market-terms-open"));
    expect(await screen.findByTestId("market-terms-sheet", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText("شروط السوق")).toBeTruthy();
    expect(screen.getByTestId("market-terms-body").textContent).toContain("الإصدار 2026-12-16");
    /* بلا شروط: «وافق على الشروط لتنشر.» بجانب خانتها. */
    fireEvent.click(screen.getByTestId("market-editor-profile-continue"));
    expect(await screen.findByText("وافق على الشروط لتنشر.", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByTestId("market-editor-step-1")).toBeNull();
    /* مع النوع والشروط والرقم: «تابع» → حفظ الملف ثم الانتقال إلى الإعلان. */
    fireEvent.change(screen.getByTestId("market-editor-contact-phone"), { target: { value: "0791234567" } });
    fireEvent.click(screen.getByTestId("market-vendor-type-manufacturer"));
    fireEvent.click(screen.getByTestId("market-vendor-terms-check"));
    fireEvent.click(screen.getByTestId("market-editor-profile-continue"));
    await waitFor(() => {
      expect(postCalls("/api/market/v2/vendor/profile")).toBe(1);
    });
    await waitFor(() => {
      expect(screen.getByTestId("market-editor-step-1")).toBeTruthy();
    });
  });
});

describe("ف33 (أمر «أقسام خارج نماذج المال» 2/1/2027) — الخطوة الأولى وما لا يضيع", () => {
  const setupWithPhone = {
    roles: { manageProject: true, vendor: true, driver: false, browser: false },
    basics: {
      projectName: "مشروعي الأول",
      ownerName: "أم كريم",
      ownerPhone: "0791234567",
      cityName: null,
      areaName: null,
    },
    setupStep: "done",
    updatedAt: 1,
  };

  function deviceDraft(): Record<string, unknown> | null {
    const raw = sessionStorage.getItem("micro.market.editor-draft.v1");
    return raw === null ? null : (JSON.parse(raw) as Record<string, unknown>);
  }

  it("إغلاق الخطوة الأولى يبقي ما كُتب على الجهاز ويقول ما ينقص", async () => {
    fetchMock.mockImplementation(
      editorRoutes({ profile: profilePayload({ vendor: null }), setup: setupWithPhone }),
    );
    await renderEditor();
    expect(await screen.findByTestId("market-editor-step-0", {}, { timeout: 3000 })).toBeTruthy();
    /* المعروف معبأ: الاسم من المشروع والهاتف من الحساب. */
    expect((screen.getByTestId("market-vendor-name-input") as HTMLInputElement).value).toBe("مشروعي الأول");
    expect((screen.getByTestId("market-editor-contact-phone") as HTMLInputElement).value).toBe("0791234567");
    fireEvent.change(screen.getByTestId("market-vendor-name-input"), { target: { value: "مطبخ أم كريم" } });
    fireEvent.click(screen.getByText("إغلاق"));
    const sheet = await screen.findByTestId("market-profile-exit-sheet", {}, { timeout: 3000 });
    expect(sheet.textContent).toContain("ما كتبته محفوظ على هذا الجهاز.");
    expect(screen.getByTestId("market-profile-exit-missing").textContent).toBe(
      "ينقص: نوع المورد، والموافقة على الشروط.",
    );
    fireEvent.click(screen.getByTestId("market-profile-exit-later"));
    await waitFor(() => expect(wouterState.path).toBe("/market/vendor"));
    const draft = deviceDraft();
    expect(draft?.step).toBe(0);
    expect((draft?.profile as { displayName: string }).displayName).toBe("مطبخ أم كريم");
    expect((draft?.fields as { contactPhone: string }).contactPhone).toBe("0791234567");
    /* لم يُنشأ أي مسودة على الخادم قبل اكتمال الملف. */
    expect(postCalls("/api/market/v2/vendor/listings")).toBe(0);
  });

  it("الخروج والعودة: ما كُتب في الخطوة الأولى يعود كما هو مع سطر النواقص، ثم «تابع» يحفظ الملف ويبدأ الحفظ الذاتي", async () => {
    sessionStorage.setItem(
      "micro.market.editor-draft.v1",
      JSON.stringify({
        listingId: null,
        step: 0,
        fields: { contactPhone: "0791234567" },
        pendingPhotoIds: [],
        savedAt: Date.now(),
        profile: { displayName: "مطبخ أم كريم", vendorType: null, termsAccepted: false },
      }),
    );
    fetchMock.mockImplementation(
      editorRoutes({ profile: profilePayload({ vendor: null }), setup: setupWithPhone }),
    );
    await renderEditor();
    expect(await screen.findByTestId("market-editor-step-0", {}, { timeout: 3000 })).toBeTruthy();
    expect((screen.getByTestId("market-vendor-name-input") as HTMLInputElement).value).toBe("مطبخ أم كريم");
    expect((screen.getByTestId("market-editor-contact-phone") as HTMLInputElement).value).toBe("0791234567");
    const notice = screen.getByTestId("market-editor-profile-restored");
    expect(notice.textContent).toContain("ما كتبته محفوظ على هذا الجهاز.");
    expect(notice.textContent).toContain("ينقص: نوع المورد، والموافقة على الشروط.");
    fireEvent.click(screen.getByTestId("market-vendor-type-local_maker"));
    fireEvent.click(screen.getByTestId("market-vendor-terms-check"));
    fireEvent.click(screen.getByTestId("market-editor-profile-continue"));
    await waitFor(() => expect(screen.getByTestId("market-editor-step-1")).toBeTruthy(), { timeout: 3000 });
    const profileBody = fetchMock.mock.calls.find(
      ([input, init]) => String(input) === "/api/market/v2/vendor/profile" && init?.method === "POST",
    )?.[1]?.body;
    expect(JSON.parse(String(profileBody))).toEqual({
      displayName: "مطبخ أم كريم",
      vendorType: "local_maker",
      termsAccepted: true,
    });
    /* الحفظ الذاتي: مسودة على الخادم فيها الرقم، بلا أن يضغط المستخدم حفظاً. */
    await waitFor(
      () => {
        const create = fetchMock.mock.calls.find(
          ([input, init]) => String(input) === "/api/market/v2/vendor/listings" && init?.method === "POST",
        );
        expect(create).toBeTruthy();
        expect(JSON.parse(String(create?.[1]?.body)).contactPhone).toBe("0791234567");
      },
      { timeout: 3000 },
    );
  });

  it("فشل رفع صورة: السبب بجانب الصورة مع «أعد المحاولة»، وما كُتب في العنوان باقٍ، وال retry ينجح", async () => {
    let mediaFails = true;
    const base = editorRoutes();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/media?purpose=market_listing_media" && (init?.method ?? "GET") === "POST") {
        return mediaFails
          ? jsonResponse({ error: { code: "internal_error" } }, 500)
          : jsonResponse({ media: { id: "md_new" } });
      }
      return base(input, init);
    });
    await renderEditor();
    fireEvent.change(screen.getByTestId("market-editor-title"), {
      target: { value: "طاولة خشب جوز مصنوعة يدوياً" },
    });
    await pickOnePhoto();
    expect(screen.getByTestId("market-photo-error").textContent).toContain("تعذّر رفع cover.jpg.");
    expect((screen.getByTestId("market-editor-title") as HTMLInputElement).value).toBe(
      "طاولة خشب جوز مصنوعة يدوياً",
    );
    mediaFails = false;
    fireEvent.click(screen.getByText("أعد المحاولة"));
    await waitFor(() => expect(screen.queryByTestId("market-photo-error")).toBeNull(), { timeout: 3000 });
    expect((screen.getByTestId("market-editor-title") as HTMLInputElement).value).toBe(
      "طاولة خشب جوز مصنوعة يدوياً",
    );
  });

  it("انقطاع الشبكة: ما كُتب يبقى على الجهاز، ويعود عند العودة وهو مقطوع، ويُرفع عند عودة الاتصال", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    fireEvent.change(screen.getByTestId("market-editor-title"), {
      target: { value: "طاولة خشب جوز مصنوعة يدوياً" },
    });
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    window.dispatchEvent(new Event("offline"));
    fireEvent.change(screen.getByTestId("market-editor-description"), {
      target: { value: "وصف طويل يكفي عشرين حرفاً بسهولة تامة" },
    });
    await waitFor(() => {
      const draft = deviceDraft();
      expect((draft?.fields as { title: string }).title).toBe("طاولة خشب جوز مصنوعة يدوياً");
      expect((draft?.fields as { description: string }).description).toBe(
        "وصف طويل يكفي عشرين حرفاً بسهولة تامة",
      );
    });
    cleanup();
    /* العودة والاتصال مقطوع: المحرر يعرض ما كُتب بشعاع الانقطاع. */
    render(<MarketEditor />);
    await waitFor(
      () => {
        expect((screen.getByTestId("market-editor-title") as HTMLInputElement).value).toBe(
          "طاولة خشب جوز مصنوعة يدوياً",
        );
        expect((screen.getByTestId("market-editor-description") as HTMLTextAreaElement).value).toBe(
          "وصف طويل يكفي عشرين حرفاً بسهولة تامة",
        );
      },
      { timeout: 3000 },
    );
    expect(screen.getByText(/أنت غير متصل/)).toBeTruthy();
    /* عودة الاتصال: الملف يُقرأ والمسودة تُرفع وحدها. */
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    window.dispatchEvent(new Event("online"));
    await waitFor(
      () => {
        const create = fetchMock.mock.calls.find(
          ([input, init]) => String(input) === "/api/market/v2/vendor/listings" && init?.method === "POST",
        );
        expect(JSON.parse(String(create?.[1]?.body)).title).toBe("طاولة خشب جوز مصنوعة يدوياً");
      },
      { timeout: 3000 },
    );
  });
});

describe("320 بلا تمرير أفقي (فحص CSS)", () => {
  const fieldsCss = readFileSync("client/src/styles/market-editor-fields.css", "utf8");
  const editorCss = readFileSync("client/src/styles/market-editor.css", "utf8");

  it("شبكة الصور بأعمدة minmax(0,1fr) — وعمودان تحت 360", () => {
    expect(fieldsCss).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(fieldsCss).toContain("@media (max-width: 359px)");
    expect(fieldsCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
  });

  it("أوقات «من/إلى» تتجاور بلا عرض ثابت يفيض، والمعاينة بعرض عمود الشبكة", () => {
    expect(editorCss).toContain(".market-editor-hours__times");
    expect(editorCss).not.toContain("min-width: 999");
    expect(editorCss).toContain(".market-editor-preview__card");
  });
});

describe("M-15 (مراجعة PR #477) — المورد المُزال يرى خانة الموافقة", () => {
  it("vendor بremoved_at يفتح الخطوة الأولى وخانة الموافقة ظاهرة", async () => {
    /* مورد حي بإصدار الشروط الحالي نفسه لكنه مُزال — الورقة تفتح له
     * (وإلا لم يرَ خانة الموافقة قط). */
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.includes("/api/market/v2/vendor/profile")) {
        return Promise.resolve(
          jsonResponse({
            vendor: {
              displayName: "مورد مُزال",
              vendorType: "shop",
              termsVersion: "2026-12-16",
              removedAt: 1798000000000,
              verifiedStatus: "none",
              verifiedDocType: null,
              verifiedReason: null,
              trustLevel: "new",
              memberSince: 1,
            },
            suggestedDisplayName: null,
            terms: { version: "2026-12-16", sections: [{ title: "الشروط", body: "نص" }] },
            activeListings: 0,
            activeListingsLimit: 50,
            verifiedPhones: [],
            lastListingTemplate: null,
          }),
        );
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    window.history.replaceState(null, "", "/market/vendor/new");
    render(<MarketEditor />);
    /* ف33: الخطوة الأولى لا الورقة — وخانة الموافقة ظاهرة فيها. */
    expect(await screen.findByTestId("market-editor-step-0", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByTestId("market-vendor-terms-check")).toBeTruthy();
  });
});

describe("تعبئة السوق من بيانات الحساب (تكملة M-12 — أمر phase4-final)", () => {
  const setupPayload = (basics: Record<string, unknown>) => ({
    roles: { manageProject: true, vendor: true, driver: false, browser: false },
    basics: {
      projectName: null,
      ownerName: null,
      ownerPhone: null,
      cityName: null,
      areaName: null,
      ...basics,
    },
    setupStep: "done",
    updatedAt: 1,
  });

  /** الخطوتان 1 و2 كاملتان (قسم وحالة وخصيصة وصورة وعنوان ووصف وتسعير)
   * حتى تظهر خطوة التواصل 3 التي فيها المدينة والرقم. */
  async function reachContactStep(routes: ReturnType<typeof editorRoutes>) {
    fetchMock.mockImplementation(routes);
    await renderEditor();
    fireEvent.click(screen.getByTestId("market-editor-category"));
    await screen.findByTestId("market-categories-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-category-main-1"));
    await screen.findByTestId("market-category-sub-10", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-category-sub-10"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-categories-sheet")).toBeNull();
    });
    fireEvent.click(screen.getByTestId("market-editor-condition-new"));
    fireEvent.click(screen.getByTestId("market-editor-property-101"));
    await screen.findByTestId("market-property-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-choice-1011"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-property-sheet")).toBeNull();
    });
    await pickOnePhoto();
    fireEvent.change(screen.getByTestId("market-editor-title"), {
      target: { value: "كراتين شحن مضلعة 40×30 سم" },
    });
    fireEvent.change(screen.getByTestId("market-editor-description"), {
      target: { value: "كراتين شحن قوية بمقاسات متعددة تناسب التغليف." },
    });
    await advanceFrom(2);
    fireEvent.click(screen.getByTestId("market-editor-price-mode-fixed"));
    fireEvent.click(screen.getByTestId("market-editor-unit"));
    await screen.findByTestId("market-unit-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-choice-carton"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-unit-sheet")).toBeNull();
    });
    fireEvent.change(screen.getByTestId("market-editor-min-qty"), { target: { value: "10" } });
    fireEvent.change(screen.getByTestId("market-editor-price"), { target: { value: "12.5" } });
    fireEvent.click(screen.getByTestId("market-editor-availability-available"));
    await advanceFrom(3);
  }

  it("المدينة والمنطقة والرقم تتعبأ بعد وصول المدن وبيانات الحساب", async () => {
    await reachContactStep(
      editorRoutes({
        setup: setupPayload({ ownerPhone: "0790000000", cityName: "عمان", areaName: "خلدا" }),
      }),
    );
    /* الحقول الفارغة امتلأت بمطابقة الاسم مع مدن السوق. */
    await waitFor(
      () => {
        expect(screen.getByTestId("market-editor-city").textContent).toContain("عمان");
        expect(screen.getByTestId("market-editor-city").textContent).toContain("خلدا");
      },
      { timeout: 3000 },
    );
    expect((screen.getByTestId("market-editor-phone") as HTMLInputElement).value).toBe("0790000000");
  });

  it("رقم كتبه المستخدم قبل وصول الرد يبقى — والمدينة تتعبأ كذلك", async () => {
    /* الرد مؤجل بيد الاختبار — المستخدم يكتب الرقم قبل وصوله. */
    let releaseSetup!: (response: Response) => void;
    const gate = new Promise<Response>(resolve => {
      releaseSetup = resolve;
    });
    await reachContactStep(
      editorRoutes({
        setupResponse: () => gate,
        setup: setupPayload({ ownerPhone: "0790000000", cityName: "عمان", areaName: "خلدا" }),
      }),
    );
    fireEvent.change(screen.getByTestId("market-editor-phone"), { target: { value: "0791111111" } });
    releaseSetup(
      new Response(
        JSON.stringify({
          setup: setupPayload({ ownerPhone: "0790000000", cityName: "عمان", areaName: "خلدا" }),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    /* ما كتبه المستخدم باقٍ — والفراغ وحده (المدينة) تعبأ. */
    await waitFor(
      () => {
        expect(screen.getByTestId("market-editor-city").textContent).toContain("عمان");
      },
      { timeout: 3000 },
    );
    expect((screen.getByTestId("market-editor-phone") as HTMLInputElement).value).toBe("0791111111");
  });

  it("الخروج بعد التعبئة وحدها لا يسأل عن الحفظ — تعبئة بلا dirty", async () => {
    fetchMock.mockImplementation(
      editorRoutes({
        setup: setupPayload({ ownerPhone: "0790000000", cityName: "عمان", areaName: "خلدا" }),
      }),
    );
    await renderEditor();
    /* الملف وبيانات الحساب يُجلبان عند الفتح (المدن تُجلب مع خطوة
     * التواصل — التعبئة تعمل بما وصل) — تأكد الجلبان قبل الإغلاق. */
    await waitFor(
      () => {
        const called = fetchMock.mock.calls.map(([input]) => String(input));
        expect(called).toContain("/api/market/v2/vendor/profile");
        expect(called).toContain("/api/account-setup");
      },
      { timeout: 3000 },
    );
    await new Promise(resolve => {
      setTimeout(resolve, 50);
    });
    /* لم يكتب المستخدم شيئاً — التعبئة وحدها لا تجعل النموذج غير محفوظ. */
    fireEvent.click(screen.getByText("إغلاق"));
    await waitFor(
      () => {
        expect(wouterState.path).toBe("/market/vendor");
      },
      { timeout: 3000 },
    );
    expect(screen.queryByTestId("market-exit-sheet")).toBeNull();
    expect(postCalls("/api/market/v2/vendor/listings")).toBe(0);
  });

  it("إصلاح مراجعة الكود 4: مدينة أخرى قبل وصول الرد — المنطقة تبقى فارغة لا منطقة الحساب", async () => {
    /* قالب آخر إعلان يبذر مدينة (الزرقاء) بلا منطقة — المنطقة الإلزامية
     * لم تُختار بعد، والمدينة النهائية حين يصل رد الحساب (عمان) ليست
     * مدينة الحساب فلا تُحقن منطقة الحساب تحتها. */
    let releaseSetup!: (response: Response) => void;
    const gate = new Promise<Response>(resolve => {
      releaseSetup = resolve;
    });
    await reachContactStep(
      editorRoutes({
        profile: profilePayload({
          lastListingTemplate: {
            cityId: 2,
            areaId: null,
            deliveryMode: "deliver",
            deliverCityIds: [2],
            servesCityIds: [],
            paymentMethods: ["cash"],
            contactPhone: null,
            whatsappMode: "none",
            whatsappPhone: null,
            preferredChannel: null,
            contactHours: null,
          },
        }),
        setupResponse: () => gate,
        setup: setupPayload({ ownerPhone: "0790000000", cityName: "عمان", areaName: "خلدا" }),
      }),
    );
    releaseSetup(
      new Response(
        JSON.stringify({
          setup: setupPayload({ ownerPhone: "0790000000", cityName: "عمان", areaName: "خلدا" }),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    /* التعبئة نفسها عملت — الرقم (بلا مدينة مستخدمة) امتلأ من الحساب
     * (المجموعة المطوية تعرض قيمته). */
    await waitFor(
      () => {
        expect(screen.getByText("0790000000")).toBeTruthy();
      },
      { timeout: 3000 },
    );
    /* مجموعة المكان (مطوية بقالب آخر إعلان) — افتحها واقرأ الحقل: المدينة
     * المختارة (الزرقاء من القالب) باقية، والمنطقة لم تُحقن — الحقل يظهر
     * اسم المدينة وحده بلا «خلدا» التي لا تتبعها. */
    fireEvent.click(screen.getAllByText("عدّل")[0]);
    await waitFor(() => expect(screen.getByTestId("market-editor-city")).toBeTruthy());
    expect(screen.getByTestId("market-editor-city").textContent).toContain("الزرقاء");
    expect(screen.getByTestId("market-editor-city").textContent).not.toContain("خلدا");
  });

  /* ص7 (أمر 29/12/2026): 409 ملف المورد الناقص يعرض سببه وزر فتح الورقة
   * — كانت تُطوى في «تعذّر رفع» العامة. وبقية الأخطاء تبقى العامة. */
  it("ص7: رفع صورة بـ409 ملف المورد الناقص يعرض «أكمل ملف المورد أولاً» وزر يفتح الخطوة الأولى، وبقية الأخطاء تبقى العامة", async () => {
    /* الملف كان مكتملاً عند الفتح، ثم نقص قبل الرفع (أُزيل الاسم مثلاً) —
     * القراءة الثانية للملف تجده ناقصاً. */
    let profileReads = 0;
    const base = editorRoutes();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/market/v2/vendor/profile" && (init?.method ?? "GET") === "GET") {
        profileReads += 1;
        return jsonResponse(profileReads === 1 ? profilePayload() : profilePayload({ vendor: null }));
      }
      if (url === "/api/media?purpose=market_listing_media" && (init?.method ?? "GET") === "POST") {
        return jsonResponse({ error: { code: "vendor_profile_required" } }, 409);
      }
      return base(input, init);
    });
    await renderEditor();
    await pickOnePhoto();
    expect(screen.getByTestId("market-photo-error").textContent).toContain("أكمل ملف المورد أولاً");
    fireEvent.click(screen.getByTestId("market-photo-open-vendor-profile"));
    /* ف33: الزر يفتح الخطوة الأولى (حيث حقول الملف) لا ورقة تُغلق. */
    expect(await screen.findByTestId("market-editor-step-0", {}, { timeout: 3000 })).toBeTruthy();
  });

  /* ص8 (أمر 29/12/2026): حارس beforeunload المشترك (نمط ت4 في مانج) —
   * تحديث الصفحة في محرر مملوء ينبّه، ولم يُلمس أو حُفظ فلا ينبّه. */
  function beforeUnloadPrevented(): boolean {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it("ص8: محرر مملوء بغير المحفوظ ينبّه قبل تحديث الصفحة، والنظيف وبعد الحفظ لا ينبّهان", async () => {
    fetchMock.mockImplementation(editorRoutes());
    await renderEditor();
    /* النظيف: لا تنبيه (القيم المعبأة تلقائياً ليست إدخالاً — عقد ت4). */
    expect(beforeUnloadPrevented()).toBe(false);
    /* كتابة العنوان: إدخال لم يُحفظ → تنبيه. */
    fireEvent.change(screen.getByTestId("market-editor-title"), {
      target: { value: "طاولة خشب جوز مصنوعة يدوياً" },
    });
    expect(beforeUnloadPrevented()).toBe(true);
    /* الحفظ كمسودة ينجح (المسودة تقبل النقص) → الحارس يزول. */
    fireEvent.click(screen.getByTestId("market-editor-save-draft"));
    await waitFor(
      () => {
        expect(beforeUnloadPrevented()).toBe(false);
      },
      { timeout: 3000 },
    );
  });

  it("ص7: فشل عام (500) في الرفع يبقى برسالته العامة «تعذّر رفع» بلا زر الورقة", async () => {
    const base = editorRoutes();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/media?purpose=market_listing_media" && (init?.method ?? "GET") === "POST") {
        return jsonResponse({ error: { code: "internal_error" } }, 500);
      }
      return base(input, init);
    });
    await renderEditor();
    await pickOnePhoto();
    expect(screen.getByTestId("market-photo-error").textContent).toContain("تعذّر رفع cover.jpg.");
    expect(screen.queryByTestId("market-photo-open-vendor-profile")).toBeNull();
  });
});
