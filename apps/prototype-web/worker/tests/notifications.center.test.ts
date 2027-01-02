/**
 * ش1 — قراءة واحدة من السيرفر (أمر مركز إشعارات واحد 29/12/2026، بند ش1):
 * المركز الموحد على العامل الحقيقي — استعلام واحد يجمع mk_notification و
 * network_notification لهوية الطالب وحدها بترتيب (created_at, source, id)
 * تنازلياً، 30 في الصفحة بمؤشر من القيم الثلاث (الفاسد 400)، وحد 31 داخل
 * كل جدول قبل الجمع، والحمولة JSON التالفة تصير null ولا تُسقط الصفحة،
 * ووجهة صف السوق من notificationTargetPath القائمة على الخادم ووجهة صف
 * network من target_path المحفوظ، والعددان في الصفحة الأولى وفي counts من
 * دالة واحدة — غير المقروء من الجدولين و«يتطلب إجراءك» بالتعريف القائم في
 * ownerNotifications.ts نفسه (needsActionCount للسوق + إشعارات التوصيل
 * غير المقروءة من مجموعة الإجراء وقد أُضيف إليها dv2_o_rate_reminder
 * وأُبقي القديم dv2_o_rating_reminder) — والسوق موقوف تُترك صفوفه وعدده
 * ويعمل الباقي بـ200، والمسارَان القديمان يبقيان كما هما للنسخ القديمة.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const T0 = 1_800_000_000_000;
const MIN = 60_000;

interface CenterCounts {
  unreadCount: number;
  needsActionCount: number;
}

interface CenterResponse {
  items: Array<{
    source: "market" | "network";
    id: number;
    type: string;
    payload: Record<string, unknown> | null;
    listingId: string | null;
    targetPath: string;
    readAt: number | null;
    createdAt: number;
    needsAction: boolean;
  }>;
  counts: CenterCounts;
  nextCursor: string | null;
}

let worker: WorkerInstance;
let userCookie: string;
let otherCookie: string;
let stopCookie: string;
let countsCookie: string;
let userIdentityId: string;

beforeAll(async () => {
  worker = await startWorker();
  userCookie = (await signInAs(worker, { sub: "nc-user", email: "nc-user@example.test" })).cookieHeader;
  otherCookie = (await signInAs(worker, { sub: "nc-other", email: "nc-other@example.test" })).cookieHeader;
  stopCookie = (await signInAs(worker, { sub: "nc-stop", email: "nc-stop@example.test" })).cookieHeader;
  countsCookie = (await signInAs(worker, { sub: "nc-counts", email: "nc-counts@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("nc-user@example.test")
    .first<{ id: string }>();
  userIdentityId = row!.id;
  /* تسجيل الدخول يكتب إشعار الأمان «دخول من جهاز جديد» غير المقروء لكل
   * حساب (SYS-23) — يُحذف هنا ليكون كل اختبار حاسباً على بذوره هو فقط
   * (إشعار الأمان نفسه مغطى في اختبار المسار الأول بشحمته ووجهته). */
  await db
    .prepare(
      "DELETE FROM network_notification WHERE type = 'security_new_device_signin' AND identity_id IN " +
        "(SELECT id FROM network_identity WHERE email LIKE 'nc-%@example.test')",
    )
    .run();
  /* إعلان السوق المرجعي لاختبار الترتيب (قيد FK على mk_notification.listing_id). */
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, created_at, updated_at) VALUES " +
        "('mkv_nc_user', (SELECT id FROM network_identity WHERE email = 'nc-user@example.test'), 'مورد المركز', 'shop', ?, ?) " +
        "ON CONFLICT (id) DO NOTHING",
    )
    .bind(T0, T0)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, status, created_at, updated_at) VALUES " +
        "('lst_center_a', 'mkv_nc_user', 'published', ?, ?) ON CONFLICT (id) DO NOTHING",
    )
    .bind(T0, T0)
    .run();
});

/** صف سوق في mk_notification — params تُكتب JSON نصاً على العمود JSONB. */
async function seedMarket(
  email: string,
  row: {
    at: number;
    kind: string;
    params?: Record<string, unknown> | null;
    listingId?: string | null;
    read?: boolean;
  },
): Promise<void> {
  const db = await rawDb(worker);
  const identity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO mk_notification (identity_id, kind, params, listing_id, read_at, created_at) " +
        "VALUES (?, ?, ?::jsonb, ?, ?, ?)",
    )
    .bind(
      identity!.id,
      row.kind,
      row.params === undefined ? null : JSON.stringify(row.params),
      row.listingId ?? null,
      row.read === true ? row.at + 1 : null,
      row.at,
    )
    .run();
}

/** صف network في network_notification — payload_json نص حر (يحمل التالفة). */
async function seedNetwork(
  email: string,
  row: {
    at: number;
    type: string;
    targetPath?: string;
    payload?: Record<string, unknown> | null;
    rawPayload?: string | null;
    read?: boolean;
  },
): Promise<void> {
  const db = await rawDb(worker);
  const identity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_notification (identity_id, type, target_path, payload_json, read_at, created_at, idempotency_key) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      identity!.id,
      row.type,
      row.targetPath ?? "/notifications",
      row.rawPayload !== undefined
        ? row.rawPayload
        : row.payload === undefined || row.payload === null
          ? null
          : JSON.stringify(row.payload),
      row.read === true ? row.at + 1 : null,
      row.at,
      `nc-test:${row.type}:${row.at}:${Math.random().toString(36).slice(2, 8)}`,
    )
    .run();
}

describe("ش1 — قراءة واحدة من السيرفر: المركز الموحد", () => {
  it("يجمع الجدولين مرتبين (created_at, source, id) تنازلياً — network قبل market على الطابع نفسه — بالشكل الكامل والوجهتين الصحيحتين", async () => {
    await seedMarket("nc-user@example.test", {
      at: T0 - MIN,
      kind: "moderation_decision",
      params: { decision: "published", title: "كراتين شحن" },
      listingId: "lst_center_a",
    });
    await seedNetwork("nc-user@example.test", {
      at: T0 - MIN,
      type: "security_new_device_signin",
      targetPath: "/profile",
      payload: { device: "Android" },
    });
    await seedMarket("nc-user@example.test", {
      at: T0,
      kind: "listing_expired",
      params: { title: "ألواح فوم" },
    });
    await seedNetwork("nc-user@example.test", {
      at: T0 - 5 * MIN,
      type: "dv2_d_new_request",
      targetPath: "/v2/driver/requests",
      payload: { project: "مشروع النقل" },
    });

    const res = await apiGet(worker, userCookie, "/api/notifications/center");
    expect(res.status).toBe(200);
    const body = (await res.json()) as CenterResponse;
    /* الترتيب: T0 (listing_expired وحدها)، ثم T0-MIN — network قبل market
     * على الطابع نفسه — ثم T0-5MIN الأقدم. */
    expect(body.items.map(row => [row.source, row.type])).toEqual([
      ["market", "listing_expired"],
      ["network", "security_new_device_signin"],
      ["market", "moderation_decision"],
      ["network", "dv2_d_new_request"],
    ]);
    const atSameMinute = body.items.filter(row => row.createdAt === T0 - MIN);
    expect(atSameMinute.map(row => row.source)).toEqual(["network", "market"]);
    /* وجهة الأمان من target_path المحفوظ — «الحساب» لا صفحة توصيل. */
    const securityRow = body.items.find(row => row.type === "security_new_device_signin")!;
    expect(securityRow.targetPath).toBe("/profile");
    expect(securityRow.payload).toEqual({ device: "Android" });
    /* وجهة السوق من notificationTargetPath القائمة على الخادم — منشور يفتح
     * الإعلان، وانتهاء الصلاحية يفتح تبويب «تحتاج إجراء». */
    const marketRow = body.items.find(row => row.type === "moderation_decision")!;
    expect(marketRow.targetPath).toBe("/market/listing/lst_center_a");
    expect(marketRow.listingId).toBe("lst_center_a");
    expect(marketRow.payload).toEqual({ decision: "published", title: "كراتين شحن" });
    const expiredRow = body.items.find(row => row.type === "listing_expired")!;
    expect(expiredRow.targetPath).toBe("/market/vendor?tab=action");
    /* الشكل الكامل للصف: المعرّف والنوع والزمن والقراءة وneedsAction موجودة. */
    for (const row of body.items) {
      expect(row.id).toBeGreaterThan(0);
      expect(typeof row.type).toBe("string");
      expect(row.createdAt).toBeGreaterThan(0);
      expect("readAt" in row).toBe(true);
      expect("needsAction" in row).toBe(true);
    }
  });

  it("70 إشعاراً بعضها بالوقت نفسه من الجدولين تأتي في 3 صفحات بلا تكرار ولا نقص، والمؤشر من القيم الثلاث", async () => {
    /* حساب مخصص بلا بذور سابقة — 35 زوجاً بالوقت نفسه (market + network) = 70 صفًا. */
    const pageCookie = (await signInAs(worker, { sub: "nc-page", email: "nc-page@example.test" }))
      .cookieHeader;
    for (let i = 0; i < 35; i += 1) {
      const at = T0 - 200 * MIN - i * MIN;
      await seedMarket("nc-page@example.test", { at, kind: "listing_expired", params: { title: `ص${i}` } });
      await seedNetwork("nc-page@example.test", {
        at,
        type: "dv2_d_new_requests_batch",
        targetPath: "/v2/driver/requests",
        payload: { count: i },
      });
    }
    const seen = new Set<string>();
    let cursor: string | null = null;
    const pages: CenterResponse[] = [];
    for (let page = 0; page < 4; page += 1) {
      const res = await apiGet(
        worker,
        pageCookie,
        cursor === null
          ? "/api/notifications/center"
          : `/api/notifications/center?cursor=${encodeURIComponent(cursor)}`,
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as CenterResponse;
      pages.push(body);
      for (const row of body.items) seen.add(`${row.source}:${row.id}`);
      if (body.nextCursor === null) break;
      cursor = body.nextCursor;
    }
    expect(pages.length).toBe(3);
    expect(pages.map(page => page.items.length)).toEqual([30, 30, 10]);
    expect(seen.size).toBe(70);
    /* ترتيب الصفحات كله تنازلي: آخر طابع في الصفحة لا يتقدم على أولها. */
    for (let i = 1; i < pages.length; i += 1) {
      const last = pages[i - 1].items[pages[i - 1].items.length - 1]!;
      const first = pages[i].items[0]!;
      expect(first.createdAt).toBeLessThanOrEqual(last.createdAt);
    }
  });

  it("حساب آخر لا يرى شيئاً — القائمة فارغة والعددان صفر", async () => {
    const res = await apiGet(worker, otherCookie, "/api/notifications/center");
    expect(res.status).toBe(200);
    const body = (await res.json()) as CenterResponse;
    expect(body.items).toEqual([]);
    expect(body.nextCursor).toBeNull();
    expect(body.counts).toEqual({ unreadCount: 0, needsActionCount: 0 });
  });

  it("مؤشر فاسد: 400 صريحة", async () => {
    for (const bad of ["garbage", "123:456", "abc:market:1", "1:network:x"]) {
      const res = await apiGet(
        worker,
        userCookie,
        `/api/notifications/center?cursor=${encodeURIComponent(bad)}`,
      );
      expect(res.status).toBe(400);
    }
  });

  it("حمولة JSON تالفة تصير null ولا تُسقط الصفحة، والسوق موقوف تُترك صفوفه وعدده ويعمل الباقي بـ200", async () => {
    await seedNetwork("nc-stop@example.test", {
      at: T0 - 10 * MIN,
      type: "dv2_d_new_request",
      targetPath: "/v2/driver/requests",
      rawPayload: "not-json{{{",
    });
    await seedNetwork("nc-stop@example.test", {
      at: T0 - 11 * MIN,
      type: "dv2_o_rate_reminder",
      targetPath: "/v2/bookings",
      payload: { driver: "سائق" },
    });
    await seedMarket("nc-stop@example.test", { at: T0 - 12 * MIN, kind: "listing_expired", params: null });

    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO network_settings (key, value_json, updated_at) VALUES ('market.enabled', '{\"market_enabled\":false}', ?) " +
          "ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json",
      )
      .bind(T0)
      .run();
    try {
      const res = await apiGet(worker, stopCookie, "/api/notifications/center");
      expect(res.status).toBe(200);
      const body = (await res.json()) as CenterResponse;
      expect(body.items.length).toBe(3);
      const corrupt = body.items.find(row => row.createdAt === T0 - 10 * MIN)!;
      expect(corrupt.payload).toBeNull();
      /* صفوف السوق تُترك وعدده معها — العدد يجمع غير المقروء من الجدولين. */
      expect(body.counts.unreadCount).toBe(3);
    } finally {
      await db.prepare("DELETE FROM network_settings WHERE key = 'market.enabled'").run();
    }
  });

  it("العددان من دالة واحدة: الصفحة الأولى وcounts يتساويان — غير المقروء من الجدولين و«يتطلب إجراءً» بمجموعة الإجراء مع dv2_o_rate_reminder والقديم باقٍ", async () => {
    const db = await rawDb(worker);
    /* مورد وإعلان «يحتاج تعديلاً» — عدّاد السوق needsActionCount = 1. */
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, created_at, updated_at) VALUES " +
          "('mkv_nc_counts', (SELECT id FROM network_identity WHERE email = 'nc-counts@example.test'), 'مورد العدّادات', 'shop', ?, ?)",
      )
      .bind(T0, T0)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, status, created_at, updated_at) VALUES " +
          "('lst_nc_counts', 'mkv_nc_counts', 'needs_edit', ?, ?)",
      )
      .bind(T0, T0)
      .run();
    /* السوق: غير المقروء 2 (وواحد مقروء لا يُعد). */
    await seedMarket("nc-counts@example.test", { at: T0 - 20 * MIN, kind: "listing_expired", params: null });
    await seedMarket("nc-counts@example.test", {
      at: T0 - 21 * MIN,
      kind: "attention_promotion",
      params: null,
    });
    await seedMarket("nc-counts@example.test", {
      at: T0 - 22 * MIN,
      kind: "listing_expired",
      params: null,
      read: true,
    });
    /* التوصيل: مجموعة الإجراء غير المقروءة 3 (بينها النوع الجديد dv2_o_rate_reminder
     * والقديم dv2_o_rating_reminder الذي يبقى) + غير الإجراء غير مقروء + مقروء لا يُعد. */
    await seedNetwork("nc-counts@example.test", {
      at: T0 - 30 * MIN,
      type: "dv2_o_rate_reminder",
      payload: { driver: "أ" },
    });
    await seedNetwork("nc-counts@example.test", {
      at: T0 - 31 * MIN,
      type: "dv2_o_rating_reminder",
      payload: { driver: "ب" },
    });
    await seedNetwork("nc-counts@example.test", {
      at: T0 - 32 * MIN,
      type: "dv2_o_driver_offered_other_price",
      payload: { driver: "ج" },
    });
    await seedNetwork("nc-counts@example.test", {
      at: T0 - 33 * MIN,
      type: "dv2_d_new_request",
      payload: { project: "د" },
    });
    await seedNetwork("nc-counts@example.test", {
      at: T0 - 34 * MIN,
      type: "dv2_o_delivered_recorded",
      payload: { driver: "هـ" },
      read: true,
    });

    const countsRes = await apiGet(worker, countsCookie, "/api/notifications/center/counts");
    expect(countsRes.status).toBe(200);
    const counts = (await countsRes.json()) as CenterCounts;
    expect(counts).toEqual({ unreadCount: 6, needsActionCount: 4 });

    const pageRes = await apiGet(worker, countsCookie, "/api/notifications/center");
    const page = (await pageRes.json()) as CenterResponse;
    expect(page.counts).toEqual(counts);
    /* صف السوق «يحتاج تعديلاً» يحمل شارة الإجراء (قرار moderation_decision بنفس القيمة). */
    const needsEditMarket = await seedMarketNeedsEditDecision();
    expect(needsEditMarket.needsAction).toBe(true);
  });

  it("المسارَان القديمان يبقيان كما هما للنسخ القديمة", async () => {
    const legacy = await apiGet(worker, userCookie, "/api/notifications");
    expect(legacy.status).toBe(200);
    const legacyBody = (await legacy.json()) as { notifications: Array<{ id: number }> };
    expect(Array.isArray(legacyBody.notifications)).toBe(true);
    expect(legacyBody.notifications.length).toBeGreaterThan(0);

    const marketLegacy = await apiGet(worker, userCookie, "/api/market/v2/notifications");
    expect(marketLegacy.status).toBe(200);
    const marketBody = (await marketLegacy.json()) as { items: unknown[] };
    expect(Array.isArray(marketBody.items)).toBe(true);
  });
});

/** صف قرار إشراف «يحتاج تعديلاً» — الشارة على الصف نفسها كما في الصفحة القائمة. */
async function seedMarketNeedsEditDecision(): Promise<{ needsAction: boolean }> {
  await seedMarket("nc-counts@example.test", {
    at: T0 - 40 * MIN,
    kind: "moderation_decision",
    params: { decision: "needs_edit", title: "سلة قابلة للطي" },
    listingId: "lst_nc_counts",
  });
  const res = await apiGet(worker, countsCookie, "/api/notifications/center");
  const body = (await res.json()) as CenterResponse;
  const row = body.items.find(
    item =>
      item.source === "market" && item.type === "moderation_decision" && item.createdAt === T0 - 40 * MIN,
  );
  expect(row).toBeDefined();
  return { needsAction: row!.needsAction };
}

/* ف35 (أمر «أقسام خارج نماذج المال» 2/1/2027): جدول واحد على كل نوع إشعار
 * في الكود — كل إشعار يعود من المركز بوجهة تفتح الصفحة التي يتحدث عنها.
 * أنواع السوق الستة بفروعها كلها (وجهتها notificationTargetPath على الخادم)،
 * وأنواع الشبكة التي يراها المالك (إجراءات التوصيل السبعة والأمان والتشغيل
 * واسأل) بوجهتها المحفوظة وقت الإنشاء. */
describe("ف35 — جدول كل نوع إشعار ووجهته", () => {
  it("كل نوع سوق بكل فروع قراره يعود بوجهة من مسارات السوق المعروفة", async () => {
    const cases: Array<{
      kind: string;
      params: Record<string, unknown>;
      listingId?: string | null;
      expected: string;
    }> = [
      {
        kind: "moderation_decision",
        params: { decision: "published", title: "أ" },
        listingId: "lst_center_a",
        expected: "/market/listing/lst_center_a",
      },
      { kind: "moderation_decision", params: { decision: "published", title: "أ" }, expected: "/market" },
      {
        kind: "moderation_decision",
        params: { decision: "suspended", title: "أ" },
        listingId: "lst_center_a",
        expected: "/market/vendor?tab=paused",
      },
      {
        kind: "moderation_decision",
        params: { decision: "needs_edit", title: "أ" },
        listingId: "lst_center_a",
        expected: "/market/vendor?tab=action",
      },
      {
        kind: "moderation_decision",
        params: { decision: "needs_edit", base: "published", title: "أ" },
        listingId: "lst_center_a",
        expected: "/market/vendor?tab=published&listing=lst_center_a",
      },
      {
        kind: "moderation_decision",
        params: { decision: "rejected", base: "published", title: "أ" },
        expected: "/market/vendor?tab=published",
      },
      { kind: "vendor_file_decision", params: { decision: "verified" }, expected: "/market/vendor" },
      { kind: "vendor_file_decision", params: { decision: "rejected" }, expected: "/market/vendor?verify=1" },
      { kind: "attention_promotion", params: {}, expected: "/market/vendor" },
      {
        kind: "listing_freshness_reminder",
        params: { stage: "day25", title: "أ" },
        listingId: "lst_center_a",
        expected: "/market/vendor?tab=published",
      },
      {
        kind: "listing_freshness_reminder",
        params: { stage: "day55", title: "أ" },
        listingId: "lst_center_a",
        expected: "/market/vendor?tab=action",
      },
      {
        kind: "listing_expired",
        params: { title: "أ" },
        listingId: "lst_center_a",
        expected: "/market/vendor?tab=action",
      },
      {
        kind: "market_report_result",
        params: { outcome: "action_taken", listingNo: 12 },
        listingId: "lst_center_a",
        expected: "/market/listing/lst_center_a",
      },
      {
        kind: "market_report_result",
        params: { outcome: "no_violation", listingNo: 12 },
        expected: "/market",
      },
    ];
    for (const [index, entry] of cases.entries()) {
      await seedMarket("nc-other@example.test", {
        at: T0 - index * 1_000,
        kind: entry.kind,
        params: entry.params,
        listingId: entry.listingId ?? null,
      });
    }
    const res = await apiGet(worker, otherCookie, "/api/notifications/center");
    expect(res.status).toBe(200);
    const body = (await res.json()) as CenterResponse;
    /* الأحدث أولاً: كل صف يطابق حالته في الجدول بوقته. */
    const byTime = new Map(body.items.map(row => [row.createdAt, row]));
    for (const [index, entry] of cases.entries()) {
      const row = byTime.get(T0 - index * 1_000);
      expect(row, `${entry.kind} ${JSON.stringify(entry.params)}`).toBeDefined();
      expect(row!.targetPath).toBe(entry.expected);
      expect(row!.targetPath.startsWith("/market")).toBe(true);
    }
    /* الأحدث أولاً داخل الصفحة. */
    const times = body.items.map(row => row.createdAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("كل نوع شبكة يراه المالك يعود بوجهته المحفوظة غير الفارغة", async () => {
    const types = [
      "dv2_o_driver_offered_other_price",
      "dv2_o_proposal_received",
      "dv2_o_delivered_recorded",
      "dv2_o_delivered_recorded_cod",
      "dv2_o_money_handed",
      "dv2_o_rating_reminder",
      "dv2_o_rate_reminder",
      "dv2_o_driver_confirmed",
      "dv2_o_request_expired",
      "security_new_device_signin",
      "ops_backup_stale",
      "ask_capacity_warning",
    ];
    for (const [index, type] of types.entries()) {
      await seedNetwork("nc-stop@example.test", {
        at: T0 - index * 1_000,
        type,
        targetPath: `/go/${type}`,
        payload: { device: "Android", project: "مشروع" },
      });
    }
    const res = await apiGet(worker, stopCookie, "/api/notifications/center");
    expect(res.status).toBe(200);
    const body = (await res.json()) as CenterResponse;
    /* الحساب قد يحمل إشعارات اختبار سابق — يُفحص كل نوع من الجدول وحده. */
    for (const type of types) {
      const row = body.items.find(item => item.type === type && item.targetPath === `/go/${type}`);
      expect(row, type).toBeDefined();
    }
  });
});
