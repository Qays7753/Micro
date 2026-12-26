/**
 * بيانات المورد (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 1؛ مواصفة S-03 والكونسبت §14): قراءة وحفظ ملف المورد على
 * mk_vendor القائم (الاسم المعروض 2-60، والنوع من السبعة، والموافقة على
 * الشروط بإصدارها في terms_version). الاسم الأول يُقترح من اسم مشروع
 * الحساب في Micro إن وُجد (§14.2). تغيير الاسم لمورد موثّق يعيد التوثيق
 * إلى المراجعة (§14.4). التعديل يسري على كل الإعلانات (الاسم والنوع
 * يُقرآن من الجدول عند كل عرض).
 *
 * مع الملف تُقرأ حالة الإعلانات الفعالة (عددها والحد من mk_settings
 * بقرار MK-16 بنمط الموجة 3 — لبوابة «أضف إعلاناً» في M-01/S-08)،
 * وقالب آخر إعلان منشور (§8.5 — ملخص الخطوة 3 لمن له إعلان سابق).
 * مدخل نقي بلا HTTP — الاستدعاء والتحقق في api/.
 */

import type { Db } from "../db/db.ts";
import { MARKET_TERMS_SECTIONS, MARKET_TERMS_VERSION } from "./marketTerms.ts";
import { validateVendorProfileInput, type FieldError } from "./marketEditorRules.ts";
import { parseJsonbValue } from "./marketEditorDraft.ts";

export interface VendorProfileRow {
  displayName: string;
  vendorType: string;
  termsVersion: string | null;
  /** M-15: شاهد الإزالة — null للمورد الحي. */
  removedAt: number | null;
  verifiedStatus: "none" | "pending" | "verified" | "rejected";
  /** نوع وثيقة التوثيق المرسلة (S-04 — ترحيل 0036) — null قبل الإرسال. */
  verifiedDocType: "commercial_registry" | "trade_license" | null;
  verifiedReason: string | null;
  trustLevel: "new" | "trusted";
  memberSince: number;
}

/** الحالات الفعّالة لحد الإعلانات (3.1: منشور وقيد المراجعة ويحتاج تأكيد التوفر). */
const ACTIVE_LISTING_STATUSES = ["published", "pending", "needs_confirm"] as const;

async function readVendor(db: Db, identityId: string): Promise<VendorProfileRow | null> {
  const row = await db
    .prepare(
      "SELECT display_name, vendor_type, terms_version, verified_status, verified_doc_type, verified_reason, trust_level, created_at, removed_at " +
        "FROM mk_vendor WHERE identity_id = ?",
    )
    .bind(identityId)
    .first<{
      display_name: string;
      vendor_type: string;
      terms_version: string | null;
      verified_status: "none" | "pending" | "verified" | "rejected";
      verified_doc_type: "commercial_registry" | "trade_license" | null;
      verified_reason: string | null;
      trust_level: "new" | "trusted";
      created_at: number;
      removed_at: number | null;
    }>();
  if (row === null) return null;
  return {
    displayName: row.display_name,
    vendorType: row.vendor_type,
    termsVersion: row.terms_version,
    verifiedStatus: row.verified_status,
    verifiedDocType: row.verified_doc_type,
    verifiedReason: row.verified_reason,
    removedAt: row.removed_at === null ? null : Number(row.removed_at),
    trustLevel: row.trust_level,
    memberSince: Number(row.created_at),
  };
}

/** الحد الفعّال للإعلانات — mk_settings حصراً (MK-16؛ زرعه ترحيل 0034). */
export async function readActiveListingsLimit(db: Db): Promise<number> {
  const row = await db
    .prepare("SELECT value FROM mk_settings WHERE key = ?")
    .bind("market.active_listings_limit")
    .first<{ value: unknown }>();
  if (row === null || row.value === null || row.value === undefined) {
    throw new Error("market_setting_missing:market.active_listings_limit");
  }
  const value = Number(row.value);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("market_setting_invalid:market.active_listings_limit");
  }
  return value;
}

/** عدد إعلانات المورّد الفعّالة — للحد ولعرض الحالة في S-01/S-08 (موجة 5). */
export async function countActiveListings(
  db: Db,
  vendorId: string,
  excludeListingId?: string,
): Promise<number> {
  const row =
    excludeListingId === undefined
      ? await db
          .prepare(
            "SELECT COUNT(*) AS n FROM mk_listing WHERE vendor_id = ? AND status IN ('published', 'pending', 'needs_confirm')",
          )
          .bind(vendorId)
          .first<{ n: number }>()
      : await db
          .prepare(
            "SELECT COUNT(*) AS n FROM mk_listing WHERE vendor_id = ? AND status IN ('published', 'pending', 'needs_confirm') AND id <> ?",
          )
          .bind(vendorId, excludeListingId)
          .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/** قال آخر إعلان منشور (§8.5) — التعبئة من إعلان سابق في الخطوة 3. */
export interface LastListingTemplate {
  cityId: number | null;
  areaId: number | null;
  deliveryMode: "deliver" | "pickup" | null;
  deliverCityIds: number[];
  servesCityIds: number[];
  paymentMethods: string[];
  contactPhone: string | null;
  whatsappMode: "same" | "other" | "none" | null;
  whatsappPhone: string | null;
  preferredChannel: "call" | "whatsapp" | null;
  contactHours: { always: boolean; days: string[] | null; from: string | null; to: string | null } | null;
}

async function readLastListingTemplate(db: Db, vendorId: string): Promise<LastListingTemplate | null> {
  const row = await db
    .prepare(
      "SELECT city_id, area_id, delivery_mode, deliver_city_ids, serves_city_ids, payment_methods, " +
        "contact_phone, whatsapp_mode, whatsapp_phone, preferred_channel, contact_hours " +
        "FROM mk_listing WHERE vendor_id = ? AND status = 'published' ORDER BY published_at DESC LIMIT 1",
    )
    .bind(vendorId)
    .first<{
      city_id: number | null;
      area_id: number | null;
      delivery_mode: string | null;
      deliver_city_ids: number[] | null;
      serves_city_ids: number[] | null;
      payment_methods: string[] | null;
      contact_phone: string | null;
      whatsapp_mode: string | null;
      whatsapp_phone: string | null;
      preferred_channel: string | null;
      contact_hours: unknown;
    }>();
  if (row === null) return null;
  const hours = parseJsonbValue(row.contact_hours);
  return {
    cityId: row.city_id === null ? null : Number(row.city_id),
    areaId: row.area_id === null ? null : Number(row.area_id),
    deliveryMode:
      row.delivery_mode === "deliver" || row.delivery_mode === "pickup"
        ? (row.delivery_mode as "deliver" | "pickup")
        : null,
    deliverCityIds: Array.isArray(row.deliver_city_ids) ? row.deliver_city_ids.map(Number) : [],
    servesCityIds: Array.isArray(row.serves_city_ids) ? row.serves_city_ids.map(Number) : [],
    paymentMethods: Array.isArray(row.payment_methods) ? row.payment_methods.map(String) : [],
    contactPhone: row.contact_phone,
    whatsappMode:
      row.whatsapp_mode === "same" || row.whatsapp_mode === "other" || row.whatsapp_mode === "none"
        ? (row.whatsapp_mode as "same" | "other" | "none")
        : null,
    whatsappPhone: row.whatsapp_phone,
    preferredChannel:
      row.preferred_channel === "call" || row.preferred_channel === "whatsapp"
        ? (row.preferred_channel as "call" | "whatsapp")
        : null,
    contactHours:
      hours === null
        ? null
        : {
            always: hours.always === true,
            days: Array.isArray(hours.days) ? hours.days.map(String) : null,
            from: typeof hours.from === "string" ? hours.from : null,
            to: typeof hours.to === "string" ? hours.to : null,
          },
  };
}

/** الاسم المقترح — اسم مشروع الحساب الأول في Micro إن وُجد (§14.2). */
async function readSuggestedDisplayName(db: Db, identityId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT name FROM network_project WHERE owner_identity_id = ? ORDER BY ordinal LIMIT 1")
    .bind(identityId)
    .first<{ name: string }>();
  return row === null ? null : row.name;
}

export interface VendorProfileView {
  vendor: VendorProfileRow | null;
  suggestedDisplayName: string | null;
  terms: { version: string; sections: { title: string; body: string }[] };
  activeListings: number;
  activeListingsLimit: number;
  lastListingTemplate: LastListingTemplate | null;
  /** أرقام المورد نفسه المتحققة (سوق-14 — أحدثها أولاً): يبني بها العميل
   * زر «انشر» مقابل «أرسل للمراجعة» (المواصفة 3.3: الفوري «ورقم متحقق منه»). */
  verifiedPhones: string[];
}

/** قراءة الملف الكاملة — ما تحتاجه S-03 وS-08 وبوابة «أضف إعلاناً». */
export async function getVendorProfileView(db: Db, identityId: string): Promise<VendorProfileView> {
  const vendor = await readVendor(db, identityId);
  const [suggestedDisplayName, limit] = await Promise.all([
    vendor === null ? readSuggestedDisplayName(db, identityId) : Promise.resolve(null),
    readActiveListingsLimit(db),
  ]);
  const vendorRow =
    vendor === null
      ? null
      : await db
          .prepare("SELECT id FROM mk_vendor WHERE identity_id = ?")
          .bind(identityId)
          .first<{ id: string }>();
  const vendorId = vendorRow === null ? null : vendorRow.id;
  const activeListings = vendorId === null ? 0 : await countActiveListings(db, vendorId);
  const lastListingTemplate = vendorId === null ? null : await readLastListingTemplate(db, vendorId);
  /* سوق-14: أرقام المورد المتحققة أحدثها أولاً — أرقامه وحده. */
  const verifiedPhones =
    vendorId === null
      ? []
      : (
          await db
            .prepare(
              "SELECT phone FROM mk_vendor_phone WHERE vendor_id = ? AND verified_at IS NOT NULL " +
                "ORDER BY verified_at DESC",
            )
            .bind(vendorId)
            .all<{ phone: string }>()
        ).results.map(entry => String(entry.phone));
  return {
    vendor,
    suggestedDisplayName,
    terms: { version: MARKET_TERMS_VERSION, sections: MARKET_TERMS_SECTIONS },
    activeListings,
    activeListingsLimit: limit,
    lastListingTemplate,
    verifiedPhones,
  };
}

/** حفظ الملف (S-03) — إنشاء أو تعديل؛ يعيد الملف كما صار. */
export async function saveVendorProfile(
  db: Db,
  identityId: string,
  input: { displayName?: unknown; vendorType?: unknown; termsAccepted?: unknown },
  now: number,
  newVendorId: () => string,
): Promise<
  { ok: true; vendor: VendorProfileRow; termsVersion: string } | { ok: false; errors: FieldError[] }
> {
  const displayName =
    typeof input.displayName === "string" && input.displayName.trim() !== ""
      ? input.displayName.trim()
      : null;
  const vendorType = typeof input.vendorType === "string" ? input.vendorType : null;
  const errors = validateVendorProfileInput(displayName, vendorType);
  const existing = await readVendor(db, identityId);
  /* الموافقة على الشروط: إلزامية أول مرة (لا terms_version سابقة)،
   * وتُسجَّل أيضاً عند تحديث الإصدار (S-03: «تحدّثت شروط السوق»)،
   * وعند العودة بعد إزالة الدور (M-15 — كان المورد المُزال يعود بلا
   * موافقة جديدة لأن إصداره ما زال الحالي). */
  const needsTerms =
    existing === null ||
    existing.termsVersion !== MARKET_TERMS_VERSION ||
    existing.removedAt !== null;
  if (needsTerms && input.termsAccepted !== true) {
    errors.push({ field: "termsAccepted", code: "required" });
  }
  if (errors.length > 0) return { ok: false, errors };

  /* تغيير الاسم لمورد موثّق يعيد التوثيق إلى المراجعة (§14.4). */
  const verifiedReset =
    existing !== null && existing.verifiedStatus === "verified" && displayName !== existing.displayName;

  if (existing === null) {
    const vendorId = newVendorId();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
          "VALUES (?, ?, ?, ?, ?, 'none', 'new', ?, ?)",
      )
      .bind(vendorId, identityId, displayName, vendorType, MARKET_TERMS_VERSION, now, now)
      .run();
  } else if (verifiedReset) {
    await db
      .prepare(
        /* M-15: عودة مورد موثّق غيّر اسمه — الموافقة الجديدة تمسح removed_at
         * أيضاً وإلا بقي مُزالاً بعد موافقته. */
        "UPDATE mk_vendor SET display_name = ?, vendor_type = ?, terms_version = ?, verified_status = 'pending', removed_at = NULL, updated_at = ? WHERE identity_id = ?",
      )
      .bind(displayName, vendorType, MARKET_TERMS_VERSION, now, identityId)
      .run();
  } else {
    await db
      .prepare(
        /* M-15 (أمر market-part1): العودة — موافقة جديدة على الشروط تمسح
         * removed_at؛ الإعلانات القديمة لا تعود. */
        "UPDATE mk_vendor SET display_name = ?, vendor_type = ?, terms_version = ?, removed_at = NULL, updated_at = ? WHERE identity_id = ?",
      )
      .bind(displayName, vendorType, MARKET_TERMS_VERSION, now, identityId)
      .run();
  }
  const vendor = await readVendor(db, identityId);
  if (vendor === null) throw new Error("vendor_row_missing_after_save");
  return { ok: true, vendor, termsVersion: MARKET_TERMS_VERSION };
}

/** الحالات الفعّالة — للإرسال في نقطة التقديم. */
export const ACTIVE_LISTING_STATUS_LIST = ACTIVE_LISTING_STATUSES;
