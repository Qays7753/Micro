/**
 * G13 (owner order 7593b9c4 §4 + final decision أ-8: «لا أثر مالي تلقائي:
 * Market وDelivery لا ينشئان أي قيد في Manage — Q68/Q200»): the focused
 * synthetic integration proof that NO Market/Delivery/Ask Micro action can
 * create or alter a Manage financial record, and that the ONLY writers of
 * the Manage v2 store are the owner's own explicit operations through the
 * Manage v2 family (R-24 project scoping and cross-account refusal are
 * proven in manage.v2.projectState).
 *
 * Phase 6 (M6.5 — owner decision 3/D-8): the v1 substrate (the
 * manage_record store and its owner-gated record writes) was dropped with
 * its migration; the proof now runs over the LIVE Manage financial store —
 * the thirteen Manage v2 §3 tables. A project is seeded through the
 * canonical composition (setup with a KNOWN non-zero cash opening) so the
 * assertion covers ALTERATION too, not just creation from empty; the
 * digest spans every §3 table globally, so no action may create or alter
 * even a single row anywhere in the Manage v2 store.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  apiGet,
  apiPost,
  createWorkspace,
  grantAskConsent,
  rawDb,
  signInAs,
  startWorker,
  type AskProviderMock,
  type WorkerInstance,
} from "./harness.ts";
import { createApprovedDriver, setupExecutionPair, type WorkerRefs } from "./delivery.v2.helpers.ts";
import { fileSqlUrl, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;
let adminCookie: string;
let askMock: AskProviderMock;
let refs: WorkerRefs;
let dbUrl = "";

beforeEach(async () => {
  askMock = { nextResult: null, received: [] };
  worker = await startWorker({ askProvider: askMock });
  const admin = await signInAs(worker, { sub: "g13-admin", email: "g13-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("g13-admin@example.test")
    .run();
  adminCookie = admin.cookieHeader;
  refs = { worker, adminCookie };
  dbUrl = await fileSqlUrl(worker);
});

afterEach(async () => {
  await worker.close();
});

/** The exact Manage v2 state: every §3 table's full rows, in a canonical
 * ordering (first columns — `id` everywhere except the composite-keyed
 * reconciliation_box) — any creation or alteration anywhere shows. */
const V2_TABLES = [
  "project",
  "box",
  "product",
  "product_component",
  "sale",
  "sale_line",
  "balance_line",
  "operation",
  "ledger_entry",
  "ledger_posting",
  "absence_event",
  "reconciliation",
  "reconciliation_box",
] as const;

async function v2State(): Promise<string> {
  const sql = scopedClient(dbUrl);
  try {
    const parts: string[] = [];
    for (const table of V2_TABLES) {
      const rows = await sql`select * from ${sql(table)} order by 1, 2`;
      parts.push(`${table}:${JSON.stringify(rows)}`);
    }
    return parts.join("\u0002");
  } finally {
    await sql.end();
  }
}

/* الموجة 8 (أمر docs/market/orders/wave-8.md الخطوة 3): النشر عبر السطح الحي
 * وحده — ملف المورد الجديد (mk_vendor) ثم مسودة المحرر الكاملة وصورتها
 * والإرسال ثم قرار الإدارة (القبول مع phoneVerified يحقق الرقم §14.3) —
 * مسار السوق القديم (الملف القديم والمراجعة القديمة واعتماد وسائطها)
 * حُذف في هذه الخطوة. */
async function publishListing(tag: string): Promise<{ vendorCookie: string; listingId: string }> {
  const vendor = await signInAs(worker, { sub: `g13-v-${tag}`, email: `g13-v-${tag}@example.test` });
  await createWorkspace(worker, vendor.cookieHeader, `مشروع مورد ${tag}`);
  /* بذر البيانات المرجعية الخمسة (نمط الموجة 4/7 نفسه — startWorker يجرد
   * الجداول): المدينة والمنطقة والقسمان والخاصية وقيمتها، مع حد الإعلانات
   * الفعّالة في mk_settings. */
  {
    const db = await rawDb(worker);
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
    await db
      .prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (1, 10, 'المادة', 1)")
      .run();
    await db
      .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (311, 1, 'كرتون', 1)")
      .run();
    await db
      .prepare(
        "INSERT INTO mk_settings (key, value) VALUES ('market.active_listings_limit', '50') ON CONFLICT DO NOTHING",
      )
      .run();
    /* سوق-74 (إصلاح CI 29/12): كتابة الإعلان تمر بمحرك الثقة فقارئ الحدّين
     * يطلبهما — بذرة المفتاحين (نمط wave7.admin). */
    await db
      .prepare(
        "INSERT INTO mk_settings (key, value) VALUES ('market.trust.accepted_listings', '3'), " +
          "('market.trust.no_proven_report_days', '90') ON CONFLICT DO NOTHING",
      )
      .run();
  }

  const profileResponse = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/profile", {
    displayName: `مورد ${tag}`,
    vendorType: "manufacturer",
    termsAccepted: true,
  });
  if (profileResponse.status !== 200) throw new Error(`vendor profile failed: ${profileResponse.status}`);
  const mediaResponse = await worker.fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    headers: {
      "content-type": "image/png",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie: vendor.cookieHeader,
    },
    body: pngBytes([1, 2, 3]),
  });
  const media = (await mediaResponse.json()) as { media: { id: string } };
  const created = await apiPost(worker, vendor.cookieHeader, "/api/market/v2/vendor/listings", {});
  const listing = (await created.json()) as { listing: { id: string } };
  await apiPost(worker, vendor.cookieHeader, `/api/market/v2/vendor/listings/${listing.listing.id}/media`, {
    mediaId: media.media.id,
  });
  await apiPost(worker, vendor.cookieHeader, `/api/market/v2/vendor/listings/${listing.listing.id}`, {
    title: `أكياس تغليف ${tag} 50 حبة`,
    description: "وصف مادة تغليف كافٍ للطول المطلوب في التحقق الخادمي.",
    categoryId: 10,
    subcategoryId: 11,
    condition: "new",
    propertyValueIds: [311],
    priceMode: "fixed",
    price: "12.000",
    unitId: "carton",
    minQty: "10",
    multiplier: "1",
    availability: "available",
    cityId: 1,
    areaId: 101,
    deliveryMode: "pickup",
    paymentMethods: ["cash"],
    contactPhone: "0791234567",
    whatsappMode: "none",
    preferredChannel: "call",
    contactHours: { always: true },
  });
  await apiPost(
    worker,
    vendor.cookieHeader,
    `/api/market/v2/vendor/listings/${listing.listing.id}/submit`,
    {},
  );
  const decision = await apiPost(
    worker,
    adminCookie,
    `/api/admin/market-v2/listings/${listing.listing.id}/decision`,
    { decision: "accept", phoneVerified: true },
  );
  if (decision.status !== 200) throw new Error(`admin decision failed: ${decision.status}`);
  return { vendorCookie: vendor.cookieHeader, listingId: listing.listing.id };
}

describe("G13: no automatic financial effect from Market/Delivery/Ask Micro", () => {
  it("NO market or delivery or ask action ever creates or alters a Manage v2 financial record", async () => {
    /* Seed ONE Manage v2 project through the canonical composition (setup
     * with a KNOWN non-zero cash opening) so the assertion covers
     * ALTERATION too, not just creation from empty — the owner's explicit
     * financial write path is the Manage v2 operation family alone. */
    const seedSql = scopedClient(dbUrl);
    try {
      await setupProject(seedSql, {
        projectId: crypto.randomUUID(),
        owner: "g13-manage-owner",
        today: "2026-11-29",
        boxes: [{ kind: "cash", opening: { openingFils: 250_000 } }],
      });
    } finally {
      await seedSql.end();
    }

    const owner = await signInAs(worker, { sub: "g13-owner", email: "g13-owner@example.test" });
    const ownerWorkspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع G13");
    await grantAskConsent(worker, owner.cookieHeader);
    const driver = await createApprovedDriver(refs, "g13-driver@example.test", "g13-driver");
    const { vendorCookie, listingId } = await publishListing("a");

    /* بذر إعدادات الاتصال الأربعة (نمط wave-3/wave-7 نفسه — startWorker
     * يجرد الجداول) كي يمر سطح التواصل الحي في الفحص أدناه. */
    const seedDb = await rawDb(worker);
    for (const [key, value] of [
      ["market.contact_daily_distinct_vendors", "50"],
      ["market.reachability_after_ms", "30000"],
      ["market.view_count_window_days", "30"],
      ["market.similar_limit", "10"],
    ] as const) {
      await seedDb
        .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
        .bind(key, value)
        .run();
    }

    const before = await v2State();
    expect(before).toContain("g13-manage-owner");

    /* ── Market actions (الموجة 8 الخطوة 3: السطح العام والطرفي الحي —
     * مسارات السوق القديمة حُذفت؛ ومسار فحص الكمية العام API-01 زال معها
     * بلا مكافئ في v2 — يُوثَّق في الخطوة 6). */
    await apiGet(worker, null, "/api/market/v2/listings");
    await apiGet(worker, null, `/api/market/v2/listing/${listingId}`);
    await apiGet(worker, null, "/api/market/ref/meta");
    await apiPost(worker, owner.cookieHeader, `/api/market/v2/listing/${listingId}/contact`, {
      channel: "call",
    });
    await apiPost(worker, owner.cookieHeader, `/api/market/v2/listing/${listingId}/saved`, {});
    await apiPost(worker, owner.cookieHeader, `/api/market/v2/listing/${listingId}/report`, {
      reason: "spam",
      details: "بلاغ اختبار",
    });
    /* The vendor's own actions (his listings — the Manage v2 store must
     * stay untouched by his MARKET activity). */
    await apiGet(worker, vendorCookie, "/api/market/v2/vendor/profile");
    await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      title: "إعلان ثانٍ بعد النشر لا يمس المال",
    });

    /* ── Delivery actions (booking lifecycle with money fields) ──
     * 4ب (08/12/2026): سلسلة v2 الحية كاملة — حجز مؤكد بمبلغ COD
     * معلن ثم الاستلام والتسليم بالمبلغ المستلم والإقفال والتقييم
     * (كان الإقرار+الكشف+التقييم v1 على المسارات المسقطة). */
    const bookingId = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      ownerWorkspaceId,
      { collectionMinor: "150" },
    );
    const pickup = await apiPost(
      worker,
      driver.cookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/pickup`,
      {
        occurredAt: Date.now(),
      },
    );
    expect(pickup.status).toBe(200);
    const deliver = await apiPost(
      worker,
      driver.cookie,
      `/api/delivery-v2/driver/bookings/${bookingId}/deliver`,
      { receivedMinor: "150", occurredAt: Date.now() },
    );
    expect(deliver.status).toBe(200);
    const g13Projects = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
    const g13ProjectId = ((await g13Projects.json()) as { projects: { id: string }[] }).projects[0]!.id;
    const close = await apiPost(
      worker,
      owner.cookieHeader,
      `/api/delivery-v2/bookings/${bookingId}/confirm`,
      {
        projectId: g13ProjectId,
      },
    );
    expect(close.status).toBe(200);
    const rate = await apiPost(worker, owner.cookieHeader, `/api/delivery-v2/bookings/${bookingId}/rating`, {
      stars: 5,
    });
    expect(rate.status).toBe(200);

    /* ── Ask Micro actions (status + question with a draft proposal) ── */
    await apiGet(worker, owner.cookieHeader, "/api/ask/status");
    askMock.nextResult = {
      answerText: "جاهز لتجهيز مسودة حجز — أكملها بنفسك.",
      citedFactIds: ["owner.confirmed_bookings"],
      draft: {
        kind: "delivery-booking",
        title: "مسودة حجز توصيل",
        fields: [
          /* §10.2-7-6 (2026-11-22): the strict per-kind schema requires the
           * CANONICAL enum options — the provider cannot narrow the user's
           * choices to a subset (anti-framing); the fixture now carries the
           * full canonical sets. */
          {
            name: "needType",
            label: "نوع الطلب",
            type: "enum",
            required: true,
            value: null,
            options: ["deliver_to_customer", "fetch_ready_goods"],
          },
          {
            name: "pickupGovernorate",
            label: "محافظة الاستلام",
            type: "governorate",
            required: true,
            value: null,
          },
          {
            name: "dropoffGovernorate",
            label: "محافظة التسليم",
            type: "governorate",
            required: true,
            value: null,
          },
          {
            name: "pricingMode",
            label: "نمط التسعير",
            type: "enum",
            required: true,
            value: null,
            options: ["prepriced", "quote_request"],
          },
        ],
      },
    };
    const ask = await apiPost(worker, owner.cookieHeader, "/api/ask", { question: "سجّل لي حجز توصيلة" });
    expect(ask.status).toBe(200);
    const askBody = (await ask.json()) as { draft?: unknown };
    expect(askBody.draft).toBeDefined();
    /* Even the ask-draft's canonical confirm (a DELIVERY create — proven in
     * the ask tests) is exercised here to show it touches no Manage record.
     * 4ب: الإرسال الحقيقي الثاني على v2 (كان POST /api/delivery/requests). */
    const projects = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
    const projectId = ((await projects.json()) as { projects: { id: string }[] }).projects[0]!.id;
    const now = Date.now();
    const second = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId: driver.driverProfileId,
      draftId: `dft-g13-second-${now}`,
      draft: {
        needType: "deliver_to_customer",
        from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
        to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
        contactPerson: { name: "سامر", phone: "962790123456" },
        readyFrom: now + 2 * 24 * 60 * 60 * 1000,
        arrivalStart: now + 2 * 24 * 60 * 60 * 1000,
        arrivalEnd: now + 2 * 24 * 60 * 60 * 1000 + 5 * 60 * 60 * 1000,
        load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 1, description: null },
        cod: null,
        notes: null,
      },
    });
    expect(second.status).toBe(201);

    /* ── The assertion: byte-identical Manage v2 state after ALL of it ── */
    const after = await v2State();
    expect(after).toBe(before);
  });
});
