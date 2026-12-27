/**
 * سوق Micro v2 — الموجة 5 (أمر docs/market/orders/wave-5.md الخطوتان 1-2
 * والخطوة 5): قبول إعلاناتي والحداثة والثقة على العامل الحقيقي (PostgreSQL):
 * - قائمة S-01: أعداد التبويبات الخمسة، والبحث في كل الإعلانات وأعداد
 *   التبويبات أعداد المطابق، والترتيب «الأحدث تغييراً أولاً»، والإحصاء
 *   30 يوماً لكل صف، والـmeta بحسب الحالة (السبب وأيام الإخفاء وتاريخه).
 * - «أكّد التوفر»: published مع عدّاد أيام جديد — ولا يغيّر الترتيب ولا
 *   published_at (§3.5 حرفياً).
 * - «أعد النشر»: المخفي للموثوق → published بتاريخ جديد، ولغيره → pending،
 *   والحد 409 عند بلوغ حد الفعالة؛ «أوقف»/«أعد الإظهار»/«احذف» (نهائي بلا
 *   تراجع، لا يمس غيره، ممنوع على الموقوف إدارياً) — والملك حصراً
 *   (403 لغيره و404 للمجهول) وحارس الإدارة 403 على كل كتابة.
 * - التحديث السريع S-02: يرفض كل حقل خارج النطاق (العنوان/الوصف…) وبقواعد
 *   S-05.2 نفسها (السعر والشرائح المقفلة البنية وأقل طلب والمضاعف والتوفر
 *   والخيارات)، ويسري فوراً ويُعد تأكيداً للتوفر (needs_confirm → published).
 * - الحداثة §17.2: 25/30/55/60 بترتيب يمسك التداخل، idempotent (تشغيلان
 *   لا يكرران — dedupe_key ترحيل 0035)، ولا إعادة إظهار تلقائي.
 * - الثقة §17.3: الترقية بعد 3 مقبولات بلا بلاغ مُثبت في 90 يوماً مع تنبيه
 *   attention_promotion، والرجوع عند البلاغ المُثبت.
 * - نصوص التنبيهات 9.1: الأنواع والمعاملات ({العنوان} والمرحلة) — وإحصاءات
 *   7/30 للمالك قائمة من الموجة 3 عبر عرض المالك.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import {
  freshnessPushPayloadOf,
  processMarketFreshness,
  type FreshnessNotice,
} from "../application/market/freshness.ts";
import { isTrustedVendor, recomputeTrust } from "../domain/trustRules.ts";

let worker: WorkerInstance;
let vendorCookie: string;
let vendorIdentityId: string;
let trustedCookie: string;
let otherCookie: string;
let otherIdentityId: string;
let adminCookie: string;

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

interface Row {
  id: string;
  status: string;
  title: string | null;
  rejection_reason: string | null;
  admin_reason: string | null;
  published_at: number | null;
  last_confirmed_at: number | null;
  updated_at: number;
  /* سوق-15 (أمر market-part1): حالة النسخة ولقطتها — لسحب تعديل المنشور. */
  revision_status: string;
  revision_copy: string | null;
}

async function listingRow(id: string): Promise<Row> {
  const db = await rawDb(worker);
  const row = await db
    .prepare(
      "SELECT id, status, title, rejection_reason, admin_reason, published_at, last_confirmed_at, updated_at, " +
        "revision_status, revision_copy::text AS revision_copy " +
        "FROM mk_listing WHERE id = ?",
    )
    .bind(id)
    .first<Row>();
  if (row === null) throw new Error(`listing ${id} not found`);
  return row;
}

async function notifications(): Promise<Record<string, unknown>[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT kind, params, listing_id, dedupe_key FROM mk_notification ORDER BY id")
    .all<Record<string, unknown>>();
  return rows.results;
}

/** إعلان كامل صالح للتحقق (S-05) — أساس كل بذور الاختبار. */
const VALID_FIXED = {
  title: "كراتين شحن مضلعة 40×30 سم",
  title_norm: "كراتين شحن مضلعة 40×30 سم",
  description: "كراتين مضلعة بقياسات دقيقة، تجهيز خلال يومين، وتغليف آمن للنقل.",
  description_norm: "كراتين مضلعة بقياسات دقيقة",
  category_id: 10,
  subcategory_id: 11,
  kind: "product",
  condition: "new",
  price_mode: "fixed",
  price: "12.500",
  unit: "carton",
  min_qty: "2",
  multiplier: "1",
  availability: "available",
  city_id: 1,
  area_id: 101,
  delivery_mode: "deliver",
  deliver_city_ids: "{1,2}",
  serves_city_ids: null,
  payment_methods: "{cash,deferred}",
  contact_phone: "0770000000",
  whatsapp_mode: "none",
  whatsapp_phone: null,
  preferred_channel: "call",
  contact_hours: '{"always":true,"days":null,"from":null,"to":null}',
};

/** أعمدة الحالة — المرساة (النشر/آخر تأكيد) والعمر والسبب. */
function stateColumns(
  status: string,
  anchorDays: number,
  updatedDays: number,
  extra: Record<string, unknown> = {},
) {
  const anchor = NOW - anchorDays * DAY;
  return {
    status,
    published_at: ["published", "needs_confirm", "hidden", "paused", "admin_suspended"].includes(status)
      ? anchor
      : null,
    last_confirmed_at: null,
    updated_at: NOW - updatedDays * DAY,
    created_at: NOW - 120 * DAY,
    rejection_reason: null,
    admin_reason: null,
    ...extra,
  };
}

beforeAll(async () => {
  worker = await startWorker();
  vendorCookie = (await signInAs(worker, { sub: "w5-vendor", email: "w5-vendor@example.test" })).cookieHeader;
  trustedCookie = (await signInAs(worker, { sub: "w5-tr", email: "w5-tr@example.test" })).cookieHeader;
  otherCookie = (await signInAs(worker, { sub: "w5-other", email: "w5-other@example.test" })).cookieHeader;
  adminCookie = (await signInAs(worker, { sub: "w5-admin", email: "w5-admin@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'w5-admin@example.test'",
    )
    .run();
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
    ["market.active_listings_limit", "50"],
    /* سوق-74 (أمر phase4-final): حدّا الثقة — القاعدة تقرأهما من الإعدادات. */
    ["market.trust.accepted_listings", "3"],
    ["market.trust.no_proven_report_days", "90"],
  ] as const) {
    await db.prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?)").bind(key, value).run();
  }
  const vendorIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = 'w5-vendor@example.test'")
    .first<{ id: string }>();
  const trustedIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = 'w5-tr@example.test'")
    .first<{ id: string }>();
  const otherIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = 'w5-other@example.test'")
    .first<{ id: string }>();
  vendorIdentityId = vendorIdentity!.id;
  otherIdentityId = otherIdentity!.id;
  await db
    .prepare(
      "INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1), (2, 'إربد', 'Irbid', 2)",
    )
    .run();
  await db.prepare("INSERT INTO mk_area (id, city_id, name_ar, sort) VALUES (101, 1, 'خلدا', 1)").run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'علب وصناديب كرتون', NULL, NULL, 'product', true, 1)",
    )
    .run();
  await db.prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (1, 10, 'المادة', 1)").run();
  await db
    .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (311, 1, 'كرتون', 1)")
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        "('vnd_w5', ?, 'مؤسسة الخالد', 'manufacturer', 'none', 'new', 1, 1), " +
        "('vnd_w5_tr', ?, 'مورد موثوق', 'shop', 'verified', 'trusted', 1, 1), " +
        "('vnd_w5_other', ?, 'مورد آخر', 'shop', 'none', 'new', 1, 1)",
    )
    .bind(vendorIdentity!.id, trustedIdentity!.id, otherIdentity!.id)
    .run();
  /* سوق-14 (أمر market-part1): النشر الفوري للموثوق «ورقم متحقق منه» حصراً
   * (المواصفة 3.3) — رقم الإعلان المشترك (0770000000) يُحقَّق هنا للمورد
   * الموثوق كي يبقى مسار «أعد النشر» ينشر فوراً كما يختبر الملف. */
  await db
    .prepare(
      "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) VALUES " +
        "('vnd_w5_tr', '0770000000', 1, 'seed', 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
        `('med_w5_1', 'r2/med_w5_1', '${vendorIdentity!.id}', 'market_listing_media', 'image/jpeg', 4, 'approved', 1)`,
    )
    .run();

  const insertListing = async (
    id: string,
    vendorId: string,
    content: Record<string, unknown>,
    state: Record<string, unknown>,
  ) => {
    const row: Record<string, unknown> = { id, vendor_id: vendorId, ...content, ...state };
    const names = Object.keys(row);
    await db
      .prepare(`INSERT INTO mk_listing (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
      .bind(...names.map(name => row[name]))
      .run();
    await db
      .prepare("INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES (?, 311)")
      .bind(id)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, 'med_w5_1', 0, 'cover')",
      )
      .bind(id)
      .run();
  };
  const withTitle = (title: string, norm: string) => ({ title, title_norm: norm });

  /* إعلان المورد الجديد: منشور كامل صالح — للقائمة والتحديث السريع. */
  await insertListing(
    "lst_w5_pub",
    "vnd_w5",
    VALID_FIXED as Record<string, unknown>,
    stateColumns("published", 2, 2),
  );
  await db
    .prepare("UPDATE mk_listing SET last_confirmed_at = ? WHERE id = 'lst_w5_pub'")
    .bind(NOW - 2 * DAY)
    .run();
  /* إعلان بأسعار شرائح صالح (أول شريحة = أقل طلب) — لقفل البنية. */
  await insertListing(
    "lst_w5_tiered",
    "vnd_w5",
    {
      ...VALID_FIXED,
      title: "ألواح فوم بسمكين",
      title_norm: "ألواح فوم بسمكين",
      price_mode: "tiered",
      price: null,
    },
    stateColumns("published", 3, 3),
  );
  for (const [tierId, sort, fromQty, unitPrice] of [
    ["t_w5_0", "0", "2", "1.500"],
    ["t_w5_1", "1", "20", "1.200"],
  ] as const) {
    await db
      .prepare(
        "INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price, sort) VALUES (?, 'lst_w5_tiered', ?, ?, ?)",
      )
      .bind(tierId, fromQty, unitPrice, sort)
      .run();
  }
  /* إعلان بخيارات ويحتاج تأكيداً (33 يوماً) — للتحديث السريع كتأكيد. */
  await insertListing(
    "lst_w5_opts",
    "vnd_w5",
    { ...VALID_FIXED, title: "أكياس ورقية بأحجام", title_norm: "أكياس ورقية بأحجام" },
    stateColumns("needs_confirm", 33, 4),
  );
  await db
    .prepare(
      "INSERT INTO mk_listing_option (id, listing_id, name, price, min_qty, availability, sort) VALUES " +
        "('opt_w5_1', 'lst_w5_opts', 'صغير', '1.000', '5', 'available', 0), " +
        "('opt_w5_2', 'lst_w5_opts', 'كبير', '2.500', '3', 'on_order', 1)",
    )
    .run();
  /* بقية حالات S-01 بأعمار متمايزة للترتيب. */
  const statuses: [string, string, number, Record<string, unknown>][] = [
    ["lst_w5_draft", "draft", 6, withTitle("مسودة إعلان قيد الإعداد", "مسودة إعلان قيد الإعداد")],
    ["lst_w5_pending", "pending", 5, withTitle("إعلان قيد المراجعة", "إعلان قيد المراجعة")],
    [
      "lst_w5_needs_edit",
      "needs_edit",
      8,
      { ...withTitle("إعلان يحتاج تعديلاً", "إعلان يحتاج تعديلاً"), rejection_reason: "الصورة غير واضحة" },
    ],
    [
      "lst_w5_rejected",
      "rejected",
      9,
      { ...withTitle("إعلان مرفوض", "إعلان مرفوض"), rejection_reason: "خارج نطاق السوق" },
    ],
    ["lst_w5_hidden", "hidden", 75, withTitle("إعلان مخفي لعدم التأكيد", "إعلان مخفي لعدم التأكيد")],
    ["lst_w5_paused", "paused", 45, withTitle("إعلان موقوف من المورد", "إعلان موقوف من المورد")],
    [
      "lst_w5_admin",
      "admin_suspended",
      45,
      { ...withTitle("إعلان موقوف من الإدارة", "إعلان موقوف من الإدارة"), admin_reason: "بلاغ محقق" },
    ],
    ["lst_w5_nc2", "needs_confirm", 33, withTitle("إعلان آخر يحتاج تأكيداً", "إعلان آخر يحتاج تأكيداً")],
  ];
  for (const [id, status, days, extra] of statuses) {
    await insertListing(id, "vnd_w5", { ...VALID_FIXED, ...extra }, stateColumns(status, days, days, extra));
  }
  /* المورد الموثوق: ثلاثة مقبولات (منشوران ومخفي) — لإعادة النشر بثقة كاملة وثبات القاعدة. */
  await insertListing(
    "lst_w5_tr_pub",
    "vnd_w5_tr",
    { ...VALID_FIXED, ...withTitle("إعلان المورد الموثوق", "إعلان المورد الموثوق") },
    stateColumns("published", 4, 4),
  );
  await insertListing(
    "lst_w5_tr_pub2",
    "vnd_w5_tr",
    { ...VALID_FIXED, ...withTitle("إعلان موثوق ثانٍ", "إعلان موثوق ثانٍ") },
    stateColumns("published", 5, 5),
  );
  await insertListing(
    "lst_w5_tr_hidden",
    "vnd_w5_tr",
    { ...VALID_FIXED, ...withTitle("مخفي الموثوق", "مخفي الموثوق") },
    stateColumns("hidden", 70, 70),
  );
  /* مورد آخر: إعلان للملكية 403 — وحالات الحداثة الخمس (إعلانات المورد الآخر). */
  await insertListing(
    "lst_w5_other",
    "vnd_w5_other",
    { ...VALID_FIXED, ...withTitle("إعلان مورد آخر", "إعلان مورد آخر") },
    stateColumns("published", 1, 1),
  );
  const freshCases: [string, string, number][] = [
    ["fr_w5_25", "published", 26],
    ["fr_w5_30", "published", 31],
    ["fr_w5_55", "needs_confirm", 56],
    ["fr_w5_60", "needs_confirm", 61],
    ["fr_w5_hidden", "hidden", 100],
  ];
  for (const [id, status, days] of freshCases) {
    await insertListing(
      id,
      "vnd_w5_other",
      { ...VALID_FIXED, ...withTitle(`حداثة ${id}`, `حداثة ${id}`) },
      stateColumns(status, days, days),
    );
  }
  /* مشاهدات واتصالات 30 يوماً — لإحصاء القائمة والصف. */
  await db
    .prepare("INSERT INTO mk_listing_view (listing_id, day, count) VALUES ('lst_w5_pub', CURRENT_DATE, 12)")
    .run();
  await db
    .prepare(
      "INSERT INTO mk_contact_event (identity_id, listing_id, channel, created_at) VALUES " +
        `('${otherIdentity!.id}', 'lst_w5_pub', 'call', ${NOW - DAY}), ('${otherIdentity!.id}', 'lst_w5_pub', 'whatsapp', ${NOW - 2 * DAY})`,
    )
    .run();
});

afterAll(async () => {
  await worker.close();
});

describe("سوق Micro v2 — الموجة 5: إعلاناتي", () => {
  it("قائمة S-01: التبويبات الخمسة والإحصاء والترتيب والـmeta بحسب الحالة", async () => {
    const response = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/listings?tab=action");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      vendor: { displayName: string; vendorType: string; verifiedStatus: string };
      activeListings: number;
      activeListingsLimit: number;
      stats30: { published: number; views: number; contacts: number };
      tabs: Record<string, number>;
      rows: Record<string, unknown>[];
    };
    expect(body.vendor.displayName).toBe("مؤسسة الخالد");
    expect(body.vendor.vendorType).toBe("manufacturer");
    expect(body.vendor.verifiedStatus).toBe("none");
    /* التبويبات: منشورة (pub+tiered=2؟ لا — tiered@3d+pub@2d منشورة = 2، وnc2 وopts يحتاجان تأكيداً) */
    expect(body.tabs).toEqual({ published: 2, needsAction: 5, review: 1, drafts: 1, paused: 2 });
    /* الفعّالة: منشورتان + يحتاجان تأكيدين + قيد مراجعة = 5. */
    expect(body.activeListings).toBe(5);
    expect(body.activeListingsLimit).toBe(50);
    /* «آخر 30 يوماً»: الناشر في النافذة (pub@2d وtiered@3d — عناوين وحدات القيم) + مشاهدات 12 وتواصل 2. */
    expect(body.stats30.views).toBe(12);
    expect(body.stats30.contacts).toBe(2);
    expect(body.stats30.published).toBe(2);
    /* الترتيب داخل «تحتاج إجراء»: الأحدث تغييراً أولاً (نزولاً بالعمر). */
    const ids = (body.rows as { id: string }[]).map(row => row.id);
    expect(ids).toEqual([
      "lst_w5_opts",
      "lst_w5_needs_edit",
      "lst_w5_rejected",
      "lst_w5_nc2",
      "lst_w5_hidden",
    ]);
    /* meta بحسب الحالة: العداد والتاريخ والسبب. */
    const ncRow = body.rows.find(row => row.id === "lst_w5_opts") as { hideInDays: number };
    expect(ncRow.hideInDays).toBe(27);
    const hiddenRow = body.rows.find(row => row.id === "lst_w5_hidden") as { hiddenAt: number };
    expect(Number(hiddenRow.hiddenAt)).toBeGreaterThan(NOW - 61 * DAY);
    const editRow = body.rows.find(row => row.id === "lst_w5_needs_edit") as { reason: string };
    expect(editRow.reason).toBe("الصورة غير واضحة");
    const statsRow = body.rows.find(row => row.id === "lst_w5_opts") as {
      stats30: { views: number; contacts: number };
    };
    expect(statsRow.stats30.views).toBe(0);
  });

  it("البحث في كل الإعلانات: أعداد التبويبات أعداد المطابق وحده", async () => {
    const response = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/listings?tab=action&q=مرفوض");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { tabs: Record<string, number>; rows: { id: string }[] };
    expect(body.tabs.published).toBe(0);
    expect(body.tabs.needsAction).toBe(1);
    expect(body.rows.map(row => row.id)).toEqual(["lst_w5_rejected"]);
  });

  it("«أكّد التوفر»: published مع عدّاد جديد — ولا ترتيب ولا تاريخ نشر يتغيران (§3.5)", async () => {
    const before = await listingRow("lst_w5_opts");
    const response = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_opts/confirm",
      {},
    );
    expect(response.status).toBe(200);
    const after = await listingRow("lst_w5_opts");
    expect(after.status).toBe("published");
    expect(Number(after.published_at)).toBe(Number(before.published_at));
    expect(Number(after.last_confirmed_at)).toBeGreaterThan(NOW - 60_000);
    /* §3.5: التأكيد لا يغيّر الترتيب — updated_at لم يُمس. */
    expect(Number(after.updated_at)).toBe(Number(before.updated_at));
    const published = (await (
      await apiGet(worker, vendorCookie, "/api/market/v2/vendor/listings?tab=published")
    ).json()) as { rows: { id: string }[] };
    expect(published.rows.map(row => row.id)).toContain("lst_w5_opts");
  });

  it("«أعد النشر»: الموثوق من المخفي ينشر بتاريخ جديد، وغيره يراجع، والحد 409", async () => {
    /* الموثوق: المخفي → published بتاريخ نشر جديد. */
    const trusted = await apiPost(
      worker,
      trustedCookie,
      "/api/market/v2/vendor/listings/lst_w5_tr_hidden/republish",
      {},
    );
    expect(trusted.status).toBe(200);
    const trRow = await listingRow("lst_w5_tr_hidden");
    expect(trRow.status).toBe("published");
    expect(Number(trRow.published_at)).toBeGreaterThan(NOW - 60_000);
    /* سوق-69 (أمر باقي السوق 27/12/2026): «أعد النشر» للـhidden وحده —
     * needs_confirm ظاهر وإعادة نشره تسحبه للمراجعة؛ فعله «أكّد التوفر». */
    const untrusted = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_nc2/republish",
      {},
    );
    expect(untrusted.status).toBe(400);
    const nc2Row = await listingRow("lst_w5_nc2");
    expect(nc2Row.status).toBe("needs_confirm");
    expect(nc2Row.published_at).not.toBeNull();
    /* الحد: إعادة إخفاء الإعلان ثم الحد 1 — إعادة تنشيط المخفي تُمنع 409. */
    const db = await rawDb(worker);
    await db.prepare("UPDATE mk_listing SET status = 'hidden' WHERE id = 'lst_w5_tr_hidden'").run();
    try {
      await db.prepare("UPDATE mk_settings SET value = '1' WHERE key = 'market.active_listings_limit'").run();
      const limited = await apiPost(
        worker,
        trustedCookie,
        "/api/market/v2/vendor/listings/lst_w5_tr_hidden/republish",
        {},
      );
      expect(limited.status).toBe(409);
    } finally {
      await db
        .prepare("UPDATE mk_settings SET value = '50' WHERE key = 'market.active_listings_limit'")
        .run();
    }
  });

  it("«أوقف» و«أعد الإظهار» و«احذف»: المالك حصراً والحذف نهائي لا يمس غيره", async () => {
    const paused = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_w5_pub/pause", {});
    expect(paused.status).toBe(200);
    expect((await listingRow("lst_w5_pub")).status).toBe("paused");
    const restored = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_pub/restore",
      {},
    );
    expect(restored.status).toBe(200);
    expect((await listingRow("lst_w5_pub")).status).toBe("published");
    /* الحذف نهائي مع deleted_at — وبلا مساس بغيره. */
    const deleted = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_draft/delete",
      {},
    );
    expect(deleted.status).toBe(200);
    const db = await rawDb(worker);
    const deletedRow = await db
      .prepare("SELECT status, deleted_at FROM mk_listing WHERE id = 'lst_w5_draft'")
      .first<{ status: string; deleted_at: number }>();
    expect(deletedRow!.status).toBe("deleted");
    expect(Number(deletedRow!.deleted_at)).toBeGreaterThan(NOW - 60_000);
    expect((await listingRow("lst_w5_pub")).status).toBe("published");
    /* لا حذف للموقوف إدارياً (لا أزرار له في 3.1 — السبب ظاهر في الصف).
     * تحديث أمر ما قبل الإطلاق 1.2 (SYS-61/68): كان الرفض 400
     * listing_state_invalid وصار 409 listing_admin_suspended — رسالة خاصة
     * لكل مسار كتابة مورد على الإعلان الموقوف إداريًا (الحماية الخادمية
     * الموحدة) بدل الخطأ العام. */
    const suspendedDelete = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_admin/delete",
      {},
    );
    expect(suspendedDelete.status).toBe(409);
    expect(await (await suspendedDelete.json()).error?.code).toBe("listing_admin_suspended");
  });

  it("سوق-15: سحب لقطة المنشور يمسح revision_status فيختفي من قائمة الإدارة، وسحب المرفوض 409", async () => {
    const db = await rawDb(worker);
    /* منشور بلقطة معلّقة — كما يتركه تعديل مورد غير موثوق (§17.4). */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, price_mode, price, unit, min_qty, " +
          "multiplier, availability, condition, delivery_mode, payment_methods, city_id, area_id, " +
          "contact_phone, whatsapp_mode, contact_hours, status, revision_status, revision_copy, " +
          "published_at, last_confirmed_at, created_at, updated_at) VALUES " +
          "('lst_w15_rev', 'vnd_w5', 'إعلان سحب نسخته', 'إعلان سحب نسخته', 'fixed', '12.500', 'carton', 2, 1, " +
          "'available', 'new', 'deliver', '{cash,deferred}', 1, 101, '0770000000', 'none', " +
          '\'{"always":true,"days":null,"from":null,"to":null}\', \'published\', \'pending\', ?, ?, ?, ?, ?)',
      )
      .bind(
        JSON.stringify({ title: "نسخة معلّقة تُسحب" }),
        NOW - 2 * DAY,
        NOW - 2 * DAY,
        NOW - 6 * DAY,
        NOW - DAY,
      )
      .run();
    const withdrawn = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w15_rev/withdraw",
      {},
    );
    expect(withdrawn.status).toBe(200);
    const row = await listingRow("lst_w15_rev");
    /* المنشور يبقى منشوراً واللقة تُمسى — وrevision_status معها (سوق-15):
     * لا يبقى معلقاً في قائمة «نسخ معدلة» الإدارية بلا لقطة. */
    expect(row.status).toBe("published");
    expect(row.revision_status).toBe("none");
    expect(row.revision_copy).toBeNull();

    /* قيد المراجعة يعود مسودة كما كان (الحالة الوحيدة المسحوبة لغير المنشور). */
    const pendingWithdrawn = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_pending/withdraw",
      {},
    );
    expect(pendingWithdrawn.status).toBe(200);
    expect((await listingRow("lst_w5_pending")).status).toBe("draft");

    /* المرفوض لا يُسحب — كان يعيد 200 ويحوّل أي حالة مسودة (سوق-15). */
    const rejected = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_rejected/withdraw",
      {},
    );
    expect(rejected.status).toBe(409);
    expect(((await rejected.json()) as { error: { code: string } }).error.code).toBe(
      "listing_state_conflict",
    );
    expect((await listingRow("lst_w5_rejected")).status).toBe("rejected");
    /* تنظيف الإدراج الخاص بالبند حتى لا يؤثر في عدّادات بقية الملف. */
    await db.prepare("DELETE FROM mk_listing WHERE id = 'lst_w15_rev'").run();
  });

  it("الملكية وحارس الإدارة: 403 لغير المالك و404 للمجهول و403 للإدارة", async () => {
    const other = await apiPost(worker, otherCookie, "/api/market/v2/vendor/listings/lst_w5_pub/confirm", {});
    expect(other.status).toBe(403);
    const unknown = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_nope/confirm",
      {},
    );
    expect(unknown.status).toBe(404);
    for (const action of ["confirm", "republish", "pause", "restore", "delete", "quick-update"]) {
      const admin = await apiPost(
        worker,
        adminCookie,
        `/api/market/v2/vendor/listings/lst_w5_pub/${action}`,
        {},
      );
      expect(admin.status, `${action} — الإدارة لا تعمل تجارياً`).toBe(403);
    }
  });

  it("التحديث السريع S-02: فوري وتأكيد توفر — ويرفض خارج النطاق وبقواعد S-05.2", async () => {
    const before = await listingRow("lst_w5_pub");
    const response = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_pub/quick-update",
      {
        price: "15.000",
        minQty: "6",
        multiplier: "2",
        availability: "on_order",
      },
    );
    expect(response.status).toBe(200);
    const db = await rawDb(worker);
    const written = await db
      .prepare(
        "SELECT price::text AS price, min_qty::text AS min_qty, multiplier::text AS multiplier, availability, status, updated_at, last_confirmed_at FROM mk_listing WHERE id = 'lst_w5_pub'",
      )
      .first<Record<string, unknown>>();
    expect(written!.price).toBe("15.000");
    expect(written!.min_qty).toBe("6.000");
    expect(written!.multiplier).toBe("2.000");
    expect(written!.availability).toBe("on_order");
    /* يسري فوراً بلا مراجعة — ويُعد تأكيداً (§3.5: لا ترتيب ولا published_at). */
    expect(Number(written!.updated_at)).toBe(Number(before.updated_at));
    expect(Number(written!.last_confirmed_at)).toBeGreaterThan(NOW - 60_000);

    /* رفض كل حقل خارج نطاق S-02 — بقعة الأخطاء {field, code}. */
    const outOfScope = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_pub/quick-update",
      {
        title: "عنوان جديد",
        description: "وصف جديد",
      },
    );
    expect(outOfScope.status).toBe(400);
    const scopeErrors = (
      (await outOfScope.json()) as { error: { details: { errors: { field: string; code: string }[] } } }
    ).error.details.errors;
    expect(scopeErrors).toContainEqual({ field: "title", code: "not_quick_updatable" });
    expect(scopeErrors).toContainEqual({ field: "description", code: "not_quick_updatable" });

    /* قواعد S-05.2 نفسها: سعر صفر مرفوض، وأقل طلب ليس مضاعفاً. */
    const badPrice = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_pub/quick-update",
      {
        price: "0",
      },
    );
    expect(badPrice.status).toBe(400);
    const priceErrors = (
      (await badPrice.json()) as { error: { details: { errors: { field: string; code: string }[] } } }
    ).error.details.errors;
    expect(priceErrors).toContainEqual({ field: "price", code: "required" });
    const notMultiple = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_pub/quick-update",
      {
        minQty: "3",
      },
    );
    expect(notMultiple.status).toBe(400);
    const minErrors = (
      (await notMultiple.json()) as { error: { details: { errors: { field: string; code: string }[] } } }
    ).error.details.errors;
    expect(minErrors).toContainEqual({ field: "minQty", code: "not_multiple" });

    /* الشرائح: الأسعار وحدها تتغير — وتغيير الحدود أو العدد مرفوض. */
    const tiersOk = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_tiered/quick-update",
      {
        tiers: [
          { fromQty: "2", unitPrice: "1.400" },
          { fromQty: "20", unitPrice: "1.100" },
        ],
      },
    );
    expect(tiersOk.status).toBe(200);
    const tierRows = await db
      .prepare(
        "SELECT from_qty::text, unit_price::text FROM mk_listing_tier WHERE listing_id = 'lst_w5_tiered' ORDER BY sort",
      )
      .all<{ from_qty: string; unit_price: string }>();
    expect(tierRows.results.map(row => row.unit_price)).toEqual(["1.400", "1.100"]);
    const structureLocked = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_tiered/quick-update",
      {
        tiers: [
          { fromQty: "2", unitPrice: "1.400" },
          { fromQty: "25", unitPrice: "1.100" },
        ],
      },
    );
    expect(structureLocked.status).toBe(400);
    const lockedErrors = (
      (await structureLocked.json()) as { error: { details: { errors: { field: string; code: string }[] } } }
    ).error.details.errors;
    expect(lockedErrors).toContainEqual({ field: "tiers", code: "structure_locked" });
    const countLocked = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_tiered/quick-update",
      {
        tiers: [{ fromQty: "2", unitPrice: "1.400" }],
      },
    );
    expect(countLocked.status).toBe(400);
    /* أقل طلب جديد يجدد بداية الشريحة الأولى (2.1.11 firstFrom). */
    const minFollows = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_tiered/quick-update",
      {
        minQty: "6",
        tiers: [
          { fromQty: "6", unitPrice: "1.400" },
          { fromQty: "20", unitPrice: "1.100" },
        ],
      },
    );
    expect(minFollows.status).toBe(200);
    const firstTier = await db
      .prepare(
        "SELECT from_qty::text FROM mk_listing_tier WHERE listing_id = 'lst_w5_tiered' ORDER BY sort LIMIT 1",
      )
      .first<{ from_qty: string }>();
    expect(firstTier!.from_qty).toBe("6.000");

    /* الخيارات: أسعارها وتوفرها بمعرّفها — والمجهول مرفوض. */
    const optionsOk = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_opts/quick-update",
      {
        options: [{ id: "opt_w5_2", price: "2.750", minQty: "4", availability: "available" }],
      },
    );
    expect(optionsOk.status).toBe(200);
    const optionRow = await db
      .prepare("SELECT price::text, min_qty::text, availability FROM mk_listing_option WHERE id = 'opt_w5_2'")
      .first<Record<string, unknown>>();
    expect(optionRow!.price).toBe("2.750");
    expect(optionRow!.availability).toBe("available");
    const unknownOption = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_opts/quick-update",
      {
        options: [{ id: "opt_nope", price: "1.000", minQty: "1", availability: "available" }],
      },
    );
    expect(unknownOption.status).toBe(400);
    /* من needs_confirm: التحديث السريع تأكيد — الحالة تصير published. */
    expect((await listingRow("lst_w5_opts")).status).toBe("published");
  });

  it("سوق-70 (أمر المتابعة): الإدارة توقف الإعلان بين القراءة والكتابة — لا يتغير سعر ولا شريحة ولا خيار ولا نسخة معدلة", async () => {
    const db = await rawDb(worker);
    /* بذرة نسخة معدلة تنتظر — لتُختبر كتابتها أيضاً في السباق. */
    await db
      .prepare(
        "UPDATE mk_listing SET revision_status = 'pending', revision_copy = ? WHERE id = 'lst_w5_tiered'",
      )
      .bind(
        JSON.stringify({
          price: "9.000",
          min_qty: "4.000",
          multiplier: 1,
          availability: "available",
          tiers: [],
          options: [],
        }),
      )
      .run();
    const optionRows = (
      await db
        .prepare("SELECT id FROM mk_listing_option WHERE listing_id = 'lst_w5_tiered' ORDER BY sort")
        .all<{ id: string }>()
    ).results;
    const before = await db
      .prepare(
        "SELECT price::text AS price, min_qty::text AS min_qty, multiplier::text AS multiplier, " +
          "availability, revision_copy::text AS revision_copy FROM mk_listing WHERE id = 'lst_w5_tiered'",
      )
      .first<Record<string, unknown>>();
    const beforeTiers = (
      await db
        .prepare(
          "SELECT from_qty::text AS f, unit_price::text AS u FROM mk_listing_tier WHERE listing_id = 'lst_w5_tiered' ORDER BY sort",
        )
        .all<{ f: string; u: string }>()
    ).results;
    const beforeOptions = (
      await db
        .prepare(
          "SELECT price::text AS p, min_qty::text AS m, availability FROM mk_listing_option WHERE listing_id = 'lst_w5_tiered' ORDER BY sort",
        )
        .all<{ p: string; m: string; availability: string }>()
    ).results;
    /* الإدارة توقفه في اللحظة نفسها — بعد قراءة العميل وقبل كتابته. */
    await db.prepare("UPDATE mk_listing SET status = 'admin_suspended' WHERE id = 'lst_w5_tiered'").run();
    const failed = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w5_tiered/quick-update",
      {
        price: "77.000",
        minQty: "9",
        multiplier: "3",
        availability: "out_of_stock",
        tiers: [
          { fromQty: "9", unitPrice: "7.700" },
          { fromQty: "90", unitPrice: "5.500" },
        ],
        options: optionRows.map(row => ({
          id: row.id,
          price: "66.000",
          minQty: "8",
          availability: "on_order",
        })),
      },
    );
    expect(failed.status).toBe(409);
    /* رسالة الإيقاف الخاصة أدق من سباق الحالة العام — المورد يرى سبب المنع. */
    expect(await (await failed.json()).error?.code).toBe("listing_admin_suspended");
    /* لا شيء تغيّر: الإعلان والشرائح والخيارات والنسخة المعدلة كلها كما كانت. */
    const after = await db
      .prepare(
        "SELECT price::text AS price, min_qty::text AS min_qty, multiplier::text AS multiplier, " +
          "availability, status, revision_copy::text AS revision_copy FROM mk_listing WHERE id = 'lst_w5_tiered'",
      )
      .first<Record<string, unknown>>();
    expect(after!.price).toBe(before!.price);
    expect(after!.min_qty).toBe(before!.min_qty);
    expect(after!.multiplier).toBe(before!.multiplier);
    expect(after!.availability).toBe(before!.availability);
    expect(after!.status).toBe("admin_suspended");
    expect(after!.revision_copy).toBe(before!.revision_copy);
    const afterTiers = (
      await db
        .prepare(
          "SELECT from_qty::text AS f, unit_price::text AS u FROM mk_listing_tier WHERE listing_id = 'lst_w5_tiered' ORDER BY sort",
        )
        .all<{ f: string; u: string }>()
    ).results;
    expect(afterTiers).toEqual(beforeTiers);
    const afterOptions = (
      await db
        .prepare(
          "SELECT price::text AS p, min_qty::text AS m, availability FROM mk_listing_option WHERE listing_id = 'lst_w5_tiered' ORDER BY sort",
        )
        .all<{ p: string; m: string; availability: string }>()
    ).results;
    expect(afterOptions).toEqual(beforeOptions);
  });

  it("الحداثة §17.2: 25 و30 و55 و60 — idempotent ولا إعادة إظهار تلقائي", async () => {
    const db = await rawDb(worker);
    const summary = await processMarketFreshness(db, NOW);
    expect(summary.day25Reminders).toBe(2); /* fr_w5_25 (26) وfr_w5_30 (31) */
    expect(summary.needsConfirm).toBe(1); /* fr_w5_30 */
    expect(summary.day55Reminders).toBe(1); /* fr_w5_55 (56) */
    expect(summary.hidden).toBe(1); /* fr_w5_60 (61) */
    expect((await listingRow("fr_w5_25")).status).toBe("published");
    expect((await listingRow("fr_w5_30")).status).toBe("needs_confirm");
    expect((await listingRow("fr_w5_55")).status).toBe("needs_confirm");
    expect((await listingRow("fr_w5_60")).status).toBe("hidden");
    /* تنبيهات 9.1: الأنواع والمعاملات حرفياً ({العنوان} والمرحلة). */
    const notes = await notifications();
    const anchorOf = async (id: string) => Number((await listingRow(id)).published_at);
    const anchor25 = await anchorOf("fr_w5_25");
    const anchor55 = await anchorOf("fr_w5_55");
    const anchor60 = await anchorOf("fr_w5_60");
    const day25 = notes.find(n => n.dedupe_key === `mk-freshness-day25:fr_w5_25:${anchor25}`);
    expect(day25).toBeDefined();
    expect(day25!.kind).toBe("listing_freshness_reminder");
    expect(JSON.parse(String(day25!.params)).title).toBe("حداثة fr_w5_25");
    expect(JSON.parse(String(day25!.params)).stage).toBe("day25");
    const finalReminder = notes.find(n => n.dedupe_key === `mk-freshness-day55:fr_w5_55:${anchor55}`);
    expect(finalReminder).toBeDefined();
    expect(JSON.parse(String(finalReminder!.params)).stage).toBe("day55");
    const expired = notes.find(n => n.dedupe_key === `mk-freshness-expired:fr_w5_60:${anchor60}`);
    expect(expired).toBeDefined();
    expect(expired!.kind).toBe("listing_expired");
    expect(JSON.parse(String(expired!.params)).title).toBe("حداثة fr_w5_60");
    /* التشغيل الثاني: لا تكرار ولا تحول جديد — ولا إعادة إظهار تلقائي. */
    const before = await notifications();
    const second = await processMarketFreshness(db, NOW + 1000);
    expect(second.day25Reminders).toBe(0);
    expect(second.day55Reminders).toBe(0);
    expect(second.hidden).toBe(0);
    expect(second.needsConfirm).toBe(0);
    expect(await notifications()).toHaveLength(before.length);
    expect((await listingRow("fr_w5_hidden")).status).toBe("hidden");
  });
  it("سوق-72: إعلان أوقفته الإدارة بين القراءة والكتابة يبقى كما هو ولا يصله تنبيه — وآخر تشغيل يُسجّل", async () => {
    const db = await rawDb(worker);
    /* إعادة تعيين إعلاني حداثة يوم 60: fr_w5_55 (رقم أدنى يعالج أولاً) و
     * fr_w5_60 — ومشغّل على تحويل الأول يوقف الثاني: محاكاة إيقاف الإدارة
     * بين قراءة المهمة وكتابتها. */
    const anchor61 = NOW - 61 * DAY;
    for (const id of ["fr_w5_55", "fr_w5_60"]) {
      await db
        .prepare(
          "UPDATE mk_listing SET status = 'needs_confirm', published_at = ?, last_confirmed_at = NULL, updated_at = ? WHERE id = ?",
        )
        .bind(anchor61, NOW - 61 * DAY, id)
        .run();
    }
    await db
      .prepare(
        "CREATE FUNCTION mkt72_suspend_b() RETURNS trigger AS $fn$ BEGIN " +
          "UPDATE mk_listing SET status = 'admin_suspended' WHERE id = 'fr_w5_60'; RETURN NEW; END $fn$ LANGUAGE plpgsql",
      )
      .run();
    await db
      .prepare(
        "CREATE TRIGGER mkt72_suspend_b_trigger BEFORE UPDATE ON mk_listing FOR EACH ROW " +
          "WHEN (NEW.id = 'fr_w5_55' AND NEW.status = 'hidden') EXECUTE FUNCTION mkt72_suspend_b()",
      )
      .run();
    let summary: Awaited<ReturnType<typeof processMarketFreshness>>;
    try {
      summary = await processMarketFreshness(db, NOW);
    } finally {
      await db.prepare("DROP TRIGGER IF EXISTS mkt72_suspend_b_trigger ON mk_listing").run();
      await db.prepare("DROP FUNCTION IF EXISTS mkt72_suspend_b()").run();
    }
    /* الأول تحوّل مخفياً؛ والثاني — أوقف بين القراءة والكتابة — بقي كما هو
     * بلا تحول ولا عدّ ولا تنبيه. */
    expect(summary.hidden).toBe(1);
    expect((await listingRow("fr_w5_55")).status).toBe("hidden");
    expect((await listingRow("fr_w5_60")).status).toBe("admin_suspended");
    /* إشعار «أُخفي» واحد للأول (هذا التشغيل) — والثاني لم يزد إشعاراً
     * جديداً (الواحد الباقي له من تشغيل §17.2 السابق فقط). */
    const notes = await notifications();
    const expiredA = notes.filter(n => n.kind === "listing_expired" && n.listing_id === "fr_w5_55");
    const expiredB = notes.filter(n => n.kind === "listing_expired" && n.listing_id === "fr_w5_60");
    expect(expiredA).toHaveLength(1);
    expect(expiredB).toHaveLength(1);
    /* سوق-72: آخر تشغيل ناجح مُسجّل في mk_settings بمفتاح المهمة. */
    const lastRun = await db
      .prepare("SELECT value FROM mk_settings WHERE key = 'market.freshness.last_run_at'")
      .first<{ value: unknown }>();
    expect(lastRun).not.toBeNull();
    expect(Number(lastRun!.value)).toBe(NOW);
  });

  it("جسر الدفع 5.2 (SYS-02): إدراج حداثة فعلي يستدعي الجسر مرة، وحمولته من نصوص الكتالوج", async () => {
    const db = await rawDb(worker);
    /* إعلان جديد عمره 26 يومًا — لم تستهلكه الدورة السابقة فتُدرج إشعاره الآن
     * (زرع مباشر بنمج beforeAll نفسه: القاعدة + قيمة الخاصية + الغلاف). */
    const row: Record<string, unknown> = {
      id: "fr_w5_bridge",
      vendor_id: "vnd_w5_other",
      ...VALID_FIXED,
      title: "حداثة الجسر",
      title_norm: "حداثة الجسر",
      ...stateColumns("published", 26, 26),
    };
    const names = Object.keys(row);
    await db
      .prepare(`INSERT INTO mk_listing (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
      .bind(...names.map(name => row[name]))
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES ('fr_w5_bridge', 311)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('fr_w5_bridge', 'med_w5_1', 0, 'cover')",
      )
      .run();
    const vendor = await db
      .prepare("SELECT identity_id FROM mk_vendor WHERE id = 'vnd_w5_other'")
      .first<{ identity_id: string }>();
    const notices: FreshnessNotice[] = [];
    const summary = await processMarketFreshness(db, NOW, notice => notices.push(notice));
    expect(summary.day25Reminders).toBe(1);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.identityId).toBe(vendor!.identity_id);
    expect(notices[0]!.kind).toBe("listing_freshness_reminder");
    expect(notices[0]!.stage).toBe("day25");
    expect(notices[0]!.title).toBe("حداثة الجسر");
    /* الحمولة من نصوص الكتالوج الحالي حرفيًا (mk.notif.fresh_day25) ووجهة الصف نفسها. */
    const payload = freshnessPushPayloadOf(notices[0]!);
    expect(payload.title).toBe("سوق Micro");
    expect(payload.body).toBe("أكّد توفر حداثة الجسر ليبقى ظاهراً.");
    expect(payload.url).toBe("/market/vendor?tab=published");
    expect(payload.tag).toBe("micro-market");
    /* لا جسر ثانية: التشغيل المكرر لا يدرج ولا يستدعي (idempotent). */
    const again: FreshnessNotice[] = [];
    await processMarketFreshness(db, NOW + 1000, notice => again.push(notice));
    expect(again).toHaveLength(0);
  });

  it("الثقة §17.3: ترقية بعد ثلاث مقبولات بلا بلاغ، ورجوع عند البلاغ المُثبت", async () => {
    const db = await rawDb(worker);
    /* الموثوق بالفعل لا يتغير ولا يكرر تنبيهاً. */
    const stable = await recomputeTrust(db, "vnd_w5_tr", NOW);
    expect(stable.trustLevel).toBe("trusted");
    expect(stable.promoted).toBe(false);
    /* القاعدة النقية. */
    expect(isTrustedVendor(3, 0)).toBe(true);
    expect(isTrustedVendor(2, 0)).toBe(false);
    expect(isTrustedVendor(3, 1)).toBe(false);
    /* مورد جديد بإعلاناته المقبولة (published_at قائم) ≥ 3 → ترقية وتنبيه 9.1. */
    const promoted = await recomputeTrust(db, "vnd_w5", NOW);
    expect(promoted.trustLevel).toBe("trusted");
    expect(promoted.promoted).toBe(true);
    const vendorRow = await db
      .prepare("SELECT trust_level FROM mk_vendor WHERE id = 'vnd_w5'")
      .first<{ trust_level: string }>();
    expect(vendorRow!.trust_level).toBe("trusted");
    const promoCount = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_notification WHERE kind = 'attention_promotion'")
      .first<{ n: number }>();
    expect(promoCount!.n).toBe(1);
    /* إعادة الحساب مستقرة بلا تكرار. */
    const again = await recomputeTrust(db, "vnd_w5", NOW);
    expect(again.changed).toBe(false);
    const promoCount2 = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_notification WHERE kind = 'attention_promotion'")
      .first<{ n: number }>();
    expect(promoCount2!.n).toBe(1);
    /* بلاغ مُثبت في آخر 90 يوماً → رجوع إلى جديد. */
    await db
      .prepare(
        "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, status, decided_by, decided_at, created_at) " +
          `SELECT id, 'lst_w5_pub', 'fraud', 'action_taken', 'test', ${NOW}, ${NOW} FROM network_identity WHERE email = 'w5-other@example.test'`,
      )
      .run();
    const demoted = await recomputeTrust(db, "vnd_w5", NOW);
    expect(demoted.trustLevel).toBe("new");
    expect(demoted.promoted).toBe(false);
  });

  it("سوق-74: حدّا الثقة من mk_settings — تغيير المقبولات إلى 2 يرقّي عند إعلانين", async () => {
    const db = await rawDb(worker);
    /* مورد جديد بإعلانين مقبولين فقط — الحد المسجل 3 فلا ترقية. */
    const trustSession = await signInAs(worker, { sub: "w5-trust74", email: "w5-trust74@example.test" });
    void trustSession;
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
          "SELECT 'vnd_w5_74', id, 'مورد حد الثقة', 'shop', 't1', 'none', 'new', 1, 1 FROM network_identity WHERE email = 'w5-trust74@example.test'",
      )
      .run();
    for (const id of ["lst_w5_74a", "lst_w5_74b"]) {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, updated_at, created_at) " +
            `VALUES (?, 'vnd_w5_74', 'إعلان ثقة ${id}', 'إعلان ثقة ${id}', 1, 'published', 'fixed', '0.900', 'حبة', ${NOW}, 1, 1)`,
        )
        .bind(id)
        .run();
    }
    const before = await recomputeTrust(db, "vnd_w5_74", NOW);
    expect(before.trustLevel).toBe("new");
    /* سوق-74: الحد يُقرأ من الإعدادات — تغييره إلى 2 يرقّي المورد نفسه
     * عند إعلانيه المقبولين. */
    await db
      .prepare("UPDATE mk_settings SET value = '2'::jsonb WHERE key = 'market.trust.accepted_listings'")
      .run();
    const after = await recomputeTrust(db, "vnd_w5_74", NOW);
    expect(after.trustLevel).toBe("trusted");
    expect(after.promoted).toBe(true);
    /* إعادة الحد إلى 3: القاعدة تُعاد حسابها — المورد يرجع جديداً (لا بلاغ
     * هنا، إعادة حساب صادقة للقاعدة الحالية). */
    await db
      .prepare("UPDATE mk_settings SET value = '3'::jsonb WHERE key = 'market.trust.accepted_listings'")
      .run();
    const restored = await recomputeTrust(db, "vnd_w5_74", NOW);
    expect(restored.trustLevel).toBe("new");
  });


  it("سوق-79: مسودة بلا مدينة — المورد يفتحها وغير المالك 404 (لا يضيع الصف)", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, updated_at, created_at) " +
          "VALUES ('lst_w5_nocity', 'vnd_w5', 'مسودة بلا مدينة', 'مسودة بلا مدينة', NULL, 'draft', 'fixed', '1.000', 'حبة', 1, 1)",
      )
      .run();
    /* المالك يفتح مسودته بلا مدينة — 200 والمدينة غائبة لا «null». */
    const own = await apiGet(worker, vendorCookie, "/api/market/v2/listing/lst_w5_nocity/owner");
    expect(own.status).toBe(200);
    const ownBody = (await own.json()) as { listing: { cityName: string | null } };
    expect(ownBody.listing.cityName).toBeNull();
    /* غير المالك — 403 كما كان، والمسودة للعام 410 (قواعد الظهور العام لا
     * تتغير بالبند — التغيير أن الصف لا يضيع بغياب المدينة). */
    const stranger = await apiGet(worker, otherCookie, "/api/market/v2/listing/lst_w5_nocity/owner");
    expect(stranger.status).toBe(403);
    const publicDraft = await apiGet(worker, vendorCookie, "/api/market/v2/listing/lst_w5_nocity");
    expect(publicDraft.status).toBe(410);
  });

  it("إحصاءات المالك 7/30 قائمة من الموجة 3 عبر عرض المالك", async () => {
    const response = await apiGet(worker, vendorCookie, "/api/market/v2/listing/lst_w5_pub/owner");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { stats: { days7: unknown; days30: unknown } };
    expect(body.stats.days30).toBeDefined();
    expect(body.stats.days7).toBeDefined();
    void vendorIdentityId;
    void otherIdentityId;
  });
});
