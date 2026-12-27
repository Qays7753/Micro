/**
 * عرض المالك والإعلانات المشابهة (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 1): تتمة قراءة التفاصيل من
 * marketDetail.ts (فُصلت ليبقى الملفان في الشريط الطبيعي — DOC-034).
 *
 * - عرض المالك (§11): النسخة بأي حالة (403 لغير المالك) مع الإحصاءات
 *   7/30 (مشاهدات، اتصال، واتساب، حفظ — أرقام فقط §15.2) وسبب الشارة
 *   لما يحمل سبباً.
 * - المشابهة (§11): حتى market.similar_limit من القسم الفرعي نفسه (أو
 *   الرئيسي لمن لا فرع له) ببطاقات الشبكة نفسها.
 *
 * مدخل نقي بلا HTTP — الاستدعاء والتحقق في api/marketDetailV2.ts.
 */

import { ammanDateString, utcDatePlusDays } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { EMPTY_FILTERS, browseListings, type BrowseListingCard } from "./marketQuery.ts";
import { loadListingRow, viewsInWindow } from "./marketDetail.ts";
import { buildDetail, computeAvailableNow, type ListingDetailView } from "./marketDetailBuild.ts";

/** إحصاءات نافذة واحدة (§15.2): مشاهدات واتصال وواتساب وحفظ — أرقام فقط. */
export interface OwnerStatsWindow {
  views: number;
  calls: number;
  whatsapp: number;
  saves: number;
}

export interface OwnerListingDetailView {
  listing: ListingDetailView;
  status: string;
  statusReason: string | null;
  stats: { days7: OwnerStatsWindow; days30: OwnerStatsWindow };
}

async function ownerStatsWindow(
  db: Db,
  listingId: string,
  now: number,
  days: number,
): Promise<OwnerStatsWindow> {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const fromMs = now - days * DAY_MS;
  const today = ammanDateString(now);
  const fromDate = days > 1 ? utcDatePlusDays(today, -(days - 1)) : today;
  const [viewsRow, callsRow, whatsappRow, savesRow] = await Promise.all([
    db
      .prepare(
        "SELECT COALESCE(SUM(count), 0)::int AS n FROM mk_listing_view WHERE listing_id = ? AND day >= ?::date",
      )
      .bind(listingId, fromDate ?? today)
      .first<{ n: number }>(),
    db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM mk_contact_event WHERE listing_id = ? AND channel = 'call' AND created_at >= ?",
      )
      .bind(listingId, fromMs)
      .first<{ n: number }>(),
    db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM mk_contact_event WHERE listing_id = ? AND channel = 'whatsapp' AND created_at >= ?",
      )
      .bind(listingId, fromMs)
      .first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_saved WHERE listing_id = ? AND created_at >= ?")
      .bind(listingId, fromMs)
      .first<{ n: number }>(),
  ]);
  return {
    views: Number(viewsRow?.n ?? 0),
    calls: Number(callsRow?.n ?? 0),
    whatsapp: Number(whatsappRow?.n ?? 0),
    saves: Number(savesRow?.n ?? 0),
  };
}

/** عرض المالك — النسخة بأي حالة مع الإحصاءات 7/30 (403 لغير المالك). */
export async function getOwnerListingDetail(
  db: Db,
  id: string,
  identityId: string,
  now: number,
  viewWindowDays: number,
): Promise<OwnerListingDetailView> {
  const row = await loadListingRow(db, id);
  if (row.vendor_identity_id !== identityId) {
    throw new HttpError(403, "forbidden", { reason: "not_listing_owner" });
  }
  /* سوق-36 (أمر market-part1): إعلان محذوف يفتحه مالكه ← 410 كمسار
   * العرض العام («هذا الإعلان لم يعد متاحاً.») — كان يعيد 200. */
  if (row.status === "deleted") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  const listing = await buildDetail(db, row, await viewsInWindow(db, id, now, viewWindowDays));
  const [days7, days30] = await Promise.all([
    ownerStatsWindow(db, id, now, 7),
    ownerStatsWindow(db, id, now, 30),
  ]);
  return {
    listing: { ...listing, availableNow: computeAvailableNow(listing.contactHours, now) },
    status: row.status,
    statusReason:
      row.status === "rejected" || row.status === "needs_edit"
        ? (row.rejection_reason ?? row.admin_reason ?? null)
        : row.status === "admin_suspended"
          ? (row.admin_reason ?? null)
          : null,
    stats: { days7, days30 },
  };
}

/** الإعلانات المشابهة — القسم الفرعي نفسه (أو الرئيسي لمن لا فرع له). */
export async function getSimilarListings(
  db: Db,
  id: string,
  now: number,
  limit: number,
): Promise<BrowseListingCard[]> {
  const row = await db
    .prepare("SELECT l.subcategory_id, l.category_id FROM mk_listing l WHERE l.id = ?")
    .bind(id)
    .first<{ subcategory_id: number | null; category_id: number | null }>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  const filters =
    row.subcategory_id !== null
      ? { ...EMPTY_FILTERS, subcategoryId: row.subcategory_id }
      : row.category_id !== null
        ? { ...EMPTY_FILTERS, categoryId: row.category_id }
        : EMPTY_FILTERS;
  const result = await browseListings(db, {
    filters,
    sort: "newest",
    myLocation: null,
    cursor: null,
    limit: limit + 1,
    now,
    viewerIdentityId: null,
  });
  return result.items.filter(card => card.id !== id).slice(0, limit);
}
