/**
 * قراءة المحفوظة (سوق Micro — الموجة 6، أمر docs/market/orders/wave-6.md
 * الخطوة 1؛ مواصفة M-11 والكونسبت §13.1): قائمة محفوظات الحساب — الأحدث
 * حفظاً أولاً — بالبطاقة المصغرة نفسها (حقل BrowseListingCard)، مع حالة
 * «لم يعد متاحاً» (state="unavailable" للمحذوف/الموقوف/غير المنشور — يبقى
 * في مكانه وعليه «أزل») ووسم «تغيّر السعر» (سعر ثابت فقط، خلال 7 أيام من
 * الحفظ: مقارنة price_at_save بالسعر الحالي — بلا عمود جديد، حكم الخطوة 0)،
 * والعدد الكلي. مصدر القراءة mk_saved وحدها. مدخل نقي بلا HTTP.
 */

import type { Db } from "../db/db.ts";
import { type BrowseListingCard, resolveBadge, priceText, quantityText } from "./marketQuery.ts";

/** صف الإعلان المحفوظ كما يقرأه الاستعلام (الأعمدة الخام). */
interface SavedRowSql {
  listing_id: string;
  listing_no: number;
  title: string | null;
  status: string;
  price_mode: string | null;
  price: string | null;
  unit: string | null;
  unit_other: string | null;
  min_qty: string | null;
  availability: string | null;
  condition: string | null;
  made_in_jordan: boolean | null;
  delivery_mode: string | null;
  published_at: number;
  city_name: string;
  area_name: string | null;
  verified: boolean;
  tier_price: string | null;
  option_min_price: string | null;
  cover_media_id: string | null;
  saved_at: number;
  price_at_save: string | null;
  /** سوق-54: وقت تغيّر السعر — يُكتب في التحديث السريع وتطبيق التعديل. */
  price_changed_at: number | null;
  /** سوق-50: أيقونة القسم الرئيسي. */
  category_icon: string | null;
}

/** صف المحفوظة للواجهة — البطاقة المصغرة وخصوصيتا M-11. */
export interface SavedListingRow extends BrowseListingCard {
  /** «لم يعد متاحاً» للمحذوف/الموقوف/غير المنشور (يبقى في مكانه). */
  state: "default" | "unavailable";
  /** «تغيّر السعر» — سعر ثابت فقط خلال 7 أيام من تغيّره وبعد الحفظ. */
  priceChanged: boolean;
  /** وقت الحفظ — ترتيب «الأحدث حفظاً أولاً». */
  savedAt: number;
}

export interface SavedListView {
  items: SavedListingRow[];
  count: number;
}

/** نافذة وسم «تغيّر السعر» — 7 أيام من تغيّر السعر نفسه (§13.1 — سوق-54). */
export const SAVED_PRICE_CHANGE_MS = 7 * 24 * 60 * 60 * 1000;

/** الحالات العامة التي تبقى متاحة (نفس حكم الحفظ في الموجة 3). */
const PUBLIC_STATUSES = ["published", "needs_confirm"];

const SAVED_SELECT =
  "SELECT s.listing_id, l.listing_no, l.title, l.status, l.price_mode, l.price::text AS price, " +
  "l.unit, l.unit_other, l.min_qty::text AS min_qty, l.availability, l.condition, l.made_in_jordan, " +
  "l.delivery_mode, l.published_at, l.price_changed_at, " +
  /* سوق-50: أيقونة القسم الرئيسي بديل الصورة — نفس قاعدة الشبكة. */
  "(SELECT m2.icon FROM mk_category s2 LEFT JOIN mk_category m2 ON m2.id = COALESCE(s2.parent_id, s2.id) " +
  "WHERE s2.id = COALESCE(l.subcategory_id, l.category_id)) AS category_icon, " +
  "c.name_ar AS city_name, a.name_ar AS area_name, " +
  "(v.verified_status = 'verified') AS verified, s.created_at AS saved_at, s.price_at_save::text AS price_at_save, " +
  "(SELECT t.unit_price::text FROM mk_listing_tier t WHERE t.listing_id = l.id ORDER BY t.from_qty DESC LIMIT 1) AS tier_price, " +
  "(SELECT o.price::text FROM mk_listing_option o WHERE o.listing_id = l.id ORDER BY o.price ASC LIMIT 1) AS option_min_price, " +
  "(SELECT m.id FROM mk_listing_media lm JOIN media_object m ON m.id = lm.media_id " +
  "WHERE lm.listing_id = l.id ORDER BY (lm.kind = 'cover') DESC, lm.sort ASC LIMIT 1) AS cover_media_id " +
  "FROM mk_saved s " +
  "JOIN mk_listing l ON l.id = s.listing_id " +
  "JOIN mk_city c ON c.id = l.city_id " +
  "LEFT JOIN mk_area a ON a.id = l.area_id " +
  "JOIN mk_vendor v ON v.id = l.vendor_id " +
  "WHERE s.identity_id = ? " +
  "ORDER BY s.created_at DESC, s.listing_id";

/** الصف إلى بطاقة M-11 — نفس منطق البطاقة (3.4) وخصوصيتا الموجة. */
function toSavedRow(row: SavedRowSql, now: number): SavedListingRow {
  const base = row.price_mode === "tiered" ? row.tier_price : row.price_mode === "contact" ? null : row.price;
  const optionMin = row.option_min_price;
  let showFrom = row.price_mode === "tiered";
  let resolved = base;
  if (base !== null && optionMin !== null && Number(optionMin) < Number(base)) {
    resolved = optionMin;
    showFrom = true;
  }
  const unavailable = !PUBLIC_STATUSES.includes(row.status);
  /* «تغيّر السعر» (سوق-54 — أمر باقي السوق): السعر الحالي مختلف عن سعر
   * وقت الحفظ، والتغيير وقع بعد الحفظ، وخلال 7 أيام من وقت التغيير —
   * لا من وقت الحفظ (الكونسبت §13.1: الوسم 7 أيام بعد تغيّر السعر؛
   * price_changed_at يُكتب في التحديث السريع وتطبيق التعديل فقط). */
  const priceChanged =
    !unavailable &&
    row.price_mode === "fixed" &&
    row.price_at_save !== null &&
    row.price !== null &&
    Number(row.price) !== Number(row.price_at_save) &&
    row.price_changed_at !== null &&
    Number(row.price_changed_at) > Number(row.saved_at) &&
    now - Number(row.price_changed_at) <= SAVED_PRICE_CHANGE_MS;
  return {
    id: String(row.listing_id),
    listingNo: Number(row.listing_no),
    title: row.title ?? "",
    priceMode: (row.price_mode as SavedListingRow["priceMode"]) ?? "contact",
    price: resolved === null ? null : priceText(resolved),
    showFrom,
    unitId: row.unit,
    unitOther: row.unit_other,
    minQty: quantityText(row.min_qty),
    areaName: row.area_name,
    cityName: row.city_name,
    publishedAt: Number(row.published_at),
    verified: row.verified === true,
    badge: resolveBadge({
      availability: row.availability,
      condition: row.condition,
      made_in_jordan: row.made_in_jordan === true,
    }),
    stale: row.status === "needs_confirm",
    categoryIcon: row.category_icon,
    hasImage: row.cover_media_id !== null,
    coverUrl: row.cover_media_id === null ? null : `/api/media/${row.cover_media_id}`,
    delivers: row.delivery_mode === "deliver",
    state: unavailable ? "unavailable" : "default",
    priceChanged,
    savedAt: Number(row.saved_at),
  };
}

/** محفوظات الحساب — الأحدث حفظاً أولاً مع العدد الكلي. */
export async function readSavedListings(db: Db, identityId: string, now: number): Promise<SavedListView> {
  const rows = await db.prepare(SAVED_SELECT).bind(identityId).all<SavedRowSql>();
  const items = rows.results.map(row => toSavedRow(row, now));
  return { items, count: items.length };
}
