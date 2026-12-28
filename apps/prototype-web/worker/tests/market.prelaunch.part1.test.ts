/**
 * سوق Micro v2 — أمر ما قبل الإطلاق، الجزء 1 (تجاوزات المراجعة) على العامل
 * الحقيقي (PostgreSQL): SYS-60 (الإيقاف من المورد نسخة خاصة لا كتابة حيّة،
 * والاستئناف بمحتوى متغيّر يمر بالمراجعة، وفشل وسط الاستبدال لا يترك
 * تغييرًا جزئيًا)، SYS-61/68 (كل مسار كتابة مورد على الموقوف إداريًا مرفوض
 * خادميًا برسالة listing_admin_suspended، وفك الإيقاف لا ينشر رقمًا غير
 * متحقق)، §14.3 (الرقم الجديد غير المتحقق يُسجَّل طلب تعديل ولا يظهر قبل
 * تحققه، وكشف الرقم يعيد آخر رقم متحقق فقط)، سباق الاستئناف (1.4) وسباق
 * حد الإعلانات (1.5)، وقرار البلاغ/رفض النسخة يعيدان حساب الثقة (1.6 —
 * SYS-01/62/67).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let vendorCookie: string;
let trustedCookie: string;
let buyerCookie: string;
let adminCookie: string;
let vendorIdentityId: string;
let buyerIdentityId: string;

const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;

const VALID_FIXED = {
  title: "أشرطة لاصقة للتغليف 5سم",
  title_norm: "أشرطة لاصقة للتغليف 5سم",
  description: "أشرطة لاصقة قوية بعرض 5 سم، لفات طويلة.",
  description_norm: "أشرطة لاصقة قوية",
  category_id: 10,
  subcategory_id: 11,
  kind: "product",
  condition: "new",
  price_mode: "fixed",
  price: "3.500",
  unit: "roll",
  min_qty: "2",
  multiplier: "1",
  availability: "available",
  city_id: 1,
  area_id: 101,
  delivery_mode: "deliver",
  deliver_city_ids: "{1}",
  serves_city_ids: null,
  payment_methods: "{cash}",
  contact_phone: "0770000000",
  whatsapp_mode: "none",
  whatsapp_phone: null,
  preferred_channel: "call",
  contact_hours: '{"always":true,"days":null,"from":null,"to":null}',
};

async function listingRow(id: string) {
  const db = await rawDb(worker);
  const row = await db
    .prepare(
      "SELECT id, status, revision_status, revision_copy, title, contact_phone, admin_reason, rejection_reason, published_at " +
        "FROM mk_listing WHERE id = ?",
    )
    .bind(id)
    .first<{
      status: string;
      revision_status: string;
      revision_copy: string | null;
      rejection_reason: string | null;
      title: string | null;
      contact_phone: string | null;
      admin_reason: string | null;
      published_at: number | null;
    }>();
  if (row === null) throw new Error(`listing ${id} not found`);
  return row;
}

async function vendorTrustOf(vendorId: string) {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT trust_level FROM mk_vendor WHERE id = ?")
    .bind(vendorId)
    .first<{ trust_level: "new" | "trusted" }>();
  return row!.trust_level;
}

async function vendorPhoneRows(vendorId: string) {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT phone, verified_at, verified_by FROM mk_vendor_phone WHERE vendor_id = ?")
    .bind(vendorId)
    .all<{ phone: string; verified_at: number | null; verified_by: string | null }>();
  return rows.results;
}

beforeAll(async () => {
  worker = await startWorker();
  const vendor = await signInAs(worker, { sub: "pl1-vendor", email: "pl1-vendor@example.test" });
  const trusted = await signInAs(worker, { sub: "pl1-trusted", email: "pl1-trusted@example.test" });
  const buyer = await signInAs(worker, { sub: "pl1-buyer", email: "pl1-buyer@example.test" });
  const admin = await signInAs(worker, { sub: "pl1-admin", email: "pl1-admin@example.test" });
  vendorCookie = vendor.cookieHeader;
  trustedCookie = trusted.cookieHeader;
  buyerCookie = buyer.cookieHeader;
  adminCookie = admin.cookieHeader;
  const db = await rawDb(worker);
  const identityOf = async (email: string): Promise<string> => {
    const row = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    return row!.id;
  };
  vendorIdentityId = await identityOf("pl1-vendor@example.test");
  buyerIdentityId = await identityOf("pl1-buyer@example.test");
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'pl1-admin@example.test'",
    )
    .run();
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    /* سوق-74: حدّا الثقة — قرار القبول يقرؤهما. */
    ["market.trust.accepted_listings", "3"],
    ["market.trust.no_proven_report_days", "90"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
    ["market.active_listings_limit", "3"],
  ] as const) {
    await db.prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?)").bind(key, value).run();
  }
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  await db.prepare("INSERT INTO mk_area (id, city_id, name_ar, sort) VALUES (101, 1, 'خلدا', 1)").run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'أشرطة وأكياس', NULL, NULL, 'product', true, 1)",
    )
    .run();
  await db.prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (1, 10, 'المادة', 1)").run();
  await db
    .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (311, 1, 'بلاستيك', 1)")
    .run();
  await db
    .prepare(
      /* سوق-24 (أمر market-part1، مراجعة PR #477): الإنشاء يرفض موردًا بلا
       * موافقة على إصدار الشروط الحالي — البذرة توافقت (terms_version). */
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, terms_version, created_at, updated_at) VALUES " +
        "('vnd_pl1', ?, 'مؤسسة الإطلاق', 'manufacturer', 'none', 'new', '2026-12-16', 1, 1), " +
        "('vnd_pl1_tr', ?, 'مورد موثوق للإطلاق', 'shop', 'verified', 'trusted', '2026-12-16', 1, 1)",
    )
    .bind(vendorIdentityId, await identityOf("pl1-trusted@example.test"))
    .run();
  await db
    .prepare(
      "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
        "('med_pl1_1', 'r2/med_pl1_1', ?, 'market_listing_media', 'image/jpeg', 4, 'approved', 1), " +
        "('med_pl1_2', 'r2/med_pl1_2', ?, 'market_listing_media', 'image/jpeg', 4, 'approved', 1)",
    )
    .bind(vendorIdentityId, vendorIdentityId)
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
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, 'med_pl1_1', 0, 'cover')",
      )
      .bind(id)
      .run();
  };
  const stateColumns = (status: string, anchorDays: number, extra: Record<string, unknown> = {}) => ({
    status,
    published_at: ["published", "needs_confirm", "hidden", "paused", "admin_suspended"].includes(status)
      ? NOW - anchorDays * DAY
      : null,
    last_confirmed_at: null,
    updated_at: NOW - 60_000,
    created_at: NOW - 120 * DAY,
    rejection_reason: null,
    admin_reason: null,
    ...extra,
  });

  /* مورد جديد: إعلان موقوف من المورد (بمحتوى كامل صالح) — قلب SYS-60. */
  await insertListing(
    "lst_pl1_paused",
    "vnd_pl1",
    { ...VALID_FIXED, contact_phone: "0770000000" },
    stateColumns("paused", 2),
  );
  /* إعلان منشور للمورد نفسه — لكشف الرقم وسباق الإيقاف. */
  await insertListing(
    "lst_pl1_pub",
    "vnd_pl1",
    { ...VALID_FIXED, title: "إعلان منشور للفحص", title_norm: "إعلان منشور للفحص" },
    stateColumns("published", 2),
  );
  /* إعلان موقوف إداريًا — قلب SYS-61/68. */
  await insertListing(
    "lst_pl1_admin",
    "vnd_pl1",
    { ...VALID_FIXED, title: "إعلان موقوف إداريًا", title_norm: "إعلان موقوف إداريًا" },
    stateColumns("admin_suspended", 2, { admin_reason: "بلاغ مُثبت" }),
  );
  /* مسودتان للمورد الموثوق عند الحد — سباق 1.5. */
  await insertListing(
    "lst_pl1_tr_d1",
    "vnd_pl1_tr",
    { ...VALID_FIXED, title: "مسودة موثوق 1", title_norm: "مسودة موثوق 1" },
    stateColumns("draft", 2),
  );
  await insertListing(
    "lst_pl1_tr_d2",
    "vnd_pl1_tr",
    { ...VALID_FIXED, title: "مسودة موثوق 2", title_norm: "مسودة موثوق 2" },
    stateColumns("draft", 2),
  );
  /* فعال واحد للمورد الموثوق (الحد 3): إرسالان متزامنان → واحد ينجح. */
  await insertListing(
    "lst_pl1_tr_pub",
    "vnd_pl1_tr",
    { ...VALID_FIXED, title: "منشور للمورد الموثوق", title_norm: "منشور للمورد الموثوق" },
    stateColumns("published", 2),
  );
});

afterAll(async () => {
  if (worker !== undefined) await worker.close();
});

describe("1.1 SYS-60 — الإيقاف من المورد نسخة خاصة لا كتابة حيّة", () => {
  it("حفظ أثناء paused يكتب اللقطة وحدها: الأعمدة والأبناء لا يمسّها", async () => {
    const save = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_pl1_paused", {
      title: "عنوان معدّل أثناء الإيقاف",
      price: "9.999",
      contactPhone: "0770000001",
      tiers: [],
    });
    expect(save.status).toBe(200);
    const row = await listingRow("lst_pl1_paused");
    /* العام (الأعمدة الحيّة) كما كان — لا كتابة حيّة أثناء الإيقاف. */
    expect(row.title).toBe(VALID_FIXED.title);
    expect(row.contact_phone).toBe("0770000000");
    const revision = JSON.parse(row.revision_copy ?? "{}") as Record<string, unknown>;
    expect(revision.title).toBe("عنوان معدّل أثناء الإيقاف");
    expect(revision.price).toBe("9.999");
    expect(revision.tiers).toEqual([]);
    /* الأبناء الأحياء لم يُمسّوا (لم يكن للإعلان شرائح أصلًا — قيمة الخاصية باقية). */
    const db = await rawDb(worker);
    const property = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_property_value WHERE listing_id = 'lst_pl1_paused'")
      .first<{ n: number }>();
    expect(Number(property!.n)).toBe(1);
  });

  it("الرقم في حفظ الإيقاف يُسجَّل طلب تعديل رقم بلا تحقق (§14.3)", async () => {
    const phones = await vendorPhoneRows("vnd_pl1");
    const newPhone = phones.find(entry => entry.phone === "0770000001");
    expect(newPhone).toBeDefined();
    expect(newPhone!.verified_at).toBeNull();
  });

  it("الاستئناف بعد تعديل يمر بالمراجعة (لا نشر مباشر للمحتوى المعدّل)", async () => {
    const restore = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_paused/restore",
      {},
    );
    expect(restore.status).toBe(200);
    const body = (await restore.json()) as { status: string; routedToReview?: boolean };
    /* مورد جديد ← المراجعة العادية: pending لا published. */
    expect(body.status).toBe("pending");
    expect(body.routedToReview).toBe(true);
    const row = await listingRow("lst_pl1_paused");
    expect(row.status).toBe("pending");
    /* المحتوى المعدّل طُبّق على الأعمدة داخل المعاملة (ما ستراه المراجعة). */
    expect(row.title).toBe("عنوان معدّل أثناء الإيقاف");
    expect(row.revision_copy).toBeNull();
  });

  it("فشل وسط الاستبدال لا يترك تغييرًا جزئيًا (وسيط معلق مفقود = معاملة واحدة)", async () => {
    /* بذرة: إعلان paused بلقطة فيها وسيط معلّق غير موجود — الفشل يقع وسط
     * استبدال الوسائط داخل المعاملة (FK على media_object). */
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, multiplier, status, revision_copy, created_at, updated_at) " +
          "VALUES ('lst_pl1_atomic', 'vnd_pl1', 1, 'paused', ?, ?, ?)",
      )
      .bind(
        JSON.stringify({ title: "فشل ذري", pending_media_ids: ["med_nonexistent"] }),
        NOW - 2 * DAY,
        NOW - 60_000,
      )
      .run();
    const restore = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_atomic/restore",
      {},
    );
    expect(restore.status).toBeGreaterThanOrEqual(400);
    const row = await listingRow("lst_pl1_atomic");
    /* لا تغيير جزئي: الحالة والإعلان كما كانا واللقطـة باقية. */
    expect(row.status).toBe("paused");
    expect(row.revision_copy).not.toBeNull();
    const media = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_media WHERE listing_id = 'lst_pl1_atomic'")
      .first<{ n: number }>();
    expect(Number(media!.n)).toBe(0);
  });
});

describe("1.2 SYS-61/68 — الموقوف إداريًا مغلق خادميًا في كل مسار كتابة", () => {
  it("كل مسار كتابة مورد يُرفض بـ409 listing_admin_suspended ولا صف جديد", async () => {
    const db = await rawDb(worker);
    const mediaBefore = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_media WHERE listing_id = 'lst_pl1_admin'")
      .first<{ n: number }>();
    const save = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_pl1_admin", {
      title: "محاولة تعديل موقوف",
    });
    expect(save.status).toBe(409);
    expect(((await save.json()) as { error: { code: string } }).error.code).toBe("listing_admin_suspended");
    const attach = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_pl1_admin/media", {
      mediaId: "med_pl1_2",
    });
    expect(attach.status).toBe(409);
    const remove = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_pl1_admin/media", {
      remove: "med_pl1_1",
    });
    expect(remove.status).toBe(409);
    const reorder = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/media",
      { order: ["med_pl1_1"] },
    );
    expect(reorder.status).toBe(409);
    const submit = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/submit",
      {},
    );
    expect(submit.status).toBe(409);
    expect(((await submit.json()) as { error: { code: string } }).error.code).toBe("listing_admin_suspended");
    const withdraw = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/withdraw",
      {},
    );
    expect(withdraw.status).toBe(409);
    const restore = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/restore",
      {},
    );
    expect(restore.status).toBe(409);
    const republish = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/republish",
      {},
    );
    expect(republish.status).toBeGreaterThanOrEqual(400);
    const confirm = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/confirm",
      {},
    );
    expect(confirm.status).toBeGreaterThanOrEqual(400);
    const pause = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/pause",
      {},
    );
    expect(pause.status).toBeGreaterThanOrEqual(400);
    const quick = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/quick-update",
      { price: "1.000" },
    );
    expect(quick.status).toBe(409);
    expect(((await quick.json()) as { error: { code: string } }).error.code).toBe("listing_admin_suspended");
    const del = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_admin/delete",
      {},
    );
    expect(del.status).toBe(409);
    /* لا وسائط جديدة ولا تغيير حالة. */
    const mediaAfter = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_media WHERE listing_id = 'lst_pl1_admin'")
      .first<{ n: number }>();
    expect(Number(mediaAfter!.n)).toBe(Number(mediaBefore!.n));
    expect((await listingRow("lst_pl1_admin")).status).toBe("admin_suspended");
  });

  it("فك الإيقاف: المحتوى لم يتغير ورقمه متحقق → يعود منشورًا كما كان", async () => {
    /* سجّل رقم الإعلان الموقوف إداريًا وحقّقه (قرار مدير سابق بالاتصال). */
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) " +
          "VALUES ('vnd_pl1', '0770000000', 1, 'admin-x', 1) ON CONFLICT (vendor_id, phone) DO UPDATE SET verified_at = 1",
      )
      .run();
    const unsuspend = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_pl1_admin/unsuspend",
      {},
    );
    expect(unsuspend.status).toBe(200);
    expect(((await unsuspend.json()) as { status: string }).status).toBe("published");
    const row = await listingRow("lst_pl1_admin");
    expect(row.status).toBe("published");
    expect(row.admin_reason).toBeNull();
  });

  it("فك الإيقاف مع رقم غير متحقق في الأعمدة → مراجعة (pending) لا نشر", async () => {
    const db = await rawDb(worker);
    /* موقوف إداريًا ورقم أعمدته غير مسجّل متحققًا. */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, multiplier, status, admin_reason, contact_phone, whatsapp_mode, " +
          "preferred_channel, price_mode, kind, category_id, subcategory_id, unit, min_qty, city_id, area_id, " +
          "delivery_mode, payment_methods, availability, created_at, updated_at, published_at) " +
          "VALUES ('lst_pl1_admin2', 'vnd_pl1', 1, 'admin_suspended', 'سبب', '0799999999', 'none', 'call', " +
          "'fixed', 'product', 10, 11, 'roll', '2', 1, 101, 'deliver', '{cash}', 'available', ?, ?, ?)",
      )
      .bind(NOW - 5 * DAY, NOW - DAY, NOW - 5 * DAY)
      .run();
    const unsuspend = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_pl1_admin2/unsuspend",
      {},
    );
    expect(unsuspend.status).toBe(200);
    expect(((await unsuspend.json()) as { status: string }).status).toBe("pending");
    /* الرقم سُجّل طلب تعديل (غير متحقق) — يُحسم عند قبول المراجعة (§14.3). */
    const phones = await vendorPhoneRows("vnd_pl1");
    expect(phones.find(entry => entry.phone === "0799999999" && entry.verified_at === null)).toBeDefined();
  });
});

describe("1.3 §14.3 — كشف الرقم يعيد آخر رقم متحقق فقط", () => {
  it("إعلان منشور برقم غير متحقق في الأعمدة: الكشف يعيد المتحقق", async () => {
    const db = await rawDb(worker);
    /* 0770000000 متحقق للمورد (بذرة الاختبار السابقة) — ضع في الأعمدة رقمًا
     * آخر غير متحقق (نشر موثوق فوري نظريًا) ثم اكشف. */
    await db.prepare("UPDATE mk_listing SET contact_phone = '0788888888' WHERE id = 'lst_pl1_pub'").run();
    const contact = await apiPost(worker, buyerCookie, "/api/market/v2/listing/lst_pl1_pub/contact", {
      channel: "call",
    });
    expect(contact.status).toBe(200);
    const body = (await contact.json()) as { phone: string };
    expect(body.phone).toBe("0770000000");
    expect(body.phone).not.toBe("0788888888");
  });
});

describe("1.4 سباق الاستئناف — لا نشر فوق إيقاف إداري وقع تحت الطلب", () => {
  it("قراءة paused ثم إيقاف إداري (تداخل مصمم) → الاستئناف 409 والحالة admin_suspended", async () => {
    const db = await rawDb(worker);
    /* الإعلان صار paused (بذرة)؛ «الإيقاف الإداري» يقع بين قراءة الاستئناف
     * وكتابته — يُحاكى بقلب الحالة مباشرة ثم طلب الاستئناف: الجملة المقيّدة
     * (AND status = 'paused') لا تنفّذ فوق قرار الإدارة. */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, multiplier, status, contact_phone, whatsapp_mode, preferred_channel, " +
          "price_mode, kind, category_id, subcategory_id, unit, min_qty, city_id, area_id, delivery_mode, " +
          "payment_methods, availability, created_at, updated_at, published_at) " +
          "VALUES ('lst_pl1_race', 'vnd_pl1', 1, 'paused', '0770000000', 'none', 'call', 'fixed', 'product', " +
          "10, 11, 'roll', '2', 1, 101, 'deliver', '{cash}', 'available', ?, ?, ?)",
      )
      .bind(NOW - 6 * DAY, NOW - DAY, NOW - 5 * DAY)
      .run();
    await db
      .prepare(
        "UPDATE mk_listing SET status = 'admin_suspended', admin_reason = 'تداخل مصمم' WHERE id = 'lst_pl1_race'",
      )
      .run();
    const restore = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_pl1_race/restore",
      {},
    );
    expect(restore.status).toBe(409);
    expect(((await restore.json()) as { error: { code: string } }).error.code).toBe(
      "listing_admin_suspended",
    );
    const row = await listingRow("lst_pl1_race");
    expect(row.status).toBe("admin_suspended");
  });
});

describe("1.5 سباق حد الإعلانات — طلبان متزامنان عند الحد → واحد ينجح", () => {
  it("إرسالان متزامنين للمورد الموثوق عند الحد: نجاح واحد و409 للآخر", async () => {
    /* الحد 3؛ للمورد الموثوق منشور واحد فعال — إرسالان متزامنان لمسودتين:
     * الأول يرفع الفعالة إلى 2 والثاني إلى 3... كلاهما تحت الحد؟ لا: الحد 3
     * يسمح بالثلاثة. البذرة تشغيلية هنا للنمط: الحد يُضبط إلى 2 ليمسك السباق. */
    const db = await rawDb(worker);
    await db.prepare("UPDATE mk_settings SET value = '2' WHERE key = 'market.active_listings_limit'").run();
    const [first, second] = await Promise.all([
      apiPost(worker, trustedCookie, "/api/market/v2/vendor/listings/lst_pl1_tr_d1/submit", {}),
      apiPost(worker, trustedCookie, "/api/market/v2/vendor/listings/lst_pl1_tr_d2/submit", {}),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
    const failed = first.status === 409 ? first : second;
    expect(((await failed.json()) as { error: { code: string } }).error.code).toBe("listing_limit_reached");
    /* الفعالة (منشور قائم + المسودة الناجحة) = 2 لا 3. */
    const active = await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM mk_listing WHERE vendor_id = 'vnd_pl1_tr' " +
          "AND status IN ('published', 'pending', 'needs_confirm')",
      )
      .first<{ n: number }>();
    expect(Number(active!.n)).toBe(2);
    await db.prepare("UPDATE mk_settings SET value = '3' WHERE key = 'market.active_listings_limit'").run();
  });
});

describe("1.6 SYS-01/62/67 — قرار البلاغ ورفض النسخة يعيدان حساب الثقة", () => {
  it("قرار بلاغ action_taken يخفض المورد الموثوق إلى جديد في المعاملة نفسها", async () => {
    const db = await rawDb(worker);
    /* الموثوق صار موثوقًا (منشور + بذرة مقبولات): 3 مقبولات بلا بلاغات. */
    for (const [id, title] of [
      ["lst_pl1_tr_a", "مقبول 1"],
      ["lst_pl1_tr_b", "مقبول 2"],
      ["lst_pl1_tr_c", "مقبول 3"],
    ] as const) {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, multiplier, status, title, title_norm, published_at, created_at, updated_at) " +
            "VALUES (?, 'vnd_pl1_tr', 1, 'published', ?, ?, ?, ?, ?)",
        )
        .bind(id, title, title, NOW - 30 * DAY, NOW - 60 * DAY, NOW - 30 * DAY)
        .run();
    }
    expect(await vendorTrustOf("vnd_pl1_tr")).toBe("trusted");
    const report = await db
      .prepare(
        "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, status, created_at) " +
          "VALUES (?, 'lst_pl1_tr_pub', 'spam', 'open', ?) RETURNING id",
      )
      .bind(buyerIdentityId, NOW - 3_600_000)
      .first<{ id: number }>();
    const decision = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/reports/${report!.id}/decision`,
      { result: "action_taken", note: "محتوى مخالف — أوقفناه" },
    );
    expect(decision.status).toBe(200);
    /* البلاغ محسوم والثقة خُفّضت معًا (SYS-01). */
    expect(await vendorTrustOf("vnd_pl1_tr")).toBe("new");
    const decided = await db
      .prepare("SELECT status FROM mk_report WHERE id = ?")
      .bind(report!.id)
      .first<{ status: string }>();
    expect(decided!.status).toBe("action_taken");
  });

  it("رفض النسخة المعدّلة (المراجعة اللاحقة) يخفض الموثوق إلى جديد (SYS-62)", async () => {
    const db = await rawDb(worker);
    /* ارفع المورد إلى موثوق مجددًا (البذرة أعلاه مقبولاتها قائمة — بلاغ
     * الساعة الأخيرة هو النافر؛ بذرة نظيفة مورد آخر موثوق بلا بلاغات). */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, multiplier, status, title, title_norm, revision_status, " +
          "revision_copy, published_at, created_at, updated_at) VALUES " +
          "('lst_pl1_rev', 'vnd_pl1_tr', 1, 'published', 'نسخة معدّلة تُرفض', 'نسخة معدّلة تُرفض', 'pending', " +
          `'{"title":"نسخة معدّلة تُرفض"}', ?, ?, ?)`,
      )
      .bind(NOW - 10 * DAY, NOW - 40 * DAY, NOW - DAY)
      .run();
    await db.prepare("UPDATE mk_vendor SET trust_level = 'trusted' WHERE id = 'vnd_pl1_tr'").run();
    const reject = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_pl1_rev/decision", {
      decision: "reject",
      reason: "المحتوى المعدّل مخالف — يُرفض",
    });
    expect(reject.status).toBe(200);
    expect(await vendorTrustOf("vnd_pl1_tr")).toBe("new");
    const row = await listingRow("lst_pl1_rev");
    expect(row.revision_status).toBe("none");
    /* سوق-16 (أمر market-part1): رفض النسخة يُبقي اللقطة (يفتحها "عدّل" في
     * المحرر) ويخزن السبب — كان يمسح revision_copy فيضيع عمل المورد. */
    expect(row.revision_copy).not.toBeNull();
    expect(row.rejection_reason).toBe("المحتوى المعدّل مخالف — يُرفض");
    expect(row.status).toBe("published");
  });

  it("عدّ المقبولات في تفاصيل الإدارة يستثني الموقوف إداريًا (SYS-67)", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, multiplier, status, title, title_norm, city_id, subcategory_id, published_at, created_at, updated_at) " +
          "VALUES ('lst_pl1_tr_susp', 'vnd_pl1_tr', 1, 'admin_suspended', 'موقوف إداريًا', 'موقوف إداريًا', 1, 11, ?, ?, ?)",
      )
      .bind(NOW - 20 * DAY, NOW - 50 * DAY, NOW - 10 * DAY)
      .run();
    const detail = await apiGet(worker, adminCookie, "/api/admin/market-v2/listings/lst_pl1_tr_susp");
    expect(detail.status).toBe(200);
    const body = (await detail.json()) as { vendor: { acceptedListings: number } };
    const dbCount = await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM mk_listing WHERE vendor_id = 'vnd_pl1_tr' " +
          "AND status NOT IN ('deleted', 'admin_suspended') AND published_at IS NOT NULL",
      )
      .first<{ n: number }>();
    expect(body.vendor.acceptedListings).toBe(Number(dbCount!.n));
  });
});
