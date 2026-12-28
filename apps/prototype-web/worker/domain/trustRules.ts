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
import type { MarketPushNotice } from "../application/market/noticePush.ts";
import { readTrustSettings } from "./marketSettings.ts";

/** الحد الأدنى من الإعلانات المقبولة للترقية (§17.3) — القيمة المزروعة
 * في mk_settings بمفتاح market.trust.accepted_listings؛ سوق-74 (أمر
 * phase4-final): القراءة من الإعدادات عبر قارئ marketSettings والحد
 * يُمرَّر معاملاً كي تبقى القاعدة نقية. */
export const TRUST_REQUIRED_ACCEPTED = 3;

/** نافذة البلاغ المُثبت (§17.3 — القيمة المزروعة 90 يوماً بمفتاح
 * market.trust.no_proven_report_days). */
export const TRUST_REPORT_WINDOW_DAYS = 90;
export const TRUST_REPORT_WINDOW_MS = TRUST_REPORT_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/** القاعدة النقية — نقية تماماً بلا وصول (اختبارها مباشر)؛ الحد معامل
 * وقيمته الافتراضية المسجلة، والاستهلاك يمرّر قراءته من الإعدادات. */
export function isTrustedVendor(
  acceptedListings: number,
  provenReports: number,
  requiredAccepted: number = TRUST_REQUIRED_ACCEPTED,
): boolean {
  return acceptedListings >= requiredAccepted && provenReports === 0;
}

export interface TrustRecomputeResult {
  trustLevel: "new" | "trusted";
  changed: boolean;
  promoted: boolean;
}

/** الحالة المقروءة لإعادة الحساب — تُقرأ قبل المعاملة ثم تُبنى جملها
 * (أمر ما قبل الإطلاق 1.6: قرار البلاغ/الرفض يحدّث والثقة في معاملة واحدة). */
export interface TrustPrecompute {
  vendorId: string;
  identityId: string;
  current: "new" | "trusted";
  /** الهدف بعد تطبيق القرار الجاري (بما فيه forceDowngrade أو بلاغ جديد). */
  target: "new" | "trusted";
  changed: boolean;
  promoted: boolean;
  acceptedCount: number;
  provenCount: number;
}

/** قراءة عناصر القاعدة — المقبولات والبلاغات المثبتة والمستوى الحالي.
 * `extraProven`: بلاغات ستُثبت بالقرار الجاري (تُحتسب قبل كتابته)؛
 * `forceDowngrade`: قرار مخفّض صريح (رفض المراجعة اللاحقة — §17.3). */
export async function trustPrecomputeOf(
  db: Db,
  vendorId: string,
  now: number,
  options: { extraProven?: number; forceDowngrade?: boolean } = {},
): Promise<TrustPrecompute> {
  /* سوق-74: حدّا الثقة من الإعدادات — لا ثابتين في الكود. */
  const trust = await readTrustSettings(db);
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
      .bind(vendorId, now - trust.noProvenReportDays * 24 * 60 * 60 * 1000)
      .first<{ n: number }>(),
    db
      .prepare("SELECT identity_id, trust_level FROM mk_vendor WHERE id = ?")
      .bind(vendorId)
      .first<{ identity_id: string; trust_level: "new" | "trusted" }>(),
  ]);
  if (vendorRow === null) throw new Error("vendor_row_missing");
  const accepted = Number(acceptedRow?.n ?? 0);
  const proven = Number(reportRow?.n ?? 0) + (options.extraProven ?? 0);
  const target: "new" | "trusted" =
    options.forceDowngrade === true
      ? "new"
      : isTrustedVendor(accepted, proven, trust.requiredAcceptedListings)
        ? "trusted"
        : "new";
  const current = vendorRow.trust_level === "trusted" ? "trusted" : "new";
  return {
    vendorId,
    identityId: String(vendorRow.identity_id),
    current,
    target,
    changed: target !== current,
    promoted: target === "trusted" && current === "new",
    acceptedCount: accepted,
    provenCount: proven,
  };
}

/** جمل تطبيق الحساب — تحديث المستوى إن تغيّر وتنبيه الترقية (9.1) إن ترقّى.
 * تُدمج في معاملة القرار نفسها (أمر 1.6). */
export function trustStatementsOf(db: Db, pre: TrustPrecompute, now: number): ReturnType<Db["prepare"]>[] {
  if (!pre.changed) return [];
  if (pre.target === "trusted") {
    return [
      db
        .prepare("UPDATE mk_vendor SET trust_level = 'trusted', updated_at = ? WHERE id = ?")
        .bind(now, pre.vendorId),
      db
        .prepare(
          "INSERT INTO mk_notification (identity_id, kind, params, listing_id, dedupe_key, created_at) " +
            "VALUES (?, 'attention_promotion', '{}', NULL, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING",
        )
        .bind(pre.identityId, `mk-trust-promotion:${pre.vendorId}:${pre.acceptedCount}`, now),
    ];
  }
  return [
    db
      .prepare("UPDATE mk_vendor SET trust_level = 'new', updated_at = ? WHERE id = ?")
      .bind(now, pre.vendorId),
  ];
}

/** إعادة حساب الثقة — الترقية تُبلغ، والرجوع يخفض بلا تنبيه (9.1).
 * `forceDowngrade` (أمر 1.6/SYS-62): قرار مخفّض صريح (رفض المراجعة اللاحقة).
 * أمر ما قبل الإطلاق (امتداد SYS-02): onNotified يُستدعى عند إدراج تنبيه
 * الترقية فعليًا فقط (بيان الإدراج الثاني — حسم ON CONFLICT بلا تكرار). */
export async function recomputeTrust(
  db: Db,
  vendorId: string,
  now: number,
  options: { forceDowngrade?: boolean } = {},
  onNotified?: (notice: MarketPushNotice) => void,
): Promise<TrustRecomputeResult> {
  const pre = await trustPrecomputeOf(db, vendorId, now, options);
  if (!pre.changed) {
    return { trustLevel: pre.current, changed: false, promoted: false };
  }
  const statements = trustStatementsOf(db, pre, now);
  /* البيان الأول تحديث المستوى دائمًا؛ والثاني — عند الترقية وحدها —
   * إدراج تنبيه 9.1 بـON CONFLICT DO NOTHING: لا جسر إلا إن أُدرج فعلًا. */
  let promotionInserted = false;
  for (const [index, statement] of statements.entries()) {
    const result = await statement.run();
    if (index === 1) {
      promotionInserted = Number(result.meta?.changes ?? 0) > 0;
    }
  }
  if (pre.promoted && promotionInserted && onNotified !== undefined) {
    onNotified({
      identityId: pre.identityId,
      kind: "attention_promotion",
      params: {},
      listingId: null,
    });
  }
  return { trustLevel: pre.target, changed: true, promoted: pre.promoted };
}
