/**
 * إدراج تنبيهات سوق Micro v2 (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوتان 1 و2): الكتابة إلى mk_notification
 * (مركز التنبيهات نفسه يُبنى في الموجة 6 — هنا الإدراج المنعِّد للتكرار
 * حصراً) بمفتاح dedupe_key الحتمي (ترحيل 0035): الفريدة الفريدة تجعل
 * التشغيلين لا يكرران («منع التكرار حتمي لكل تنبيه»).
 *
 * أنواع التنبيه (9.1) قيمها الكانونية في MARKET_NOTIFICATION_TYPES
 * (worker/audit.ts — مجموعة مغلقة): listing_freshness_reminder و
 * listing_expired وattention_promotion. المعاملات JSONB تحمل {العنوان}
 * والمرحلة (يوم 25/يوم 55) — نصوص العرض تُفصَّل في موجتها.
 *
 * مدخل نقي بلا HTTP.
 */

import type { Db } from "../db/db.ts";

/** تنبيه مورد واحد — 9.1. */
export interface MarketNotificationEntry {
  identityId: string;
  kind: "listing_freshness_reminder" | "listing_expired" | "attention_promotion";
  params: Record<string, unknown>;
  listingId: string | null;
  /** مفتاح منع التكرار الحتمي — NULL لتنبيه بلا دورة. */
  dedupeKey: string | null;
}

/** يدرج تنبيهاً واحداً — يرجع true إن أُدرج فعلاً (لا يُدرج على التكرار). */
export async function insertMarketNotification(
  db: Db,
  entry: MarketNotificationEntry,
  now: number,
): Promise<boolean> {
  const result = await db
    .prepare(
      "INSERT INTO mk_notification (identity_id, kind, params, listing_id, dedupe_key, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING",
    )
    .bind(entry.identityId, entry.kind, JSON.stringify(entry.params), entry.listingId, entry.dedupeKey, now)
    .run();
  return result.meta.changes > 0;
}
