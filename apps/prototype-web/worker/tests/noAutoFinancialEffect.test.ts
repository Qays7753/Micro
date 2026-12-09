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

async function publishListing(tag: string): Promise<{ vendorCookie: string; listingId: string }> {
  const vendor = await signInAs(worker, { sub: `g13-v-${tag}`, email: `g13-v-${tag}@example.test` });
  const workspaceId = await createWorkspace(worker, vendor.cookieHeader, `مشروع مورد ${tag}`);
  const profileResponse = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/profile", {
    displayName: `مورد ${tag}`,
    contactPhone: "+962790700001",
    governorate: "عمان",
    supplierType: "manufacturer",
    deliveryOption: "delivery",
    termsAccepted: true,
    workspaceId,
  });
  const profile = (await profileResponse.json()) as { profile: { id: string } };
  const mediaResponse = await worker.fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    headers: {
      "content-type": "image/png",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie: vendor.cookieHeader,
    },
    body: new Uint8Array([1, 2, 3]),
  });
  const media = (await mediaResponse.json()) as { media: { id: string } };
  const listingResponse = await apiPost(worker, vendor.cookieHeader, "/api/market/vendor/listings", {
    title: `أكياس تغليف ${tag} 50 حبة`,
    category: "packaging",
    governorate: "عمان",
    description: "وصف مادة تغليف كافٍ للطول المطلوب في التحقق الخادمي.",
    contactType: "phone",
    contactValue: "+962790700001",
    pricing: { mode: "fixed", priceMicroJod: "1200000", basis: { units: "50", unit: "حبة" } },
    quantity: { unit: "حبة", minQuantityMilli: "50000", stepMilli: "10000", unpacked: true },
  });
  const listing = (await listingResponse.json()) as { listing: { id: string } };
  await apiPost(worker, vendor.cookieHeader, `/api/market/vendor/listings/${listing.listing.id}/media`, {
    mediaId: media.media.id,
    kind: "cover",
  });
  await apiPost(worker, vendor.cookieHeader, `/api/market/vendor/listings/${listing.listing.id}/submit`, {});
  await apiPost(worker, adminCookie, `/api/market/review/listing/${listing.listing.id}`, {
    action: "approve",
    verificationCall: { done: true, note: "اتصال تحقق أول إعلان — تم" },
  });
  await apiPost(worker, adminCookie, `/api/market/review/media/${media.media.id}`, { action: "approve" });
  void profile;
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

    const before = await v2State();
    expect(before).toContain("g13-manage-owner");

    /* ── Market actions (the full public + party surface) ── */
    await apiGet(worker, null, "/api/market/listings");
    await apiGet(worker, null, `/api/market/listings/${listingId}`);
    await apiGet(worker, null, "/api/market/meta");
    await apiPost(worker, owner.cookieHeader, "/api/market/quantity-check", {
      listingId,
      requestedMilli: "60000",
    });
    await apiPost(worker, owner.cookieHeader, `/api/market/listings/${listingId}/reveal-phone`, {});
    await apiPost(worker, owner.cookieHeader, `/api/market/saved/${listingId}`, {});
    await apiPost(worker, owner.cookieHeader, "/api/market/report", {
      listingId,
      reason: "spam",
      details: "بلاغ اختبار",
    });
    /* The vendor's own workspace actions (his listings — the Manage v2
     * store must stay untouched by his MARKET activity). */
    await apiGet(worker, vendorCookie, "/api/market/vendor/overview");
    await apiPost(worker, vendorCookie, "/api/market/vendor/listings", {
      title: "إعلان ثانٍ بعد النشر لا يمس المال",
      category: "packaging",
      governorate: "عمان",
      description: "وصف كافٍ للطول المطلوب في التحقق الخادمي للاختبار.",
      contactType: "phone",
      contactValue: "+962790700001",
      pricing: { mode: "fixed", priceMicroJod: "700000", basis: { units: "30", unit: "حبة" } },
      quantity: { unit: "حبة", minQuantityMilli: "30000", stepMilli: "5000", unpacked: true },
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
