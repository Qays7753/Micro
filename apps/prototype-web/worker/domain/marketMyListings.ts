/**
 * قائمة إعلاناتي (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 1؛ مواصفة S-01 والكونسبت §15): قراءة المورد لإعلاناته — الصفوف
 * (الشارة والسعر بصيغة البطاقة 3.4 والـmeta بحسب الحالة وإحصاء 30 يوماً
 * لكل صف)، وأعداد التبويبات الخمسة (وشارة «تحتاج إجراء» = عددها)، وملخص
 * «آخر 30 يوماً» الثلاثة (منشورة/مشاهدات/تواصل)، والبحث في كل الإعلانات
 * (أعداد التبويبات تصير أعداد المطابق)، والترتيب «الأحدث تغييراً أولاً»
 * (updated_at). صف المورد وحالة التوثيق وحد الفعالة تُعاد مع القائمة
 * (فتحة واحدة لS-01 كلها). مدخل نقي بلا HTTP.
 */

import type { Db } from "../db/db.ts";
import { ammanDateString, utcDatePlusDays } from "../clock.ts";
import { priceText } from "./marketQuery.ts";
import { readActiveListingsLimit, type VendorProfileRow } from "./marketVendorProfile.ts";

/** التبويبات الخمسة (3.1) وأصحابها — وشارة «تحتاج إجراء» عددها. */
export interface MyListingsTabs {
  published: number;
  needsAction: number;
  review: number;
  drafts: number;
  paused: number;
}

export interface MyListingRow {
  id: string;
  listingNo: number;
  title: string;
  status: string;
  revisionStatus: "none" | "pending";
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  showFrom: boolean;
  unitId: string | null;
  unitOther: string | null;
  /** مسار صورة الغلاف — بديل أيقونة القسم عند تعذرها في الواجهة (§8.6). */
  coverUrl: string | null;
  /** سبب الشارة — «السبب: {السبب}» للمحتاج تعديلاً والمرفوض والموقوف إدارياً. */
  reason: string | null;
  /** «أُخفي {التاريخ}.» — تاريخ الإخفاء الحتمي (مرساة الدورة + عتبة 60). */
  hiddenAt: number | null;
  /** «يُخفى بعد {N} أيام إن لم تؤكد توفره.» — يحسبه الخادم من المرساة. */
  hideInDays: number | null;
  /** «آخر تعديل {الوقت النسبي}.» للمسودات — والترتيب بالأحدث تغيراً أولاً. */
  updatedAt: number;
  /** إحصاء الصف (30 يوماً): «المشاهدات {N} · التواصل {N}». */
  stats30: { views: number; contacts: number };
}

export interface MyListingsView {
  vendor: Pick<VendorProfileRow, "displayName" | "vendorType" | "verifiedStatus" | "verifiedReason">;
  activeListings: number;
  activeListingsLimit: number;
  stats30: { published: number; views: number; contacts: number };
  tabs: MyListingsTabs;
  rows: MyListingRow[];
}

/** معرّف التبويب القانوني (الواجهة تختار «تحتاج إجراء» إن لم يكن صفراً). */
export type MyListingsTabId = "published" | "action" | "review" | "drafts" | "paused";

const TAB_STATUSES: Record<MyListingsTabId, string[]> = {
  published: ["published"],
  action: ["needs_edit", "rejected", "needs_confirm", "hidden"],
  review: ["pending"],
  drafts: ["draft"],
  paused: ["paused", "admin_suspended"],
};

const DAY_MS = 24 * 60 * 60 * 1000;

interface MyRowSql {
  id: string;
  listing_no: number;
  title: string | null;
  status: string;
  revision_status: "none" | "pending";
  price_mode: string | null;
  price: string | null;
  tier_price: string | null;
  option_min_price: string | null;
  unit: string | null;
  unit_other: string | null;
  cover_media_id: string | null;
  rejection_reason: string | null;
  admin_reason: string | null;
  published_at: number | null;
  last_confirmed_at: number | null;
  updated_at: number;
}

/** يهرب محارف البدل في LIKE كي يبقى البحث حرفياً بلا مفاجآت (نمط التصفح). */
function likePattern(normalized: string): string {
  const escaped = normalized.replace(/[%_\\]/g, "\\$&");
  return `%${escaped}%`;
}

/** قائمة إعلاناتي — التبويب والبحث بحسب سؤال الواجهة (hideMs من env في api/). */
export async function readMyListings(
  db: Db,
  vendor: VendorProfileRow & { id: string },
  now: number,
  tab: MyListingsTabId,
  query: string | null,
  normalize: (text: string) => string,
  hideMs: number,
): Promise<MyListingsView> {
  const DAY_WINDOW = 30 * DAY_MS;
  /* نفس نافذة إحصاءات المالك (موجة 3): تاريخ عمان لا UTC (§0.5). */
  const today = ammanDateString(now);
  const fromDate = utcDatePlusDays(today, -29) ?? today;

  const search = query !== null && query.trim() !== "" ? likePattern(normalize(query.trim())) : null;
  /* البحث يبحث في كل الإعلانات (S-01): المطابق في التبويب الحالي، وأعداد
   * التبويبات أعداد المطابق — الاستعلام واحد والشرط واحد للاثنين. */
  const rowsSql = await db
    .prepare(
      "SELECT l.id, l.listing_no, l.title, l.status, l.revision_status, l.price_mode, l.price::text AS price, " +
        "(SELECT t.unit_price::text FROM mk_listing_tier t WHERE t.listing_id = l.id ORDER BY t.from_qty DESC LIMIT 1) AS tier_price, " +
        "(SELECT o.price::text FROM mk_listing_option o WHERE o.listing_id = l.id ORDER BY o.price ASC LIMIT 1) AS option_min_price, " +
        "l.unit, l.unit_other, " +
        "(SELECT m.media_id FROM mk_listing_media m WHERE m.listing_id = l.id ORDER BY m.sort ASC LIMIT 1) AS cover_media_id, " +
        "l.rejection_reason, l.admin_reason, l.published_at, l.last_confirmed_at, l.updated_at " +
        "FROM mk_listing l WHERE l.vendor_id = ? AND l.status <> 'deleted' " +
        (search === null ? "" : "AND l.title_norm LIKE ? ESCAPE '\\' ") +
        "ORDER BY l.updated_at DESC, l.listing_no DESC",
    )
    .bind(vendor.id, ...(search === null ? [] : [search]))
    .all<MyRowSql>();

  const statsRows = await Promise.all([
    db
      .prepare(
        "SELECT v.listing_id, COALESCE(SUM(v.count), 0)::int AS n FROM mk_listing_view v " +
          "JOIN mk_listing l ON l.id = v.listing_id AND l.vendor_id = ? AND l.status <> 'deleted' " +
          "WHERE v.day >= ?::date GROUP BY v.listing_id",
      )
      .bind(vendor.id, fromDate)
      .all<{ listing_id: string; n: number }>(),
    db
      .prepare(
        "SELECT c.listing_id, COUNT(*)::int AS n FROM mk_contact_event c " +
          "JOIN mk_listing l ON l.id = c.listing_id AND l.vendor_id = ? AND l.status <> 'deleted' " +
          "WHERE c.created_at >= ? GROUP BY c.listing_id",
      )
      .bind(vendor.id, now - DAY_WINDOW)
      .all<{ listing_id: string; n: number }>(),
  ]);
  const viewsByListing = new Map(statsRows[0].results.map(row => [row.listing_id, Number(row.n)]));
  const contactsByListing = new Map(statsRows[1].results.map(row => [row.listing_id, Number(row.n)]));
  const views30 = [...viewsByListing.values()].reduce((sum, value) => sum + value, 0);
  const contacts30 = [...contactsByListing.values()].reduce((sum, value) => sum + value, 0);

  /* سوق-66 (أمر باقي السوق): أعداد التبويبات وحدها تتأثر بالبحث (S-01
   * البند 1) — الإعلانات الفعالة وملخص «منشورة» من استعلام بلا نص البحث
   * (كانت الفعالة تصفر أثناء البحث والملخص يخالف تبويبه). */
  const [tabsRow, baseTabsRow, limit] = await Promise.all([
    db
      .prepare(
        "SELECT l.status, COUNT(*)::int AS n FROM mk_listing l WHERE l.vendor_id = ? AND l.status <> 'deleted' " +
          (search === null ? "" : "AND l.title_norm LIKE ? ESCAPE '\\' ") +
          "GROUP BY l.status",
      )
      .bind(vendor.id, ...(search === null ? [] : [search]))
      .all<{ status: string; n: number }>(),
    db
      .prepare(
        "SELECT status, COUNT(*)::int AS n FROM mk_listing WHERE vendor_id = ? AND status <> 'deleted' GROUP BY status",
      )
      .bind(vendor.id)
      .all<{ status: string; n: number }>(),
    readActiveListingsLimit(db),
  ]);

  const byStatus = new Map(tabsRow.results.map(row => [row.status, Number(row.n)]));
  const tabCount = (statuses: string[]): number =>
    statuses.reduce((sum, status) => sum + (byStatus.get(status) ?? 0), 0);
  /* سوق-66: بلا نص البحث — للفعالة ولملخص «منشورة» (= تبويبها بلا بحث). */
  const baseByStatus = new Map(baseTabsRow.results.map(row => [row.status, Number(row.n)]));
  const baseTabCount = (statuses: string[]): number =>
    statuses.reduce((sum, status) => sum + (baseByStatus.get(status) ?? 0), 0);
  const activeListings =
    (baseByStatus.get("published") ?? 0) +
    (baseByStatus.get("pending") ?? 0) +
    (baseByStatus.get("needs_confirm") ?? 0);

  const tabStatuses = TAB_STATUSES[tab];
  const rows: MyListingRow[] = rowsSql.results
    .filter(row => tabStatuses.includes(row.status))
    .map(row => {
      /* السعر بصيغة البطاقة (3.4) — نفس حسم قائمة التصفح حرفياً. */
      const base =
        row.price_mode === "tiered" ? row.tier_price : row.price_mode === "contact" ? null : row.price;
      const optionMin = row.option_min_price;
      let showFrom = row.price_mode === "tiered";
      let resolved = base;
      if (base !== null && optionMin !== null && Number(optionMin) < Number(base)) {
        resolved = optionMin;
        showFrom = true;
      }
      /* مرساة الحداثة (§17.2) — العدّاد من آخر تأكيد أو النشر. */
      const anchor = Number(row.last_confirmed_at ?? row.published_at ?? 0);
      const ageDays = anchor === 0 ? Number.POSITIVE_INFINITY : (now - anchor) / DAY_MS;
      return {
        id: row.id,
        listingNo: Number(row.listing_no),
        title: row.title ?? "",
        status: row.status,
        revisionStatus: row.revision_status,
        priceMode: (row.price_mode as MyListingRow["priceMode"]) ?? "contact",
        price: resolved === null ? null : priceText(resolved),
        showFrom,
        unitId: row.unit,
        unitOther: row.unit_other,
        coverUrl: row.cover_media_id === null ? null : `/api/media/${row.cover_media_id}`,
        reason:
          row.status === "needs_edit" || row.status === "rejected"
            ? (row.rejection_reason ?? row.admin_reason ?? null)
            : row.status === "admin_suspended"
              ? (row.admin_reason ?? null)
              : /* سوق-16 (أمر market-part1): سبب قرار نسخة فوق منشور —
                 * «السبب: {السبب}» تحت الشارة في صف «منشورة» أيضاً. */
                (row.rejection_reason ?? null),
        hiddenAt: row.status === "hidden" && anchor !== 0 ? Math.round(anchor + hideMs) : null,
        hideInDays:
          row.status === "needs_confirm" && Number.isFinite(ageDays)
            ? Math.max(0, Math.ceil(hideMs / DAY_MS - ageDays))
            : null,
        updatedAt: Number(row.updated_at),
        stats30: {
          views: viewsByListing.get(row.id) ?? 0,
          contacts: contactsByListing.get(row.id) ?? 0,
        },
      };
    });

  return {
    vendor: {
      displayName: vendor.displayName,
      vendorType: vendor.vendorType,
      verifiedStatus: vendor.verifiedStatus,
      verifiedReason: vendor.verifiedReason,
    },
    activeListings,
    activeListingsLimit: limit,
    stats30: {
      published: baseTabCount(TAB_STATUSES.published),
      views: views30,
      contacts: contacts30,
    },
    tabs: {
      published: tabCount(TAB_STATUSES.published),
      needsAction: tabCount(TAB_STATUSES.action),
      review: tabCount(TAB_STATUSES.review),
      drafts: tabCount(TAB_STATUSES.drafts),
      paused: tabCount(TAB_STATUSES.paused),
    },
    rows,
  };
}
