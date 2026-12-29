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

import { ammanDateString, utcDatePlusDays } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { MARKET_UNITS } from "./marketRef.ts";
import {
  buildDetail,
  computeAvailableNow,
  type ListingDetailView,
  type ListingDetailRow,
} from "./marketDetailBuild.ts";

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
  /* سوق-79 (أمر phase4-final): مسودة بلا مدينة تفتح للمورد والإدارة —
   * LEFT JOIN فلا يضيع الصف (قواعد الظهور العام لا تتغير). */
  "LEFT JOIN mk_city c ON c.id = l.city_id " +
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

/** التفاصيل العامة — 410 لكل ما ليس منشوراً أو «يحتاج تأكيد التوفر». ص9
 * (أمر 29/12/2026): علم البلاغ للمشاهد نفسه فقط — هوية الجلسة إن وُجدت
 * تُسأل عن بلاغها هي على هذا الإعلان حصراً (نفس هوية منع التكرار في
 * submitListingReport)؛ الزائر بلا جلسة يأخذ false ولا يرى بلاغات غيره
 * أحد. */
export async function getListingDetail(
  db: Db,
  id: string,
  now: number,
  viewWindowDays: number,
  viewerIdentityId: string | null = null,
): Promise<ListingDetailView> {
  const row = await loadListingRow(db, id);
  if (row.status !== "published" && row.status !== "needs_confirm") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  const views = await viewsInWindow(db, id, now, viewWindowDays);
  const detail = await buildDetail(db, row, views);
  const viewerReported =
    viewerIdentityId === null
      ? false
      : (
          await db
            .prepare("SELECT 1 AS ok FROM mk_report WHERE reporter_identity_id = ? AND listing_id = ?")
            .bind(viewerIdentityId, id)
            .first()
        ) !== null;
  return { ...detail, availableNow: computeAvailableNow(detail.contactHours, now), viewerReported };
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
