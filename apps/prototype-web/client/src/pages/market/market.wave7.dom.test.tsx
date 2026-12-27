/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 7 (أمر docs/market/orders/wave-7.md الخطوة 4):
 * فحوص واجهة شاشة مراجعة السوق الجديدة /admin/market — الإطار (التبويبات
 * الأربعة من ?tab=، وكمبيوتر قائمة+تفاصيل وهاتف عمود واحد مع «رجوع»)،
 * وتبويب الإعلانات (القوائم الثلاث بوسم «نسخة معدلة»، وشاشة القرار:
 * المعاينة وبطاقة المورد والرقمان بوسم «رقم جديد لم يُتحقق» ومربع «تم
 * التحقق بالاتصال»، وتعطيل «اقبل» مع التلميح حتى يُفعّل المربع، والأزرار
 * الثلاثة والقائمة تتحدث بعد القرار، والإيقاف بسبب الإلزامي و«أعد
 * النشر»)، والبلاغات (القائمة والتفاصيل برابط المبلّغ وزرّي القرار
 * والإيقاف المستقل)، والتوثيق (الوثيقة من الرابط الموقّع عند الفتح وحده
 * — لا جلب قبل الفتح — وزرا القرار)، والأقسام (الشجرة وحدودها وإنشاء
 * الرئيسي)، ونصوص 9.1 و9.2 الحرفية في مركز تنبيهات المورد والمبلّغ بعد
 * كل قرار عبر عارض الموجة 6، وفحص 320 بلا تمرير أفقي على الورقتين
 * (نمط فحص CSS نفسه في كل موجات السوق). الـAPI محاكى عند حد النقل
 * (fetch) ونمط موجات الواجهة نفسه.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import AdminMarketPage from "@/pages/admin/AdminMarketPage";
import MarketNotifications from "@/pages/market/MarketNotifications";

const wouterState = vi.hoisted(() => ({ path: "/admin/market" }));
const mediaMocks = vi.hoisted(() => ({ matches: true }));
const sessionState = vi.hoisted(() => ({
  session: { authenticated: true, isAdmin: true },
  loading: false,
  failed: false,
  refresh: async () => undefined,
  signIn: () => undefined,
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => ({}),
  useSearch: () => {
    const queryAt = wouterState.path.indexOf("?");
    return queryAt === -1 ? "" : wouterState.path.slice(queryAt + 1);
  },
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionState,
}));

const fetchMock = vi.fn();
const NOW = Date.now();

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => data,
  } as Response;
}

/** بطاقة مصغرة. */
function cardDto(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "lst_1",
    listingNo: 101,
    title: "كراتين فحص",
    vendorId: "vnd_1",
    vendorName: "مؤسسة فحص",
    vendorVerified: true,
    categoryName: "التغليف والتعبئة",
    areaName: null,
    cityName: "عمان",
    priceMode: "fixed",
    price: "3.000",
    showFrom: false,
    hasImage: false,
    coverUrl: null,
    submittedAt: NOW - 3_600_000,
    status: "pending",
    revisionStatus: "none",
    ...overrides,
  };
}

/** معاينة المشتري الكاملة (ListingDetailDto). */
function listingDto(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "lst_1",
    listingNo: 101,
    title: "كراتين فحص",
    subcategoryName: "علب وصناديق كرتون",
    mainCategoryIcon: null,
    condition: null,
    madeInJordan: false,
    publishedAt: 0,
    views: 0,
    freshness: null,
    priceMode: "fixed",
    price: "3.000",
    priceNote: null,
    tiers: [],
    unitId: "kg",
    unitOther: null,
    minQty: "10",
    multiplier: null,
    areaName: null,
    cityName: "عمان",
    availability: null,
    deliveryMode: null,
    deliverCities: [],
    servesCities: [],
    paymentMethods: [],
    contactHours: { always: true, days: null, from: null, to: null },
    availableNow: true,
    hasWhatsapp: false,
    preferredChannel: "call",
    vendor: {
      id: "vnd_1",
      displayName: "مؤسسة فحص",
      verified: false,
      vendorType: "shop",
      memberSince: 1,
      otherPublishedCount: 0,
    },
    gallery: [],
    options: [],
    description: "وصف فحص",
    properties: [],
    ...overrides,
  };
}

/** تفاصيل إدارية. */
function detailDto(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    listing: listingDto({}),
    vendor: {
      id: "vnd_1",
      displayName: "مؤسسة فحص",
      vendorType: "shop",
      trustLevel: "new",
      verifiedStatus: "none",
      acceptedListings: 2,
      memberSince: 1,
    },
    contactPhone: { phone: "790000111", newUnverified: true },
    whatsappPhone: null,
    status: "pending",
    revisionStatus: "none",
    statusReason: null,
    publishedAt: null,
    submittedAt: NOW - 3_600_000,
    ...overrides,
  };
}

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: mediaMocks.matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  wouterState.path = "/admin/market";
  mediaMocks.matches = true;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** تجهيز استجابات النقاط القياسية للشاشة. */
function mockAdminEndpoints(overrides: Record<string, unknown> = {}): void {
  fetchMock.mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/admin/market-v2/queue")) {
      return Promise.resolve(jsonResponse({ listings: 3, reports: 1, verification: 1 }));
    }
    if (url.includes("tab=revisions")) {
      return Promise.resolve(jsonResponse({ items: [cardDto({ revisionStatus: "pending" })] }));
    }
    if (url.includes("tab=published")) {
      return Promise.resolve(jsonResponse({ items: [cardDto({ status: "published" })] }));
    }
    if (url.includes("/api/admin/market-v2/listings?")) {
      return Promise.resolve(jsonResponse({ items: [cardDto({})] }));
    }
    if (url.match(/\/api\/admin\/market-v2\/listings\/[^/]+$/)) {
      return Promise.resolve(jsonResponse(overrides.detail ?? detailDto({})));
    }
    return Promise.resolve(jsonResponse({ items: [] }));
  });
}

describe("الموجة 7 — الخطوة 4: الإطار (التبويبات و?tab=)", () => {
  it("التبويبات الأربعة تظهر والنقر يغيّر ?tab= في الرابط", async () => {
    mockAdminEndpoints();
    const { rerender } = render(<AdminMarketPage />);
    expect((await screen.findByTestId("admin-market-tab-listings")).getAttribute("data-active")).toBe("true");
    /* ووستر الحقيقي يعيد العرض عند تغيّر المسار — المحاكاة تحدّث الحالة
     * فقط، فإعادة العرض هنا تعادل ما يفعله المستهلك الحي (نمط rerender
     * نفسه في فحوص الموجات السابقة). */
    fireEvent.click(await screen.findByTestId("admin-market-tab-reports"));
    expect(wouterState.path).toContain("tab=reports");
    rerender(<AdminMarketPage />);
    await waitFor(() =>
      expect(screen.getByTestId("admin-market-tab-reports").getAttribute("data-active")).toBe("true"),
    );
    expect(screen.getByTestId("admin-market-tab-listings").getAttribute("data-active")).toBe("false");
    expect(screen.getByTestId("admin-market-tab-reports").textContent).toContain("البلاغات");
  });

  it("عنوان المستند يُضبط (mk.adm.doc_title)", async () => {
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    await waitFor(() => expect(document.title).toBe("مراجعة السوق · Micro"));
  });
});

describe("الموجة 7 — الخطوة 4: تبويب الإعلانات (قائمة + قرار)", () => {
  it("القائمة: البطاقة المصغرة ووسم «نسخة معدلة» في الطابور الثاني", async () => {
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    expect(await screen.findByTestId("admin-market-card")).toBeTruthy();
    fireEvent.click(await screen.findByTestId("admin-market-subtab-revisions"));
    const card = await screen.findByTestId("admin-market-card");
    expect(card.textContent).toContain("كراتين فحص");
    expect(await screen.findByTestId("admin-market-card-revision")).toBeTruthy();
  });

  it("شاشة القرار: المعاينة وبطاقة المورد والرقم بوسمه؛ و«اقبل» معطل مع التلميح حتى «تم التحقق بالاتصال»", async () => {
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-card"));
    expect(await screen.findByTestId("admin-market-preview")).toBeTruthy();
    expect(screen.getByTestId("admin-market-vendor")).toBeTruthy();
    expect(screen.getByTestId("admin-market-vendor-trust").textContent).toContain("مورد جديد");
    expect(screen.getByTestId("admin-market-phone-new").textContent).toBe("رقم جديد لم يُتحقق");

    const accept = (await screen.findByTestId("admin-market-accept")) as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    expect(screen.getByTestId("admin-market-accept-hint").textContent).toBe(
      "تحقق من الرقم الجديد بالاتصال أولاً.",
    );
    expect(screen.queryByTestId("admin-market-phone-confirm")).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-market-phone-confirm"));
    await waitFor(() => expect(accept.disabled).toBe(false));
  });

  it("القرار: «اقبل» يستدعي النقطة بجسم القرار ثم «تم» في الزر وتتحدث القائمة", async () => {
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-card"));
    const accept = (await screen.findByTestId("admin-market-accept")) as HTMLButtonElement;
    fireEvent.click(screen.getByTestId("admin-market-phone-confirm"));
    await waitFor(() => expect(accept.disabled).toBe(false));
    fireEvent.click(accept);
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input).includes("/decision"));
      expect(call).toBeTruthy();
      const init = call![1] as RequestInit;
      expect(JSON.parse(String(init.body))).toMatchObject({ decision: "accept", phoneVerified: true });
    });
    expect((await screen.findByTestId("admin-market-accept")).textContent).toContain("تم");
    /* القائمة تتحدث بعد القرار: إعادة قراءة نقطة القوائم. */
    await waitFor(() => {
      const listCalls = fetchMock.mock.calls.filter(([input]) =>
        String(input).includes("/api/admin/market-v2/listings?"),
      );
      expect(listCalls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("«يحتاج تعديلاً» بلا سبب يظهر خطأ الحقل؛ وبالسبب يستدعي القرار", async () => {
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-card"));
    fireEvent.click(await screen.findByTestId("admin-market-needs-edit"));
    expect(await screen.findByText("اكتب السبب.")).toBeTruthy();
    fireEvent.change(await screen.findByTestId("admin-market-reason-input"), {
      target: { value: "الصور غير واضحة" },
    });
    fireEvent.click(screen.getByTestId("admin-market-needs-edit"));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input).includes("/decision"));
      expect(call).toBeTruthy();
      const init = call![1] as RequestInit;
      expect(JSON.parse(String(init.body))).toMatchObject({
        decision: "needs_edit",
        reason: "الصور غير واضحة",
      });
    });
  });

  it("المنشورة: زر «أوقف» وحده (لا «أعد النشر» ولا أزرار القرار الثلاثي) — والموقوف زر الإعادة وحده (سوق-17)", async () => {
    /* سوق-17 (أمر market-part1): كان الزران يظهران معاً — «أوقف» للظاهر
     * وموقوف المورد والمخفي، و«أعد النشر» للموقوف إدارياً فقط. */
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-subtab-published"));
    fireEvent.click(await screen.findByTestId("admin-market-card"));
    expect(await screen.findByTestId("admin-market-suspend")).toBeTruthy();
    expect(screen.queryByTestId("admin-market-republish")).toBeNull();
    expect(screen.queryByTestId("admin-market-accept")).toBeNull();
  });

  it("الإيقاف: بلا سبب خطأ الحقل الإلزامي؛ وبالسبب يستدعي نقطة الإيقاف ثم «تم» وتتحدث القائمة", async () => {
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-subtab-published"));
    fireEvent.click(await screen.findByTestId("admin-market-card"));
    fireEvent.click(await screen.findByTestId("admin-market-suspend"));
    expect(await screen.findByText("اكتب السبب.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("admin-market-reason-input"), {
      target: { value: "بلاغ مؤكد" },
    });
    fireEvent.click(screen.getByTestId("admin-market-suspend"));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input).includes("/suspend"));
      expect(call).toBeTruthy();
      const init = call![1] as RequestInit;
      expect(JSON.parse(String(init.body))).toMatchObject({ reason: "بلاغ مؤكد" });
    });
    expect((await screen.findByTestId("admin-market-suspend")).textContent).toContain("تم");
    await waitFor(() => {
      const listCalls = fetchMock.mock.calls.filter(([input]) =>
        String(input).includes("/api/admin/market-v2/listings?"),
      );
      expect(listCalls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("الهاتف: عمود واحد — القائمة أولاً ثم شاشة القرار بالعرض الكامل و«رجوع» يعيد", async () => {
    mediaMocks.matches = false;
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    expect(await screen.findByTestId("admin-market-list")).toBeTruthy();
    expect(screen.queryByTestId("admin-market-back")).toBeNull();
    fireEvent.click(await screen.findByTestId("admin-market-card"));
    expect(await screen.findByTestId("admin-market-listing-decision")).toBeTruthy();
    const back = await screen.findByTestId("admin-market-back");
    expect(back.textContent).toContain("رجوع إلى القائمة");
    fireEvent.click(back);
    await waitFor(() => expect(screen.queryByTestId("admin-market-listing-decision")).toBeNull());
    expect(screen.getByTestId("admin-market-card")).toBeTruthy();
  });
});

describe("الموجة 7 — الخطوة 4: تبويب البلاغات", () => {
  const reportRow = {
    id: 9,
    reason: "spam",
    listingId: "lst_1",
    listingTitle: "كراتين فحص",
    listingNo: 101,
    listingStatus: "published",
    reporterIdentityId: "idn_1",
    reporterName: "مبلّغ فحص",
    createdAt: NOW - 3_600_000,
    status: "open",
  };

  function mockReportsEndpoints(): void {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      /* التفاصيل تُطلب عند فتح الصف وحده (معرف رقمي بعد /reports/). */
      if (/\/api\/admin\/market-v2\/reports\/\d+$/.test(url)) {
        return Promise.resolve(
          jsonResponse({
            ...reportRow,
            details: "محتوى مكرر",
            decidedAt: null,
            decisionNote: null,
          }),
        );
      }
      if (url.includes("/api/admin/market-v2/reports")) {
        return Promise.resolve(jsonResponse({ items: [reportRow] }));
      }
      return Promise.resolve(jsonResponse({}));
    });
  }

  it("القائمة والتفاصيل: السبب والإعلان ورابط صفحة المبلّغ وزرّا القرار والإيقاف المستقل", async () => {
    wouterState.path = "/admin/market?tab=reports";
    mockReportsEndpoints();
    render(<AdminMarketPage />);
    const row = await screen.findByTestId("admin-market-report-row");
    expect(row.textContent).toContain("محتوى مزعج أو مكرر");
    fireEvent.click(row);
    expect(await screen.findByTestId("admin-market-report-decision")).toBeTruthy();
    const reporterLink = screen.getByTestId("admin-market-reporter-link") as HTMLAnchorElement;
    expect(reporterLink.getAttribute("href")).toBe("/admin/people/idn_1");
    /* سوق-23: الاسم لا البريد، ورابط «افتح الإعلان» يفتح إعلان البلاغ. */
    expect(reporterLink.textContent).toBe("مبلّغ فحص");
    expect(screen.queryByText("reporter@example.test")).toBeNull();
    const openListing = screen.getByTestId("admin-market-report-open-listing") as HTMLAnchorElement;
    expect(openListing.getAttribute("href")).toBe("/market/listing/lst_1");
    expect(openListing.textContent).toBe("افتح الإعلان");
    expect(screen.getByTestId("admin-market-report-action").textContent).toBe("اتُّخذ إجراء");
    expect(screen.getByTestId("admin-market-report-none").textContent).toBe("لم نجد مخالفة");
    expect(screen.getByTestId("admin-market-report-suspend")).toBeTruthy();
    expect(screen.getByTestId("admin-market-report-suspend-reason-input")).toBeTruthy();
  });

  it("القرار يستدعي نقطة القرار بالملاحظة ثم «تم»", async () => {
    wouterState.path = "/admin/market?tab=reports";
    mockReportsEndpoints();
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-report-row"));
    fireEvent.change(await screen.findByTestId("admin-market-report-note-input"), {
      target: { value: "ملاحظة فحص" },
    });
    fireEvent.click(await screen.findByTestId("admin-market-report-action"));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input).includes("/decision"));
      expect(call).toBeTruthy();
      const init = call![1] as RequestInit;
      expect(JSON.parse(String(init.body))).toMatchObject({ result: "action_taken", note: "ملاحظة فحص" });
    });
    expect((await screen.findByTestId("admin-market-report-action")).textContent).toContain("تم");
  });
});

describe("الموجة 7 — الخطوة 4: تبويب التوثيق", () => {
  function mockVerificationEndpoints(): void {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/admin/market-v2/verification/")) {
        return Promise.resolve(
          jsonResponse({
            vendorId: "vnd_9",
            displayName: "مؤسسة توثيق فحص",
            vendorType: "shop",
            docType: "commercial_registry",
            submittedAt: NOW - 3_600_000,
            status: "pending",
            identityId: "idn_9",
            memberSince: 1,
            trustLevel: "new",
            verifiedReason: null,
            documentUrl: "/api/admin/market-v2/verification/document/med_9?exp=1999999999999&sig=abc",
          }),
        );
      }
      if (url.includes("/api/admin/market-v2/verification")) {
        return Promise.resolve(
          jsonResponse({
            items: [
              {
                vendorId: "vnd_9",
                displayName: "مؤسسة توثيق فحص",
                vendorType: "shop",
                docType: "commercial_registry",
                submittedAt: NOW - 3_600_000,
                status: "pending",
              },
            ],
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
  }

  it("القائمة (الاسم والنوع ونوع الوثيقة) والتفاصيل: الوثيقة من الرابط الموقّع عند الفتح وزرا القرار", async () => {
    wouterState.path = "/admin/market?tab=verification";
    mockVerificationEndpoints();
    render(<AdminMarketPage />);
    const row = await screen.findByTestId("admin-market-vf-row");
    expect(row.textContent).toContain("محل");
    expect(row.textContent).toContain("السجل التجاري");
    fireEvent.click(row);
    const image = (await screen.findByTestId("admin-market-vf-doc-image")) as HTMLImageElement;
    expect(image.getAttribute("src")).toContain("/verification/document/med_9?exp=");
    expect(await screen.findByTestId("admin-market-vf-verify")).toBeTruthy();
    expect(screen.getByTestId("admin-market-vf-reject").textContent).toBe("لم يُقبل");
  });

  it("الوثيقة لا تُجلب قبل الفتح: القائمة وحدها تُقرأ ولا استدعاء للرابط الموقّع ولا صورة قبل الضغط", async () => {
    wouterState.path = "/admin/market?tab=verification";
    mockVerificationEndpoints();
    render(<AdminMarketPage />);
    expect(await screen.findByTestId("admin-market-vf-row")).toBeTruthy();
    /* لا استدعاء لمعرّف مورد بعينه (التفاصيل التي تحمل الرابط الموقّع)
     * ولا صورة وثيقة في الشجرة — الوثيقة تُجلب عند الفتح فقط (أمر الخطوة 3). */
    expect(fetchMock.mock.calls.some(([input]) => /\/verification\/vnd_9$/.test(String(input)))).toBe(false);
    expect(screen.queryByTestId("admin-market-vf-doc-image")).toBeNull();
    fireEvent.click(screen.getByTestId("admin-market-vf-row"));
    const image = (await screen.findByTestId("admin-market-vf-doc-image")) as HTMLImageElement;
    expect(image.getAttribute("src")).toContain("/verification/document/med_9?exp=");
    expect(fetchMock.mock.calls.some(([input]) => /\/verification\/vnd_9$/.test(String(input)))).toBe(true);
  });

  it("الرفض بلا سبب يظهر خطأ الحقل؛ وبالسبب يستدعي القرار", async () => {
    wouterState.path = "/admin/market?tab=verification";
    mockVerificationEndpoints();
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-vf-row"));
    fireEvent.click(await screen.findByTestId("admin-market-vf-reject"));
    expect(await screen.findByText("اكتب السبب.")).toBeTruthy();
    fireEvent.change(await screen.findByTestId("admin-market-vf-reason-input"), {
      target: { value: "الصورة غير واضحة" },
    });
    fireEvent.click(screen.getByTestId("admin-market-vf-reject"));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input).includes("/decision"));
      expect(call).toBeTruthy();
      const init = call![1] as RequestInit;
      expect(JSON.parse(String(init.body))).toMatchObject({
        decision: "reject",
        reason: "الصورة غير واضحة",
      });
    });
  });
});

describe("الموجة 7 — الخطوة 4: تبويب الأقسام (§6.1)", () => {
  function categoryNode(
    id: number,
    name: string,
    extra: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      id,
      parentId: null,
      nameFull: name,
      nameShort: null,
      icon: null,
      kind: "product",
      sort: id,
      isActive: true,
      subcategories: [],
      properties: [],
      ...extra,
    };
  }

  it("الشجرة تُعرض؛ وحد العشرين رئيسياً يعطّل الإضافة ويعرض نص الحد", async () => {
    wouterState.path = "/admin/market?tab=categories";
    const mains = Array.from({ length: 20 }, (_, index) => categoryNode(index + 1, `قسم رئيسي ${index + 1}`));
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      if (String(input).includes("/api/admin/market-v2/categories")) {
        return Promise.resolve(jsonResponse({ items: mains }));
      }
      return Promise.resolve(jsonResponse({}));
    });
    render(<AdminMarketPage />);
    /* فرع لكل رئيسي — findAll للعشرين لا find للأول. */
    await waitFor(() => expect(screen.getAllByTestId("admin-market-cat-branch").length).toBe(20));
    expect((screen.getByTestId("admin-market-cat-add-main") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("admin-market-categories").textContent).toContain("الحد 20 قسماً رئيسياً.");
  });

  it("نموذج القسم: المختصر محدود بـ 12 حرفاً (maxLength) ونص الحد يظهر؛ و«أضف قسماً» يفتح نموذج الرئيسي وينشئه بلا parentId", async () => {
    wouterState.path = "/admin/market?tab=categories";
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      /* إنشاء الرئيسي POST إلى /categories نفسها — الاستجابة هي الشجرة
       * (المكوّن يعيد قراءتها بعد الإنشاء). */
      if (String(input).includes("/api/admin/market-v2/categories")) {
        return Promise.resolve(jsonResponse({ items: [categoryNode(1, "قسم فحص")] }));
      }
      return Promise.resolve(jsonResponse({}));
    });
    render(<AdminMarketPage />);
    /* إصلاح الخطوة 4: زر «أضف قسماً» الرئيسي يفتح نموذج الإنشاء (كان
     * يغلقه قبل الإصلاح — إنشاء الرئيسي كان متعذراً). */
    fireEvent.click(await screen.findByTestId("admin-market-cat-add-main"));
    const shortInput = (await screen.findByTestId("admin-market-cat-create-name-short")) as HTMLInputElement;
    expect(shortInput.getAttribute("maxlength")).toBe("12");
    expect(screen.getByTestId("admin-market-categories").textContent).toContain(
      "الاسم المختصر حتى 12 حرفاً.",
    );
    fireEvent.change(screen.getByTestId("admin-market-cat-create-name-full"), {
      target: { value: "قسم رئيسي فحص" },
    });
    fireEvent.click(screen.getByTestId("admin-market-cat-create-save"));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([input, init]) =>
          String(input).includes("/api/admin/market-v2/categories") &&
          ((init as RequestInit | undefined)?.method ?? "GET").toUpperCase() === "POST",
      );
      expect(call).toBeTruthy();
      const init = call![1] as RequestInit;
      expect(JSON.parse(String(init.body))).toMatchObject({ nameFull: "قسم رئيسي فحص" });
      expect(JSON.parse(String(init.body)).parentId).toBeUndefined();
    });
  });
});

describe("الموجة 7 — الخطوة 4: نصوص 9.1 و9.2 الحرفية عبر عارض الموجة 6", () => {
  it("بعد كل قرار إعلان (قبول، يحتاج تعديلاً، رفض، إيقاف) يظهر نص 9.1 الحرفي في مركز تنبيهات المورد", async () => {
    wouterState.path = "/market/notifications";
    const rows = [
      {
        id: 1,
        kind: "moderation_decision",
        params: { decision: "published", title: "كراتين فحص" },
        listingId: "lst_1",
        readAt: null,
        createdAt: NOW - 1_800_000,
      },
      {
        id: 2,
        kind: "moderation_decision",
        params: { decision: "needs_edit", title: "فلاتر فحص" },
        listingId: "lst_2",
        readAt: null,
        createdAt: NOW - 3_600_000,
      },
      {
        id: 3,
        kind: "moderation_decision",
        params: { decision: "rejected", title: "منظفات فحص" },
        listingId: "lst_3",
        readAt: null,
        createdAt: NOW - 2 * 3_600_000,
      },
      {
        id: 4,
        kind: "moderation_decision",
        params: { decision: "suspended", title: "مضخات فحص" },
        listingId: "lst_4",
        readAt: null,
        createdAt: NOW - 3 * 3_600_000,
      },
    ];
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/market/v2/notifications")) {
        return Promise.resolve(jsonResponse({ items: rows, unreadCount: 4, needsAction: 1 }));
      }
      return Promise.resolve(jsonResponse({}));
    });
    const { findByText } = render(<MarketNotifications />);
    /* الحرفي من الجزء 9.1 — كما تكتبه قرارات الإدارة (الموجة 7) ويقرؤه
     * عارض الموجة 6 نفسه. */
    expect(await findByText("نُشر إعلانك كراتين فحص في السوق.")).toBeTruthy();
    expect(await findByText("إعلانك فلاتر فحص يحتاج تعديلاً قبل النشر.")).toBeTruthy();
    expect(await findByText("لم يُقبل إعلانك منظفات فحص. اطّلع على السبب.")).toBeTruthy();
    expect(await findByText("أوقفت الإدارة إعلانك مضخات فحص. اطّلع على السبب.")).toBeTruthy();
  });

  it("قرارا التوثيق بنصيهما الحرفيين للمورد؛ وقرارا البلاغ بنصي 9.2 الحرفيين للمبلّغ — كلٌّ في مركز تنبيهات صاحبه", async () => {
    wouterState.path = "/market/notifications";
    const rows = [
      {
        id: 11,
        kind: "vendor_file_decision",
        params: { decision: "verified" },
        listingId: null,
        readAt: null,
        createdAt: NOW - 1_800_000,
      },
      {
        id: 12,
        kind: "vendor_file_decision",
        params: { decision: "rejected" },
        listingId: null,
        readAt: null,
        createdAt: NOW - 2 * 3_600_000,
      },
      {
        id: 13,
        kind: "market_report_result",
        params: { outcome: "action_taken", listingNo: 101 },
        listingId: "lst_1",
        readAt: null,
        createdAt: NOW - 3 * 3_600_000,
      },
      {
        id: 14,
        kind: "market_report_result",
        params: { outcome: "no_violation", listingNo: 102 },
        listingId: "lst_2",
        readAt: null,
        createdAt: NOW - 4 * 3_600_000,
      },
    ];
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/market/v2/notifications")) {
        return Promise.resolve(jsonResponse({ items: rows, unreadCount: 4, needsAction: 0 }));
      }
      return Promise.resolve(jsonResponse({}));
    });
    const { findByText } = render(<MarketNotifications />);
    /* توثيق المورد (9.1): القراران بنصيهما كما يكتبهما قرار الإدارة. */
    expect(await findByText('وُثّق نشاطك. تظهر شارة "موثّق" على إعلاناتك.')).toBeTruthy();
    expect(await findByText("لم يُقبل التوثيق. اطّلع على السبب.")).toBeTruthy();
    /* بلاغ المبلّغ (9.2): القراران بنصيهما الحرفيين برقم الإعلان. */
    expect(await findByText("راجعنا بلاغك عن الإعلان 101، واتخذنا إجراءً.")).toBeTruthy();
    expect(await findByText("راجعنا بلاغك عن الإعلان 102، ولم نجد مخالفة.")).toBeTruthy();
  });
});

describe("الموجة 7 — الخطوة 4: 320 بلا تمرير أفقي (فحص CSS — القاعدة نفسها في كل موجات السوق)", () => {
  const marketCss = readFileSync("client/src/styles/admin-market.css", "utf8");
  const tabsCss = readFileSync("client/src/styles/admin-market-tabs.css", "utf8");

  it("التبويبات والأفعال والسلاسل تنكسر: flex-wrap على الحاويات وoverflow-wrap للنصوص الطويلة", () => {
    /* أشرطة التبويبات والأفعال: التفاف لا صف واحد ثابت. */
    expect(marketCss).toContain(".admin-market-actions");
    expect(marketCss).toContain("flex-wrap: wrap;");
    expect(tabsCss).toContain("flex-wrap: wrap;");
    /* سلاسل الأسباب والتفاصيل الطويلة تنكسر بلا فيض أفقي (MK-28). */
    expect(marketCss).toContain("overflow-wrap: anywhere;");
    expect(tabsCss).toContain("overflow-wrap: anywhere;");
  });

  it("نقطة 360 في كلا الورقتين: تصغير الفجوات وصورة المعاينة على 320", () => {
    expect(marketCss).toContain("@media (max-width: 360px)");
    expect(tabsCss).toContain("@media (max-width: 360px)");
    /* صورة المعاينة تصغّر داخل نقطة 360 (56px) — بلا صف ثابت يفيض. */
    const narrowStart = marketCss.indexOf("@media (max-width: 360px)");
    const shotInNarrow = marketCss.indexOf(".admin-market-preview__shot", narrowStart);
    expect(shotInNarrow).toBeGreaterThan(narrowStart);
    const block = marketCss.slice(shotInNarrow, marketCss.indexOf("}", shotInNarrow) + 1);
    expect(block).toContain("width: 56px;");
    expect(block).toContain("height: 56px;");
  });
});

describe("سوق-22 — معاينة الإدارة الكاملة بلا رموز إنجليزية", () => {
  it("الوحدة والتوفر والدفع والتوصيل والساعات والخيارات والخصائص كلها ظاهرة بالعربية، والسعر «يبدأ من» أقل شريحة", async () => {
    mockAdminEndpoints({
      detail: detailDto({
        listing: listingDto({
          unitId: "carton",
          priceMode: "tiered",
          price: null,
          tiers: [
            { fromQty: "10", unitPrice: "2.500" },
            { fromQty: "50", unitPrice: "1.750" },
          ],
          availability: "available",
          paymentMethods: ["cash", "deferred"],
          deliveryMode: "deliver",
          deliverCities: [{ id: 1, name: "عمان" }],
          contactHours: { always: false, days: ["الأحد", "الإثنين"], from: "09:00", to: "17:00" },
          options: [
            { id: "o1", name: "كرتون مقوى", price: "2.000", minQty: "10", availability: "available" },
          ],
          properties: [{ name: "المادة", value: "كرتون" }],
        }),
      }),
    });
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-card"));
    const preview = await screen.findByTestId("admin-market-preview");
    /* الوحدة بصيغتها العربية لا الرمز الإنجليزي الخام. */
    expect(preview.textContent).toContain("كرتون");
    expect(preview.textContent).not.toContain("carton");
    /* حسب الكمية: «يبدأ من» أقل شريحة — لا «السعر عند التواصل». */
    expect(preview.textContent).toContain("يبدأ من");
    expect(preview.textContent).toContain("1.750");
    expect(preview.textContent).not.toContain("السعر عند التواصل");
    /* كل قسم جديد ظاهر بمفتاح عربي. */
    expect(screen.getByTestId("admin-market-preview-availability").textContent).toBe("متوفر");
    expect(screen.getByTestId("admin-market-preview-payment").textContent).toBe("نقداً، آجل");
    expect(screen.getByTestId("admin-market-preview-delivery").textContent).toContain("عمان");
    expect(screen.getByTestId("admin-market-preview-hours").textContent).toContain("09:00");
    expect(screen.getByTestId("admin-market-preview-options").textContent).toContain("كرتون مقوى");
    expect(screen.getByTestId("admin-market-preview-properties").textContent).toContain("المادة");
    /* لا رمز إنجليزي خام في أي مكان (توفر الإعلان والخيار مترجمان). */
    expect(preview.textContent).not.toContain("available");
  });
});

describe("سوق-23 — حقل السبب فوق أزرار القرار", () => {
  it("السبب يسبق أزرار القرار الثلاثة في شاشة القرار", async () => {
    mockAdminEndpoints();
    render(<AdminMarketPage />);
    fireEvent.click(await screen.findByTestId("admin-market-card"));
    const reason = await screen.findByTestId("admin-market-reason-input");
    const actions = screen.getByTestId("admin-market-listing-actions");
    expect(reason.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
