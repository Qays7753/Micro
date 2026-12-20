/**
 * تحويلات إعلاناتي (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 1؛ مواصفة الشاشات 3.1 والكونسبت §17.1–§17.2): «أكّد التوفر»،
 * و«أعد النشر»، و«أعد الإظهار»، و«أوقف»، و«احذف» — كلها مالك حصراً
 * (403 لغيره و404 للمجهول عبر requireOwnListing في api/) وتحترم قاعدة
 * §17.2 الصريحة: التأكيد يعيد عدّاد الأيام إلى الصفر ولا يغيّر published_at
 * ولا الترتيب (ح15: «فوراً: ✓ في الزر» — لا إعادة ترتيب).
 *
 * حد الإعلانات الفعالة (§8.7): «أعد النشر» من hidden و«أعد الإظهار» من
 * paused يعيدان إعلاناً غير فعّال إلى الفعّال، فيفحصان الحد كما يفحصه
 * الإرسال (409 عند بلوغه) — إعادة النشر من needs_confirm تبقى فعّالة
 * فلا فحص. «احذف» نهائي بلا تراجع (S-09) ويُمنع على الموقوف إدارياً
 * (لا أزرار له في 3.1 — السبب ظاهر في الصف وحده).
 *
 * مدخل نقي بلا HTTP — الاستدعاء والملكية في api/.
 */

import type { Db } from "../db/db.ts";
import { countActiveListings, readActiveListingsLimit } from "./marketVendorProfile.ts";
import type { FullListingRow } from "./marketEditorDraft.ts";

/** نتائج الفحص المقدمة — 409 الحد في api/. */
export type LifecycleOutcome =
  | { ok: true; status: string; revisionStatus: "none" | "pending"; publishedAt: number | null }
  | { ok: false; reason: "limit" }
  | { ok: false; reason: "invalid_state" };

/** «أكّد التوفر» — published/needs_confirm → published وعدّاد أيام جديد.
 * §3.5: تأكيد التوفر لا يغيّر الترتيب — فلا يمس updated_at ولا published_at. */
export async function confirmAvailability(
  db: Db,
  row: FullListingRow,
  now: number,
): Promise<LifecycleOutcome> {
  if (row.status !== "published" && row.status !== "needs_confirm") {
    return { ok: false, reason: "invalid_state" };
  }
  await db
    .prepare("UPDATE mk_listing SET status = 'published', last_confirmed_at = ? WHERE id = ?")
    .bind(now, row.id)
    .run();
  return {
    ok: true,
    status: "published",
    revisionStatus: row.revision_status,
    publishedAt: row.published_at,
  };
}

/** «أعد النشر» — hidden/needs_confirm: الموثوق ينشر فوراً بتاريخ جديد (§17.2). */
export async function republishListing(
  db: Db,
  row: FullListingRow,
  trusted: boolean,
  now: number,
): Promise<LifecycleOutcome> {
  if (row.status !== "hidden" && row.status !== "needs_confirm") {
    return { ok: false, reason: "invalid_state" };
  }
  const wasActive = row.status === "needs_confirm";
  if (!wasActive) {
    /* hidden ليس فعّالاً — إعادة تنشيطه تفتح موضعاً في الحد (§8.7). */
    const [limit, active] = await Promise.all([
      readActiveListingsLimit(db),
      countActiveListings(db, row.vendor_id, row.id),
    ]);
    if (active >= limit) return { ok: false, reason: "limit" };
  }
  if (trusted) {
    await db
      .prepare(
        "UPDATE mk_listing SET status = 'published', published_at = ?, last_confirmed_at = ?, " +
          "updated_at = ? WHERE id = ?",
      )
      .bind(now, now, now, row.id)
      .run();
    return { ok: true, status: "published", revisionStatus: row.revision_status, publishedAt: now };
  }
  await db
    .prepare("UPDATE mk_listing SET status = 'pending', published_at = NULL, updated_at = ? WHERE id = ?")
    .bind(now, row.id)
    .run();
  return { ok: true, status: "pending", revisionStatus: row.revision_status, publishedAt: null };
}

/** «أعد الإظهار» — موقوف المورد يعود منشوراً (لا يُعد تأكيداً — §17.2). */
export async function restoreListing(db: Db, row: FullListingRow, now: number): Promise<LifecycleOutcome> {
  if (row.status !== "paused") {
    return { ok: false, reason: "invalid_state" };
  }
  const [limit, active] = await Promise.all([
    readActiveListingsLimit(db),
    countActiveListings(db, row.vendor_id, row.id),
  ]);
  if (active >= limit) return { ok: false, reason: "limit" };
  await db
    .prepare(
      "UPDATE mk_listing SET status = 'published', published_at = COALESCE(published_at, ?), " +
        "updated_at = ? WHERE id = ?",
    )
    .bind(now, now, row.id)
    .run();
  return {
    ok: true,
    status: "published",
    revisionStatus: row.revision_status,
    publishedAt: row.published_at,
  };
}

/** «أوقف» — منشور/يحتاج تأكيداً → موقوف المورد (S-09 يسبقه في الواجهة). */
export async function pauseListing(db: Db, row: FullListingRow, now: number): Promise<LifecycleOutcome> {
  if (row.status !== "published" && row.status !== "needs_confirm") {
    return { ok: false, reason: "invalid_state" };
  }
  await db
    .prepare("UPDATE mk_listing SET status = 'paused', updated_at = ? WHERE id = ?")
    .bind(now, row.id)
    .run();
  return { ok: true, status: "paused", revisionStatus: row.revision_status, publishedAt: row.published_at };
}

/** «احذف» — نهائي بلا تراجع (S-09)؛ لا حذف للموقوف إدارياً (لا أزرار له). */
export async function deleteListing(db: Db, row: FullListingRow, now: number): Promise<LifecycleOutcome> {
  if (row.status === "admin_suspended" || row.status === "deleted") {
    return { ok: false, reason: "invalid_state" };
  }
  await db
    .prepare("UPDATE mk_listing SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?")
    .bind(now, now, row.id)
    .run();
  return { ok: true, status: "deleted", revisionStatus: row.revision_status, publishedAt: row.published_at };
}
