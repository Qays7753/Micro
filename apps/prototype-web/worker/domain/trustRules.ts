/**
 * الثقة المتدرجة (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 2؛ الكونسبت §17.3): قاعدة نقية + دالة إعادة الحساب.
 *
 * - القاعدة: 3 إعلانات مقبولة ولا بلاغ مُثبت عليه في آخر 90 يوماً →
 *   trusted؛ والرجوع إلى new عند بلاغ مُثبت أو رفض في المراجعة اللاحقة
 *   أو قرار إداري (نفس القاعدة تحسب الاتجاهين — البلاغ المُثبت يخفض).
 * - «مقبول» = الإعلان الذي نُشر يوماً (published_at ليست NULL وليس
 *   deleted) — نقاط القبول والرفض الفعلية تأتي مع شاشة الإدارة (الموجة
 *   7)؛ هنا القاعدة والدالة واختباراتها، وتُستدعى من مسار القبول حين
 *   يوجد.
 * - الترقية تُبلغ attention_promotion «إعلاناتك الجديدة ستُنشر فوراً.»
 *   (9.1) بمفتاح تكرار يحمل عدد المقبولات المُحفِّز — فالترقية نفسها
 *   بعد رجوع تُبلغ عند معلمها الجديد.
 * - الصفة لا تظهر للعامة ولا تُسمى للمورد (§17.3) — يعرفها من زر النشر.
 *
 * مدخل نقي بلا HTTP.
 */

import type { Db } from "../db/db.ts";
import { insertMarketNotification } from "./marketNotification.ts";

/** الحد الأدنى من الإعلانات المقبولة للترقية (§17.3). */
export const TRUST_REQUIRED_ACCEPTED = 3;

/** نافذة البلاغ المُثبت (§17.3 — 90 يوماً). */
export const TRUST_REPORT_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

/** القاعدة النقية — نقية تماماً بلا وصول (اختبارها مباشر). */
export function isTrustedVendor(acceptedListings: number, provenReports: number): boolean {
  return acceptedListings >= TRUST_REQUIRED_ACCEPTED && provenReports === 0;
}

export interface TrustRecomputeResult {
  trustLevel: "new" | "trusted";
  changed: boolean;
  promoted: boolean;
}

/** إعادة حساب الثقة — الترقية تُبلغ، والرجوع يخفض بلا تنبيه (9.1). */
export async function recomputeTrust(db: Db, vendorId: string, now: number): Promise<TrustRecomputeResult> {
  const [acceptedRow, reportRow, vendorRow] = await Promise.all([
    db
      .prepare(
        /* الموجة 7 (أمر wave-7.md الخطوة 1): الإيقاف الإداري قرار إداري يخفض
         * (§17.3) — الإعلان الموقوف من الإدارة لا يُعد «مقبولاً» قائماً. */
        "SELECT COUNT(*)::int AS n FROM mk_listing WHERE vendor_id = ? AND status NOT IN ('deleted', 'admin_suspended') AND published_at IS NOT NULL",
      )
      .bind(vendorId)
      .first<{ n: number }>(),
    db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM mk_report r JOIN mk_listing l ON l.id = r.listing_id " +
          "WHERE l.vendor_id = ? AND r.status = 'action_taken' AND COALESCE(r.decided_at, r.created_at) >= ?",
      )
      .bind(vendorId, now - TRUST_REPORT_WINDOW_MS)
      .first<{ n: number }>(),
    db
      .prepare("SELECT identity_id, trust_level FROM mk_vendor WHERE id = ?")
      .bind(vendorId)
      .first<{ identity_id: string; trust_level: "new" | "trusted" }>(),
  ]);
  if (vendorRow === null) throw new Error("vendor_row_missing");

  const accepted = Number(acceptedRow?.n ?? 0);
  const proven = Number(reportRow?.n ?? 0);
  const target: "new" | "trusted" = isTrustedVendor(accepted, proven) ? "trusted" : "new";
  const current = vendorRow.trust_level === "trusted" ? "trusted" : "new";
  if (target === current) {
    return { trustLevel: current, changed: false, promoted: false };
  }

  if (target === "trusted") {
    await db
      .prepare("UPDATE mk_vendor SET trust_level = 'trusted', updated_at = ? WHERE id = ?")
      .bind(now, vendorId)
      .run();
    /* تنبيه الترقية (9.1) — مفتاح التكرار بعدد المقبولات المُحفِّز. */
    await insertMarketNotification(
      db,
      {
        identityId: String(vendorRow.identity_id),
        kind: "attention_promotion",
        params: {},
        listingId: null,
        dedupeKey: `mk-trust-promotion:${vendorId}:${accepted}`,
      },
      now,
    );
    return { trustLevel: "trusted", changed: true, promoted: true };
  }

  await db
    .prepare("UPDATE mk_vendor SET trust_level = 'new', updated_at = ? WHERE id = ?")
    .bind(now, vendorId)
    .run();
  return { trustLevel: "new", changed: true, promoted: false };
}
