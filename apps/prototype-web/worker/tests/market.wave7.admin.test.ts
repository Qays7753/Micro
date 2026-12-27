/**
 * سوق Micro v2 — الموجة 7 (أمر docs/market/orders/wave-7.md الخطوة 4):
 * اختبارات نقاط الإدارة على العامل الحقيقي — القوائم والقرار والإيقاف:
 * عدّادات GET /queue الثلاثة، والقوائم الثلاث بالبطاقة المصغرة ووسم
 * «نسخة معدلة»، والتفاصيل الإدارية (عرض المشتري من منشئ الموجة 3 وبطاقة
 * المورد والرقمان مع وسم «رقم جديد لم يُتحقق» §14.3)، والقرار الثلاثي:
 * القبول من pending (published_at جديد + النص الحرفي 9.1 في
 * mk_notification + recomputeTrust — الترقية عند 3 مقبولة بإشعارها
 * «إعلاناتك الجديدة ستُنشر فوراً.»)، والقبول من نسخة معدلة (تطبيق
 * المحتوى المدمج ومسح اللقطة §17.4)، وneeds_edit/reject بالسبب
 * الإلزامي (8.3) بنصيهما الحرفيين، والقبول يرفض 409 phone_unverified
 * مع رقم جديد لم يتحقق حتى يؤكده المدير (phoneVerified يحقق الرقم)،
 * وidempotent 409 على الحالة المتوقعة، والإيقاف بسبب إلزامي (تنبيه
 * «أوقفت الإدارة إعلانك...» + الرجوع إلى «جديد» §17.3) وفكّه بلا تنبيه
 * جديد، والحماية على كل نقطة: غير المدير 403 admin_only وكل كتابة
 * مسجلة في سجل التدقيق.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const NOW = Date.now();
const DAY = 86_400_000;

interface QueueCounts {
  listings: number;
  reports: number;
  verification: number;
}

interface ListingDetailBody {
  listing: { title: string; listingNo: number; gallery: { mediaId: string; url: string }[] };
  vendor: { displayName: string; trustLevel: string; verifiedStatus: string; acceptedListings: number };
  contactPhone: { phone: string; newUnverified: boolean } | null;
  whatsappPhone: { phone: string; newUnverified: boolean } | null;
  status: string;
  revisionStatus: string;
}

let worker: WorkerInstance;
let adminCookie: string;
let vendorCookie: string;
let userCookie: string;
let vendorIdentityId: string;
let adminIdentityId: string;

async function notificationRows(workerInstance: WorkerInstance, identityId: string) {
  const db = await rawDb(workerInstance);
  const rows = await db
    .prepare(
      "SELECT kind, params, listing_id, dedupe_key FROM mk_notification WHERE identity_id = ? ORDER BY id",
    )
    .bind(identityId)
    .all<{ kind: string; params: unknown; listing_id: string | null; dedupe_key: string | null }>();
  /* JSONB يُرجَع نصاً في الاستعلام الخام — يُفكّ هنا (الاستهلاك كائن). */
  return rows.results.map(row => ({
    ...row,
    params: (typeof row.params === "string" ? JSON.parse(row.params) : row.params) as Record<string, unknown>,
  }));
}

async function listingRow(workerInstance: WorkerInstance, listingId: string) {
  const db = await rawDb(workerInstance);
  return db
    .prepare(
      "SELECT status, revision_status, revision_copy, rejection_reason, admin_reason, published_at, " +
        "last_confirmed_at, title, contact_phone, whatsapp_mode, whatsapp_phone, status_before_suspension " +
        "FROM mk_listing WHERE id = ?",
    )
    .bind(listingId)
    .first<{
      status: string;
      revision_status: string;
      revision_copy: string | null;
      rejection_reason: string | null;
      admin_reason: string | null;
      published_at: number | null;
      last_confirmed_at: number | null;
      title: string | null;
      contact_phone: string | null;
      whatsapp_mode: string | null;
      whatsapp_phone: string | null;
      status_before_suspension: string | null;
    }>();
}

beforeAll(async () => {
  worker = await startWorker();
  adminCookie = (await signInAs(worker, { sub: "w7-admin", email: "w7-admin@example.test" })).cookieHeader;
  vendorCookie = (await signInAs(worker, { sub: "w7-vendor", email: "w7-vendor@example.test" })).cookieHeader;
  userCookie = (await signInAs(worker, { sub: "w7-user", email: "w7-user@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  const identityOf = async (email: string): Promise<string> => {
    const row = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    return row!.id;
  };
  vendorIdentityId = await identityOf("w7-vendor@example.test");
  adminIdentityId = await identityOf("w7-admin@example.test");
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'w7-admin@example.test'",
    )
    .run();
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  /* الترحيل يبذر mk_settings لكن startWorker يجرد الجداول — تُعاد البذرة
   * الأربع هنا (نمط الموجة 3 نفسه؛ منشئ التفاصيل يقرأ نافذة المشاهدات). */
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    /* سوق-74: حدّا الثقة — قرار القبول يقرؤهما. */
    ["market.trust.accepted_listings", "3"],
    ["market.trust.no_proven_report_days", "90"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
  ] as const) {
    await db
      .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(key, value)
      .run();
  }
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, " +
        "verified_doc_type, verified_media_id, created_at, updated_at) " +
        "VALUES ('vnd_w7', ?, 'مؤسسة الموجة السابعة', 'shop', 'none', 'new', NULL, NULL, 1, 1)",
    )
    .bind(vendorIdentityId)
    .run();
  /* صورتان منشورتان قائمتان (عدد المقبولة 2) — القبول الثالث يرقّي (§17.3). */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
        "published_at, last_confirmed_at, updated_at, created_at) VALUES " +
        "('lst_w7_pub1', 'vnd_w7', 'مضخات موجة', 'مضخات موجة', 1, 'published', 'fixed', '9.000', 'kg', ?, ?, ?, ?)",
    )
    .bind(NOW - DAY, NOW - DAY, NOW - DAY, NOW - 2 * DAY)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
        "published_at, last_confirmed_at, updated_at, created_at) VALUES " +
        "('lst_w7_pub2', 'vnd_w7', 'مثبتات', 'مثبتات', 1, 'published', 'fixed', '4.000', 'kg', ?, ?, ?, ?)",
    )
    .bind(NOW - DAY, NOW - DAY, NOW - 2 * DAY, NOW - 3 * DAY)
    .run();
  /* قيد المراجعة برقم جديد لم يتحقق (§14.3): القبول يرفض حتى يؤكده المدير. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
        "contact_phone, whatsapp_mode, updated_at, created_at) VALUES " +
        "('lst_w7_phone', 'vnd_w7', 'خلاطات', 'خلاطات', 1, 'pending', 'fixed', '12.000', 'kg', '790000111', 'same', ?, ?)",
    )
    .bind(NOW - 3 * 3_600_000, NOW - 4 * 3_600_000)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) VALUES " +
        "('vnd_w7', '790000111', NULL, NULL, ?)",
    )
    .bind(NOW)
    .run();
  /* قيد المراجعة النظيف — مسار القبول الكامل. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
        "contact_phone, whatsapp_mode, updated_at, created_at) VALUES " +
        "('lst_w7_clean', 'vnd_w7', 'خيوط قطن', 'خيوط قطن', 1, 'pending', 'fixed', '2.000', 'kg', '790000222', 'same', ?, ?)",
    )
    .bind(NOW - 2 * 3_600_000, NOW - 3 * 3_600_000)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) VALUES " +
        "('vnd_w7', '790000222', 123, 'seed', ?)",
    )
    .bind(NOW)
    .run();
  /* منشور بنسخة معدلة معلّقة (§17.4) — القبول يطبّق المحتوى المدمج. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, description, city_id, status, revision_status, " +
        "revision_copy, price_mode, price, unit, contact_phone, whatsapp_mode, published_at, last_confirmed_at, " +
        "updated_at, created_at) VALUES ('lst_w7_rev', 'vnd_w7', 'مقابض قديمة', 'مقابض قديمة', 'الوصف القديم', 1, " +
        "'published', 'pending', ?, 'fixed', '3.000', 'kg', '790000333', 'same', ?, ?, ?, ?)",
    )
    .bind(
      JSON.stringify({ title: "مقابض محسّنة", description: "الوصف الجديد" }),
      NOW - DAY,
      NOW - DAY,
      NOW - 2 * 3_600_000,
      NOW - 5 * DAY,
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) VALUES " +
        "('vnd_w7', '790000333', 123, 'seed', ?)",
    )
    .bind(NOW)
    .run();
  /* قيدا مراجعة لneeds_edit وreject. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
        "contact_phone, whatsapp_mode, updated_at, created_at) VALUES " +
        "('lst_w7_edit', 'vnd_w7', 'فلاتر', 'فلاتر', 1, 'pending', 'fixed', '1.500', 'kg', '790000444', 'same', ?, ?)",
    )
    .bind(NOW - 5 * 3_600_000, NOW - 6 * 3_600_000)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
        "contact_phone, whatsapp_mode, updated_at, created_at) VALUES " +
        "('lst_w7_reject', 'vnd_w7', 'منظفات', 'منظفات', 1, 'pending', 'fixed', '6.000', 'kg', '790000555', 'same', ?, ?)",
    )
    .bind(NOW - 7 * 3_600_000, NOW - 8 * 3_600_000)
    .run();
});

afterAll(async () => {
  await worker.close();
});

describe("الموجة 7 — الخطوة 4: العدّادات والقوائم والتفاصيل", () => {
  it("سوق-79: مسودة بلا مدينة — الإدارة تفتحها 200 (LEFT JOIN لا يضيع الصف)", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, updated_at, created_at) " +
          "VALUES ('lst_w7_nocity', 'vnd_w7', 'مسودة إدارة بلا مدينة', 'مسودة إدارة بلا مدينة', NULL, 'draft', 'fixed', '2.000', 'حبة', 1, 1)",
      )
      .run();
    const detail = await apiGet(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_nocity");
    expect(detail.status).toBe(200);
    const body = (await detail.json()) as { listing: { cityName: string | null } };
    expect(body.listing.cityName).toBeNull();
  });

  it("GET /queue: العدّادات الثلاثة (المراجعة + النسخ، البلاغات، التوثيق)", async () => {
    const response = await apiGet(worker, adminCookie, "/api/admin/market-v2/queue");
    expect(response.status).toBe(200);
    const body = (await response.json()) as QueueCounts;
    expect(body.listings).toBe(5);
    expect(body.reports).toBe(0);
    expect(body.verification).toBe(0);
  });

  it("القوائم الثلاث: للمراجعة والنسخ المعدلة بوسمها والمنشورة ببحثها", async () => {
    const pending = (await (
      await apiGet(worker, adminCookie, "/api/admin/market-v2/listings?tab=pending")
    ).json()) as {
      items: { id: string; title: string; revisionStatus: string }[];
    };
    expect(pending.items.map(item => item.id).sort()).toEqual(
      ["lst_w7_clean", "lst_w7_edit", "lst_w7_phone", "lst_w7_reject"].sort(),
    );
    const revisions = (await (
      await apiGet(worker, adminCookie, "/api/admin/market-v2/listings?tab=revisions")
    ).json()) as {
      items: { id: string; revisionStatus: string }[];
    };
    expect(revisions.items.map(item => item.id)).toEqual(["lst_w7_rev"]);
    expect(revisions.items[0]!.revisionStatus).toBe("pending");
    const published = (await (
      await apiGet(worker, adminCookie, "/api/admin/market-v2/listings?tab=published&q=مضخات")
    ).json()) as {
      items: { id: string }[];
    };
    expect(published.items.map(item => item.id)).toEqual(["lst_w7_pub1"]);
  });

  it("GET /listings/:id: عرض المشتري وبطاقة المورد والرقمان بوسم «رقم جديد لم يُتحقق»", async () => {
    const response = await apiGet(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_phone");
    expect(response.status).toBe(200);
    const body = (await response.json()) as ListingDetailBody;
    expect(body.listing.title).toBe("خلاطات");
    expect(body.vendor.displayName).toBe("مؤسسة الموجة السابعة");
    expect(body.vendor.trustLevel).toBe("new");
    expect(body.vendor.verifiedStatus).toBe("none");
    expect(body.contactPhone).toEqual({ phone: "790000111", newUnverified: true });
    expect(body.status).toBe("pending");
  });
});

describe("الموجة 7 — الخطوة 4: القرار الثلاثي", () => {
  it("القبول يرفض 409 phone_unverified مع رقم جديد لم يتحقق؛ وphoneVerified يحقق الرقم ثم يقبل", async () => {
    const refused = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w7_phone/decision",
      {
        decision: "accept",
      },
    );
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "phone_unverified",
    );

    const accepted = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w7_phone/decision",
      {
        decision: "accept",
        phoneVerified: true,
      },
    );
    expect(accepted.status).toBe(200);
    const result = (await accepted.json()) as { phonesVerified: number; status: string };
    expect(result.phonesVerified).toBe(1);
    expect(result.status).toBe("published");
    const db = await rawDb(worker);
    const phone = await db
      .prepare(
        "SELECT verified_at, verified_by FROM mk_vendor_phone WHERE vendor_id = 'vnd_w7' AND phone = '790000111'",
      )
      .first<{ verified_at: number; verified_by: string }>();
    expect(phone!.verified_at).not.toBeNull();
    expect(phone!.verified_by).toBe(adminIdentityId);
    /* التنبيه الحرفي 9.1 للنشر. */
    const notifications = await notificationRows(worker, vendorIdentityId);
    expect(
      notifications.some(
        row =>
          row.kind === "moderation_decision" &&
          row.params?.decision === "published" &&
          row.params?.title === "خلاطات",
      ),
    ).toBe(true);
  });

  it("سوق-13: رقم جديد في نسخة معدلة — القبول بلا phoneVerified يُرفض 409 phone_unverified ثم يحقق ويطبّق", async () => {
    /* منشور برقم محقق، والنسخة المعلّقة تغيّر الرقم إلى جديد لم يتحقق —
     * الإرسال يسجّل الرقم في mk_vendor_phone بلا تحقق (نمط lst_w7_phone). */
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) VALUES " +
          "('vnd_w7', '790000999', NULL, NULL, ?)",
      )
      .bind(NOW)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, revision_status, " +
          "revision_copy, price_mode, price, unit, contact_phone, whatsapp_mode, published_at, " +
          "last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_w13_rev_phone', 'vnd_w7', 'مناديل ورقية', 'مناديل ورقية', 1, 'published', 'pending', ?, " +
          "'fixed', '5.000', 'kg', '790000333', 'same', ?, ?, ?, ?)",
      )
      .bind(
        JSON.stringify({ title: "مناديل محسّنة", contact_phone: "790000999" }),
        NOW - DAY,
        NOW - DAY,
        NOW - 3 * 3_600_000,
        NOW - 4 * DAY,
      )
      .run();

    const refused = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w13_rev_phone/decision",
      { decision: "accept" },
    );
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "phone_unverified",
    );
    /* لم يُطبَّق شيء — المنشور كما هو والنسخة معلّقة. */
    const mid = await listingRow(worker, "lst_w13_rev_phone");
    expect(mid!.status).toBe("published");
    expect(mid!.revision_status).toBe("pending");

    const accepted = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w13_rev_phone/decision",
      { decision: "accept", phoneVerified: true },
    );
    expect(accepted.status).toBe(200);
    const row = await listingRow(worker, "lst_w13_rev_phone");
    expect(row!.status).toBe("published");
    expect(row!.revision_status).toBe("none");
    expect(row!.title).toBe("مناديل محسّنة");
    expect(row!.contact_phone).toBe("790000999");
    const verified = await db
      .prepare("SELECT verified_at FROM mk_vendor_phone WHERE vendor_id = 'vnd_w7' AND phone = '790000999'")
      .first<{ verified_at: number | null }>();
    expect(verified!.verified_at).not.toBeNull();
    /* تنظيف أثر البند حتى لا يكسر عدّادات الاختبارات اللاحقة في الملف
     * نفسه (المقبولة، والتنبيهات، وسجل التدقيق — كلها مطابقة عددية) —
     * التنبيهات أولاً ثم الإعلان (قيد mk_notification_listing_id_fkey). */
    await db.prepare("DELETE FROM mk_notification WHERE listing_id = 'lst_w13_rev_phone'").run();
    await db.prepare("DELETE FROM mk_listing WHERE id = 'lst_w13_rev_phone'").run();
    await db.prepare("DELETE FROM network_audit_event WHERE object_id = 'lst_w13_rev_phone'").run();
    await db.prepare("DELETE FROM mk_vendor_phone WHERE vendor_id = 'vnd_w7' AND phone = '790000999'").run();
  });

  it("القبول من pending: published_at جديد والنص الحرفي والترقية بإشعارها عند الثالثة المقبولة", async () => {
    const accepted = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w7_clean/decision",
      {
        decision: "accept",
      },
    );
    expect(accepted.status).toBe(200);
    const row = await listingRow(worker, "lst_w7_clean");
    expect(row!.status).toBe("published");
    expect(row!.published_at).not.toBeNull();
    expect(row!.published_at!).toBeGreaterThan(NOW - DAY);
    expect(row!.last_confirmed_at).toBe(row!.published_at);
    /* المقبولة صارت ثلاثاً (pub1 وpub2 والآن clean) ← trusted + إشعار الترقية (§17.3). */
    const db = await rawDb(worker);
    const vendor = await db
      .prepare("SELECT trust_level FROM mk_vendor WHERE id = 'vnd_w7'")
      .first<{ trust_level: string }>();
    expect(vendor!.trust_level).toBe("trusted");
    const notifications = await notificationRows(worker, vendorIdentityId);
    expect(notifications.some(row => row.kind === "attention_promotion")).toBe(true);
    expect(
      notifications.filter(row => row.kind === "moderation_decision" && row.params?.decision === "published")
        .length,
    ).toBe(2);
  });

  it("القبول من نسخة معدلة: المحتوى المدمج يُطبَّق واللقطة تُمسى والنص الحرفي (§17.4)", async () => {
    const accepted = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_rev/decision", {
      decision: "accept",
    });
    expect(accepted.status).toBe(200);
    const row = await listingRow(worker, "lst_w7_rev");
    expect(row!.status).toBe("published");
    expect(row!.revision_status).toBe("none");
    expect(row!.revision_copy).toBeNull();
    expect(row!.title).toBe("مقابض محسّنة");
    expect(row!.rejection_reason).toBeNull();
    /* المنشور يبقى منشوراً — لا published_at جديداً (تأكيد توفر §17.2). */
    expect(row!.published_at).toBe(NOW - DAY);
    const notifications = await notificationRows(worker, vendorIdentityId);
    expect(
      notifications.some(
        row =>
          row.kind === "moderation_decision" &&
          row.params?.decision === "published" &&
          row.params?.title === "مقابض محسّنة",
      ),
    ).toBe(true);
  });

  it("needs_edit: السبب إلزامي؛ يُخزَّن والنص الحرفي؛ وidempotent 409 بعده", async () => {
    const missing = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_edit/decision", {
      decision: "needs_edit",
    });
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: { details: { field: string } } }).error.details.field).toBe(
      "reason",
    );

    const decided = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_edit/decision", {
      decision: "needs_edit",
      reason: "الصور غير واضحة",
    });
    expect(decided.status).toBe(200);
    const row = await listingRow(worker, "lst_w7_edit");
    expect(row!.status).toBe("needs_edit");
    expect(row!.rejection_reason).toBe("الصور غير واضحة");
    const notifications = await notificationRows(worker, vendorIdentityId);
    expect(
      notifications.some(
        row =>
          row.kind === "moderation_decision" &&
          row.params?.decision === "needs_edit" &&
          row.params?.title === "فلاتر",
      ),
    ).toBe(true);
    /* القرار مرة ثانية على الحالة الجديدة ← 409 بلا تغيير. */
    const again = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_edit/decision", {
      decision: "needs_edit",
      reason: "مرة ثانية",
    });
    expect(again.status).toBe(409);
    expect((await listingRow(worker, "lst_w7_edit"))!.rejection_reason).toBe("الصور غير واضحة");
  });

  it("reject: السبب إلزامي والنص الحرفي؛ وidempotent 409", async () => {
    const decided = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w7_reject/decision",
      {
        decision: "reject",
        reason: "خارج نطاق السوق",
      },
    );
    expect(decided.status).toBe(200);
    const row = await listingRow(worker, "lst_w7_reject");
    expect(row!.status).toBe("rejected");
    expect(row!.rejection_reason).toBe("خارج نطاق السوق");
    const notifications = await notificationRows(worker, vendorIdentityId);
    expect(
      notifications.some(
        row =>
          row.kind === "moderation_decision" &&
          row.params?.decision === "rejected" &&
          row.params?.title === "منظفات",
      ),
    ).toBe(true);
    const again = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_reject/decision", {
      decision: "reject",
      reason: "مرة أخرى",
    });
    expect(again.status).toBe(409);
  });
});

describe("الموجة 7 — الخطوة 4: الإيقاف وفكّه", () => {
  it("الإيقاف: السبب إلزامي؛ admin_suspended بالنص الحرفي؛ والرجوع إلى «جديد» عند هبوط المقبولة تحت الثلاثة (§17.3)", async () => {
    const missing = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w7_pub1/suspend",
      {},
    );
    expect(missing.status).toBe(400);

    /* المقبولة الآن خمس (pub1 وpub2 وphone وclean وrev): إيقافها واحداً
     * واحداً حتى الثالث يهبط تحتها إلى اثنتين ← الرجوع إلى «جديد». */
    const first = (await (
      await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_pub1/suspend", {
        reason: "بلاغ مؤكد",
      })
    ).json()) as { trust: string };
    expect(first.trust).toBe("trusted");
    const second = (await (
      await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_pub2/suspend", {
        reason: "سبب ثانٍ",
      })
    ).json()) as { trust: string };
    expect(second.trust).toBe("trusted");
    const third = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_clean/suspend", {
      reason: "سبب ثالث",
    });
    expect(third.status).toBe(200);
    expect(((await third.json()) as { trust: string }).trust).toBe("new");

    const row = await listingRow(worker, "lst_w7_pub1");
    expect(row!.status).toBe("admin_suspended");
    expect(row!.admin_reason).toBe("بلاغ مؤكد");
    const notifications = await notificationRows(worker, vendorIdentityId);
    expect(
      notifications.some(
        entry =>
          entry.kind === "moderation_decision" &&
          entry.params?.decision === "suspended" &&
          entry.params?.title === "مضخات موجة",
      ),
    ).toBe(true);
    /* idempotent: إيقاف موقوف ← 409. */
    const again = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w7_pub1/suspend", {
      reason: "مرة ثانية",
    });
    expect(again.status).toBe(409);
  });

  it("فكّ الإيقاف: يعيد published بلا تنبيه نصي جديد (أمر الخطوة 1)؛ وidempotent 409", async () => {
    const notificationsBefore = (await notificationRows(worker, vendorIdentityId)).length;
    const unsuspended = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w7_pub1/unsuspend",
      {},
    );
    expect(unsuspended.status).toBe(200);
    expect((await listingRow(worker, "lst_w7_pub1"))!.status).toBe("published");
    expect((await notificationRows(worker, vendorIdentityId)).length).toBe(notificationsBefore);
    const unsuspendAgain = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w7_pub1/unsuspend",
      {},
    );
    expect(unsuspendAgain.status).toBe(409);
  });
});

describe("الموجة 7 — الخطوة 4: الحماية والتسجيل", () => {
  it("غير المدير 403 admin_only على كل نقطة (قراءة وقرار وإيقاف)", async () => {
    const queue = await apiGet(worker, userCookie, "/api/admin/market-v2/queue");
    expect(queue.status).toBe(403);
    expect(((await queue.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "admin_only",
    );
    const listings = await apiGet(worker, userCookie, "/api/admin/market-v2/listings?tab=pending");
    expect(listings.status).toBe(403);
    const decision = await apiPost(
      worker,
      userCookie,
      "/api/admin/market-v2/listings/lst_w7_clean/decision",
      {
        decision: "accept",
      },
    );
    expect(decision.status).toBe(403);
    const suspend = await apiPost(
      worker,
      vendorCookie,
      "/api/admin/market-v2/listings/lst_w7_clean/suspend",
      {
        reason: "محاولة مورد",
      },
    );
    expect(suspend.status).toBe(403);
  });

  it("كل كتابة مسجلة في سجل التدقيق (القرار والإيقاف وفكّه)", async () => {
    const db = await rawDb(worker);
    const decisions = await db
      .prepare(
        "SELECT action, object_id, result FROM network_audit_event WHERE actor_identity_id = ? AND action = 'market_admin_listing_decision'",
      )
      .bind(adminIdentityId)
      .all<{ action: string; object_id: string; result: string }>();
    expect(decisions.results.length).toBe(5);
    expect(decisions.results.every(row => row.result === "success")).toBe(true);
    const suspends = await db
      .prepare(
        "SELECT action FROM network_audit_event WHERE actor_identity_id = ? AND action IN ('market_admin_listing_suspend', 'market_admin_listing_unsuspend')",
      )
      .bind(adminIdentityId)
      .all<{ action: string }>();
    expect(suspends.results.length).toBe(4);
  });
});

describe("سوق-17 — الإيقاف يشمل كل الظاهر ورفعه يعيد الحالة السابقة", () => {
  it("القائمة الثالثة تعرض needs_confirm وpaused؛ إيقافهما يخزن الحالة السابقة ورفعه يعيدها؛ والمورد لا يستعيد الموقوف", async () => {
    const db = await rawDb(worker);
    for (const [id, status] of [
      ["lst_w17_nc", "needs_confirm"],
      ["lst_w17_pa", "paused"],
    ] as const) {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
            "contact_phone, whatsapp_mode, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
            "(?, 'vnd_w7', ?, ?, 1, ?, 'fixed', '6.000', 'kg', '790000222', 'same', ?, ?, ?, ?)",
        )
        .bind(
          id,
          `إعلان ${status}`,
          `إعلان ${status}`,
          status,
          NOW - DAY,
          NOW - DAY,
          NOW - 3 * 3_600_000,
          NOW - 2 * DAY,
        )
        .run();
    }
    /* القائمة الثالثة (منشورة) تضم محتاج التأكيد وموقوف المورد الآن (سوق-17). */
    const third = (await (
      await apiGet(worker, adminCookie, "/api/admin/market-v2/listings?tab=published")
    ).json()) as { items: { id: string }[] };
    expect(third.items.map(item => item.id)).toEqual(expect.arrayContaining(["lst_w17_nc", "lst_w17_pa"]));

    /* أوقف محتاج التأكيد: الحالة السابقة تُخزَّن (ترحيل 0042). */
    const suspended = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w17_nc/suspend", {
      reason: "بلاغ مؤكد",
    });
    expect(suspended.status).toBe(200);
    let row = await listingRow(worker, "lst_w17_nc");
    expect(row!.status).toBe("admin_suspended");
    expect(row!.status_before_suspension).toBe("needs_confirm");
    /* المورد لا يستعيد الموقوف إدارياً (قرار الإدارة لا يُنقض). */
    const restore = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_w17_nc/restore",
      {},
    );
    expect(restore.status).toBe(409);
    /* رفع الإيقاف يعيد الحالة السابقة لا «منشور» دائماً. */
    const unsuspended = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w17_nc/unsuspend",
      {},
    );
    expect(unsuspended.status).toBe(200);
    row = await listingRow(worker, "lst_w17_nc");
    expect(row!.status).toBe("needs_confirm");
    expect(row!.status_before_suspension).toBeNull();

    /* موقوف المورد كذلك: إيقاف ثم رفع يعيد paused. */
    const second = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w17_pa/suspend", {
      reason: "سبب ثانٍ",
    });
    expect(second.status).toBe(200);
    const undone = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w17_pa/unsuspend",
      {},
    );
    expect(undone.status).toBe(200);
    expect((await listingRow(worker, "lst_w17_pa"))!.status).toBe("paused");

    /* تنظيف أثر البند (عدّادات الملف مطابقة عددية). */
    await db.prepare("DELETE FROM mk_notification WHERE listing_id IN ('lst_w17_nc', 'lst_w17_pa')").run();
    await db.prepare("DELETE FROM network_audit_event WHERE object_id IN ('lst_w17_nc', 'lst_w17_pa')").run();
    await db.prepare("DELETE FROM mk_listing WHERE id IN ('lst_w17_nc', 'lst_w17_pa')").run();
  });
});

describe("سوق-21 — قرارات متزامنة ونضارة القرار", () => {
  it("قراران معاً ← واحد ينجح والثاني 409؛ وقبول نسخة على إعلان أوقفه المورد ← 409 ولا يتغير شيء؛ والنضارة الملتزمة", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
          "contact_phone, whatsapp_mode, updated_at, created_at) VALUES " +
          "('lst_w21_race', 'vnd_w7', 'سباق قرار', 'سباق قرار', 1, 'pending', 'fixed', '3.000', 'kg', '790000222', 'same', ?, ?)",
      )
      .bind(NOW - 3 * 3_600_000, NOW - 4 * 3_600_000)
      .run();
    /* قراران في اللحظة نفسها ← واحد ينجح والثاني 409 (القفل وشرط الحالة). */
    const [first, second] = await Promise.all([
      apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w21_race/decision", {
        decision: "accept",
      }),
      apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w21_race/decision", {
        decision: "accept",
      }),
    ]);
    expect([first.status, second.status].sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await listingRow(worker, "lst_w21_race"))!.status).toBe("published");

    /* قبول نسخة معلّقة على إعلان أوقفه المورد ← 409 وحالته لا تتغير
     * (شرط revision_status='pending' AND status IN ('published','needs_confirm')). */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, revision_status, " +
          "revision_copy, price_mode, price, unit, contact_phone, whatsapp_mode, published_at, " +
          "last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_w21_paused', 'vnd_w7', 'نسخة على موقوف', 'نسخة على موقوف', 1, 'paused', 'pending', ?, " +
          "'fixed', '4.000', 'kg', '790000222', 'same', ?, ?, ?, ?)",
      )
      .bind(
        JSON.stringify({ title: "نسخة معدلة على موقوف" }),
        NOW - DAY,
        NOW - DAY,
        NOW - 3 * 3_600_000,
        NOW - 4 * DAY,
      )
      .run();
    const refused = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_w21_paused/decision",
      { decision: "accept" },
    );
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "listing_changed",
    );
    const pausedRow = await listingRow(worker, "lst_w21_paused");
    expect(pausedRow!.status).toBe("paused");
    expect(pausedRow!.revision_status).toBe("pending");
    expect(pausedRow!.revision_copy).not.toBeNull();
    expect(pausedRow!.title).toBe("نسخة على موقوف");

    /* النضارة (M-46): تغيّر الصف بعد فتح الشاشة ← القبول بـupdated_at
     * القديم 409 listing_changed ولا يُنشر شيء؛ وبلا نضارة يعمل كما هو. */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
          "contact_phone, whatsapp_mode, updated_at, created_at) VALUES " +
          "('lst_w21_fresh', 'vnd_w7', 'نضارة القرار', 'نضارة القرار', 1, 'pending', 'fixed', '5.000', 'kg', '790000222', 'same', ?, ?)",
      )
      .bind(NOW - 3 * 3_600_000, NOW - 4 * 3_600_000)
      .run();
    const detail = (await (
      await apiGet(worker, adminCookie, "/api/admin/market-v2/listings/lst_w21_fresh")
    ).json()) as { submittedAt: number };
    await db.prepare("UPDATE mk_listing SET updated_at = updated_at + 1 WHERE id = 'lst_w21_fresh'").run();
    const stale = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w21_fresh/decision", {
      decision: "accept",
      updatedAt: detail.submittedAt,
    });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "listing_changed",
    );
    expect((await listingRow(worker, "lst_w21_fresh"))!.status).toBe("pending");
    const fresh = await apiPost(worker, adminCookie, "/api/admin/market-v2/listings/lst_w21_fresh/decision", {
      decision: "accept",
    });
    expect(fresh.status).toBe(200);

    /* تنظيف أثر البند (عدّادات الملف مطابقة عددية). */
    await db
      .prepare(
        "DELETE FROM mk_notification WHERE listing_id IN ('lst_w21_race', 'lst_w21_paused', 'lst_w21_fresh')",
      )
      .run();
    await db
      .prepare(
        "DELETE FROM network_audit_event WHERE object_id IN ('lst_w21_race', 'lst_w21_paused', 'lst_w21_fresh')",
      )
      .run();
    await db
      .prepare("DELETE FROM mk_listing WHERE id IN ('lst_w21_race', 'lst_w21_paused', 'lst_w21_fresh')")
      .run();
  });
});

describe("سوق-18 — بحث الإدارة يجد الكلمات العربية", () => {
  it("«أكياس» و«اكياس» ورقم الإعلان واسم مورد بهمزة/تاء مربوطة — كلها تعيد النتائج", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
          "contact_phone, whatsapp_mode, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_w18_search', 'vnd_w7', 'أكياس تغليف شفافة', 'اكياس تغليف شفافه', 1, 'published', 'fixed', '8.000', " +
          "'kg', '790000222', 'same', ?, ?, ?, ?)",
      )
      .bind(NOW - 2 * DAY, NOW - 2 * DAY, NOW - 3 * 3_600_000, NOW - 3 * DAY)
      .run();
    const listingNo = Number(
      (await db
        .prepare("SELECT listing_no FROM mk_listing WHERE id = 'lst_w18_search'")
        .first<{ listing_no: number }>())!.listing_no,
    );
    const search = async (q: string): Promise<string[]> => {
      const response = await apiGet(
        worker,
        adminCookie,
        `/api/admin/market-v2/listings?tab=published&q=${encodeURIComponent(q)}`,
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as { items: { id: string }[] };
      return body.items.map(item => item.id);
    };
    /* بالهمزة وبلاها — التطبيع العربي نفسه للعنوان المنقّح. */
    expect(await search("أكياس")).toContain("lst_w18_search");
    expect(await search("اكياس")).toContain("lst_w18_search");
    /* رقم الإعلان نصاً. */
    expect(await search(String(listingNo))).toContain("lst_w18_search");
    /* اسم المورد بالتاء المربوطة يطابق «مؤسسة» بعد التطبيع. */
    expect(await search("مؤسسه")).toContain("lst_w7_pub1");
    /* تنظيف أثر البند. */
    await db.prepare("DELETE FROM mk_listing WHERE id = 'lst_w18_search'").run();
  });
});
