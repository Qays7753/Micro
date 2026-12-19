/**
 * سجل أرقام المورد (سوق Micro — الموجة 7، أمر docs/market/orders/wave-7.md
 * الخطوة 0؛ الكونسبت §14.3 والتصميم MK-28 المعتمد): جدول mk_vendor_phone
 * (ترحيل 0037) — كل رقم أُرسل في إعلان يُسجَّل عند الإرسال إن لم يكن
 * مسجلاً (verified_at NULL = «رقم جديد لم يُتحقق» الذي تراه شاشة الإدارة
 * وترفض معه القبول حتى يؤكده المدير بالاتصال).
 *
 * - التطبيع: القيمة نفسها التي تخزّنها أعمدة mk_listing (contact_phone و
 *   whatsapp_phone — أرقام فقط بلا +962 كما تتحقق منها قواعد الموجة 4
 *   isJordanianPhoneNumber قبل التخزين)؛ التسجيل idempotent على مفتاح
 *   (vendor_id, phone) الفريد — إعادة الإرسال لا تعيد الكتابة ولا تغيّر
 *   حالة تحقق قائمة (بلا تغيير سلوك — سطر واحد في نقطة الإرسال).
 * - القرار (قبول مع phoneVerified) يضبط verified_at/verified_by للرقمين
 *   اللذين في الإعلان — من هنا يقرأه قرار القبول وقراءة التفاصيل الإدارية.
 *
 * مدخل نقي بلا HTTP — الاستدعاء من marketEditorSubmit.ts (الإرسال) ومسار
 * الإدارة (الموجة 7) والاختبارات.
 */

import type { Db } from "../db/db.ts";

/** صف رقم واحد من سجل أرقام المورد كما تقرأه شاشة الإدارة. */
export interface VendorPhoneRow {
  phone: string;
  /** NULL = «رقم جديد لم يُتحقق» (§14.3) — لا يُقبل الإعلان حتى يؤكده. */
  verifiedAt: number | null;
  /** من أكد الاتصال (معرّف هوية المدير) — NULL ما لم يُتحقق. */
  verifiedBy: string | null;
}

/** أرقام الإعلان بعد التطبيع — الرقمان كما خُزّنا بلا تكرار ولا فراغ. */
export function listingPhones(
  contactPhone: string | null,
  whatsappMode: string | null,
  whatsappPhone: string | null,
): string[] {
  const phones: string[] = [];
  if (contactPhone !== null && contactPhone !== "") phones.push(contactPhone);
  /* whatsapp_mode «same»: رقم واتساب هو رقم التواصل نفسه — لا صف ثانٍ. */
  if (whatsappMode === "other" && whatsappPhone !== null && whatsappPhone !== "") {
    if (!phones.includes(whatsappPhone)) phones.push(whatsappPhone);
  }
  return phones;
}

/** التسجيل عند الإرسال — idempotent على المفتاح الفريد (بلا تغيير سلوك). */
export async function registerVendorPhones(
  db: Db,
  vendorId: string,
  phones: readonly string[],
  now: number,
): Promise<void> {
  for (const phone of phones) {
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) " +
          "VALUES (?, ?, NULL, NULL, ?) ON CONFLICT (vendor_id, phone) DO NOTHING",
      )
      .bind(vendorId, phone, now)
      .run();
  }
}

/** أرقام المورد المسجلة — كما تُعرض في تفاصيل الإعلان الإدارية. */
export async function readVendorPhones(db: Db, vendorId: string): Promise<VendorPhoneRow[]> {
  const rows = await db
    .prepare("SELECT phone, verified_at, verified_by FROM mk_vendor_phone WHERE vendor_id = ?")
    .bind(vendorId)
    .all<{ phone: string; verified_at: number | null; verified_by: string | null }>();
  return rows.results.map(row => ({
    phone: String(row.phone),
    verifiedAt: row.verified_at === null ? null : Number(row.verified_at),
    verifiedBy: row.verified_by === null ? null : String(row.verified_by),
  }));
}

/** الأرقام غير المحققة من مجموعة معطاة — للوسم الإداري وقرار القبول (§14.3). */
export async function unverifiedPhonesOf(
  db: Db,
  vendorId: string,
  phones: readonly string[],
): Promise<string[]> {
  if (phones.length === 0) return [];
  const rows = await db
    .prepare(
      "SELECT phone FROM mk_vendor_phone WHERE vendor_id = ? AND verified_at IS NULL AND phone = ANY(?::text[])",
    )
    .bind(vendorId, phones.map(String))
    .all<{ phone: string }>();
  return rows.results.map(row => String(row.phone));
}

/** تأكيد الاتصال من المدير — يضبط verified_at/verified_by للأرقام المحددة. */
export async function verifyVendorPhones(
  db: Db,
  vendorId: string,
  phones: readonly string[],
  adminIdentityId: string,
  now: number,
): Promise<number> {
  if (phones.length === 0) return 0;
  const result = await db
    .prepare(
      "UPDATE mk_vendor_phone SET verified_at = ?, verified_by = ? " +
        "WHERE vendor_id = ? AND verified_at IS NULL AND phone = ANY(?::text[])",
    )
    .bind(now, adminIdentityId, vendorId, phones.map(String))
    .run();
  return result.meta.changes;
}
