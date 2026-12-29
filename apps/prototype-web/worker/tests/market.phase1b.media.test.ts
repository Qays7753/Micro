/**
 * سوق-7 (أمر المالك 25/12/2026 — المرحلة 1-ب): صور الإعلان المنشور —
 * الإضافة لا تظهر، والحذف لا يحذف، والترتيب يفشل. الجذر كما في الأمر:
 * marketEditorMedia كان يكتب الإلحاق في pending_media_ids ثم يعيد المعرض
 * الحي وحده، والحذف يزيل من pending فقط فصورة حية لا تُحذف، والترتيب
 * يقارن بالمعرض الحي وحده. الإصلاح: الدالة النقية الواحدة
 * effectiveGalleryIds (الحية ثم المعلّقة غير المكررة ناقص removed_media_ids
 * — مفتاح النسخة الجديد — بترتيب media_order) في الأفعال الثلاثة والقراءة
 * والإرسال والقبول وفرق النسخة، وحد الست على المعرض الفعّال، والقراءة
 * والكتابة في معاملة واحدة مع SELECT … FOR UPDATE على صف الإعلان.
 *
 * القبول كما في الأمر: إعلان منشور بصورتين: أضف واحدة، واحذف الأولى،
 * وأعد الترتيب. المحرر يعرض الناتج، والعام لا يتغير حتى القبول، وبعده
 * يطابق. ومعه حد الست على المعرض الفعّال، والرفعان المتزامنان لا يضيع
 * أحدهما (قفل الصف).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;
let vendorCookie: string;
let adminCookie: string;

const NOW = Date.now();

beforeAll(async () => {
  worker = await startWorker();
  vendorCookie = (await signInAs(worker, { sub: "p1b-m-ve", email: "p1b-m-ve@example.test" })).cookieHeader;
  adminCookie = (await signInAs(worker, { sub: "p1b-m-ad", email: "p1b-m-ad@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'p1b-m-ad@example.test'",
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
  /* ملف المورد — بوابته شرط كل كتابة محرر */
  const savedProfile = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
    displayName: "مؤسسة الصور",
    vendorType: "shop",
    termsAccepted: true,
  });
  expect(savedProfile.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

async function uploadImage(bytes: number[]): Promise<string> {
  const response = await worker.fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie: vendorCookie },
    body: pngBytes(bytes),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

/** بذر إعلان منشور كامل المحتوى بصور حية بعدد معين — نمط بذر سوق-4 نفسه. */
async function seedPublishedListing(listingId: string, title: string, mediaIds: string[]): Promise<void> {
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, description, category_id, subcategory_id, kind, " +
        "condition, price_mode, price, unit, min_qty, multiplier, availability, city_id, area_id, delivery_mode, " +
        "payment_methods, contact_phone, whatsapp_mode, preferred_channel, contact_hours, status, published_at, " +
        "last_confirmed_at, created_at, updated_at) VALUES " +
        "(?, (SELECT id FROM mk_vendor WHERE identity_id = (SELECT id FROM network_identity WHERE email = 'p1b-m-ve@example.test')), " +
        "?, ?, 'شرح كامل بمواصفات دقيقة وتجهيز سريع.', 10, 11, 'product', 'new', 'fixed', '5.000', 'carton', '1', '1', " +
        "'available', 1, 101, 'pickup', '{cash}', '0791234567', 'none', 'call', ?, 'published', ?, ?, ?, ?)",
    )
    .bind(
      listingId,
      title,
      title,
      JSON.stringify({ always: true, days: null, from: null, to: null }),
      NOW,
      NOW,
      NOW,
      NOW,
    )
    .run();
  for (const [index, mediaId] of mediaIds.entries()) {
    await db
      .prepare(
        "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
          "(?, ?, (SELECT id FROM network_identity WHERE email = 'p1b-m-ve@example.test'), 'market_listing_media', 'image/png', 4, 'approved', 1)",
      )
      .bind(mediaId, `r2/${mediaId}`)
      .run();
    await db
      .prepare("INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, ?, ?, ?)")
      .bind(listingId, mediaId, index + 1, index === 0 ? "cover" : "gallery")
      .run();
  }
}

/** معرفات المعرض العام (صفحة الإعلان) بترتيبه. */
async function publicGallery(listingId: string): Promise<string[]> {
  const response = await apiGet(worker, null, `/api/market/v2/listing/${listingId}`);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { gallery: { mediaId: string }[] };
  return body.gallery.map(item => item.mediaId);
}

/** معرفات الجدول الحي بترتيب sort — ما يراه العام فعلاً. */
async function liveMediaIds(listingId: string): Promise<string[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(listingId)
    .all<{ media_id: string }>();
  return rows.results.map(row => row.media_id);
}

async function mediaAction(body: Record<string, unknown>, listingId: string): Promise<Response> {
  return apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listingId}/media`, body);
}

describe("سوق-7: صور الإعلان المنشور", () => {
  it("إعلان منشور بصورتين: أضف واحذف الأولى ورتّب — المحرر يعرض والعام لا يتغير حتى القبول ثم يطابق", async () => {
    const db = await rawDb(worker);
    const m1 = "med_p1b_img1";
    const m2 = "med_p1b_img2";
    await seedPublishedListing("lst_p1b_media", "أكياس تغليف شفافة عالية الكثافة", [m1, m2]);

    /* 1. الإلحاق: صورة ثالثة — المحرر يعرضها فوراً (كان يعيد الحي وحده) */
    const m3 = await uploadImage([7, 7, 7]);
    const attached = await mediaAction({ mediaId: m3 }, "lst_p1b_media");
    expect(attached.status).toBe(200);
    const attachedBody = (await attached.json()) as { gallery: { mediaId: string }[] };
    expect(attachedBody.gallery.map(item => item.mediaId)).toEqual([m1, m2, m3]);
    /* العام والجدول الحي لم يتغيرا (§17.4) */
    expect(await publicGallery("lst_p1b_media")).toEqual([m1, m2]);
    expect(await liveMediaIds("lst_p1b_media")).toEqual([m1, m2]);

    /* 2. حذف الأولى (حية): تسقط من المعرض الفعّال ولا تُمسح من الجدول
     * (كان الحذف يمس pending فقط فلا يحذف صورة حية). */
    const removed = await mediaAction({ remove: m1 }, "lst_p1b_media");
    expect(removed.status).toBe(200);
    const removedBody = (await removed.json()) as { gallery: { mediaId: string }[] };
    expect(removedBody.gallery.map(item => item.mediaId)).toEqual([m2, m3]);
    expect(await publicGallery("lst_p1b_media")).toEqual([m1, m2]);
    expect(await liveMediaIds("lst_p1b_media")).toEqual([m1, m2]);

    /* 3. الترتيب: m3 ثم m2 — يقارن بالمعرض الفعّال (كان يقارن بالحي
     * وحده فيرفض الوسم المعلّق بmedia_order_mismatch). */
    const reordered = await mediaAction({ order: [m3, m2] }, "lst_p1b_media");
    expect(reordered.status).toBe(200);
    const reorderedBody = (await reordered.json()) as { gallery: { mediaId: string }[] };
    expect(reorderedBody.gallery.map(item => item.mediaId)).toEqual([m3, m2]);
    expect(await publicGallery("lst_p1b_media")).toEqual([m1, m2]);

    /* 4. قراءة المحرر تعرض المعرض الفعّال نفسه بروابطه */
    const draft = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_p1b_media");
    expect(draft.status).toBe(200);
    const draftBody = (await draft.json()) as {
      listing: { hasPendingRevision: boolean };
      gallery: { mediaId: string; url: string; kind: string }[];
    };
    expect(draftBody.gallery.map(item => item.mediaId)).toEqual([m3, m2]);
    expect(draftBody.gallery[0].url).toBe(`/api/media/${m3}`);
    expect(draftBody.listing.hasPendingRevision).toBe(true);

    /* 5. الإرسال: نسخة قيد المراجعة — العام لا يتغير حتى القبول */
    const submitted = await apiPost(
      worker,
      vendorCookie,
      "/api/market/v2/vendor/listings/lst_p1b_media/submit",
      {},
    );
    expect(submitted.status).toBe(200);
    const submitBody = (await submitted.json()) as { listing: { status: string; revisionStatus: string } };
    expect(submitBody.listing.status).toBe("published");
    expect(submitBody.listing.revisionStatus).toBe("pending");
    expect(await publicGallery("lst_p1b_media")).toEqual([m1, m2]);
    expect(await liveMediaIds("lst_p1b_media")).toEqual([m1, m2]);

    /* 6. قبول الإدارة: المعرض العام يطابق ناتج المحرر — m3 غلاف */
    const accepted = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_p1b_media/decision",
      { decision: "accept", phoneVerified: true },
    );
    expect(accepted.status).toBe(200);
    expect(await publicGallery("lst_p1b_media")).toEqual([m3, m2]);
    expect(await liveMediaIds("lst_p1b_media")).toEqual([m3, m2]);
    const kinds = await db
      .prepare("SELECT kind FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
      .bind("lst_p1b_media")
      .all<{ kind: string }>();
    expect(kinds.results.map(row => row.kind)).toEqual(["cover", "gallery"]);
  });

  it("حد الست صور على المعرض الفعّال — الحذف يفرغ مكاناً للإلحاق", async () => {
    const six = ["med_p1b_s1", "med_p1b_s2", "med_p1b_s3", "med_p1b_s4", "med_p1b_s5", "med_p1b_s6"];
    await seedPublishedListing("lst_p1b_media3", "شرائط لاصقة ملونة للتغليف", six);

    /* حذف السادسة: المعرض الفعّال خمس — الحي لا يتغير (منشور) */
    const removed = await mediaAction({ remove: six[5] }, "lst_p1b_media3");
    expect(removed.status).toBe(200);
    const removedBody = (await removed.json()) as { gallery: { mediaId: string }[] };
    expect(removedBody.gallery.map(item => item.mediaId)).toEqual(six.slice(0, 5));

    /* الإلحاق ينجح: خمس فعّالة + واحدة = ست (كان يُرفض على العدد الحي وحده) */
    const extra = await uploadImage([4, 4]);
    const attached = await mediaAction({ mediaId: extra }, "lst_p1b_media3");
    expect(attached.status).toBe(200);
    const attachedBody = (await attached.json()) as { gallery: { mediaId: string }[] };
    expect(attachedBody.gallery.map(item => item.mediaId)).toEqual([...six.slice(0, 5), extra]);

    /* السابعة تُرفض: المعرض الفعّال بلغ الست */
    const oneTooMany = await uploadImage([5, 5]);
    const rejected = await mediaAction({ mediaId: oneTooMany }, "lst_p1b_media3");
    expect(rejected.status).toBe(409);
  });

  it("رفعان متزامنان على الإعلان نفسه لا يضيع أحدهما — قفل صف الإعلان", async () => {
    await seedPublishedListing("lst_p1b_media2", "فلاتر ورقية لماكينات التعبئة", ["med_p1b_c1"]);
    const db = await rawDb(worker);
    const first = await uploadImage([1, 1]);
    const second = await uploadImage([2, 2]);
    const [a, b] = await Promise.all([
      mediaAction({ mediaId: first }, "lst_p1b_media2"),
      mediaAction({ mediaId: second }, "lst_p1b_media2"),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    /* الاثنان في اللقطة معاً — بلا قفل كان أحدهما يضيع (كلاهما قرأ لقطة
     * فارغة ثم كتب كل واحد فوق الآخر). */
    const row = await db
      .prepare("SELECT revision_copy FROM mk_listing WHERE id = 'lst_p1b_media2'")
      .first<{ revision_copy: unknown }>();
    const revision = JSON.parse(String(row!.revision_copy)) as { pending_media_ids: string[] };
    expect([...revision.pending_media_ids].sort()).toEqual([first, second].sort());
    /* والمحرر يعرض الاثنين فوق الحية — الغلاف الحي أولاً دائماً (أساس
     * المعرض الفعّال)، والمعلّقان بعده بترتيب وصولهما: الرفعان متزامنان
     * فلا يُشترط أيّهما خطف قفل الصف أولاً (السباق هنا حقيقي — القبول
     * بقاء الاثنين، لا ترتيبهما؛ واختبار اللقطة أعلاه بـsort كذلك). */
    const draft = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/listings/lst_p1b_media2");
    const draftBody = (await draft.json()) as { gallery: { mediaId: string }[] };
    const galleryIds = draftBody.gallery.map(item => item.mediaId);
    expect(galleryIds[0]).toBe("med_p1b_c1");
    expect(galleryIds.slice(1).sort()).toEqual([first, second].sort());
  });
});
