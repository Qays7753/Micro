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
import { CONTENT_COLUMNS, mergedContent, type ListingContentRow } from "./marketEditorContent.ts";
import { readEffectiveChildren, type ContentChildren } from "./marketEditorApply.ts";
import { effectiveGalleryIds } from "./marketEditorMedia.ts";
import { parseJsonbValue } from "./marketEditorDraft.ts";
import { MARKET_UNITS } from "./marketRef.ts";
import { priceText, quantityText } from "./marketQuery.ts";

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

/** تغيير واحد في نسخة معدلة (سوق-12): حقل مختلف بين المنشور والنسخة. */
export interface AdminListingChange {
  field: string;
  before: string | null;
  after: string | null;
}

/** التفاصيل الإدارية الكاملة — عرض المشتري + بطاقة المورد + الرقمان + الحالة. */
export interface AdminListingDetail {
  /** الإعلان كما سيراه المشتري — عند نسخة معلّقة يُبنى من المحتوى
   * المدمج (سوق-12): الإدارة تراجع التعديل المرسَل لا النص القديم. */
  listing: Awaited<ReturnType<typeof buildDetail>>;
  vendor: AdminVendorCard;
  contactPhone: AdminListingPhone | null;
  whatsappPhone: AdminListingPhone | null;
  status: string;
  revisionStatus: "none" | "pending";
  /** تغييرات النسخة المعلّقة — null حين لا نسخة معلّقة (سوق-12). */
  changes: AdminListingChange[] | null;
  /** سبب الرفض/الإيقاف الحالي إن وُجد — كما يظهر للمورد. */
  statusReason: string | null;
  publishedAt: number | null;
  submittedAt: number;
}

/** نص الحقل إن كان نصاً غير فارغ — وإلا null. */
function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** الوحدة بصيغة المفرد للعرض («كرتون») — «أخرى» نصها الحر (3.6). */
function unitDisplay(unit: unknown, unitOther: unknown): string | null {
  if (typeof unit === "string" && unit !== "") {
    const found = MARKET_UNITS.find(candidate => candidate.id === unit);
    return found === undefined ? unit : found.singular;
  }
  return textOf(unitOther);
}

/** إدخال تغيير إن اختلف العرضان — قبل/بعد نصّيان للعرض. */
function changeOf(
  field: string,
  before: string | null,
  after: string | null,
  changes: AdminListingChange[],
): void {
  if (before !== after) changes.push({ field, before, after });
}

/** فروق النسخة المعلّقة (سوق-12): الحقول النصية والرقمية والوسائط
 * والأبناء — «{الحقل}: {القديم} ← {الجديد}» في الواجهة. العدّ نص لكي
 * يبقى السطر واحداً مقروءاً للمدير. */
function revisionChanges(
  live: ListingContentRow,
  content: Record<string, unknown>,
  liveChildren: ContentChildren,
  children: ContentChildren,
  liveGallery: string[],
  effectiveGallery: string[],
): AdminListingChange[] {
  const changes: AdminListingChange[] = [];
  changeOf("title", textOf(live.title), textOf(content.title), changes);
  changeOf("description", textOf(live.description), textOf(content.description), changes);
  changeOf("price", priceText(live.price), priceText(textOf(content.price)), changes);
  changeOf(
    "unit",
    unitDisplay(live.unit, live.unit_other),
    unitDisplay(content.unit, content.unit_other),
    changes,
  );
  changeOf(
    "min_qty",
    quantityText(live.min_qty),
    quantityText(textOf(content.min_qty)),
    changes,
  );
  changeOf("contact_phone", textOf(live.contact_phone), textOf(content.contact_phone), changes);
  changeOf("whatsapp_phone", textOf(live.whatsapp_phone), textOf(content.whatsapp_phone), changes);
  if (liveGallery.join("\n") !== effectiveGallery.join("\n")) {
    changeOf("gallery", String(liveGallery.length), String(effectiveGallery.length), changes);
  }
  if (JSON.stringify(liveChildren.tiers) !== JSON.stringify(children.tiers)) {
    changeOf("tiers", String(liveChildren.tiers.length), String(children.tiers.length), changes);
  }
  if (JSON.stringify(liveChildren.options) !== JSON.stringify(children.options)) {
    changeOf(
      "options",
      String(liveChildren.options.length),
      String(children.options.length),
      changes,
    );
  }
  if (JSON.stringify(liveChildren.propertyValueIds) !== JSON.stringify(children.propertyValueIds)) {
    changeOf(
      "properties",
      String(liveChildren.propertyValueIds.length),
      String(children.propertyValueIds.length),
      changes,
    );
  }
  return changes;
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
  const views = await viewsForWindow(db, listingId, now, settings.viewCountWindowDays);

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

  /* صف المحتوى مع لقطة المراجعة — سوق-12: عند نسخة معلّقة تُبنى المعاينة
   * من المحتوى المدمج والأبناء والمعرض الفعّالين (ما سيطبّقه القبول)،
   * وأرقام التواصل من النسخة، مع فروق الحقول للعرض فوق المعاينة. */
  const contentRow = await db
    .prepare(`SELECT ${CONTENT_COLUMNS}, updated_at FROM mk_listing WHERE id = ?`)
    .bind(listingId)
    .first<ListingContentRow & { updated_at: number }>();
  if (contentRow === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  const revision = parseJsonbValue(contentRow.revision_copy);
  const inRevision = contentRow.revision_status === "pending";

  let listing: Awaited<ReturnType<typeof buildDetail>>;
  let contactPhoneRaw: string | null;
  let whatsappModeRaw: string | null;
  let whatsappPhoneRaw: string | null;
  let changes: AdminListingChange[] | null = null;
  if (inRevision) {
    const content = mergedContent(contentRow);
    const children = await readEffectiveChildren(db, listingId, revision);
    const liveChildren = await readEffectiveChildren(db, listingId, null);
    const liveGalleryRows = await db
      .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
      .bind(listingId)
      .all<{ media_id: string }>();
    const liveGallery = liveGalleryRows.results.map(media => media.media_id);
    const effectiveMediaIds = effectiveGalleryIds(liveGallery, revision);
    listing = await buildDetail(db, row, views, { content, children, mediaIds: effectiveMediaIds });
    contactPhoneRaw = textOf(content.contact_phone);
    whatsappModeRaw = textOf(content.whatsapp_mode);
    whatsappPhoneRaw = textOf(content.whatsapp_phone);
    changes = revisionChanges(contentRow, content, liveChildren, children, liveGallery, effectiveMediaIds);
  } else {
    listing = await buildDetail(db, row, views);
    const state = await db
      .prepare("SELECT contact_phone, whatsapp_mode, whatsapp_phone FROM mk_listing WHERE id = ?")
      .bind(listingId)
      .first<{
        contact_phone: string | null;
        whatsapp_mode: string | null;
        whatsapp_phone: string | null;
      }>();
    contactPhoneRaw = state?.contact_phone ?? null;
    whatsappModeRaw = state?.whatsapp_mode ?? null;
    whatsappPhoneRaw = state?.whatsapp_phone ?? null;
  }

  /* الوسم من mk_vendor_phone (§14.3): الرقم المسجل المحقق وحده بلا وسم. */
  const verifiedPhones = new Set(
    (await readVendorPhones(db, row.vendor_id))
      .filter(entry => entry.verifiedAt !== null)
      .map(entry => entry.phone),
  );
  const tagOf = (phone: string): boolean => !verifiedPhones.has(phone);
  const contactPhone =
    contactPhoneRaw === null || contactPhoneRaw === ""
      ? null
      : { phone: contactPhoneRaw, newUnverified: tagOf(contactPhoneRaw) };
  const whatsappPhone =
    whatsappModeRaw === "other" && whatsappPhoneRaw !== null && whatsappPhoneRaw !== ""
      ? { phone: whatsappPhoneRaw, newUnverified: tagOf(whatsappPhoneRaw) }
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
    revisionStatus: inRevision ? "pending" : "none",
    changes,
    statusReason:
      row.status === "rejected" || row.status === "needs_edit"
        ? (row.rejection_reason ?? row.admin_reason ?? null)
        : row.status === "admin_suspended"
          ? (row.admin_reason ?? null)
          : null,
    publishedAt: row.published_at === null ? null : Number(row.published_at),
    submittedAt: Number(contentRow.updated_at),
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
