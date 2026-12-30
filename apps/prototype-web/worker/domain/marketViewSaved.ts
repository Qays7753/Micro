/**
 * عدّاد المشاهدات والحفظ (سوق Micro — الموجة 3، أمر docs/market/orders/wave-3.md
 * الخطوة 1): كتابات القراءة العامة على جداول الموجة 0.
 *
 * - المشاهدات (§11 «شوهد 320 مرة»): عدّاد اليوم في mk_listing_view (مفتاح
 *   الإعلان/اليوم بتاريخ عمّان) يُزد مرة لكل نداء POST — «مرة لكل جلسة
 *   عميل» سلوك الواجهة (تخزين الجلسة عندها) والخادم يزيد ويعيد المجموع
 *   في نافذة الإعداد (market.view_count_window_days — MK-16).
 * - الحفظ (§13.1): تبديل على mk_saved مع price_at_save (سعر الإعلان وقت
 *   الحفظ — لوسم «تغيّر السعر» في المحفوظة) ويعيد الحالة والعدد الكلي
 *   لمحفوظات الحساب.
 *
 * مدخل نقي بلا HTTP — الاستدعاء والتحقق في api/marketDetailV2.ts.
 */

import { ammanDateString } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { consumeRate } from "../ratelimit.ts";
import { sha256Hex } from "../crypto.ts";

/** أمر دفعة السيرفر 30/12/2026 (س5 — SYS-64): نافذة عدّ الزائر ومفتاحه —
 * نوع خاص + تجزئة عنوان الاتصال مع User-Agent (لا خام أبداً) + معرّف
 * الإعلان + رقم النافذة، فوق الجدول القائم rate_counter عبر consumeRate. */
const VISITOR_VIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
const VISITOR_VIEW_KIND = "market-visitor-view";

/** مفتاح عدّ الزائر: التجزئة تُشتق من العنوان وUser-Agent معاً — فلا
 * يُحفظ أي منهما خاماً في الجدول (نمط SRV-06 نفسه). */
async function visitorViewBucket(
  ip: string,
  userAgent: string,
  listingId: string,
  now: number,
): Promise<string> {
  const digest = (await sha256Hex(`${ip}|${userAgent}`)).slice(0, 24);
  const window = Math.floor(now / VISITOR_VIEW_WINDOW_MS);
  return `${VISITOR_VIEW_KIND}:${digest}:${listingId}:${window}`;
}

/** يزيد عدّاد اليوم ويعيد مجموع النافذة — الإعلان غير العام يُرفض 410. */
export async function registerListingView(
  db: Db,
  identityId: string | null,
  listingId: string,
  now: number,
  windowDays: number,
  visitor?: { ip: string; userAgent: string } | null,
): Promise<number> {
  const listing = await db
    .prepare("SELECT l.status FROM mk_listing l WHERE l.id = ?")
    .bind(listingId)
    .first<{ status: string }>();
  if (listing === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  if (listing.status !== "published" && listing.status !== "needs_confirm") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  const day = ammanDateString(now);
  /* س5 (SYS-64 — قرار المالك): الزائر يُحسب مرة واحدة لكل إعلان في 24
   * ساعة — consumeRate يبني العدّ ذرّياً، والتكرار يرجع العدد الحالي
   * بنجاح لا 429 (فهو عدّ لا حدّ). */
  if (identityId === null && visitor !== null && visitor !== undefined) {
    const decision = await consumeRate(
      db,
      await visitorViewBucket(visitor.ip, visitor.userAgent, listingId, now),
      1,
      VISITOR_VIEW_WINDOW_MS,
      now,
    );
    if (!decision.allowed) return viewsSum(db, listingId, now, windowDays);
  }
  /* سوق-32 (أمر market-part1): صاحب الإعلان لا يُحتسب، والمسجل مرة واحدة
   * لكل إعلان في اليوم (mk_listing_view_identity بلا تعارض = زيادة واحدة) —
   * كان ستة طلبات من الحساب نفسه تزيد العدد ستاً؛ للزائر لا يتغير شيء. */
  if (identityId !== null) {
    const ownRow = await db
      .prepare(
        "SELECT 1 AS ok FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id " +
          "WHERE l.id = ? AND v.identity_id = ?",
      )
      .bind(listingId, identityId)
      .first();
    if (ownRow !== null) return viewsSum(db, listingId, now, windowDays);
    const inserted = await db
      .prepare(
        "INSERT INTO mk_listing_view_identity (identity_id, listing_id, day) VALUES (?, ?, ?::date) " +
          "ON CONFLICT DO NOTHING",
      )
      .bind(identityId, listingId, day)
      .run();
    if (Number(inserted.meta?.changes ?? 0) !== 1) {
      return viewsSum(db, listingId, now, windowDays);
    }
  }
  await db
    .prepare(
      "INSERT INTO mk_listing_view (listing_id, day, count) VALUES (?, ?::date, 1) " +
        "ON CONFLICT (listing_id, day) DO UPDATE SET count = mk_listing_view.count + 1",
    )
    .bind(listingId, day)
    .run();
  return viewsSum(db, listingId, now, windowDays);
}

/** مجموع العدادات في نافذة الأيام — نفس حساب التفاصيل. */
async function viewsSum(db: Db, listingId: string, now: number, windowDays: number): Promise<number> {
  const { utcDatePlusDays } = await import("../clock.ts");
  const today = ammanDateString(now);
  const from = windowDays > 1 ? utcDatePlusDays(today, -(windowDays - 1)) : today;
  const row = await db
    .prepare(
      "SELECT COALESCE(SUM(count), 0)::int AS total FROM mk_listing_view WHERE listing_id = ? AND day >= ?::date",
    )
    .bind(listingId, from ?? today)
    .first<{ total: number }>();
  return Number(row?.total ?? 0);
}

/** حالة الحفظ والعدد الكلي لمحفوظات الحساب (M-11 يعرض العدد). */
export async function getSavedState(
  db: Db,
  identityId: string,
  listingId: string,
): Promise<{ saved: boolean; count: number }> {
  const [savedRow, countRow] = await Promise.all([
    db
      .prepare("SELECT 1 AS ok FROM mk_saved WHERE identity_id = ? AND listing_id = ?")
      .bind(identityId, listingId)
      .first(),
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_saved WHERE identity_id = ?")
      .bind(identityId)
      .first<{ n: number }>(),
  ]);
  return { saved: savedRow !== null, count: Number(countRow?.n ?? 0) };
}

/**
 * يبدّل الحفظ على الإعلان العام — يكتب price_at_save (سعر الإعلان الثابت
 * وقت الحفظ؛ الطرائق الأخرى بلا سعر يُحفظ فيه) ويعيد الحالة والعدد.
 * تبديل إلغاء الحفظ يحذف الصف (إعادة الحفظ صف جديد بتاريخ جديد).
 */
export async function toggleSavedListing(
  db: Db,
  identityId: string,
  listingId: string,
  now: number,
): Promise<{ saved: boolean; count: number }> {
  const listing = await db
    .prepare("SELECT l.status, l.price_mode, l.price::text AS price FROM mk_listing l WHERE l.id = ?")
    .bind(listingId)
    .first<{ status: string; price_mode: string; price: string | null }>();
  if (listing === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  if (listing.status !== "published" && listing.status !== "needs_confirm") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  const existing = await db
    .prepare("SELECT 1 AS ok FROM mk_saved WHERE identity_id = ? AND listing_id = ?")
    .bind(identityId, listingId)
    .first();
  if (existing !== null) {
    await db
      .prepare("DELETE FROM mk_saved WHERE identity_id = ? AND listing_id = ?")
      .bind(identityId, listingId)
      .run();
  } else {
    const priceAtSave = listing.price_mode === "fixed" ? listing.price : null;
    await db
      .prepare(
        "INSERT INTO mk_saved (identity_id, listing_id, created_at, price_at_save) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT (identity_id, listing_id) DO NOTHING",
      )
      .bind(identityId, listingId, now, priceAtSave)
      .run();
  }
  return getSavedState(db, identityId, listingId);
}

/**
 * تعيين حالة الحفظ صريحاً (الموجة 6 — أمر wave-6.md الخطوة 1): الحفظ
 * والإزالة idempotent — الحفظ المحفوظ يبقى محفوظاً (ON CONFLICT DO NOTHING
 * — price_at_save لا يُستبدل)، والإزالة غير المحفوظ لا تغيّر شيئاً.
 * «أزل» في M-11 وإلغاء الحفظ من البطاقة يمران بها؛ التبديل القائم
 * (toggleSavedListing) فوقها كما هو لسلوك M-09.
 */
export async function setSavedListingState(
  db: Db,
  identityId: string,
  listingId: string,
  saved: boolean,
  now: number,
): Promise<{ saved: boolean; count: number }> {
  if (!saved) {
    await db
      .prepare("DELETE FROM mk_saved WHERE identity_id = ? AND listing_id = ?")
      .bind(identityId, listingId)
      .run();
    return getSavedState(db, identityId, listingId);
  }
  const listing = await db
    .prepare("SELECT l.status, l.price_mode, l.price::text AS price FROM mk_listing l WHERE l.id = ?")
    .bind(listingId)
    .first<{ status: string; price_mode: string; price: string | null }>();
  if (listing === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  if (listing.status !== "published" && listing.status !== "needs_confirm") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  const priceAtSave = listing.price_mode === "fixed" ? listing.price : null;
  await db
    .prepare(
      "INSERT INTO mk_saved (identity_id, listing_id, created_at, price_at_save) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT (identity_id, listing_id) DO NOTHING",
    )
    .bind(identityId, listingId, now, priceAtSave)
    .run();
  return getSavedState(db, identityId, listingId);
}
