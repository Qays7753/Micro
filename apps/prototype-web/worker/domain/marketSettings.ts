/**
 * إعدادات السوق القابلة للضبط (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 0/الخطوة 1؛ قرار MK-16): المفاتيح
 * الأربعة التي زرعها ترحيل 0033 تُقرأ من mk_settings حصراً — لا ثابت مكتوب
 * في الكود لأي قيمة منها، ولا قيمة افتراضية مطابقة لها (الصف المزروع هو
 * المصدر الوحيد؛ غيابه خلل تشغيلي يُفشل الطلب بخطأ صريح لا بصمت).
 *
 * المفاتيح (المواصفة 3.2):
 * - market.contact_daily_distinct_vendors — حد التواصل اليومي بعدد الموردين
 *   المختلفين (§12.5).
 * - market.reachability_after_ms — مهلة «هل وصلت للمورد؟» بالمللي ثانية (§12.7).
 * - market.view_count_window_days — نافذة عدّ المشاهدات بالأيام.
 * - market.similar_limit — حد الإعلانات المشابهة.
 *
 * مدخل نقي بلا HTTP — الاستدعاء في api/؛ القيم JSONB أرقاماً في نصوص
 * («50») فتُقرأ بالتحويل الصريح مع تحقق.
 */

import type { Db } from "../db/db.ts";

export interface MarketSettings {
  contactDailyDistinctVendors: number;
  reachabilityAfterMs: number;
  viewCountWindowDays: number;
  similarLimit: number;
}

/** يقرأ رقماً من mk_settings — الصف مفقود أو القيمة غير الرقمية خطأ تشغيلي. */
async function readNumberSetting(db: Db, key: string): Promise<number> {
  const row = await db
    .prepare("SELECT value FROM mk_settings WHERE key = ?")
    .bind(key)
    .first<{ value: unknown }>();
  if (row === null || row.value === null || row.value === undefined) {
    throw new Error(`market_setting_missing:${key}`);
  }
  const value = Number(row.value);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`market_setting_invalid:${key}`);
  }
  return value;
}

/** سوق-74 (أمر phase4-final): حدّا الثقة من mk_settings — المفتاحان
 * مزروعان منذ 0030، وكل استهلاك للقيم يمر من هذا القارئ نفسه. */
export interface TrustSettings {
  requiredAcceptedListings: number;
  noProvenReportDays: number;
}

export async function readTrustSettings(db: Db): Promise<TrustSettings> {
  const [requiredAcceptedListings, noProvenReportDays] = await Promise.all([
    readNumberSetting(db, "market.trust.accepted_listings"),
    readNumberSetting(db, "market.trust.no_proven_report_days"),
  ]);
  return { requiredAcceptedListings, noProvenReportDays };
}

/** الإعدادات الأربعة كاملة — كل استهلاك للقيم يمر من هنا (MK-16). */
export async function readMarketSettings(db: Db): Promise<MarketSettings> {
  const [contactDailyDistinctVendors, reachabilityAfterMs, viewCountWindowDays, similarLimit] =
    await Promise.all([
      readNumberSetting(db, "market.contact_daily_distinct_vendors"),
      readNumberSetting(db, "market.reachability_after_ms"),
      readNumberSetting(db, "market.view_count_window_days"),
      readNumberSetting(db, "market.similar_limit"),
    ]);
  return { contactDailyDistinctVendors, reachabilityAfterMs, viewCountWindowDays, similarLimit };
}
