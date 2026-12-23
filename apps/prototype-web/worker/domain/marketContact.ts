/**
 * التواصل مع المورد (سوق Micro — الموجة 3، أمر docs/market/orders/wave-3.md
 * الخطوة 1؛ الكونسبت §12): نقطة التواصل المسجلة — القناة الوحيدة التي
 * يعاد منها الرقم (MK-17: بعد الضغط وحده).
 *
 * - كل ضغطة تواصل (§12.6) تسجّل في mk_contact_event الموحّد (MK-15):
 *   المشتري، والإعلان، والقناة، والوقت.
 * - الحد الخفي (§12.5): عدد الموردين المختلفين الذين تواصل معهم الحساب
 *   اليوم — من market.contact_daily_distinct_vendors (MK-16). عند تجاوزه
 *   (المورد الجديد بعد بلوغ الحد) → 429 برسالة «تجاوزت حد التواصل اليومي،
 *   حاول غداً» ولا يُعاد الرقم ولا يُسجّل حدث (الضغطة المرفوضة ليست
 *   تواصلاً). إعادة التواصل مع مورد سبق التواصل معه اليوم لا تضيف
 *   مورداً جديداً فلا يُحصب بها الحد.
 * - الاستجابة: الرقم ورقم واتساب والقناة المفضلة والرسالة الجاهزة
 *   (10.1) مع جملة الكمية إن أُرسلت — بقاعدة الوحدة (3.6: الصحيح 3-10
 *   جمع وما عداه مفرد).
 *
 * مدخل نقي بلا HTTP — الاستدعاء والتحقق في api/marketDetailV2.ts؛ اليوم
 * بتاريخ عمّان (نافذة «اليوم» للمستخدم).
 */

import { ammanDateString } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { unitFormsOf } from "./marketDetail.ts";
import { readVendorPhones } from "./marketVendorPhone.ts";

/** الرسالة الجاهزة (10.1) — حرفية بلهجة الكلام كما نصت المواصفة. */
const WHATSAPP_READY_MESSAGE =
  'مرحبا، شفت إعلانك "{title}" (الإعلان {listingNo}) على سوق Micro وحابب أستفسر عنه. {link}';

/** جملة الكمية (10.1) — تضاف بعد مسافة عند إرسال الكمية. */
const QUANTITY_SENTENCE = "الكمية اللي بدي إياها تقريباً {qty} {unit}.";

/** رسالة تجاوز الحد اليومي (§12.5 / 2.1.7 — قرار 13). */
export const DAILY_CONTACT_LIMIT_MESSAGE = "تجاوزت حد التواصل اليومي، حاول غداً.";

/** صيغة الوحدة مع العدد (3.6): الصحيح 3-10 جمع، وما عداه مفرد. */
export function unitWithQuantity(qty: number, forms: { singular: string; plural: string }): string {
  return Number.isInteger(qty) && qty >= 3 && qty <= 10 ? forms.plural : forms.singular;
}

export interface ContactVendorResult {
  /** رقم الاتصال — يظهر نصاً بعد الضغطة (MK-17). */
  phone: string;
  /** رقم واتساب — null حين لا واتساب للإعلان (whatsapp_mode = none). */
  whatsappPhone: string | null;
  /** القناة المفضلة كما اختارها المورد. */
  preferredChannel: "call" | "whatsapp";
  /** الرسالة الجاهزة (10.1) مع جملة الكمية إن أُرسلت. */
  message: string;
}

interface ContactListingRow {
  status: string;
  vendor_id: string;
  title: string;
  listing_no: number;
  contact_phone: string;
  whatsapp_mode: string | null;
  whatsapp_phone: string | null;
  preferred_channel: string | null;
  unit: string | null;
  unit_other: string | null;
}

/** الرقم الذي يُكشف للعام — آخر رقم متحقق فقط (أمر ما قبل الإطلاق 1.3
 * /§14.3): رقم الإعلان إن كان متحققاً، وإلا أحدث رقم متحقق للمورد؛ لا
 * يظهر رقم غير متحقق أبدًا ولو دخل الأعمدة (نشر موثوق فوري أو بيانات
 * قديمة). لا متحقق أصلًا ← رقم الإعلان كما كان (تدهير صادق لا كسر زر). */
function revealedPhoneOf(listingPhone: string, verifiedDesc: string[]): string {
  if (verifiedDesc.includes(listingPhone)) return listingPhone;
  return verifiedDesc[0] ?? listingPhone;
}

/**
 * يسجّل ضغطة التواصل ويعيد الرقم والرسالة — أو 429 عند تجاوز الحد
 * اليومي بعدد الموردين المختلفين (الضغطة المرفوضة لا تُسجّل).
 */
export async function contactVendor(
  db: Db,
  identityId: string,
  listingId: string,
  channel: "call" | "whatsapp",
  qty: number | null,
  now: number,
  dailyVendorLimit: number,
  listingUrl: string,
): Promise<ContactVendorResult> {
  const row = await db
    .prepare(
      "SELECT l.status, l.vendor_id, l.title, l.listing_no, l.contact_phone, l.whatsapp_mode, " +
        "l.whatsapp_phone, l.preferred_channel, l.unit, l.unit_other FROM mk_listing l WHERE l.id = ?",
    )
    .bind(listingId)
    .first<ContactListingRow>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  if (row.status !== "published" && row.status !== "needs_confirm") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  if (channel === "whatsapp" && row.whatsapp_mode === "none") {
    // واتساب غير معروض لهذا الإعلان — القناة معامل رديء.
    throw new HttpError(400, "bad_request", { field: "channel", reason: "channel_not_offered" });
  }
  /* أرقام المورد المتحققة (أحدثها أولاً) — الكشف منها حصراً (1.3/§14.3). */
  const verifiedDesc = (await readVendorPhones(db, row.vendor_id))
    .filter(entry => entry.verifiedAt !== null)
    .sort((a, b) => (b.verifiedAt ?? 0) - (a.verifiedAt ?? 0))
    .map(entry => entry.phone);
  // الحد اليومي (§12.5): موردين مختلفين اليوم — المورد الحالي منهم؟
  const today = ammanDateString(now);
  const [distinctRow, sameVendorRow] = await Promise.all([
    db
      .prepare(
        "SELECT COUNT(DISTINCT l.vendor_id)::int AS n FROM mk_contact_event ce " +
          "JOIN mk_listing l ON l.id = ce.listing_id WHERE ce.identity_id = ? " +
          "AND to_char(to_timestamp(ce.created_at / 1000.0) AT TIME ZONE 'Asia/Amman', 'YYYY-MM-DD') = ?",
      )
      .bind(identityId, today)
      .first<{ n: number }>(),
    db
      .prepare(
        "SELECT 1 AS ok FROM mk_contact_event ce WHERE ce.identity_id = ? AND ce.listing_id = ? " +
          "AND to_char(to_timestamp(ce.created_at / 1000.0) AT TIME ZONE 'Asia/Amman', 'YYYY-MM-DD') = ?",
      )
      .bind(identityId, listingId, today)
      .first(),
  ]);
  const distinctToday = Number(distinctRow?.n ?? 0);
  if (distinctToday >= dailyVendorLimit && sameVendorRow === null) {
    throw new HttpError(429, "too_many_requests", {
      reason: "contact_daily_limit",
      limit: dailyVendorLimit,
      message: DAILY_CONTACT_LIMIT_MESSAGE,
    });
  }
  await db
    .prepare(
      "INSERT INTO mk_contact_event (identity_id, listing_id, channel, created_at) VALUES (?, ?, ?, ?)",
    )
    .bind(identityId, listingId, channel, now)
    .run();
  const whatsappPhone =
    row.whatsapp_mode === "same"
      ? revealedPhoneOf(row.contact_phone, verifiedDesc)
      : row.whatsapp_mode === "other"
        ? revealedPhoneOf(row.whatsapp_phone ?? "", verifiedDesc)
        : null;
  let message = WHATSAPP_READY_MESSAGE.replace("{title}", row.title ?? "")
    .replace("{listingNo}", String(Number(row.listing_no)))
    .replace("{link}", listingUrl);
  if (qty !== null) {
    const forms = unitFormsOf(row.unit, row.unit_other);
    message += ` ${QUANTITY_SENTENCE.replace("{qty}", String(qty)).replace("{unit}", unitWithQuantity(qty, forms))}`;
  }
  return {
    phone: revealedPhoneOf(row.contact_phone, verifiedDesc),
    whatsappPhone,
    preferredChannel: row.preferred_channel === "whatsapp" ? "whatsapp" : "call",
    message,
  };
}
