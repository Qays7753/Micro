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

/** إشعار حداثة أُدرج فعلًا — لجسر الدفع (أمر 5.2/SYS-02: بعد كل إدراج
 * إشعار للمستلم محاولة دفع أفضل-جهد لا تفشل العملية أبدًا). */
export interface FreshnessNotice {
  identityId: string;
  kind: "listing_freshness_reminder" | "listing_expired";
  stage: "day25" | "day55" | "expired";
  title: string;
}

/** حمولة دفع الحداثة — نصوص الكتالوج الحالي حرفيًا بمرجعها
 * (mk.notif.fresh_day25/fresh_day55/expired — market/strings/wave6Ar.ts)
 * ووجهات الصف من marketNotificationTarget نفسها؛ لا بيانات مستلم ولا مبالغ. */
export function freshnessPushPayloadOf(notice: FreshnessNotice): {
  title: string;
  body: string;
  url: string;
  tag: string;
} {
  const listingTitle = notice.title === "" ? "إعلانك" : notice.title;
  if (notice.kind === "listing_expired") {
    /* mk.notif.expired */
    return {
      title: "سوق Micro",
      body: `أُخفي ${listingTitle} لعدم تأكيد التوفر. أعد نشره بضغطة.`,
      url: "/market/vendor?tab=action",
      tag: "micro-market",
    };
  }
  if (notice.stage === "day25") {
    /* mk.notif.fresh_day25 */
    return {
      title: "سوق Micro",
      body: `أكّد توفر ${listingTitle} ليبقى ظاهراً.`,
      url: "/market/vendor?tab=published",
      tag: "micro-market",
    };
  }
  /* mk.notif.fresh_day55 */
  return {
    title: "سوق Micro",
    body: `سيُخفى ${listingTitle} بعد 5 أيام إن لم تؤكد توفره.`,
    url: "/market/vendor?tab=action",
    tag: "micro-market",
  };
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

/** تنبيه حداثة واحد بمرحلته — مفتاح التكرار يحمل المرساة فتتنفس الدورة.
 * أمر 5.2: عند الإدراج الفعلي يُستدعى onNotified (إن وُجد) لجسر الدفع. */
async function remind(
  db: Db,
  listing: FreshRow,
  stage: "day25" | "day55" | "expired",
  now: number,
  onNotified?: (notice: FreshnessNotice) => void,
): Promise<boolean> {
  const inserted = await insertMarketNotification(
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
  if (inserted && onNotified !== undefined) {
    onNotified({
      identityId: String(listing.identity_id),
      kind: stage === "expired" ? "listing_expired" : "listing_freshness_reminder",
      stage,
      title: listing.title ?? "",
    });
  }
  return inserted;
}

/* سوق-72 (أمر phase4-final): وقت آخر تشغيل ناجح في mk_settings بمفتاح
 * market.freshness.last_run_at (upsert من الكود — بلا ترحيل). عند كل
 * تشغيل: إن مضى على السابق أكثر من 48 ساعة فالمشغّل متوقف — سجل واضح
 * بالمدة ثم سجّل هذا التشغيل. */
const FRESHNESS_LAST_RUN_KEY = "market.freshness.last_run_at";
const FRESHNESS_STALE_MS = 48 * 60 * 60 * 1000;

async function recordFreshnessRun(db: Db, now: number): Promise<void> {
  const previous = await db
    .prepare("SELECT value FROM mk_settings WHERE key = ?")
    .bind(FRESHNESS_LAST_RUN_KEY)
    .first<{ value: unknown }>();
  if (previous !== null && previous.value !== null && previous.value !== undefined) {
    const previousAt = Number(previous.value);
    if (Number.isFinite(previousAt) && now - previousAt > FRESHNESS_STALE_MS) {
      const hours = Math.floor((now - previousAt) / 3_600_000);
      console.error(
        `market freshness: previous successful run was ${hours} hours ago (>48h) — check the scheduled worker`,
      );
    }
  }
  await db
    .prepare(
      "INSERT INTO mk_settings (key, value) VALUES (?, ?) " +
        "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    )
    .bind(FRESHNESS_LAST_RUN_KEY, String(now))
    .run();
}

/** التحويلات والتنبيهات — اليوم 25/30/55/60 بترتيب يمسك التداخل.
 * أمر 5.2 (SYS-02): onNotified اختياري — يُستدعى عن كل إدراج فعلي فقط. */
export async function processMarketFreshness(
  db: Db,
  now: number,
  onNotified?: (notice: FreshnessNotice) => void,
): Promise<MarketFreshnessSummary> {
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
    /* سوق-72: التحويل مقيد بالحالة والمرساة المقروءة — إن أُكّد الإعلان أو
     * أوقفته الإدارة بين القراءة والكتابة فلا يتحول ولا يصل تنبيه ولا عدّ. */
    const moved = await db
      .prepare(
        "UPDATE mk_listing SET status = 'hidden', updated_at = ? WHERE id = ? " +
          "AND status = 'needs_confirm' AND COALESCE(last_confirmed_at, published_at) = ?",
      )
      .bind(now, listing.id, listing.anchor)
      .run();
    if (Number(moved.meta.changes ?? 0) !== 1) continue;
    if (await remind(db, listing, "expired", now, onNotified)) summary.hidden += 1;
  }

  /* 2) اليوم 25: تنبيه «أكّد توفره ليبقى ظاهراً» للمنشور — قبل التحول كي
   * يصل الإشعار ومَن يُعنيه ما يزال منشوراً (فجوات التشغيل تُلحق بها
   * الدورة التالية بمرساة التأكيد الجديدة). */
  const notifyRows = await db
    .prepare(`${FRESH_QUERY} ORDER BY l.listing_no`)
    .bind("published", now, MARKET_FRESHNESS_NOTIFY_MS)
    .all<FreshRow>();
  for (const listing of notifyRows.results) {
    if (await remind(db, listing, "day25", now, onNotified)) summary.day25Reminders += 1;
  }

  /* 3) اليوم 30: published → needs_confirm (يبقى ظاهراً بتنبيه §17.2). */
  const confirmRows = await db
    .prepare(`${FRESH_QUERY} ORDER BY l.listing_no`)
    .bind("published", now, MARKET_FRESHNESS_NEEDS_CONFIRM_MS)
    .all<FreshRow>();
  for (const listing of confirmRows.results) {
    /* سوق-72: الشرط نفسه هنا — لا كتابة فوق إعلان تغيّر بين القراءة والكتابة. */
    const moved = await db
      .prepare(
        "UPDATE mk_listing SET status = 'needs_confirm', updated_at = ? WHERE id = ? " +
          "AND status = 'published' AND COALESCE(last_confirmed_at, published_at) = ?",
      )
      .bind(now, listing.id, listing.anchor)
      .run();
    if (Number(moved.meta.changes ?? 0) !== 1) continue;
    summary.needsConfirm += 1;
  }

  /* 4) اليوم 55: التنبيه الأخير لمن يحتاج التأكيد — بعد التحول كي يُذكَّر
   * من صار needs_confirm في هذا التشغيل نفسه. */
  const finalRows = await db
    .prepare(`${FRESH_QUERY} ORDER BY l.listing_no`)
    .bind("needs_confirm", now, MARKET_FRESHNESS_FINAL_NOTIFY_MS)
    .all<FreshRow>();
  for (const listing of finalRows.results) {
    if (await remind(db, listing, "day55", now, onNotified)) summary.day55Reminders += 1;
  }

  /* سوق-72: سجّل هذا التشغيل الناجح بعد اكتماله. */
  await recordFreshnessRun(db, now);
  return summary;
}
