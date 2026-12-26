/**
 * تفاصيل الإعلان v2 (سوق Micro — الموجة 3، أمر docs/market/orders/wave-3.md
 * الخطوة 1): طبقة المجال لقراءة التفاصيل العامة (M-09) — على جداول
 * الموجة 0 (mk_*) والمفاتيح القابلة للضبط من mk_settings (MK-16). عرض
 * المالك والإعلانات المشابهة في marketDetailOwner.ts (فصل DOC-034).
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
 *   404.
 *
 * مدخل نقي بلا HTTP في الاستدعاء — التحقق في api/marketDetailV2.ts؛ ساعات
 * التواصل تُقرأ من contact_hours JSONB بالبنية القانونية، و«متاح الآن»
 * تُحسب بتوقيت عمّان (clock.ts).
 */

import { ammanDateString, ammanMinutesOfDay, ammanWeekday, utcDatePlusDays } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { normalizeHours } from "./marketEditorDraft.ts";
import { MARKET_UNITS } from "./marketRef.ts";
import { priceText, quantityText } from "./marketQuery.ts";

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
  /** واتساب متاح للإعلان (whatsapp_mode ≠ none) — علم قدرة بلا رقم إطلاقاً. */
  hasWhatsapp: boolean;
  /** القناة المفضلة كما اختارها المورد. */
  preferredChannel: "call" | "whatsapp";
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
  city_id: number | null;
  area_id: number | null;
  category_id: number | null;
  subcategory_id: number | null;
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
  whatsapp_mode: string | null;
  preferred_channel: string | null;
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
  "l.city_id, l.area_id, l.category_id, l.subcategory_id, " +
  "l.delivery_mode, l.deliver_city_ids, l.serves_city_ids, l.payment_methods, l.contact_hours, l.description, " +
  "l.admin_reason, l.rejection_reason, " +
  "l.whatsapp_mode, l.preferred_channel, l.published_at, l.status, c.name_ar AS city_name, a.name_ar AS area_name, sub.name_full AS subcategory_name, " +
  "main.icon AS main_category_icon, v.id AS vendor_id, v.display_name AS vendor_name, " +
  "(v.verified_status = 'verified') AS vendor_verified, v.vendor_type, v.created_at AS vendor_member_since, " +
  "v.identity_id AS vendor_identity_id, " +
  "(SELECT COUNT(*)::int FROM mk_listing l2 WHERE l2.vendor_id = v.id AND l2.id <> l.id " +
  /* سوق-30: الظاهر كله كما يعرض التصفح — published وneeds_confirm. */
        "AND l2.status IN ('published', 'needs_confirm') AND l2.published_at IS NOT NULL) AS other_published " +
  "FROM mk_listing l " +
  "JOIN mk_city c ON c.id = l.city_id " +
  "LEFT JOIN mk_area a ON a.id = l.area_id " +
  "LEFT JOIN mk_category sub ON sub.id = l.subcategory_id " +
  "LEFT JOIN mk_category main ON main.id = COALESCE(sub.parent_id, l.category_id) " +
  "JOIN mk_vendor v ON v.id = l.vendor_id ";

/** يحمّل الإعلان أو يرمي 404 — الاستدعاء الواحد لكل التفاصيل. */
export async function loadListingRow(db: Db, id: string): Promise<ListingDetailRow> {
  const row = await db.prepare(`${DETAIL_SELECT}WHERE l.id = ?`).bind(id).first<ListingDetailRow>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  return row;
}

/** ساعات التواصل من JSONB — البنية القانونية أو «في أي وقت» عند الغياب.
 * سوق-5 (أمر المرحلة 1-ب): القارئ الواحد normalizeHours يفك النص المرمّل
 * مرة أو مرتين (الكتابة القديمة كانت تخزن نص jsonb لا كائناً فتعود
 * «في أي وقت» دائماً مهما حفظ المورد). */
function readContactHours(raw: unknown): ContactHoursView {
  const value = normalizeHours(raw);
  if (value === null) {
    return { always: true, days: null, from: null, to: null };
  }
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
export function computeAvailableNow(hours: ContactHoursView, now: number): boolean {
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

/** تجاوزات بناء التفاصيل (سوق-12 — أمر market-part1): عرض الإعلان كما
 * سيصبح بعد قبول نسخة معدلة — أعمدة المحتوى من اللقطة المدمجة، والأبناء
 * الفعّالون (سوق-4)، والمعرض الفعلي بمعرفاته (سوق-7). بلا تجاوز يبقى
 * بناء الأعمدة الحية كما هو حرفياً (المسار العام لم يتغير). */
export interface DetailOverride {
  content?: Record<string, unknown>;
  children?: import("./marketEditorApply.ts").ContentChildren;
  mediaIds?: string[];
}

/** يبني الحمولة كاملة من الصف — بلا أي رقم اتصال في أي حقل.
 * `override` (سوق-12): محتوى مدمج وأبناء ومعرض فعّال فوق الصف الحي. */
export async function buildDetail(
  db: Db,
  row: ListingDetailRow,
  views: number,
  override?: DetailOverride,
): Promise<ListingDetailView> {
  /* المحتوى المدمج (نسخة معلّقة): الأعمدة النصية من اللقطة والأسماء
   * (المدينة/المنطقة/القسم) تُعاد قراءتها لمعرّفات اللقطة الجديدة. */
  let effectiveRow = row;
  if (override?.content !== undefined) {
    const content = override.content;
    const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
    const idNum = (value: unknown): number | null =>
      typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
    const cityId = idNum(content.city_id);
    const areaId = idNum(content.area_id);
    const subcategoryId = idNum(content.subcategory_id);
    effectiveRow = {
      ...row,
      title: text(content.title),
      description: text(content.description),
      price_mode: text(content.price_mode),
      price: text(content.price),
      price_note: text(content.price_note),
      unit: text(content.unit),
      unit_other: text(content.unit_other),
      min_qty: text(content.min_qty),
      multiplier: text(content.multiplier),
      availability: text(content.availability),
      delivery_mode: text(content.delivery_mode),
      deliver_city_ids: Array.isArray(content.deliver_city_ids)
        ? (content.deliver_city_ids as number[])
        : null,
      serves_city_ids: Array.isArray(content.serves_city_ids)
        ? (content.serves_city_ids as number[])
        : null,
      payment_methods: Array.isArray(content.payment_methods)
        ? (content.payment_methods as string[])
        : null,
      whatsapp_mode: text(content.whatsapp_mode),
      preferred_channel: text(content.preferred_channel),
      contact_hours: content.contact_hours ?? null,
      condition: text(content.condition),
      made_in_jordan: content.made_in_jordan === true,
    };
    if (cityId !== null && cityId !== row.city_id) {
      const city = await db
        .prepare("SELECT name_ar FROM mk_city WHERE id = ?")
        .bind(cityId)
        .first<{ name_ar: string }>();
      if (city !== null) effectiveRow.city_name = city.name_ar;
    }
    if (areaId !== null && areaId !== row.area_id) {
      const area = await db
        .prepare("SELECT name_ar FROM mk_area WHERE id = ?")
        .bind(areaId)
        .first<{ name_ar: string }>();
      effectiveRow.area_name = area === null ? null : area.name_ar;
    }
    if (subcategoryId !== null && subcategoryId !== row.subcategory_id) {
      const sub = await db
        .prepare("SELECT name_full, parent_id FROM mk_category WHERE id = ?")
        .bind(subcategoryId)
        .first<{ name_full: string; parent_id: number | null }>();
      effectiveRow.subcategory_name = sub === null ? null : sub.name_full;
      if (sub !== null && sub.parent_id !== null) {
        const mainIcon = await db
          .prepare("SELECT icon FROM mk_category WHERE id = ?")
          .bind(sub.parent_id)
          .first<{ icon: string | null }>();
        effectiveRow.main_category_icon = mainIcon === null ? null : mainIcon.icon;
      }
    }
  }
  const detailRow = effectiveRow;
  const contactHours = readContactHours(detailRow.contact_hours);
  const [deliverCities, servesCities, galleryRows, tierRows, optionRows, propertyRows] = await Promise.all([
    cityNames(db, detailRow.deliver_city_ids),
    cityNames(db, detailRow.serves_city_ids),
    override?.mediaIds !== undefined
      ? Promise.resolve({ results: override.mediaIds.slice(0, 6).map(media_id => ({ media_id })) })
      : db
          .prepare(
            "SELECT lm.media_id FROM mk_listing_media lm WHERE lm.listing_id = ? " +
              "ORDER BY (lm.kind = 'cover') DESC, lm.sort ASC LIMIT 6",
          )
          .bind(row.id)
          .all<{ media_id: string }>(),
    override?.children !== undefined
      ? Promise.resolve({
          results: override.children.tiers.map(tier => ({
            from_qty: tier.fromQty,
            unit_price: tier.unitPrice,
          })),
        })
      : db
          .prepare(
            "SELECT t.from_qty::text AS from_qty, t.unit_price::text AS unit_price " +
              "FROM mk_listing_tier t WHERE t.listing_id = ? ORDER BY t.from_qty ASC",
          )
          .bind(row.id)
          .all<{ from_qty: string; unit_price: string }>(),
    override?.children !== undefined
      ? Promise.resolve({
          results: override.children.options.map((option, index) => ({
            id: `rev-${index}`,
            name: option.name,
            price: option.price,
            min_qty: option.minQty,
            availability: option.availability,
          })),
        })
      : db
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
    override?.children !== undefined
      ? db
          .prepare(
            "SELECT p.name, pv.value FROM mk_property_value pv " +
              "JOIN mk_property p ON p.id = pv.property_id WHERE pv.id = ANY(?::int[]) " +
              "ORDER BY p.sort ASC, pv.sort ASC",
          )
          .bind(override.children.propertyValueIds)
          .all<{ name: string; value: string }>()
      : db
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
    title: detailRow.title ?? "",
    subcategoryName: detailRow.subcategory_name,
    mainCategoryIcon: detailRow.main_category_icon,
    condition: detailRow.condition === "new" || detailRow.condition === "used" ? detailRow.condition : null,
    madeInJordan: detailRow.made_in_jordan === true,
    publishedAt: Number(detailRow.published_at ?? 0),
    views,
    freshness: resolveFreshness(detailRow.status, detailRow.availability),
    priceMode: (detailRow.price_mode as ListingDetailView["priceMode"]) ?? "contact",
    price: detailRow.price_mode === "contact" ? null : priceText(detailRow.price),
    priceNote: detailRow.price_mode === "contact" ? detailRow.price_note : null,
    tiers: tierRows.results.map(tier => ({
      fromQty: quantityText(tier.from_qty) ?? "",
      unitPrice: priceText(tier.unit_price) ?? "",
    })),
    unitId: detailRow.unit,
    unitOther: detailRow.unit_other,
    minQty: quantityText(detailRow.min_qty),
    multiplier: quantityText(detailRow.multiplier),
    areaName: detailRow.area_name,
    cityName: detailRow.city_name,
    availability: detailRow.availability,
    deliveryMode: detailRow.delivery_mode,
    deliverCities,
    servesCities,
    paymentMethods: detailRow.payment_methods ?? [],
    contactHours,
    availableNow: true,
    hasWhatsapp: detailRow.whatsapp_mode !== "none",
    preferredChannel: detailRow.preferred_channel === "whatsapp" ? "whatsapp" : "call",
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
    description: detailRow.description,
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
