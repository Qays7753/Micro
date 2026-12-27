/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 6 (أمر docs/market/orders/wave-6.md الخطوة 4):
 * فحوص الواجهة — M-11 المحفوظة (الترتيب الأحدث حفظاً أولاً، unavailable
 * و«أزل» يزيله فوراً ب«تم» في الزر، ووسم «تغيّر السعر»، والفارغ وزر
 * «تصفح السوق»)، ومركز تنبيهات السوق G-03 (التجميع «اليوم/أمس/سابقاً»،
 * و«علّم الكل مقروءاً» يختفي بعده، والصف يعلّمه ويفتح وجهته، والفارغ)،
 * والجرس وشاراته في M-01 (شارة غير المقروء وشارة «تحتاج إجراء» على
 * «إعلاناتي»)، وS-04 الحالات الأربع (غير موثّق بالنموذج الكامل: راديو
 * نوع الوثيقة وصورة واحدة max=1 و«أرسل للتوثيق» و«تم» في الزر، وقيد
 * المراجعة بلا أزرار، والمرفوض بشريط سببه، والموثّق) وخطأ الصورة عند
 * رافعها (كان يُضبط ولا يُعرض — أصلحته الخطوة 4)، وS-10 الخطوات بحسب
 * الهاتف (iPhone الثلاث، وأندرويد مع النافذة عبر beforeinstallprompt
 * و«أضف الآن»، وبلا النافذة قائمة ⋮) و«ليس الآن». الـAPI محاكى عند حد
 * النقل، وكشف الهاتف والنافذة من وحدة pwa/install بمحاكاة مضبوطة.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarketSaved from "@/pages/market/MarketSaved";
import MarketNotifications from "@/pages/market/MarketNotifications";
import MarketHome from "@/pages/market/MarketHome";

const wouterState = vi.hoisted(() => ({ path: "/market/saved" }));
const assignMock = vi.hoisted(() => vi.fn());
/* S-10: كشف الهاتف والنافذة من وحدة pwa/install — محاكاة مضبوطة الحالة
 * (افتراض jsdom: لسنا على iPhone ولسنا standalone). */
const installState = vi.hoisted(() => ({ ios: false, standalone: false }));
vi.mock("@/pwa/install", () => ({
  isIosSafari: () => installState.ios,
  isStandaloneMode: () => installState.standalone,
  isBeforeInstallPromptEvent: (event: Event) =>
    typeof (event as { prompt?: unknown }).prompt === "function" &&
    (event as { userChoice?: unknown }).userChoice instanceof Promise,
}));
vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => ({}),
  useSearch: () => {
    const queryAt = wouterState.path.indexOf("?");
    return queryAt === -1 ? "" : wouterState.path.slice(queryAt + 1);
  },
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
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionState,
}));

const fetchMock = vi.fn();
/* إصلاح CI الأحمر على cec65bd4 (أمر ما قبل الإطلاق — تقلّب التجميع):
 * التجميع «اليوم/أمس/سابقاً» يتبع بداية اليوم المحلي بتوقيت الجهاز
 * (P-4.4-2)، وكانت الطوابع في هذا الملف نسبية إلى الساعة الحقيقية،
 * فتشغيل CI الساعة 00:09 UTC وضع «قبل 10 دقائق» في «أمس». تُثبَّت
 * الساعة هنا — قبل اشتقاق NOW وقبل أي عرض (الواردات لا تقرأ الساعة
 * عند التقييم) — على لحظة واحدة حتمية، ويُزيَّف حقل Date وحده كي
 * تبقى مؤقتات testing-library حقيقية. حافة اليوم نفسها تُختبر في فحص
 * التجميع أدناه على الساعتين 00:05 و23:55 بثلاث مناطق. لا تغيير
 * في كود المنتج. */
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-12T12:00:00Z"));
const NOW = Date.now();

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => data,
  } as Response;
}

function savedDto(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "lst_s1",
    listingNo: 101,
    title: "كراتين شحن",
    priceMode: "fixed",
    price: "3.000",
    showFrom: false,
    unitId: "kg",
    unitOther: null,
    minQty: null,
    areaName: null,
    cityName: "عمان",
    publishedAt: NOW - 2 * 86_400_000,
    verified: false,
    badge: null,
    stale: false,
    hasImage: false,
    coverUrl: null,
    delivers: false,
    state: "default",
    priceChanged: false,
    savedAt: NOW - 3_600_000,
    ...overrides,
  };
}

function notifDto(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 1,
    kind: "attention_promotion",
    params: null,
    listingId: null,
    readAt: null,
    createdAt: NOW - 1_800_000,
    ...overrides,
  };
}

function follows(a: Element, b: Element): boolean {
  return (a.compareDocumentPosition(b) & 2) /* FOLLOWING */ !== 0;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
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
  Object.defineProperty(window, "location", {
    value: { ...window.location, origin: "https://micro.test", assign: assignMock },
    configurable: true,
    writable: true,
  });
  assignMock.mockClear();
  sessionState.session.authenticated = true;
  wouterState.path = "/market/saved";
  installState.ios = false;
  installState.standalone = false;
  /* jsdom بلا blob URL — إسناد ثابت لالتقاط وثيقة S-04 (نمط Settings.4c). */
  vi.stubGlobal(
    "URL",
    Object.assign(class MockURL extends URL {}, {
      createObjectURL: vi.fn(() => "blob:mock-doc"),
      revokeObjectURL: vi.fn(),
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/* ─────────────────────────── M-11 المحفوظة ─────────────────────────── */

describe("الموجة 6 — الخطوة 4: M-11 المحفوظة", () => {
  it("القائمة: سطر العدد والترتيب الأحدث حفظاً أولاً ووسم «تغيّر السعر» تحت سعر الثابت المتغيّر", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/saved")) {
        return jsonResponse({
          items: [
            savedDto({ id: "lst_s2", title: "ألواح فوم", savedAt: NOW - 1_800_000 }),
            savedDto({ id: "lst_s1", title: "كراتين شحن", priceChanged: true, savedAt: NOW - 3_600_000 }),
          ],
          count: 2,
        });
      }
      return jsonResponse({}, 404);
    });
    render(<MarketSaved />);
    expect(await screen.findByTestId("market-saved-grid")).toBeTruthy();
    /* سطر العدد بصيغة المعدود (10.6). */
    expect(screen.getByTestId("market-saved-count").textContent).toBe("إعلانان");
    /* الترتيب: الأحدث حفظاً أولاً. */
    const cards = screen.getAllByTestId("market-card");
    expect(cards[0]?.textContent).toContain("ألواح فوم");
    expect(cards[1]?.textContent).toContain("كراتين شحن");
    /* وسم «تغيّر السعر» تحت سعر الصف الثاني وحده. */
    expect(screen.getByTestId("market-card-notice").textContent).toBe("تغيّر السعر");
  });

  it("unavailable: وسم «لم يعد متاحاً» وزر «أزل» يزيله فوراً — «تم» في الزر ثم مغادرة الصف", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (path.startsWith("/api/market/v2/saved")) {
        return jsonResponse({
          items: [
            savedDto({ id: "lst_s_gone", title: "سلك نحاس", state: "unavailable", savedAt: NOW - 600_000 }),
            savedDto({ id: "lst_s_ok", title: "شرائح خشب", savedAt: NOW - 900_000 }),
          ],
          count: 2,
        });
      }
      /* الإزالة DELETE — الأسلوب في init لا في المسار (apiFetch يمرره كذلك). */
      if (path.includes("/lst_s_gone/saved") && method === "DELETE") {
        return jsonResponse({ saved: false, count: 1 });
      }
      return jsonResponse({}, 404);
    });
    render(<MarketSaved />);
    expect(await screen.findByTestId("market-saved-grid")).toBeTruthy();
    /* البطاقة غير المتاحة: وسمها وزر «أزل» — ولا تُفتح (بلا زر فتح). */
    const gone = screen.getByTestId("market-card-unavailable");
    expect(gone.textContent).toContain("لم يعد متاحاً");
    expect(gone.closest("article")?.textContent).toContain("أزل");
    fireEvent.click(screen.getByTestId("market-card-remove"));
    await waitFor(() => {
      expect(screen.getByTestId("market-card-remove").textContent).toBe("✓"); /* سوق-68: ✓ بلا كلمة «تم» */
    });
    await waitFor(() => {
      expect(screen.queryByTestId("market-card-unavailable")).toBeNull();
    });
    /* الصف الباقي والعدد بعده واحد. */
    expect(screen.getByTestId("market-saved-count").textContent).toBe("إعلان واحد");
  });

  it("الفارغ: «لا إعلانات محفوظة بعد.» بوصفها وزر «تصفح السوق» إلى M-01", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).startsWith("/api/market/v2/saved")) return jsonResponse({ items: [], count: 0 });
      return jsonResponse({}, 404);
    });
    wouterState.path = "/market/saved";
    render(<MarketSaved />);
    await waitFor(() => {
      expect(screen.getByText("لا إعلانات محفوظة بعد.")).toBeTruthy();
    });
    expect(screen.getByText("احفظ الإعلانات لترجع إليها بسرعة.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-saved-browse"));
    expect(wouterState.path).toBe("/market");
  });
});

/* ─────────────── مركز تنبيهات السوق (G-03 كما هو) ─────────────── */

describe("الموجة 6 — الخطوة 4: مركز تنبيهات السوق", () => {
  it("التجميع «اليوم/أمس/سابقاً» مثبّت الساعة على حافتي اليوم بثلاث مناطق — والنقطة والعنوان الأثقل لغير المقروء والسطر الثاني «السوق · منذ…»", async () => {
    /* قلب CI الأحمر على cec65bd4 (تشغيل 00:09 UTC): التجميع بتوقيت
     * الجهاز (P-4.4-2) جعل «قبل 10 دقائق» تقع في «أمس» قرب منتصف
     * الليل. الساعة مثبتة (أعلى الملف)، ويتحقق هذا الفحص على الساعتين
     * 00:05 و23:55 في UTC وAmman وNew York على التاريخ المحلي
     * 12/11/2026 (لا انتقال توقيتي قربه في المناطق الثلاث): عند
     * 00:05 «قبل 10 دقائق» = 23:55 أمس → «أمس»؛ وعند 23:55 يبقى
     * 23:45 اليوم → «اليوم». لا مجموعة «اليوم» عند 00:05 لأنها فارغة. */
    const originalTz = process.env.TZ;
    const zones = ["UTC", "Asia/Amman", "America/New_York"];
    const edges = [
      { hour: 0, minute: 5, freshInToday: false },
      { hour: 23, minute: 55, freshInToday: true },
    ];
    for (const zone of zones) {
      for (const edge of edges) {
        /* توقيت الجهاز = المنطقة (Node يلتزم تعديل TZ وقت التشغيل)،
         * والساعة على التوقيت المحلي للمنطقة نفسها. */
        process.env.TZ = zone;
        vi.setSystemTime(new Date(2026, 10, 12, edge.hour, edge.minute, 0, 0));
        const scenarioNow = Date.now();
        /* «قبل 10 دقائق» وظهر أمس المحلي — طوابع مشتقة من الساعة
         * المثبتة وحدها، لا من الساعة الحقيقية. */
        const freshAt = scenarioNow - 600_000;
        const noonYesterday = new Date(scenarioNow).setHours(0, 0, 0, 0) - 12 * 3_600_000;
        fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
          if (String(input).startsWith("/api/market/v2/notifications")) {
            return jsonResponse({
              items: [
                notifDto({
                  id: 4,
                  kind: "moderation_decision",
                  params: { decision: "published", title: "كراتين شحن" },
                  listingId: "lst_s1",
                  createdAt: freshAt,
                }),
                notifDto({
                  id: 3,
                  kind: "listing_expired",
                  params: { title: "ألواح فوم" },
                  createdAt: noonYesterday,
                }),
                notifDto({
                  id: 2,
                  kind: "attention_promotion",
                  readAt: scenarioNow - 60_000,
                  createdAt: scenarioNow - 3 * 86_400_000,
                }),
                notifDto({
                  id: 1,
                  kind: "market_report_result",
                  params: { listingNo: 20931, outcome: "action_taken" },
                  listingId: "lst_s2",
                  readAt: scenarioNow - 60_000,
                  createdAt: scenarioNow - 5 * 86_400_000,
                }),
              ],
              unreadCount: 2,
              needsAction: 1,
            });
          }
          return jsonResponse({}, 404);
        });
        wouterState.path = "/market/notifications";
        render(<MarketNotifications />);
        expect(await screen.findByTestId("market-nc-row-4")).toBeTruthy();
        const today = screen.queryByTestId("market-nc-group-today");
        const yesterday = screen.getByTestId("market-nc-group-yesterday");
        const earlier = screen.getByTestId("market-nc-group-earlier");
        if (edge.freshInToday) {
          /* 23:55: «قبل 10 دقائق» = 23:45 اليوم → اليوم (4)، وأمس (3) ظهر أمس وحده. */
          expect(today?.textContent ?? "").toContain("نُشر إعلانك كراتين شحن في السوق.");
          expect(yesterday.textContent).toContain("أُخفي ألواح فوم");
          expect(yesterday.textContent).not.toContain("نُشر إعلانك كراتين شحن");
        } else {
          /* 00:05: «قبل 10 دقائق» = 23:55 أمس → أمس (4 مع 3)، ولا مجموعة «اليوم». */
          expect(today).toBeNull();
          expect(yesterday.textContent).toContain("نُشر إعلانك كراتين شحن في السوق.");
          expect(yesterday.textContent).toContain("أُخفي ألواح فوم");
        }
        expect(earlier.textContent).toContain("إعلاناتك الجديدة ستُنشر فوراً.");
        expect(earlier.textContent).toContain("راجعنا بلاغك عن الإعلان 20931، واتخذنا إجراءً.");
        /* السطر الثاني: «السوق · منذ 10 دقائق» — حتمي بالساعة المثبتة. */
        expect(screen.getByTestId("market-nc-row-4").textContent).toContain("السوق · منذ 10 دقائق");
        /* غير المقروء: نقطة وعنوان أثقل (الصفان 4,3 غير مقروءين). */
        expect(screen.getByTestId("market-nc-row-4").className).toContain("market-nc-row--unread");
        expect(screen.getByTestId("market-nc-row-2").className).not.toContain("market-nc-row--unread");
        cleanup();
      }
    }
    /* إعادة الساعة والتوقيت إلى ما قبل الفحص لمن بعده من الفحوص. */
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
    vi.setSystemTime(new Date("2026-11-12T12:00:00Z"));
  });

  it("«علّم الكل مقروءاً» يختفي بعد التعليم؛ والصف يعلّمه مقروءاً ويفتح وجهته (النشر → التفاصيل، والبلاغ → التفاصيل)", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/notifications")) {
        if (path.includes("/read")) return jsonResponse({ marked: 2 });
        return jsonResponse({
          items: [
            notifDto({
              id: 7,
              kind: "moderation_decision",
              params: { decision: "published", title: "كراتين شحن" },
              listingId: "lst_s1",
              createdAt: NOW - 600_000,
            }),
            notifDto({
              id: 6,
              kind: "listing_freshness_reminder",
              params: { stage: "day55", title: "أكياس نايبون" },
              createdAt: NOW - 3_600_000,
            }),
          ],
          unreadCount: 2,
          needsAction: 0,
        });
      }
      return jsonResponse({}, 404);
    });
    wouterState.path = "/market/notifications";
    render(<MarketNotifications />);
    expect(await screen.findByTestId("market-nc-mark-all")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-nc-mark-all"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-nc-mark-all")).toBeNull();
    });
    /* الصف يفتح وجهته: النشر → تفاصيل الإعلان. */
    fireEvent.click(screen.getByTestId("market-nc-row-7"));
    expect(wouterState.path).toBe("/market/listing/lst_s1");
  });

  it("الفارغ: «لا توجد إشعارات.» — بلا زر تعليم", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).startsWith("/api/market/v2/notifications"))
        return jsonResponse({ items: [], unreadCount: 0, needsAction: 0 });
      return jsonResponse({}, 404);
    });
    wouterState.path = "/market/notifications";
    render(<MarketNotifications />);
    await waitFor(() => {
      expect(screen.getByTestId("market-nc-empty").textContent).toBe("لا توجد إشعارات.");
    });
    expect(screen.queryByTestId("market-nc-mark-all")).toBeNull();
  });
});

/* ─────────────── الجرس والشارات في M-01 (K1.1/§19.1) ─────────────── */

describe("الموجة 6 — الخطوة 4: الجرس وشارات M-01", () => {
  it("شارة «تحتاج إجراء» على بلاطة «إعلاناتي» — سوق-50: بلا جرس ثانٍ في صفحة السوق", async () => {
    /* سوق-50 (أمر باقي السوق 27/12/2026): الجرس المكرر أُزيل — جرس الشريط
     * العام وحده؛ هذا الاختبار كان يثبّت الجرس الثاني فعدّلناه: الشارة
     * تعمل من قراءة مباشرة، ولا يظهر جرس في الصفحة. */
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/notifications"))
        return jsonResponse({ items: [], unreadCount: 3, needsAction: 5 });
      if (path.startsWith("/api/market/v2/home")) return jsonResponse({}, 404);
      return jsonResponse({}, 404);
    });
    wouterState.path = "/market";
    render(<MarketHome />);
    await waitFor(() => {
      expect(screen.getByTestId("market-action-mine-badge").textContent).toBe("5");
    });
    expect(screen.queryByTestId("market-bell")).toBeNull();
  });

  it("بلا غير مقروء: الشارتان تخفيان (صفر = بلا شارة)", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/notifications"))
        return jsonResponse({ items: [], unreadCount: 0, needsAction: 0 });
      return jsonResponse({}, 404);
    });
    wouterState.path = "/market";
    render(<MarketHome />);
    await waitFor(() => {
      expect(screen.queryByTestId("market-bell")).toBeNull();
    });
    expect(screen.queryByTestId("market-bell-badge")).toBeNull();
    expect(screen.queryByTestId("market-action-mine-badge")).toBeNull();
  });
});

/* ─────────────── ورقتا S-04 وS-10 (جلس الصفحة) ─────────────── */

describe("الموجة 6 — الخطوة 4: ورقة S-04 (الحالات الأربع والنموذج)", () => {
  it("S-04 المرفوض: شريط السبب كما هو وزر «أعد الرفع»؛ والموثّق بلا أزرار", async () => {
    const { VerificationSheet } = await import("@/pages/market/marketVerificationSheet");
    const { rerender } = render(
      <VerificationSheet
        open
        status="rejected"
        rejectedReason="الصورة غير واضحة"
        onDismiss={() => undefined}
        onSubmitted={() => undefined}
      />,
    );
    expect(screen.getByTestId("market-vf-rejected").textContent).toBe("لم تُقبل الوثيقة: الصورة غير واضحة.");
    expect(screen.getByTestId("market-vf-submit").textContent).toBe("أعد الرفع");
    rerender(
      <VerificationSheet
        open
        status="verified"
        rejectedReason={null}
        onDismiss={() => undefined}
        onSubmitted={() => undefined}
      />,
    );
    expect(screen.getByTestId("market-vf-verified")).toBeTruthy();
    expect(screen.queryByTestId("market-vf-form")).toBeNull();
  });

  it("S-04 قيد المراجعة: الشارة والنص بلا نموذج ولا زر", async () => {
    const { VerificationSheet } = await import("@/pages/market/marketVerificationSheet");
    render(
      <VerificationSheet
        open
        status="pending"
        rejectedReason={null}
        onDismiss={() => undefined}
        onSubmitted={() => undefined}
      />,
    );
    expect(screen.getByTestId("market-vf-pending").textContent).toContain("قيد المراجعة");
    expect(screen.getByTestId("market-vf-pending").textContent).toContain("نراجع الوثيقة، ونبلغك بالنتيجة.");
    expect(screen.queryByTestId("market-vf-form")).toBeNull();
    expect(screen.queryByTestId("market-vf-submit")).toBeNull();
  });

  it("S-04 غير موثّق: النموذج — نوع الوثيقة راديو القيمتين، وصورة واحدة (max=1 بلا متعدد)، والإرسال ✓ «تم» ثم الإغلاق بpending", async () => {
    const { VerificationSheet } = await import("@/pages/market/marketVerificationSheet");
    const onDismiss = vi.fn();
    const onSubmitted = vi.fn();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (path.startsWith("/api/media") && method === "POST") {
        return jsonResponse({ media: { id: "med_w6_doc" } });
      }
      if (path.startsWith("/api/market/v2/vendor/verification") && method === "POST") {
        return jsonResponse({
          verification: { docType: "commercial_registry", status: "pending", reason: null },
        });
      }
      return jsonResponse({}, 404);
    });
    render(
      <VerificationSheet
        open
        status="none"
        rejectedReason={null}
        onDismiss={onDismiss}
        onSubmitted={onSubmitted}
      />,
    );
    /* النموذج: نوع الوثيقة راديو القيمتين مع تسميتيهما، وصورة الوثيقة وحدها. */
    expect(screen.getByTestId("market-vf-form")).toBeTruthy();
    expect(screen.getByTestId("market-vf-doc-commercial_registry")).toBeTruthy();
    expect(screen.getByTestId("market-vf-doc-trade_license").closest("label")?.textContent).toContain(
      "رخصة المهن",
    );
    expect(screen.getByTestId("market-vf-doc-commercial_registry").closest("label")?.textContent).toContain(
      "السجل التجاري",
    );
    const uploader = screen.getByTestId("market-photo-uploader");
    expect(uploader.textContent).toContain("صورة الوثيقة");
    expect(uploader.textContent).toContain("صورة واضحة للوثيقة كاملة.");
    expect(screen.getByTestId("market-vf-submit").textContent).toBe("أرسل للتوثيق");
    /* التحقق: بلا نوع → خطأ النوع؛ وبنوع بلا صورة → خطأ الصورة عند الرافع. */
    fireEvent.click(screen.getByTestId("market-vf-submit"));
    expect(screen.getByTestId("market-vf-error-doc-type").textContent).toBe("اختر نوع الوثيقة.");
    fireEvent.click(screen.getByTestId("market-vf-doc-commercial_registry"));
    fireEvent.click(screen.getByTestId("market-vf-submit"));
    expect(screen.getByTestId("market-field-error-photos").textContent).toBe("أضف صورة الوثيقة.");
    /* صورة واحدة: الإدخال غير متعدد، وبعد الالتقاط يغادر زر الإضافة (max=1). */
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.multiple).toBe(false);
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([137, 80, 78, 71])], "doc.jpg", { type: "image/jpeg" })] },
    });
    await waitFor(
      () => {
        expect(screen.getByTestId("market-photo-tile").getAttribute("data-name")).toBe("doc.jpg");
      },
      { timeout: 3000 },
    );
    expect(screen.queryByTestId("market-photo-add")).toBeNull();
    /* بلا وسم «الغلاف» في وضع الوثيقة. */
    expect(screen.queryByText("الغلاف")).toBeNull();
    /* الإرسال: «تم» في الزر (✓ داخل الزر 0.7) ثم الإغلاق مع onSubmitted("pending") —
     * وبلا أي وثيقة تُعرض بعد الإرسال (الورقة تُغلق). */
    fireEvent.click(screen.getByTestId("market-vf-submit"));
    await waitFor(
      () => {
        expect(screen.getByTestId("market-vf-submit").textContent).toBe("✓"); /* سوق-68 */
      },
      { timeout: 3000 },
    );
    await waitFor(
      () => {
        expect(onSubmitted).toHaveBeenCalledWith("pending");
      },
      { timeout: 3000 },
    );
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe("الموجة 6 — الخطوة 4: ورقة S-10 (الخطوات بحسب الهاتف)", () => {
  it("iPhone: الخطوات الثلاث كما في G-05 — المشاركة ثم الإضافة ثم الفتح من الأيقونة", async () => {
    const { InstallInviteSheet } = await import("@/pages/market/marketInstallInviteSheet");
    installState.ios = true;
    render(
      <InstallInviteSheet
        open
        onDismiss={() => undefined}
        onNotNow={() => undefined}
        onAdded={() => undefined}
      />,
    );
    const steps = screen.getByTestId("market-inv-steps-ios");
    expect(steps.textContent).toContain("اضغط زر المشاركة في أسفل Safari.");
    expect(steps.textContent).toContain('اختر "إضافة إلى الشاشة الرئيسية".');
    expect(steps.textContent).toContain("افتح Micro من الأيقونة الجديدة.");
    /* بلا زر «أضف الآن» — مسار iPhone لا يعرف النافذة. */
    expect(screen.queryByTestId("market-inv-add-now")).toBeNull();
  });

  it("أندرويد مع نافذة التثبيت: «أضف الآن» يفتحها — القبول يستدعي onAdded", async () => {
    const { InstallInviteSheet } = await import("@/pages/market/marketInstallInviteSheet");
    const onAdded = vi.fn();
    const onNotNow = vi.fn();
    render(<InstallInviteSheet open onDismiss={() => undefined} onNotNow={onNotNow} onAdded={onAdded} />);
    /* النافذة تصل عبر beforeinstallprompt (الحدث نفسه الذي يرسله المتصفح). */
    const event = new Event("beforeinstallprompt");
    const promptMock = vi.fn(async () => undefined);
    Object.assign(event, {
      prompt: promptMock,
      userChoice: Promise.resolve({ outcome: "accepted", platform: "web" }),
      preventDefault: vi.fn(),
    });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(await screen.findByTestId("market-inv-android-prompt")).toBeTruthy();
    expect(screen.getByTestId("market-inv-add-now").textContent).toBe("أضف الآن");
    expect(screen.queryByTestId("market-inv-android-menu")).toBeNull();
    fireEvent.click(screen.getByTestId("market-inv-add-now"));
    await waitFor(
      () => {
        expect(promptMock).toHaveBeenCalledTimes(1);
        expect(onAdded).toHaveBeenCalledTimes(1);
      },
      { timeout: 3000 },
    );
    expect(onNotNow).not.toHaveBeenCalled();
  });

  it("أندرويد بلا النافذة: خطوة قائمة المتصفح ⋮ — والنص الحرفي", async () => {
    const { InstallInviteSheet } = await import("@/pages/market/marketInstallInviteSheet");
    render(
      <InstallInviteSheet
        open
        onDismiss={() => undefined}
        onNotNow={() => undefined}
        onAdded={() => undefined}
      />,
    );
    expect(screen.getByTestId("market-inv-android-menu").textContent).toBe(
      'افتح قائمة المتصفح ⋮، ثم اختر "إضافة إلى الشاشة الرئيسية".',
    );
    expect(screen.queryByTestId("market-inv-add-now")).toBeNull();
  });

  it("S-10: «ليس الآن» يسدّ التكرار — التسجيل مرة واحدة لكل قرار", async () => {
    const { InstallInviteSheet } = await import("@/pages/market/marketInstallInviteSheet");
    const onNotNow = vi.fn();
    const onAdded = vi.fn();
    render(<InstallInviteSheet open onDismiss={() => undefined} onNotNow={onNotNow} onAdded={onAdded} />);
    expect(screen.getByTestId("market-inv-not-now").textContent).toBe("ليس الآن");
    fireEvent.click(screen.getByTestId("market-inv-not-now"));
    expect(onNotNow).toHaveBeenCalledTimes(1);
    expect(onAdded).not.toHaveBeenCalled();
  });
});
