import { likePattern } from "./marketQuery.ts";
import { normalizeArabicText } from "./marketText.ts";
/**
 * طوابير مراجعة السوق للإدارة (سوق Micro — الموجة 7، أمر
 * docs/market/orders/wave-7.md الخطوة 1؛ الكونسبت §17.1 والتصميم MK-28):
 * عدّادات «بانتظارك» الثلاثة (الإعلانات قيد المراجعة والنسخ المعدلة،
 * والبلاغات المفتوحة، والتوثيق قيد المراجعة) وقوائم التبويب الثلاث
 * (للمراجعة، نسخ معدلة، منشورة ببحث) بالبطاقة المصغرة — الغلاف والعنوان
 * والمورد والقسم والمنطقة والسعر ووقت الإرسال ووسم «نسخة معدلة».
 *
 * القراءة من جداول السوق v2 وحدها (mk_listing وmk_report وmk_vendor) —
 * مدخل نقي بلا HTTP؛ الاستدعاء من api/marketAdminV2.ts (المدير وحده
 * requireAdmin — الإدارة هي الفاعل بلا حارس عمل تجاري وبلا بوابة وحدة،
 * بأمر الخطوة 1 حرفياً) والاختبارات.
 */

import type { Db } from "../db/db.ts";

/** عدّادات GET /queue الثلاثة لقسم «السوق» في صفحة «بانتظارك». */
export interface MarketAdminQueueCounts {
  /** الإعلانات pending + النسخ revision_status='pending' (أمر الخطوة 1). */
  listings: number;
  /** البلاغات المفتوحة. */
  reports: number;
  /** التوثيق verified_status='pending'. */
  verification: number;
}

/** GET /queue — العدّادات الثلاثة من الجداول مباشرة. */
export async function marketAdminQueueCounts(db: Db): Promise<MarketAdminQueueCounts> {
  const [listingsRow, reportsRow, verificationRow] = await Promise.all([
    db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM mk_listing " +
          "WHERE status = 'pending' OR revision_status = 'pending'",
      )
      .first<{ n: number }>(),
    db.prepare("SELECT COUNT(*)::int AS n FROM mk_report WHERE status = 'open'").first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_vendor WHERE verified_status = 'pending'")
      .first<{ n: number }>(),
  ]);
  return {
    listings: Number(listingsRow?.n ?? 0),
    reports: Number(reportsRow?.n ?? 0),
    verification: Number(verificationRow?.n ?? 0),
  };
}

/** تبويب قوائم الإعلانات الثلاثة (أمر الخطوة 1). */
export type AdminListingsTab = "pending" | "revisions" | "published";

/** البطاقة المصغرة للقائمة — وفق أمر الخطوة 1 حرفياً. */
export interface AdminListingCard {
  id: string;
  listingNo: number;
  title: string;
  vendorId: string;
  vendorName: string;
  vendorVerified: boolean;
  /** اسم القسم الفرعي، أو الرئيسي حين لا فرع (عرض القائمة). */
  categoryName: string | null;
  areaName: string | null;
  cityName: string | null;
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  /** «من» لبداية الشريحة/الخيارات — يحسمها الاستعلام كما في بطاقة التصفح. */
  showFrom: boolean;
  hasImage: boolean;
  coverUrl: string | null;
  /** وقت الإرسال/آخر تحديث — للأقدم أولاً في طابور المراجعة. */
  submittedAt: number | null;
  status: string;
  revisionStatus: "none" | "pending";
}

interface AdminListingRow {
  id: string;
  listing_no: number;
  title: string | null;
  vendor_id: string;
  vendor_name: string | null;
  verified_status: string;
  category_name: string | null;
  area_name: string | null;
  city_name: string | null;
  price_mode: string | null;
  price: string | null;
  cover_media_id: string | null;
  updated_at: number;
  status: string;
  revision_status: string;
  min_tier_price: string | null;
  min_option_price: string | null;
}

const ADMIN_CARD_SELECT =
  "SELECT l.id, l.listing_no, l.title, l.vendor_id, v.display_name AS vendor_name, " +
  "v.verified_status, " +
  "(SELECT c.name_full FROM mk_category c WHERE c.id = COALESCE(l.subcategory_id, l.category_id)) AS category_name, " +
  "(SELECT a.name_ar FROM mk_area a WHERE a.id = l.area_id) AS area_name, " +
  "(SELECT ct.name_ar FROM mk_city ct WHERE ct.id = l.city_id) AS city_name, " +
  "l.price_mode, l.price, " +
  "(SELECT m.id FROM mk_listing_media lm JOIN media_object m ON m.id = lm.media_id " +
  "WHERE lm.listing_id = l.id ORDER BY (lm.kind = 'cover') DESC, lm.sort ASC LIMIT 1) AS cover_media_id, " +
  "l.updated_at, l.status, l.revision_status, " +
  "(SELECT MIN(t.unit_price) FROM mk_listing_tier t WHERE t.listing_id = l.id) AS min_tier_price, " +
  "(SELECT MIN(o.price) FROM mk_listing_option o WHERE o.listing_id = l.id AND o.price IS NOT NULL) AS min_option_price ";

/** GET /listings?tab=…&q=… — القائمة بالبطاقة المصغرة (بحد القراءة الطابوري). */
export async function adminListingsList(
  db: Db,
  tab: AdminListingsTab,
  q: string | null,
  page: number,
): Promise<AdminListingCard[]> {
  /* سوق-23 (أمر market-part1): مؤشر صفحة كالتصفح — كانت تقف عند 100 بلا
   * «عرض المزيد»؛ الصفحة صفرية الأساس والإزاحة داخلية (لا مدخل خارجي). */
  const safePage = Number.isInteger(page) && page > 0 ? page : 0;
  const where =
    tab === "pending"
      ? "l.status = 'pending' AND l.revision_status = 'none'"
      : tab === "revisions"
        ? "l.revision_status = 'pending'"
        : /* سوق-17 (أمر market-part1 + ملاحظة M-45): التبويب الثالث يضم
           * الظاهر كله والموقوف إدارياً وموقوف المورد والمخفي — كان published
           * وحده فيختفي الموقوف من شاشة الإدارة بلا زر. */
          "l.status IN ('published', 'needs_confirm', 'admin_suspended', 'paused', 'hidden')";
  /* سوق-18 (أمر market-part1): البحث بالتطبيع العربي نفسه (normalizeArabicText
   * + likePattern بESCAPE '\\') — كان toLowerCase وحده يفوّت «أكياس» أمام
   * title_norm المنقّح؛ ورقم الإعلان حين يكون النص كله أرقاماً، واسم
   * المورد يُطابق بعد تطبيع حروفه في SQL بtranslate (أإآ→ا، ة→ه، ى→ي). */
  const trimmed = (q ?? "").trim();
  const order = tab === "published" ? "l.published_at DESC" : "l.updated_at ASC";
  const isListingNo = /^[0-9]+$/.test(trimmed);
  const rows =
    trimmed === ""
      ? (
          await db
            .prepare(
              `${ADMIN_CARD_SELECT} FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id ` +
                `WHERE ${where} ORDER BY ${order} LIMIT 100 OFFSET ${safePage * 100}`,
            )
            .all<AdminListingRow>()
        ).results
      : (
          await db
            .prepare(
              `${ADMIN_CARD_SELECT} FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id ` +
                `WHERE ${where} AND (l.title_norm LIKE ? ESCAPE '\\'` +
                (isListingNo ? " OR l.listing_no = ?" : "") +
                ` OR translate(translate(translate(lower(v.display_name), 'أإآ', 'ااا'), 'ة', 'ه'), 'ى', 'ي') ` +
                `LIKE ? ESCAPE '\\') ORDER BY ${order} LIMIT 100 OFFSET ${safePage * 100}`,
            )
            .bind(
              likePattern(normalizeArabicText(trimmed)),
              ...(isListingNo ? [Number(trimmed)] : []),
              likePattern(normalizeArabicText(trimmed)),
            )
            .all<AdminListingRow>()
        ).results;
  return rows.map(row => toAdminCard(row));
}

function toAdminCard(row: AdminListingRow): AdminListingCard {
  const priceMode = (row.price_mode ?? "contact") as AdminListingCard["priceMode"];
  /* «من» بأسلوب بطاقة التصفح نفسه: حسب الكمية بأقل شريحة، وثابت/من يبدأ
   * من بأقل سعر خيار إن وجد (يحسمه الخادم — 3.4). */
  const showFrom = priceMode === "from" || (priceMode === "tiered" && row.min_tier_price !== null);
  let price: string | null = row.price;
  if (priceMode === "tiered") price = row.min_tier_price ?? row.price;
  if (priceMode === "fixed" && row.min_option_price !== null && row.min_option_price !== null) {
    const option = Number(row.min_option_price);
    const base = Number(row.price ?? "0");
    if (option < base) price = row.min_option_price;
  }
  return {
    id: String(row.id),
    listingNo: Number(row.listing_no),
    title: row.title ?? "",
    vendorId: String(row.vendor_id),
    vendorName: row.vendor_name ?? "",
    vendorVerified: row.verified_status === "verified",
    categoryName: row.category_name,
    areaName: row.area_name,
    cityName: row.city_name,
    priceMode,
    price,
    showFrom,
    hasImage: row.cover_media_id !== null,
    coverUrl: row.cover_media_id === null ? null : `/api/media/${row.cover_media_id}`,
    submittedAt: Number(row.updated_at),
    status: row.status,
    revisionStatus: row.revision_status === "pending" ? "pending" : "none",
  };
}
