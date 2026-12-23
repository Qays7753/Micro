/**
 * تفاصيل الإعلان الإدارية (سوق Micro — الموجة 7، أمر
 * docs/market/orders/wave-7.md الخطوة 1): الإعلان كما يراه المشتري — منشئ
 * تفاصيل الموجة 3 نفسه (buildDetail الذي يبنيه api/marketDetailV2.ts) بلا
 * بوابة الحالة العامة (الإدارة ترى قيد المراجعة والموقوف أيضاً كما سيظهر
 * للعامة عند نشره)، وبطاقة المورد (الاسم والنوع والثقة والتوثيق وعدد
 * إعلاناته المقبولة)، والرقمان (التواصل وواتساب) مع وسم «رقم جديد لم
 * يُتحقق» من mk_vendor_phone (§14.3 — القيم المخزنة نفسها في أعمدة
 * mk_listing: أرقام فقط بلا +962).
 *
 * مدخل نقي بلا HTTP — الاستدعاء من api/marketAdminV2.ts (المدير وحده)
 * والاختبارات.
 */

import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { buildDetail, loadListingRow } from "./marketDetail.ts";
import { readMarketSettings } from "./marketSettings.ts";
import { readVendorPhones } from "./marketVendorPhone.ts";

/** بطاقة المورد في التفاصيل الإدارية (أمر الخطوة 1 حرفياً). */
export interface AdminVendorCard {
  id: string;
  displayName: string;
  vendorType: string;
  /** الثقة الداخلية (§17.3) — تظهر للإدارة وحدها هنا. */
  trustLevel: "new" | "trusted";
  verifiedStatus: "none" | "pending" | "verified" | "rejected";
  /** عدد إعلاناته المقبولة — قاعدة الترقية نفسها في trustRules. */
  acceptedListings: number;
  memberSince: number;
}

/** رقم واحد مع وسم «رقم جديد لم يُتحقق» (§14.3). */
export interface AdminListingPhone {
  phone: string;
  /** true = «رقم جديد لم يُتحقق» — يمنع القبول حتى يؤكده المدير بالاتصال. */
  newUnverified: boolean;
}

/** التفاصيل الإدارية الكاملة — عرض المشتري + بطاقة المورد + الرقمان + الحالة. */
export interface AdminListingDetail {
  /** الإعلان كما يراه المشتري (منشئ الموجة 3 كما هو). */
  listing: Awaited<ReturnType<typeof buildDetail>>;
  vendor: AdminVendorCard;
  contactPhone: AdminListingPhone | null;
  whatsappPhone: AdminListingPhone | null;
  status: string;
  revisionStatus: "none" | "pending";
  /** سبب الرفض/الإيقاف الحالي إن وُجد — كما يظهر للمورد. */
  statusReason: string | null;
  publishedAt: number | null;
  submittedAt: number;
}

/** GET /listings/:id — التفاصيل الإدارية (المدير وحده في طبقة API). */
export async function getAdminListingDetail(
  db: Db,
  listingId: string,
  now: number,
): Promise<AdminListingDetail> {
  const row = await loadListingRow(db, listingId);
  const settings = await readMarketSettings(db);
  /* عرض المشتري نفسه — عدّاد المشاهدات في نافذة الإعدادات ذاتها (M-09). */
  const listing = await buildDetail(
    db,
    row,
    await viewsForWindow(db, listingId, now, settings.viewCountWindowDays),
  );

  const vendor = await db
    .prepare(
      "SELECT id, display_name, vendor_type, trust_level, verified_status, created_at, " +
        "(SELECT COUNT(*)::int FROM mk_listing ml WHERE ml.vendor_id = mk_vendor.id " +
        /* أمر 1.6 (SYS-67): عدّ المقبولات يستثني الموقوف إداريًا كما في قاعدة
         * الثقة (trustRules) — «مقبولة قائمة» لا «قبول تاريخي» فقط. */
        "AND ml.status NOT IN ('deleted', 'admin_suspended') AND ml.published_at IS NOT NULL) AS accepted_listings " +
        "FROM mk_vendor WHERE id = ?",
    )
    .bind(row.vendor_id)
    .first<{
      id: string;
      display_name: string;
      vendor_type: string;
      trust_level: "new" | "trusted";
      verified_status: "none" | "pending" | "verified" | "rejected";
      created_at: number;
      accepted_listings: number;
    }>();
  if (vendor === null) throw new HttpError(404, "not_found", { reason: "vendor_not_found" });

  /* الرقمان والحالة من أعمدة الإعلان نفسه — خارج SELECT التفاصيل العامة
   * (لا يخرج رقم منها أبداً؛ هنا للإدارة وحدها). */
  const state = await db
    .prepare(
      "SELECT contact_phone, whatsapp_mode, whatsapp_phone, revision_status, updated_at FROM mk_listing WHERE id = ?",
    )
    .bind(listingId)
    .first<{
      contact_phone: string | null;
      whatsapp_mode: string | null;
      whatsapp_phone: string | null;
      revision_status: string;
      updated_at: number;
    }>();
  if (state === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });

  /* الوسم من mk_vendor_phone (§14.3): الرقم المسجل المحقق وحده بلا وسم. */
  const verifiedPhones = new Set(
    (await readVendorPhones(db, row.vendor_id))
      .filter(entry => entry.verifiedAt !== null)
      .map(entry => entry.phone),
  );
  const tagOf = (phone: string): boolean => !verifiedPhones.has(phone);
  const contactPhone =
    state.contact_phone === null || state.contact_phone === ""
      ? null
      : { phone: state.contact_phone, newUnverified: tagOf(state.contact_phone) };
  const whatsappPhone =
    state.whatsapp_mode === "other" && state.whatsapp_phone !== null && state.whatsapp_phone !== ""
      ? { phone: state.whatsapp_phone, newUnverified: tagOf(state.whatsapp_phone) }
      : null;

  return {
    listing,
    vendor: {
      id: String(vendor.id),
      displayName: vendor.display_name,
      vendorType: vendor.vendor_type,
      trustLevel: vendor.trust_level === "trusted" ? "trusted" : "new",
      verifiedStatus: vendor.verified_status,
      acceptedListings: Number(vendor.accepted_listings),
      memberSince: Number(vendor.created_at),
    },
    contactPhone,
    whatsappPhone,
    status: row.status,
    revisionStatus: state.revision_status === "pending" ? "pending" : "none",
    statusReason:
      row.status === "rejected" || row.status === "needs_edit"
        ? (row.rejection_reason ?? row.admin_reason ?? null)
        : row.status === "admin_suspended"
          ? (row.admin_reason ?? null)
          : null,
    publishedAt: row.published_at === null ? null : Number(row.published_at),
    submittedAt: Number(state.updated_at),
  };
}

/** عدّاد المشاهدات في نافذة المتابعة نفسها التي يستعملها العرض العام. */
async function viewsForWindow(db: Db, listingId: string, now: number, windowDays: number): Promise<number> {
  const today = new Date(now - (windowDays - 1) * 86_400_000).toISOString().slice(0, 10);
  const row = await db
    .prepare(
      "SELECT COALESCE(SUM(count), 0)::int AS total FROM mk_listing_view WHERE listing_id = ? AND day >= ?::date",
    )
    .bind(listingId, today)
    .first<{ total: number }>();
  return Number(row?.total ?? 0);
}
