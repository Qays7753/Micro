/**
 * سوق-6 (أمر المالك 25/12/2026 — المرحلة 1-ب): تعديل إعلان منشور كان يعرض
 * القيم القديمة — الجذر كما في الأمر: marketEditorRead كان يقرأ الشرائح
 * والخيارات وقيم الخصائص من الجداول الحية ويتجاهل ما في revision_copy،
 * فيرى المورد القيم القديمة ويعيد حفظها فوق تعديله فيضيع. الإصلاح:
 * readEffectiveChildren من سوق-4 (قيمة النسخة إن وُجد مفتاحها وإلا الحية).
 *
 * القبول كما في الأمر: عدّل شرائح إعلان منشور، ثم اقرأ المسودة: تعود
 * الشرائح الجديدة، والجدول الحي لم يتغير.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let vendorCookie: string;

const NOW = Date.now();

beforeAll(async () => {
  worker = await startWorker();
  vendorCookie = (await signInAs(worker, { sub: "p1b-r6", email: "p1b-r6@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  const savedProfile = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
    displayName: "مؤسسة القراءة",
    vendorType: "shop",
    termsAccepted: true,
  });
  expect(savedProfile.status).toBe(200);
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
        "(11, 10, 'علب وصناديب كرتون', NULL, NULL, 'product', true, 1)",
    )
    .run();
  await db.prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (1, 10, 'المادة', 1)").run();
  await db
    .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (311, 1, 'كرتون', 1)")
    .run();
  /* إعلان منشور بشرائح — بذر مباشر كنمط اختبارات الموجة 5 */
  const vendorRow = await db
    .prepare(
      "SELECT id FROM mk_vendor WHERE identity_id = " +
        "(SELECT id FROM network_identity WHERE email = 'p1b-r6@example.test')",
    )
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
        "('med_p1b_r6', 'r2/med_p1b_r6', (SELECT id FROM network_identity WHERE email = 'p1b-r6@example.test'), 'market_listing_media', 'image/png', 4, 'approved', 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, description, category_id, subcategory_id, kind, " +
        "condition, price_mode, unit, min_qty, multiplier, availability, city_id, area_id, delivery_mode, " +
        "deliver_city_ids, payment_methods, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
        "status, published_at, last_confirmed_at, created_at, updated_at) VALUES " +
        "('lst_p1b_r6', ?, 'صناديق بأسعار الكمية', 'صناديق بأسعار الكمية', 'صناديق كرتونية متينة.', " +
        "10, 11, 'product', 'new', 'tiered', 'box', '10', '1', 'available', 1, 101, 'deliver', '{1}', " +
        "'{cash}', '0791111111', 'none', 'call', ?, 'published', ?, ?, ?, ?)",
    )
    .bind(
      vendorRow!.id,
      JSON.stringify({ always: true, days: null, from: null, to: null }),
      NOW,
      NOW,
      NOW,
      NOW,
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price, sort) VALUES " +
        "('tier_r6_1', 'lst_p1b_r6', '10', '15.000', 0), ('tier_r6_2', 'lst_p1b_r6', '20', '14.000', 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES ('lst_p1b_r6', 311)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_p1b_r6', 'med_p1b_r6', 1, 'cover')",
    )
    .run();
});

afterAll(async () => {
  await worker.close();
});

describe("سوق-6: قراءة المسودة تعرض نسخة التعديل لا القيم الحية القديمة", () => {
  it("عدّل شرائح منشور ثم اقرأ المسودة: الجديدة تعود والحي لم يتغير", async () => {
    const db = await rawDb(worker);
    /* تعديل الشرائح على المنشور — حفظ لقطة (لا كتابة حية §17.4) */
    const saved = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_p1b_r6", {
      tiers: [
        { fromQty: "10", unitPrice: "12.500" },
        { fromQty: "15", unitPrice: "12.000" },
        { fromQty: "30", unitPrice: "11.000" },
      ],
    });
    expect(saved.status).toBe(200);

    /* الجدول الحي لم يتغير: الشرائح القديمة كما هي */
    const liveRows = await db
      .prepare(
        "SELECT from_qty::text AS q, unit_price::text AS p FROM mk_listing_tier WHERE listing_id = 'lst_p1b_r6' ORDER BY sort ASC",
      )
      .all<{ q: string; p: string }>();
    expect(liveRows.results).toEqual([
      { q: "10.000", p: "15.000" },
      { q: "20.000", p: "14.000" },
    ]);

    /* قراءة المسودة تعرض الشرائح الجديدة من النسخة — لا القديمة الحية */
    const read = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_p1b_r6");
    expect(read.status).toBe(200);
    const body = (await read.json()) as {
      listing: {
        hasPendingRevision: boolean;
        tiers: { fromQty: string; unitPrice: string }[];
      };
    };
    /* نسخة التعديل معلّقة في اللقطة (hasPendingRevision — علامة المحرر)؛
     * revision_status نفسها تُرفع عند الإرسال لا عند الحفظ. */
    expect(body.listing.hasPendingRevision).toBe(true);
    expect(body.listing.tiers).toEqual([
      { fromQty: "10", unitPrice: "12.500" },
      { fromQty: "15", unitPrice: "12.000" },
      { fromQty: "30", unitPrice: "11.000" },
    ]);
  });
});
