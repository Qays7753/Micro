/**
 * تفاصيل الإعلان v2 (سوق Micro — الموجة 3، أمر docs/market/orders/wave-3.md
 * الخطوة 1): طبقة المجال لقراءة التفاصيل العامة (M-09) وعرض المالك
 * والإعلانات المشابهة — على جداول الموجة 0 (mk_*) والمفاتيح القابلة
 * للضبط من mk_settings (MK-16).
 *
 * - التفاصيل العامة: كل ما تحتاجه M-09 — المعرض (حتى 6 صور بترتيبها
 *   والغلاف أولاً)، الوسوم، العنوان، رقم الإعلان، النشر، المشاهدات في
 *   نافذة الإعداد، تنبيه الحداثة الوحيد، بطاقة السعر بطرائقها الأربع،
 *   الوحدة وأقل طلب والمضاعف، معلومات التعامل (الموقع والتوفر والتوصيل
 *   أو نطاق الخدمة وطرق الدفع وساعات التواصل مع «متاح الآن»)، المورد
 *   (الاسم والتوثيق والنوع و«عضو منذ» وعدد إعلاناته المنشورة الأخرى)،
 *   الخيارات، الوصف، الخصائص. **لا رقم اتصال في أي حقل** (§18.3 — الرقم
 *   من نقطة التواصل وحدها بعد الضغط).
 * - غير المنشور والمحذوف → 410 gone (نمط «لم يعد متاحاً»)؛ والمفقود →
 *   404. عرض المالك يرى نسخته بأي حالة (403 لغير المالك) مع الإحصاءات
 *   7/30 (مشاهدات، اتصال، واتساب، حفظ — أرقام فقط §15.2).
 * - المشابهة: حتى market.similar_limit من القسم الفرعي نفسه (أو الرئيسي
 *   لمن لا فرع له) ببطاقات الشبكة نفسها (§11).
 *
 * مدخل نقي بلا HTTP في الاستدعاء — التحقق في api/marketDetailV2.ts؛ ساعات
 * التواصل تُقرأ من contact_hours JSONB بالبنية القانونية، و«متاح الآن»
 * تُحسب بتوقيت عمّان (clock.ts).
 */

import { ammanDateString, ammanMinutesOfDay, ammanWeekday, utcDatePlusDays } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { MARKET_UNITS } from "./marketRef.ts";
import {
  browseListings,
  priceText,
  quantityText,
  EMPTY_FILTERS,
  type BrowseListingCard,
} from "./marketQuery.ts";

/** ساعات التواصل كما تُقرأ من contact_hours (بنية المحرر القانونية). */
export interface ContactHoursView {
  always: boolean;
  days: string[] | null;
  from: string | null;
  to: string | null;
}

/** شريحة سعر حسب الكمية — «من {N}» وسعر الوحدة. */
export interface ListingTierView {
  fromQty: string;
  unitPrice: string;
}

/** خيار منتج — الاسم وسعره وأقل طلبه وتوفره. */
export interface ListingOptionView {
  id: string;
  name: string;
  price: string | null;
  minQty: string | null;
  availability: string | null;
}

/** خاصية قسم مختارة — «المادة: كرتون». */
export interface ListingPropertyView {
  name: string;
  value: string;
}

/** صورة المعرض — الغلاف أولاً بترتيب المورد، حتى 6. */
export interface ListingMediaView {
  mediaId: string;
  url: string;
}

/** التفاصيل العامة كما تستهلكها M-09 (حقول العرض وحدها — بلا أي رقم). */
export interface ListingDetailView {
  id: string;
  listingNo: number;
  title: string;
  subcategoryName: string | null;
  mainCategoryIcon: string | null;
  condition: "new" | "used" | null;
  madeInJordan: boolean;
  publishedAt: number;
  views: number;
  freshness: "needs_confirm" | "temporarily_unavailable" | "busy" | null;
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  priceNote: string | null;
  tiers: ListingTierView[];
  unitId: string | null;
  unitOther: string | null;
  minQty: string | null;
  multiplier: string | null;
  areaName: string | null;
  cityName: string;
  availability: string | null;
  deliveryMode: string | null;
  deliverCities: { id: number; name: string }[];
  servesCities: { id: number; name: string }[];
  paymentMethods: string[];
  contactHours: ContactHoursView;
  availableNow: boolean;
  vendor: {
    id: string;
    displayName: string;
    verified: boolean;
    vendorType: string;
    memberSince: number;
    otherPublishedCount: number;
  };
  gallery: ListingMediaView[];
  options: ListingOptionView[];
  description: string | null;
  properties: ListingPropertyView[];
}

/** صف التحميل الواحد مع كل ما يلزم التفاصيل (بلا الأعمدة متعددة الصفوف). */
interface ListingDetailRow {
  id: string;
  listing_no: number;
  title: string | null;
  subcategory_name: string | null;
  main_category_icon: string | null;
  condition: string | null;
  made_in_jordan: boolean;
  published_at: number | null;
  status: string;
  price_mode: string | null;
  price: string | null;
  price_note: string | null;
  unit: string | null;
  unit_other: string | null;
  min_qty: string | null;
  multiplier: string | null;
  availability: string | null;
  delivery_mode: string | null;
  deliver_city_ids: number[] | null;
  serves_city_ids: number[] | null;
  payment_methods: string[] | null;
  contact_hours: unknown;
  description: string | null;
  admin_reason: string | null;
  rejection_reason: string | null;
  city_name: string;
  area_name: string | null;
  vendor_id: string;
  vendor_name: string;
  vendor_verified: boolean;
  vendor_type: string;
  vendor_member_since: number;
  other_published: number;
  vendor_identity_id: string;
}

const DETAIL_SELECT =
  "SELECT l.id, l.listing_no, l.title, l.price_mode, l.price::text AS price, l.price_note, l.unit, l.unit_other, " +
  "l.min_qty::text AS min_qty, l.multiplier::text AS multiplier, l.availability, l.condition, l.made_in_jordan, " +
  "l.delivery_mode, l.deliver_city_ids, l.serves_city_ids, l.payment_methods, l.contact_hours, l.description, " +
  "l.admin_reason, l.rejection_reason, " +
  "l.published_at, l.status, c.name_ar AS city_name, a.name_ar AS area_name, sub.name_full AS subcategory_name, " +
  "main.icon AS main_category_icon, v.id AS vendor_id, v.display_name AS vendor_name, " +
  "(v.verified_status = 'verified') AS vendor_verified, v.vendor_type, v.created_at AS vendor_member_since, " +
  "v.identity_id AS vendor_identity_id, " +
  "(SELECT COUNT(*)::int FROM mk_listing l2 WHERE l2.vendor_id = v.id AND l2.id <> l.id " +
  "AND l2.status IN ('published') AND l2.published_at IS NOT NULL) AS other_published " +
  "FROM mk_listing l " +
  "JOIN mk_city c ON c.id = l.city_id " +
  "LEFT JOIN mk_area a ON a.id = l.area_id " +
  "LEFT JOIN mk_category sub ON sub.id = l.subcategory_id " +
  "LEFT JOIN mk_category main ON main.id = COALESCE(sub.parent_id, l.category_id) " +
  "JOIN mk_vendor v ON v.id = l.vendor_id ";

/** يحمّل الإعلان أو يرمي 404 — الاستدعاء الواحد لكل التفاصيل. */
async function loadListingRow(db: Db, id: string): Promise<ListingDetailRow> {
  const row = await db.prepare(`${DETAIL_SELECT}WHERE l.id = ?`).bind(id).first<ListingDetailRow>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  return row;
}

/** ساعات التواصل من JSONB — البنية القانونية أو «في أي وقت» عند الغياب. */
function readContactHours(raw: unknown): ContactHoursView {
  if (raw === null || raw === undefined || typeof raw !== "object") {
    return { always: true, days: null, from: null, to: null };
  }
  const value = raw as { always?: unknown; days?: unknown; from?: unknown; to?: unknown };
  if (value.always === true) return { always: true, days: null, from: null, to: null };
  if (Array.isArray(value.days) && typeof value.from === "string" && typeof value.to === "string") {
    const days = value.days.filter((day): day is string => typeof day === "string");
    return { always: false, days, from: value.from, to: value.to };
  }
  return { always: true, days: null, from: null, to: null };
}

/** «09:30» → دقائق اليوم، أو null عند سوء الصيغة. */
function minutesOfDay(time: string | null): number | null {
  if (time === null) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (match === null) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 24 || minute > 59) return null;
  return hour * 60 + minute;
}

/** «متاح الآن»: اليوم من أيام الساعات والوقت داخل [من، إلى] بتوقيت عمّان. */
function computeAvailableNow(hours: ContactHoursView, now: number): boolean {
  if (hours.always) return true;
  const from = minutesOfDay(hours.from);
  const to = minutesOfDay(hours.to);
  if (hours.days === null || from === null || to === null) return false;
  const minutes = ammanMinutesOfDay(now);
  return hours.days.includes(ammanWeekday(now)) && minutes >= from && minutes <= to;
}

/** المدن من مصفوفة معرفات مع أسمائها — بترتيب المصفوفة كما رتبها المورد. */
async function cityNames(db: Db, ids: number[] | null): Promise<{ id: number; name: string }[]> {
  if (ids === null || ids.length === 0) return [];
  const rows = await db
    .prepare("SELECT id, name_ar FROM mk_city WHERE id = ANY(?::int[]) ORDER BY array_position(?::int[], id)")
    .bind(ids, ids)
    .all<{ id: number; name_ar: string }>();
  return rows.results.map(city => ({ id: Number(city.id), name: city.name_ar }));
}

/** يحسم تنبيه الحداثة الوحيد (§9 — واحد فقط لا يجتمعان). */
function resolveFreshness(status: string, availability: string | null): ListingDetailView["freshness"] {
  if (status === "needs_confirm") return "needs_confirm";
  if (availability === "out_of_stock") return "temporarily_unavailable";
  if (availability === "busy") return "busy";
  return null;
}

/** يبني الحمولة كاملة من الصف — بلا أي رقم اتصال في أي حقل. */
async function buildDetail(db: Db, row: ListingDetailRow, views: number): Promise<ListingDetailView> {
  const contactHours = readContactHours(row.contact_hours);
  const [deliverCities, servesCities, galleryRows, tierRows, optionRows, propertyRows] = await Promise.all([
    cityNames(db, row.deliver_city_ids),
    cityNames(db, row.serves_city_ids),
    db
      .prepare(
        "SELECT lm.media_id FROM mk_listing_media lm WHERE lm.listing_id = ? " +
          "ORDER BY (lm.kind = 'cover') DESC, lm.sort ASC LIMIT 6",
      )
      .bind(row.id)
      .all<{ media_id: string }>(),
    db
      .prepare(
        "SELECT t.from_qty::text AS from_qty, t.unit_price::text AS unit_price " +
          "FROM mk_listing_tier t WHERE t.listing_id = ? ORDER BY t.from_qty ASC",
      )
      .bind(row.id)
      .all<{ from_qty: string; unit_price: string }>(),
    db
      .prepare(
        "SELECT o.id, o.name, o.price::text AS price, o.min_qty::text AS min_qty, o.availability " +
          "FROM mk_listing_option o WHERE o.listing_id = ? ORDER BY o.sort ASC, o.id ASC",
      )
      .bind(row.id)
      .all<{
        id: string;
        name: string;
        price: string | null;
        min_qty: string | null;
        availability: string | null;
      }>(),
    db
      .prepare(
        "SELECT p.name, pv.value FROM mk_listing_property_value lpv " +
          "JOIN mk_property_value pv ON pv.id = lpv.property_value_id " +
          "JOIN mk_property p ON p.id = pv.property_id WHERE lpv.listing_id = ? " +
          "ORDER BY p.sort ASC, pv.sort ASC",
      )
      .bind(row.id)
      .all<{ name: string; value: string }>(),
  ]);
  return {
    id: row.id,
    listingNo: Number(row.listing_no),
    title: row.title ?? "",
    subcategoryName: row.subcategory_name,
    mainCategoryIcon: row.main_category_icon,
    condition: row.condition === "new" || row.condition === "used" ? row.condition : null,
    madeInJordan: row.made_in_jordan === true,
    publishedAt: Number(row.published_at ?? 0),
    views,
    freshness: resolveFreshness(row.status, row.availability),
    priceMode: (row.price_mode as ListingDetailView["priceMode"]) ?? "contact",
    price: row.price_mode === "contact" ? null : priceText(row.price),
    priceNote: row.price_mode === "contact" ? row.price_note : null,
    tiers: tierRows.results.map(tier => ({
      fromQty: quantityText(tier.from_qty) ?? "",
      unitPrice: priceText(tier.unit_price) ?? "",
    })),
    unitId: row.unit,
    unitOther: row.unit_other,
    minQty: quantityText(row.min_qty),
    multiplier: quantityText(row.multiplier),
    areaName: row.area_name,
    cityName: row.city_name,
    availability: row.availability,
    deliveryMode: row.delivery_mode,
    deliverCities,
    servesCities,
    paymentMethods: row.payment_methods ?? [],
    contactHours,
    availableNow: true,
    vendor: {
      id: row.vendor_id,
      displayName: row.vendor_name,
      verified: row.vendor_verified === true,
      vendorType: row.vendor_type,
      memberSince: Number(row.vendor_member_since),
      otherPublishedCount: Number(row.other_published),
    },
    gallery: galleryRows.results.map(media => ({
      mediaId: media.media_id,
      url: `/api/media/${media.media_id}`,
    })),
    options: optionRows.results.map(option => ({
      id: option.id,
      name: option.name,
      price: priceText(option.price),
      minQty: quantityText(option.min_qty),
      availability: option.availability,
    })),
    description: row.description,
    properties: propertyRows.results.map(property => ({ name: property.name, value: property.value })),
  };
}

/** عدد المشاهدات في نافذة الإعداد (مجموع عدادات mk_listing_view بالأيام). */
export async function viewsInWindow(
  db: Db,
  listingId: string,
  now: number,
  windowDays: number,
): Promise<number> {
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

/** التفاصيل العامة — 410 لكل ما ليس منشوراً أو «يحتاج تأكيد التوفر». */
export async function getListingDetail(
  db: Db,
  id: string,
  now: number,
  viewWindowDays: number,
): Promise<ListingDetailView> {
  const row = await loadListingRow(db, id);
  if (row.status !== "published" && row.status !== "needs_confirm") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  const views = await viewsInWindow(db, id, now, viewWindowDays);
  const detail = await buildDetail(db, row, views);
  return { ...detail, availableNow: computeAvailableNow(detail.contactHours, now) };
}

/** وحدة الإعلان بصيغتي المفرد والجمع لجملة الكمية (10.1) — «أخرى» نصها في الصيغ. */
export function unitFormsOf(
  unitId: string | null,
  unitOther: string | null,
): { singular: string; plural: string } {
  if (unitId !== null) {
    const unit = MARKET_UNITS.find(candidate => candidate.id === unitId);
    if (unit !== undefined) return { singular: unit.singular, plural: unit.plural };
  }
  const free = unitOther ?? unitId ?? "";
  return { singular: free, plural: free };
}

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
  });
  return result.items.filter(card => card.id !== id).slice(0, limit);
}
