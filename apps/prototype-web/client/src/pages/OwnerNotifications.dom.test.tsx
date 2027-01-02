/** @vitest-environment jsdom */
/**
 * ش4 — الصفحة والجرس (أمر مركز إشعارات واحد 29/12/2026): الصفحة تقرأ من
 * ش1 وحدها (خدمة المركز الواحدة لا نداءَين) بالتجميع اليوم/أمس/سابقاً
 * بالتاريخ المحلي والمجموعة الفارغة لا تظهر، وسطر المصدر فوق الجملة
 * («السوق» وسطر الواجهة القائم للتوصيل و«الحساب» للأمان) ثم الوقت،
 * و«علّم الكل مقروءاً» بـupTo وفشله يعيد النقاط والعدد كما كانت مع
 * رسالة خطأ، والضغط يعلّم ويفتح الوجهة بلا انتظار الشبكة وصف الوجهة
 * نفسها (أو رابطاها القديمان) يُعلَّم ويبقى المستخدم مكانه، و«عرض
 * المزيد» يكمل وفشله يبقي ما ظهر، والتحميل بمكوّن التحميل القائم،
 * والفارغ «لا إشعارات بعد.» والخطأ مع «أعد المحاولة».
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OwnerNotificationsPage } from "@/pages/OwnerNotifications";
import { publishNotificationCenterCounts } from "@/application/owner";
import { getNavigationLabel } from "@/app/navigation";

const wouterMocks = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock("wouter", () => ({
  useLocation: () => ["", wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const centerMocks = vi.hoisted(() => ({
  fetchPage: vi.fn(),
  fetchCounts: vi.fn(),
  markRead: vi.fn<() => Promise<{ unreadCount: number; needsActionCount: number }>>(),
}));

/* الأبواب تنشر الوحدات الحقيقية (بنّاءو النصوص من الكتالوج والناشر) —
 * نحجب الشبكة فقط (خدمة المركز). */
vi.mock("@/application/owner", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/owner")>();
  return {
    ...actual,
    fetchNotificationCenter: centerMocks.fetchPage,
    fetchNotificationCenterCounts: centerMocks.fetchCounts,
    markNotificationCenterRead: centerMocks.markRead,
  };
});

const NOW = Date.UTC(2026, 11, 23, 10, 0, 0);
const DAY = 86_400_000;

beforeEach(() => {
  vi.clearAllMocks();
  vi.setSystemTime(new Date(NOW));
  centerMocks.markRead.mockResolvedValue({ unreadCount: 0, needsActionCount: 0 });
  centerMocks.fetchCounts.mockResolvedValue({ unreadCount: 0, needsActionCount: 0 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function centerRow(overrides: Record<string, unknown> = {}) {
  return {
    source: "network" as const,
    id: 41,
    type: "dv2_o_driver_confirmed",
    payload: { driver: "أحمد", pickupAt: Date.UTC(2026, 11, 24, 5, 30) },
    listingId: null,
    targetPath: "/v2/bookings/41",
    readAt: null,
    createdAt: NOW - 60_000,
    needsAction: false,
    ...overrides,
  };
}

function page(
  items: ReturnType<typeof centerRow>[],
  counts = { unreadCount: items.filter(i => i.readAt === null).length, needsActionCount: 0 },
  nextCursor: string | null = null,
) {
  return { items, counts, nextCursor };
}

describe("ش4 — الصفحة: قراءة واحدة من ش1 والتجميع بالأيام", () => {
  it("تقرأ من خدمة المركز وحدها — النداءان القديمان لا يُستدعيان — وتعرض الصفوف بالترتيب الوارد من الخادم", async () => {
    centerMocks.fetchPage.mockResolvedValue(
      page([
        centerRow(),
        centerRow({
          source: "market",
          id: 7,
          type: "moderation_decision",
          payload: { decision: "published", title: "صندوق هدايا" },
          listingId: "l1",
          targetPath: "/market/listing/l1",
          createdAt: NOW - 5 * 60_000,
        }),
      ]),
    );
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.getAttribute("data-source")).toBe("network");
    expect(rows[1]?.getAttribute("data-source")).toBe("market");
    expect(rows[0]?.textContent).toContain("أحمد");
    expect(rows[1]?.textContent).toContain("صندوق هدايا");
    expect(screen.getByText("الإشعارات")).toBeTruthy();
    /* ش5: ملكية عنوان مركز التنبيهات القديم انتقلت إلى المسار الواحد. */
    expect(getNavigationLabel("/notifications")).toBe("الإشعارات");
  });

  it("التحميل بمكوّن التحميل القائم لا شاشة بيضاء، والفارغ «لا إشعارات بعد.», والخطأ مع «أعد المحاولة»", async () => {
    let resolvePage: ((value: unknown) => void) | null = null;
    centerMocks.fetchPage.mockReturnValue(
      new Promise(resolve => {
        resolvePage = resolve;
      }),
    );
    const { container } = render(<OwnerNotificationsPage />);
    await waitFor(() => expect(screen.getByTestId("dl-loading")).toBeTruthy());
    resolvePage!({ items: [], counts: { unreadCount: 0, needsActionCount: 0 }, nextCursor: null });
    await waitFor(() => expect(screen.getByTestId("owner-notifications-empty")).toBeTruthy());
    /* الفارغ بنصه الحرفي وبلا زر تعليم — حالات المركز القديم بعد النقل. */
    expect(screen.getByTestId("owner-notifications-empty").textContent).toContain("لا توجد إشعارات.");
    expect(screen.queryByTestId("owner-notifications-mark-all")).toBeNull();

    cleanup();
    centerMocks.fetchPage.mockRejectedValue(new Error("network"));
    render(<OwnerNotificationsPage />);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-error")).toBeTruthy());
    expect(screen.getByText("أعد المحاولة")).toBeTruthy();
    expect(container).toBeTruthy();

    cleanup();
    centerMocks.fetchPage.mockResolvedValue(page([]));
    render(<OwnerNotificationsPage />);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-empty")).toBeTruthy());
  });

  it("التجميع «اليوم» و«أمس» و«سابقاً» بالتاريخ المحلي — والمجموعة الفارغة لا تظهر", async () => {
    centerMocks.fetchPage.mockResolvedValue(
      page([
        centerRow({ id: 1, createdAt: NOW - 60_000 }),
        centerRow({ id: 2, createdAt: NOW - DAY - 60_000 }),
        centerRow({ id: 3, createdAt: NOW - 3 * DAY }),
      ]),
    );
    render(<OwnerNotificationsPage />);
    await waitFor(() => expect(screen.getAllByTestId("owner-notification-row").length).toBe(3));
    expect(screen.getByText("اليوم")).toBeTruthy();
    expect(screen.getByText("أمس")).toBeTruthy();
    expect(screen.getByText("سابقاً")).toBeTruthy();

    cleanup();
    centerMocks.fetchPage.mockResolvedValue(page([centerRow({ id: 1, createdAt: NOW - 60_000 })]));
    render(<OwnerNotificationsPage />);
    await waitFor(() => expect(screen.getAllByTestId("owner-notification-row").length).toBe(1));
    expect(screen.getByText("اليوم")).toBeTruthy();
    expect(screen.queryByText("أمس")).toBeNull();
    expect(screen.queryByText("سابقاً")).toBeNull();
  });

  it("سطر المصدر فوق الجملة ثم الوقت: السوق، و«الحساب» لإشعار الأمان، وسطر الواجهة القائم للتوصيل وإلا «التوصيل»", async () => {
    centerMocks.fetchPage.mockResolvedValue(
      page([
        centerRow({ id: 1, source: "market", type: "listing_expired", payload: { title: "س" } }),
        centerRow({
          id: 2,
          type: "security_new_device_signin",
          payload: { device: "Android" },
          targetPath: "/profile",
        }),
        centerRow({
          id: 3,
          payload: { driver: "أحمد", project: "مشروع النقل", pickupAt: Date.UTC(2026, 11, 24, 5, 30) },
        }),
        centerRow({ id: 4, payload: { driver: "أحمد", pickupAt: Date.UTC(2026, 11, 24, 5, 30) } }),
      ]),
    );
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    const lineOf = (row: HTMLElement | null) =>
      row?.querySelector(".micro-notification-ifc")?.textContent ?? "";
    /* ترتيب الخادم نفسه: السوق ثم الأمان ثم التوصيل باسم المشروع ثم التوصيل بلا سطر. */
    expect(lineOf(rows[0])).toContain("السوق");
    expect(lineOf(rows[1])).toContain("الحساب");
    expect(lineOf(rows[2])).toContain("مشروع النقل");
    expect(lineOf(rows[3])).toContain("التوصيل");
    /* ثم الوقت على السطر نفسه. */
    expect(lineOf(rows[0])).toContain("·");
  });
});

describe("ش4 — التعليم والوجهات", () => {
  it("الضغط يعلّم مقروءاً عبر المركز بزوج {source,id} ويفتح الوجهة بلا انتظار الشبكة", async () => {
    let resolveMark: ((value: { unreadCount: number; needsActionCount: number }) => void) | null = null;
    centerMocks.markRead.mockReturnValue(
      new Promise<{ unreadCount: number; needsActionCount: number }>(resolve => {
        resolveMark = resolve;
      }),
    );
    centerMocks.fetchPage.mockResolvedValue(
      page([
        centerRow({ id: 41, targetPath: "/v2/bookings/41" }),
        centerRow({
          source: "market",
          id: 7,
          type: "moderation_decision",
          payload: { decision: "published", title: "صندوق هدايا" },
          listingId: "l1",
          targetPath: "/market/listing/l1",
        }),
      ]),
    );
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    fireEvent.click(rows[0]!);
    /* التعليم أُرسل والتنقل حدث قبل حلّ الشبكة — لا انتظار. */
    expect(centerMocks.markRead).toHaveBeenCalledWith({ items: [{ source: "network", id: 41 }] });
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/bookings/41");
    expect(rows[0]!.getAttribute("data-unread")).toBe("false");
    resolveMark!({ unreadCount: 0, needsActionCount: 0 });
    /* صف السوق يُعلَّم في مصدره ويفتح إعلانه. */
    fireEvent.click(rows[1]!);
    expect(centerMocks.markRead).toHaveBeenCalledWith({ items: [{ source: "market", id: 7 }] });
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/market/listing/l1");
  });

  it("صف وجهته صفحة الإشعارات نفسها أو أحد رابطيها القديمين: يُعلَّم ويبقى المستخدم مكانه", async () => {
    centerMocks.fetchPage.mockResolvedValue(
      page([
        centerRow({ id: 1, targetPath: "/notifications" }),
        centerRow({ id: 2, targetPath: "/market/notifications" }),
        centerRow({ id: 3, targetPath: "/v2/notifications" }),
      ]),
    );
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    fireEvent.click(rows[0]!);
    fireEvent.click(rows[1]!);
    fireEvent.click(rows[2]!);
    expect(centerMocks.markRead).toHaveBeenCalledTimes(3);
    expect(wouterMocks.navigate).not.toHaveBeenCalled();
  });

  it("«علّم الكل مقروءاً» يظهر عند غير مقروء ويستعمل upTo لأحدث صف ظهر، وفشله يعيد النقاط والعدد كما كانت مع رسالة خطأ", async () => {
    const twoRows = page([
      centerRow({ id: 1, createdAt: NOW - 60_000 }),
      centerRow({ id: 2, createdAt: NOW - 120_000, targetPath: "/market/notifications" }),
    ]);
    centerMocks.fetchPage.mockResolvedValue(twoRows);
    render(<OwnerNotificationsPage />);
    const markAll = await screen.findByText("تحديد الكل كمقروء");
    /* الفشل أولاً: الشاشة تعود كما كانت — النقاط والعدد — مع رسالة الخطأ. */
    centerMocks.markRead.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(markAll);
    expect(centerMocks.markRead).toHaveBeenCalledWith({ upTo: NOW - 60_000 });
    await waitFor(() => expect(screen.getByText("تعذّر تحديد الكل كمقروء. حاول مرة أخرى.")).toBeTruthy());
    const unreadRows = screen
      .getAllByTestId("owner-notification-row")
      .filter(row => row.getAttribute("data-unread") === "true");
    expect(unreadRows.length).toBe(2);

    /* النجاح: كل الصفحات المحمّلة تصير مقروءة محلياً والنقاط تختفي. */
    fireEvent.click(screen.getByText("تحديد الكل كمقروء"));
    await waitFor(() => {
      expect(
        screen
          .getAllByTestId("owner-notification-row")
          .every(row => row.getAttribute("data-unread") === "false"),
      ).toBe(true);
    });
    expect(screen.queryByText("تعذّر تحديد الكل كمقروء. حاول مرة أخرى.")).toBeNull();
    /* «علّم الكل مقروءاً» يختفي بعد التعليم — حالة المركز القديم بعد النقل. */
    expect(screen.queryByText("تحديد الكل كمقروء")).toBeNull();
  });

  it("«عرض المزيد» يكمل القائمة بالصفحة التالية، وفشله يبقي ما ظهر مع رسالة الخطأ", async () => {
    centerMocks.fetchPage
      .mockResolvedValueOnce(page([centerRow({ id: 1 })], undefined, "c1"))
      .mockResolvedValueOnce(page([centerRow({ id: 2 })], undefined, "c2"))
      .mockRejectedValueOnce(new Error("network"));
    render(<OwnerNotificationsPage />);
    await waitFor(() => expect(screen.getAllByTestId("owner-notification-row").length).toBe(1));
    fireEvent.click(screen.getByText("عرض المزيد"));
    await waitFor(() => expect(screen.getAllByTestId("owner-notification-row").length).toBe(2));
    fireEvent.click(screen.getByText("عرض المزيد"));
    await waitFor(() => expect(screen.getByText("تعذّر تحميل المزيد.")).toBeTruthy());
    /* الفشل يبقي ما ظهر — ما زال صفاً. */
    expect(screen.getAllByTestId("owner-notification-row").length).toBe(2);
  });

  it("شارة «يتطلب إجراءً» من الصف نفسه كما يعيدها الخادم", async () => {
    centerMocks.fetchPage.mockResolvedValue(
      page([
        centerRow({
          id: 1,
          needsAction: true,
          type: "dv2_o_money_handed",
          payload: { driver: "أ", amountMinor: "3500" },
        }),
        centerRow({ id: 2, needsAction: false }),
      ]),
    );
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    expect(rows[0]?.querySelector('[data-testid="owner-notification-action"]')).not.toBeNull();
    expect(rows[1]?.querySelector('[data-testid="owner-notification-action"]')).toBeNull();
  });
});

describe("ش4 — حالات مركز تنبيهات السوق القديم بعد النقل إلى الصفحة الواحدة (ش5)", () => {
  it("التجميع «اليوم/أمس/سابقاً» على حافتي اليوم بثلاث مناطق، والنقطة لغير المقروء، وسطر «السوق · الوقت» — منقول من market.wave6.dom.test.tsx", async () => {
    /* منقول من مركز تنبيهات السوق القديم (market.wave6.dom.test.tsx): الصفحة
     * القديمة /market/notifications صارت إحالة بديلة بش5، والمركز الواحد
     * يجمع بالتاريخ المحلي نفسه. الساعة على 00:05 و23:55 في UTC وAmman
     * وNew York: عند 00:05 «قبل 10 دقائق» = 23:55 أمس، وعند 23:55 يبقى اليوم. */
    const originalTz = process.env.TZ;
    const zones = ["UTC", "Asia/Amman", "America/New_York"];
    const edges = [
      { hour: 0, minute: 5, freshInToday: false },
      { hour: 23, minute: 55, freshInToday: true },
    ];
    try {
      for (const zone of zones) {
        for (const edge of edges) {
          process.env.TZ = zone;
          vi.setSystemTime(new Date(2026, 10, 12, edge.hour, edge.minute, 0, 0));
          const scenarioNow = Date.now();
          const freshAt = scenarioNow - 600_000;
          const noonYesterday = new Date(scenarioNow).setHours(0, 0, 0, 0) - 12 * 3_600_000;
          centerMocks.fetchPage.mockResolvedValue(
            page([
              centerRow({
                source: "market",
                id: 4,
                type: "moderation_decision",
                payload: { decision: "published", title: "كراتين شحن" },
                listingId: "lst_s1",
                targetPath: "/market/listing/lst_s1",
                createdAt: freshAt,
              }),
              centerRow({
                source: "market",
                id: 3,
                type: "listing_expired",
                payload: { title: "ألواح فوم" },
                createdAt: noonYesterday,
              }),
              centerRow({
                source: "market",
                id: 2,
                type: "attention_promotion",
                readAt: scenarioNow - 60_000,
                createdAt: scenarioNow - 3 * DAY,
              }),
              centerRow({
                source: "market",
                id: 1,
                type: "market_report_result",
                payload: { listingNo: 20931, outcome: "action_taken" },
                listingId: "lst_s2",
                targetPath: "/market/listing/lst_s2",
                readAt: scenarioNow - 60_000,
                createdAt: scenarioNow - 5 * DAY,
              }),
            ]),
          );
          const { unmount } = render(<OwnerNotificationsPage />);
          const rows = await screen.findAllByTestId("owner-notification-row");
          expect(rows).toHaveLength(4);
          const today = screen.queryByText("اليوم");
          const groupOf = (label: string) => screen.getByText(label).closest("ul")?.textContent ?? "";
          const yesterday = groupOf("أمس");
          const earlier = groupOf("سابقاً");
          if (edge.freshInToday) {
            expect(today).not.toBeNull();
            expect(yesterday).toContain("أُخفي ألواح فوم");
            expect(yesterday).not.toContain("نُشر إعلانك كراتين شحن");
          } else {
            expect(today).toBeNull();
            expect(yesterday).toContain("نُشر إعلانك كراتين شحن");
            expect(yesterday).toContain("أُخفي ألواح فوم");
          }
          expect(earlier).toContain("إعلاناتك الجديدة ستُنشر فوراً.");
          expect(earlier).toContain("راجعنا بلاغك عن الإعلان 20931، واتخذنا إجراءً.");
          /* سطر المصدر: «السوق» ثم الوقت المحلي المطلق (ش4) — لا «منذ» كما في
           * الصفحة القديمة. */
          expect(rows[0]!.querySelector(".micro-notification-ifc")?.textContent ?? "").toMatch(
            /^السوق · \d{2}\/\d{2}\/\d{4}، /,
          );
          /* غير المقروء: سمة data-unread والنقطة (الصفان 4 و3 غير مقروءين). */
          expect(rows[0]!.getAttribute("data-unread")).toBe("true");
          expect(rows[0]!.querySelector(".micro-dot-unread")).not.toBeNull();
          expect(rows[2]!.getAttribute("data-unread")).toBe("false");
          unmount();
        }
      }
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
      vi.setSystemTime(new Date(NOW));
    }
  });

  it("نصوص 9.1 و9.2 الحرفية في المركز الواحد — منقولة من market.wave7.dom.test.tsx", async () => {
    /* منقولة من مركز تنبيهات السوق القديم: نصوص الجزء 9 الحرفية كما
     * يكتبها قرار الإدارة ويقرؤها عارض المركز الواحد. */
    centerMocks.fetchPage.mockResolvedValue(
      page([
        centerRow({
          source: "market",
          id: 1,
          type: "moderation_decision",
          payload: { decision: "published", title: "كراتين فحص" },
          listingId: "lst_1",
          targetPath: "/market/listing/lst_1",
        }),
        centerRow({
          source: "market",
          id: 2,
          type: "moderation_decision",
          payload: { decision: "needs_edit", title: "فلاتر فحص" },
          listingId: "lst_2",
          targetPath: "/market/vendor",
        }),
        centerRow({
          source: "market",
          id: 3,
          type: "moderation_decision",
          payload: { decision: "rejected", title: "منظفات فحص" },
          listingId: "lst_3",
          targetPath: "/market/vendor",
        }),
        centerRow({
          source: "market",
          id: 4,
          type: "moderation_decision",
          payload: { decision: "suspended", title: "مضخات فحص" },
          listingId: "lst_4",
          targetPath: "/market/vendor?tab=paused",
        }),
        centerRow({
          source: "market",
          id: 11,
          type: "vendor_file_decision",
          payload: { decision: "verified" },
          targetPath: null,
        }),
        centerRow({
          source: "market",
          id: 12,
          type: "vendor_file_decision",
          payload: { decision: "rejected" },
          targetPath: null,
        }),
        centerRow({
          source: "market",
          id: 13,
          type: "market_report_result",
          payload: { outcome: "action_taken", listingNo: 101 },
          listingId: "lst_1",
          targetPath: "/market/listing/lst_1",
        }),
        centerRow({
          source: "market",
          id: 14,
          type: "market_report_result",
          payload: { outcome: "no_violation", listingNo: 102 },
          listingId: "lst_2",
          targetPath: "/market/listing/lst_2",
        }),
      ]),
    );
    render(<OwnerNotificationsPage />);
    expect(await screen.findByText("نُشر إعلانك كراتين فحص في السوق.")).toBeTruthy();
    expect(screen.getByText("إعلانك فلاتر فحص يحتاج تعديلاً قبل النشر.")).toBeTruthy();
    expect(screen.getByText("لم يُقبل إعلانك منظفات فحص. اطّلع على السبب.")).toBeTruthy();
    expect(screen.getByText("أوقفت الإدارة إعلانك مضخات فحص. اطّلع على السبب.")).toBeTruthy();
    expect(screen.getByText('وُثّق نشاطك. تظهر شارة "موثّق" على إعلاناتك.')).toBeTruthy();
    expect(screen.getByText("لم يُقبل التوثيق. اطّلع على السبب.")).toBeTruthy();
    expect(screen.getByText("راجعنا بلاغك عن الإعلان 101، واتخذنا إجراءً.")).toBeTruthy();
    expect(screen.getByText("راجعنا بلاغك عن الإعلان 102، ولم نجد مخالفة.")).toBeTruthy();
  });
});

describe("ش4 — الجرس يقرأ counts وحده", () => {
  it("عدّ الجرس يتغير فور القراءة في الصفحة (ناشر العدّين) دون إعادة تحميل", async () => {
    const { OwnerNotificationsBell } = await import("@/components/layout/OwnerNotificationsBell");
    centerMocks.fetchCounts.mockResolvedValue({ unreadCount: 2, needsActionCount: 0 });
    render(<OwnerNotificationsBell onOpen={() => undefined} />);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-count").textContent).toBe("2"));

    /* الصفحة تعلّم مقروءاً وتنشر العدّين الجديدين — الجرس يتحدّث فوراً. */
    centerMocks.markRead.mockResolvedValue({ unreadCount: 1, needsActionCount: 0 });
    centerMocks.fetchPage.mockResolvedValue(
      page([centerRow({ id: 41 })], { unreadCount: 2, needsActionCount: 0 }),
    );
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    fireEvent.click(rows[0]!);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-count").textContent).toBe("1"));
  });

  it("الجرس يُعاد طلبه عند الرجوع إلى التطبيق (visibilitychange)، وفشله يبقيه بلا رقم", async () => {
    const { OwnerNotificationsBell } = await import("@/components/layout/OwnerNotificationsBell");
    centerMocks.fetchCounts.mockResolvedValue({ unreadCount: 2, needsActionCount: 0 });
    render(<OwnerNotificationsBell onOpen={() => undefined} />);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-count").textContent).toBe("2"));

    /* الرجوع إلى التطبيق — الطلب يعاد. */
    centerMocks.fetchCounts.mockResolvedValue({ unreadCount: 5, needsActionCount: 0 });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(centerMocks.fetchCounts.mock.calls.length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(screen.getByTestId("owner-notifications-count").textContent).toBe("5"));

    /* فشل الطلب — الجرس يبقى بآخر رقم صادق ولا يخترع. */
    cleanup();
    centerMocks.fetchCounts.mockRejectedValue(new Error("network"));
    render(<OwnerNotificationsBell onOpen={() => undefined} />);
    await waitFor(() => expect(screen.queryByTestId("owner-notifications-count")).toBeNull());
  });
});

/* ف35 (أمر «أقسام خارج نماذج المال» 2/1/2027): جدول واحد على كل نوع إشعار
 * في الكود من جهة الصفحة — الضغط على كل نوع يفتح وجهته، وأنواع السوق
 * تفتح المسار نفسه الذي يقرره الخادم (جدول الأعمدة: النوع، المعاملات،
 * الإعلان، الوجهة). والفارغة تشرح ما سيظهر فيها. */
describe("ف35 — جدول كل نوع: الضغط يفتح صفحته", () => {
  const MARKET_ROWS: Array<{
    kind: string;
    payload: Record<string, unknown>;
    listingId: string | null;
    target: string;
  }> = [
    {
      kind: "moderation_decision",
      payload: { decision: "published", title: "كراتين" },
      listingId: "lst_1",
      target: "/market/listing/lst_1",
    },
    {
      kind: "moderation_decision",
      payload: { decision: "suspended", title: "كراتين" },
      listingId: "lst_1",
      target: "/market/vendor?tab=paused",
    },
    {
      kind: "moderation_decision",
      payload: { decision: "needs_edit", title: "كراتين" },
      listingId: "lst_1",
      target: "/market/vendor?tab=action",
    },
    {
      kind: "moderation_decision",
      payload: { decision: "needs_edit", base: "published", title: "كراتين" },
      listingId: "lst_1",
      target: "/market/vendor?tab=published&listing=lst_1",
    },
    {
      kind: "vendor_file_decision",
      payload: { decision: "verified" },
      listingId: null,
      target: "/market/vendor",
    },
    {
      kind: "vendor_file_decision",
      payload: { decision: "rejected" },
      listingId: null,
      target: "/market/vendor?verify=1",
    },
    { kind: "attention_promotion", payload: {}, listingId: null, target: "/market/vendor" },
    {
      kind: "listing_freshness_reminder",
      payload: { stage: "day25", title: "كراتين" },
      listingId: "lst_1",
      target: "/market/vendor?tab=published",
    },
    {
      kind: "listing_freshness_reminder",
      payload: { stage: "day55", title: "كراتين" },
      listingId: "lst_1",
      target: "/market/vendor?tab=action",
    },
    {
      kind: "listing_expired",
      payload: { title: "كراتين" },
      listingId: "lst_1",
      target: "/market/vendor?tab=action",
    },
    {
      kind: "market_report_result",
      payload: { outcome: "action_taken", listingNo: 12 },
      listingId: "lst_1",
      target: "/market/listing/lst_1",
    },
  ];
  const NETWORK_TYPES = [
    "dv2_o_driver_offered_other_price",
    "dv2_o_proposal_received",
    "dv2_o_delivered_recorded",
    "dv2_o_money_handed",
    "dv2_o_rate_reminder",
    "dv2_o_driver_confirmed",
    "dv2_o_request_expired",
    "security_new_device_signin",
    "ops_backup_stale",
    "ask_capacity_warning",
  ];

  it.each(MARKET_ROWS.map((row, index) => [index, row] as const))(
    "السوق %i: %s يفتح %s",
    async (_index, row) => {
      centerMocks.fetchPage.mockResolvedValue(
        page([
          centerRow({
            source: "market",
            id: 700 + _index,
            type: row.kind,
            payload: row.payload,
            listingId: row.listingId,
            targetPath: row.target,
          }),
        ]),
      );
      render(<OwnerNotificationsPage />);
      await screen.findByTestId("owner-notification-row");
      fireEvent.click(screen.getByTestId("owner-notification-row"));
      expect(wouterMocks.navigate).toHaveBeenCalledWith(row.target);
    },
  );

  it.each(NETWORK_TYPES)("الشبكة %s يفتح وجهته المحفوظة", async type => {
    centerMocks.fetchPage.mockResolvedValue(
      page([
        centerRow({ type, targetPath: `/go/${type}`, payload: { device: "Android", project: "مشروع" } }),
      ]),
    );
    render(<OwnerNotificationsPage />);
    await screen.findByTestId("owner-notification-row");
    fireEvent.click(screen.getByTestId("owner-notification-row"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith(`/go/${type}`);
  });

  it("الفارغة تشرح ما سيظهر فيها", async () => {
    centerMocks.fetchPage.mockResolvedValue(page([]));
    render(<OwnerNotificationsPage />);
    const empty = await screen.findByTestId("owner-notifications-empty");
    expect(empty.textContent).toContain("لا توجد إشعارات.");
    expect(empty.textContent).toContain("تظهر هنا رسائل مايكرو لك: قرار على إعلانك");
  });
});
