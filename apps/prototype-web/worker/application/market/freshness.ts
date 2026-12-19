/**
 * معالجة حداثة إعلانات السوق (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 2؛ الكونسبت §17.2 والمواصفة 3.1):
 * اليوم 25 تنبيه «أكّد توفر {العنوان} ليبقى ظاهراً.»، واليوم 30 «يحتاج
 * تأكيد التوفر» (يبقى ظاهراً للعامة بتنبيه)، واليوم 55 التنبيه الأخير،
 * واليوم 60 «مخفي لعدم التأكيد» — idempotent بالكامل (تشغيلان لا
 * يكرران) عبر مفتاح dedupe_key الحتمي (ترحيل 0035) وبنفسها التحولات
 * («مخفي» يُعاد اكتشافه محالاً عن needs_confirm).
 *
 * لا يغيّر شيئاً آخر: لا يعيد الإظهار تلقائياً أبداً (إعادة النشر بيد
 * المورد)؛ المعالجة القديمة (api/reminders.ts على supplier_listing) حُذفت
 * مع السوق القديم في الموجة 8 (أمر wave-8.md الخطوة 3)، والعتبات الأربع
 * من env.ts (ثوابت موثقة). ملاحظة
 * تدقيق: لا يمس updated_at في تحول الحداثة نفسه إلا حيث يتحول الصف
 * («الأحدث تغييراً» في S-01 يبقى لملاحظات المورد الحقيقية).
 *
 * مدخل نقي بلا HTTP — الاستدعاء من الجدولة القائمة (scheduledRun/index)
 * والاختبارات.
 */

import type { Db } from "../../db/db.ts";
import { insertMarketNotification } from "../../domain/marketNotification.ts";
import {
  MARKET_FRESHNESS_FINAL_NOTIFY_MS,
  MARKET_FRESHNESS_HIDE_MS,
  MARKET_FRESHNESS_NEEDS_CONFIRM_MS,
  MARKET_FRESHNESS_NOTIFY_MS,
} from "../../env.ts";

/** ملخص تشغيل واحد — للأعداد والتشخيص. */
export interface MarketFreshnessSummary {
  day25Reminders: number;
  needsConfirm: number;
  day55Reminders: number;
  hidden: number;
  processedAt: number;
}

interface FreshRow {
  id: string;
  title: string | null;
  identity_id: string;
  anchor: number;
}

const FRESH_QUERY =
  "SELECT l.id, l.title, v.identity_id, COALESCE(l.last_confirmed_at, l.published_at) AS anchor " +
  "FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id WHERE l.status = ? " +
  "AND COALESCE(l.last_confirmed_at, l.published_at) IS NOT NULL AND (? - COALESCE(l.last_confirmed_at, l.published_at)) >= ?";

/** تنبيه حداثة واحد بمرحلته — مفتاح التكرار يحمل المرساة فتتنفس الدورة. */
async function remind(
  db: Db,
  listing: FreshRow,
  stage: "day25" | "day55" | "expired",
  now: number,
): Promise<boolean> {
  return insertMarketNotification(
    db,
    {
      identityId: String(listing.identity_id),
      kind: stage === "expired" ? "listing_expired" : "listing_freshness_reminder",
      params: stage === "expired" ? { title: listing.title ?? "" } : { title: listing.title ?? "", stage },
      listingId: String(listing.id),
      dedupeKey: `mk-freshness-${stage}:${listing.id}:${Number(listing.anchor)}`,
    },
    now,
  );
}

/** التحويلات والتنبيهات — اليوم 25/30/55/60 بترتيب يمسك التداخل. */
export async function processMarketFreshness(db: Db, now: number): Promise<MarketFreshnessSummary> {
  const summary: MarketFreshnessSummary = {
    day25Reminders: 0,
    needsConfirm: 0,
    day55Reminders: 0,
    hidden: 0,
    processedAt: now,
  };

  /* 1) اليوم 60: needs_confirm → hidden + تنبيه «أُخفي» (9.1) — أولاً كي لا
   * يُذكَّر من صار مخفياً في التشغيل نفسه. */
  const expiredRows = await db
    .prepare(`${FRESH_QUERY} ORDER BY l.listing_no`)
    .bind("needs_confirm", now, MARKET_FRESHNESS_HIDE_MS)
    .all<FreshRow>();
  for (const listing of expiredRows.results) {
    await db
      .prepare("UPDATE mk_listing SET status = 'hidden', updated_at = ? WHERE id = ?")
      .bind(now, listing.id)
      .run();
    if (await remind(db, listing, "expired", now)) summary.hidden += 1;
  }

  /* 2) اليوم 25: تنبيه «أكّد توفره ليبقى ظاهراً» للمنشور — قبل التحول كي
   * يصل الإشعار ومَن يُعنيه ما يزال منشوراً (فجوات التشغيل تُلحق بها
   * الدورة التالية بمرساة التأكيد الجديدة). */
  const notifyRows = await db
    .prepare(`${FRESH_QUERY} ORDER BY l.listing_no`)
    .bind("published", now, MARKET_FRESHNESS_NOTIFY_MS)
    .all<FreshRow>();
  for (const listing of notifyRows.results) {
    if (await remind(db, listing, "day25", now)) summary.day25Reminders += 1;
  }

  /* 3) اليوم 30: published → needs_confirm (يبقى ظاهراً بتنبيه §17.2). */
  const confirmRows = await db
    .prepare(`${FRESH_QUERY} ORDER BY l.listing_no`)
    .bind("published", now, MARKET_FRESHNESS_NEEDS_CONFIRM_MS)
    .all<FreshRow>();
  for (const listing of confirmRows.results) {
    await db
      .prepare("UPDATE mk_listing SET status = 'needs_confirm', updated_at = ? WHERE id = ?")
      .bind(now, listing.id)
      .run();
    summary.needsConfirm += 1;
  }

  /* 4) اليوم 55: التنبيه الأخير لمن يحتاج التأكيد — بعد التحول كي يُذكَّر
   * من صار needs_confirm في هذا التشغيل نفسه. */
  const finalRows = await db
    .prepare(`${FRESH_QUERY} ORDER BY l.listing_no`)
    .bind("needs_confirm", now, MARKET_FRESHNESS_FINAL_NOTIFY_MS)
    .all<FreshRow>();
  for (const listing of finalRows.results) {
    if (await remind(db, listing, "day55", now)) summary.day55Reminders += 1;
  }

  return summary;
}
