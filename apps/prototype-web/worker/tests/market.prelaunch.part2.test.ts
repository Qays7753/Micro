/**
 * سوق Micro v2 — أمر ما قبل الإطلاق، الجزء 2 (خصوصية الحذف وسلوك الإدارة)
 * على العامل الحقيقي (PostgreSQL): SYS-04 (حذف الحساب يمسح تنبيهات السوق
 * وموقعه فلا تعود بالعودة بGoogle نفسها، وسجل الوصولية المشترك يبقى)،
 * SYS-66 (مهمة مجدولة تنظف وسائط الإعلانات المحذوفة بعد 30 يومًا بلا أي
 * مرجع آخر — الصف وبايتات R2 — وتبقي المرجع منها والحديث)، وSYS-03 (الباب
 * اليدوي الإداري يشغّل نبضة السوق بعد نبضة التوصيل ويعيد الملخصين).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

const TOKEN = "unit-test-scheduled-token-not-a-real-secret";
const SCHEDULED_PATH = "/api/internal/delivery-v2/scheduled/run";
const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;

let worker: WorkerInstance;

async function uploadPng(cookie: string): Promise<string> {
  const response = await worker.fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    headers: {
      "content-type": "image/png",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
    },
    body: pngBytes([1, 2, 3, 4]),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

beforeAll(async () => {
  worker = await startWorker({ bindings: { SCHEDULED_RUN_TOKEN: TOKEN } });
  const db = await rawDb(worker);
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
    ["market.active_listings_limit", "50"],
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
});

afterAll(async () => {
  if (worker !== undefined) await worker.close();
});

describe("2.1 SYS-04 — حذف الحساب يمسح تنبيهات السوق وموقعه", () => {
  it("التنبيهات والموقع يُحذفان، والوصولية المشتركة تبقى، ولا عودة بالعودة بGoogle نفسها", async () => {
    const vendor = await signInAs(worker, { sub: "pl2-vendor", email: "pl2-vendor@example.test" });
    const db = await rawDb(worker);
    const vendorIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = 'pl2-vendor@example.test'")
      .first<{ id: string }>();
    const identityId = vendorIdentity!.id;
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) " +
          "VALUES ('vnd_pl2', ?, 'مورد الحذق', 'manufacturer', 'none', 'new', 1, 1)",
      )
      .bind(identityId)
      .run();
    /* إعلان منشور + تنبيهان + موقع + سجل وصولية. */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, multiplier, status, title, title_norm, city_id, contact_phone, " +
          "whatsapp_mode, preferred_channel, price_mode, kind, category_id, subcategory_id, unit, min_qty, area_id, " +
          "delivery_mode, payment_methods, availability, published_at, created_at, updated_at) " +
          "VALUES ('lst_pl2_pub', 'vnd_pl2', 1, 'published', 'إعلان مورد الحذق', 'إعلان مورد الحذق', 1, '0770000000', " +
          "'none', 'call', 'fixed', 'product', 10, 11, 'roll', '2', 101, 'deliver', '{cash}', 'available', ?, ?, ?)",
      )
      .bind(NOW - 2 * DAY, NOW - 40 * DAY, NOW - 2 * DAY)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_notification (identity_id, kind, params, listing_id, dedupe_key, created_at) VALUES " +
          "(?, 'moderation_decision', '{}', 'lst_pl2_pub', 'pl2-n1', 1), (?, 'attention_promotion', '{}', NULL, 'pl2-n2', 2)",
      )
      .bind(identityId, identityId)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_user_location (identity_id, city_id, area_id, updated_at) VALUES (?, 1, 101, 1)",
      )
      .bind(identityId)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_reachability (identity_id, listing_id, day, answer) VALUES (?, 'lst_pl2_pub', '2026-12-01', 'yes')",
      )
      .bind(identityId)
      .run();
    /* قراءة ما قبل الحذف: التنبيهات مرئية والموقع موجود. */
    const notificationsBefore = await apiGet(
      worker,
      vendor.cookieHeader,
      "/api/market/v2/notifications?limit=50",
    );
    expect(notificationsBefore.status).toBe(200);
    const beforeBody = (await notificationsBefore.json()) as { items?: unknown[] };
    expect((beforeBody.items ?? []).length).toBeGreaterThan(0);

    const deleted = await apiPost(worker, vendor.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deleted.status).toBe(200);
    const deleteBody = (await deleted.json()) as {
      deleted: { marketNotificationsDeleted: number; marketLocationDeleted: number };
    };
    expect(deleteBody.deleted.marketNotificationsDeleted).toBe(2);
    expect(deleteBody.deleted.marketLocationDeleted).toBe(1);

    /* الجداول: التنبيهات والموقع محذوفان، والوصولية المشتركة باقية،
     * والإعلان قبره deleted. */
    const counts = await db
      .prepare(
        "SELECT (SELECT COUNT(*) FROM mk_notification WHERE identity_id = ?) AS notifications, " +
          "(SELECT COUNT(*) FROM mk_user_location WHERE identity_id = ?) AS location, " +
          "(SELECT COUNT(*) FROM mk_reachability WHERE identity_id = ?) AS reachability, " +
          "(SELECT status FROM mk_listing WHERE id = 'lst_pl2_pub') AS listing_status",
      )
      .bind(identityId, identityId, identityId)
      .first<{ notifications: number; location: number; reachability: number; listing_status: string }>();
    expect(Number(counts!.notifications)).toBe(0);
    expect(Number(counts!.location)).toBe(0);
    expect(Number(counts!.reachability)).toBe(1);
    expect(counts!.listing_status).toBe("deleted");

    /* العودة بGoogle نفسها: جلسة جديدة على الهوية ذاتها — قوقعة فارغة:
     * لا تنبيهات سوق ولا موقع. */
    const returned = await signInAs(worker, { sub: "pl2-vendor", email: "pl2-vendor@example.test" });
    const notificationsAfter = await apiGet(
      worker,
      returned.cookieHeader,
      "/api/market/v2/notifications?limit=50",
    );
    expect(notificationsAfter.status).toBe(200);
    const afterBody = (await notificationsAfter.json()) as { items?: unknown[] };
    expect((afterBody.items ?? []).length).toBe(0);
    const locationAfter = await apiGet(worker, returned.cookieHeader, "/api/market/v2/my-location");
    expect(locationAfter.status).toBe(200);
    const locationBody = (await locationAfter.json()) as { cityId: number | null; areaId: number | null };
    expect(locationBody.cityId).toBeNull();
    expect(locationBody.areaId).toBeNull();
  });
});

describe("2.2 SYS-66 — تنظيف وسائط الإعلانات المحذوفة (مهمة مجدولة)", () => {
  it("اليتيم بعد 30 يومًا يُمسح (الصف والبايتات)، والمرجع والحديث يبقيان", async () => {
    const vendor = await signInAs(worker, { sub: "pl2-sweep", email: "pl2-sweep@example.test" });
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = 'pl2-sweep@example.test'")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) " +
          "VALUES ('vnd_pl2_sw', ?, 'مورد التنظيف', 'manufacturer', 'none', 'new', 1, 1)",
      )
      .bind(identity!.id)
      .run();
    /* أربع وسائط حقيقية عبر مسار الرفع (صف + بايتات R2). */
    const orphanMedia = await uploadPng(vendor.cookieHeader);
    const referencedMedia = await uploadPng(vendor.cookieHeader);
    const recentMedia = await uploadPng(vendor.cookieHeader);
    const liveMedia = await uploadPng(vendor.cookieHeader);

    const insertListing = async (
      id: string,
      status: string,
      deletedAt: number | null,
      published: boolean,
    ) => {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, multiplier, status, deleted_at, title, title_norm, city_id, " +
            "contact_phone, whatsapp_mode, preferred_channel, price_mode, kind, category_id, subcategory_id, unit, " +
            "min_qty, area_id, delivery_mode, payment_methods, availability" +
            (published ? ", published_at" : "") +
            ", created_at, updated_at) VALUES (?, 'vnd_pl2_sw', 1, ?, ?, ?, ?, 1, " +
            "'0770000000', 'none', 'call', 'fixed', 'product', 10, 11, 'roll', '2', 101, 'deliver', '{cash}', 'available'" +
            (published ? ", ?" : "") +
            ", ?, ?)",
        )
        .bind(
          id,
          status,
          deletedAt,
          `عنوان ${id}`,
          `عنوان ${id}`,
          ...(published ? [NOW - 5 * DAY] : []),
          NOW - 90 * DAY,
          NOW - 40 * DAY,
        )
        .run();
    };
    /* يتيم: إعلان حُذف قبل 31 يومًا ووسيطه بلا أي مرجع آخر. */
    await insertListing("lst_pl2_del_old", "deleted", NOW - 31 * DAY, true);
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_pl2_del_old', ?, 1, 'cover')",
      )
      .bind(orphanMedia)
      .run();
    /* مرجع: محذوف قديم لكن وسيطه وثيقة توثيق مورد (mk_vendor.verified_media_id
     * — سجل مشترك تحكمه المراجعة) — يبقى. */
    await insertListing("lst_pl2_del_ref", "deleted", NOW - 40 * DAY, true);
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_pl2_del_ref', ?, 1, 'cover')",
      )
      .bind(referencedMedia)
      .run();
    const refVendor = await signInAs(worker, { sub: "pl2-refvendor", email: "pl2-refvendor@example.test" });
    void refVendor;
    const refIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = 'pl2-refvendor@example.test'")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, verified_doc_type, " +
          "verified_media_id, trust_level, created_at, updated_at) VALUES ('vnd_pl2_ref', ?, 'مورد بوثيقة', 'shop', " +
          "'pending', 'commercial_registry', ?, 'new', 1, 1)",
      )
      .bind(refIdentity!.id, referencedMedia)
      .run();
    /* حديث: محذوف قبل 10 أيام فقط — داخل مدة الاحتفاظ. */
    await insertListing("lst_pl2_del_new", "deleted", NOW - 10 * DAY, true);
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_pl2_del_new', ?, 1, 'cover')",
      )
      .bind(recentMedia)
      .run();
    /* حيّ: إعلان منشور — لا يمس أبدًا. */
    await insertListing("lst_pl2_alive", "published", null, true);
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_pl2_alive', ?, 1, 'cover')",
      )
      .bind(liveMedia)
      .run();

    /* شغّل المهمة عبر باب الجدولة الداخلي نفسه. */
    const run = await worker.fetch(SCHEDULED_PATH, {
      method: "POST",
      headers: { "x-micro-api": "1", "x-scheduled-token": TOKEN },
    });
    expect(run.status).toBe(200);
    const runBody = (await run.json()) as {
      ok: boolean;
      mediaSweep: { candidates: number; deleted: number };
    };
    expect(runBody.ok).toBe(true);
    expect(runBody.mediaSweep.deleted).toBeGreaterThanOrEqual(1);

    /* اليتيم وحده مسح (صفًّا وبايتات R2 عبر 404 على قراءته)؛ الثلاثة الباقون أحياء. */
    const orphanRead = await apiGet(worker, vendor.cookieHeader, `/api/media/${orphanMedia}`);
    expect(orphanRead.status).toBe(404);
    for (const mediaId of [referencedMedia, recentMedia, liveMedia]) {
      const read = await apiGet(worker, vendor.cookieHeader, `/api/media/${mediaId}`);
      expect(read.status).toBe(200);
    }
    /* مرفق الإعلان المحذوف القديم أزيل مع وسيطه اليتيم. */
    const attachment = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_media WHERE media_id = ?")
      .bind(orphanMedia)
      .first<{ n: number }>();
    expect(Number(attachment!.n)).toBe(0);
  });
});

describe("2.3 SYS-03 — الباب اليدوي الإداري يشغّل نبضة السوق", () => {
  it("التشغيل اليدوي يعيد ملخصي التوصيل والسوق ويخفي المنشور المتقادم", async () => {
    const admin = await signInAs(worker, { sub: "pl2-admin", email: "pl2-admin@example.test" });
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
          "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'pl2-admin@example.test'",
      )
      .run();
    /* مورد جديد بإعلان «يحتاج تأكيدًا» منذ 61 يومًا — نبضة السوق تخفيه في
     * خطوة اليوم 60 (needs_confirm → hidden — §17.2؛ البذر من published كان
     * يمرّ بخطوة اليوم 30 أولًا فلا يخفى في التشغيل نفسه). */
    const staleVendor = await signInAs(worker, { sub: "pl2-stale", email: "pl2-stale@example.test" });
    const staleIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = 'pl2-stale@example.test'")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) " +
          "VALUES ('vnd_pl2_st', ?, 'مورد المتقادم', 'shop', 'none', 'new', 1, 1)",
      )
      .bind(staleIdentity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, multiplier, status, title, title_norm, city_id, contact_phone, " +
          "whatsapp_mode, preferred_channel, price_mode, kind, category_id, subcategory_id, unit, min_qty, area_id, " +
          "delivery_mode, payment_methods, availability, published_at, last_confirmed_at, created_at, updated_at) " +
          "VALUES ('lst_pl2_stale', 'vnd_pl2_st', 1, 'needs_confirm', 'إعلان متقادم', 'إعلان متقادم', 1, '0770000000', " +
          "'none', 'call', 'fixed', 'product', 10, 11, 'roll', '2', 101, 'deliver', '{cash}', 'available', ?, ?, ?, ?)",
      )
      .bind(NOW - 61 * DAY, NOW - 61 * DAY, NOW - 90 * DAY, NOW - 61 * DAY)
      .run();

    const manual = await apiPost(worker, admin.cookieHeader, "/api/admin/delivery-v2/scheduled/run", {});
    expect(manual.status).toBe(200);
    const body = (await manual.json()) as {
      ok: boolean;
      summary: unknown;
      marketFreshness: { hidden: number };
    };
    expect(body.ok).toBe(true);
    expect(body.summary).toBeDefined();
    expect(body.marketFreshness).toBeDefined();
    expect(body.marketFreshness.hidden).toBeGreaterThanOrEqual(1);
    const row = await db
      .prepare("SELECT status FROM mk_listing WHERE id = 'lst_pl2_stale'")
      .first<{ status: string }>();
    expect(row!.status).toBe("hidden");
  });
});
