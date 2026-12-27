/**
 * تنبيه قرار الإدارة وأثر وسائطه (سوق Micro — فصل عن marketAdminDecision.ts
 * بأمر مراجعة PR #477 لسوق market-part1، 26/12/2026): الدالتان المشتركتان
 * لكل مسارات القرار (قبول/تعديل/رفض/إيقاف/إعادة) — التنبيه الحرفي 9.1
 * بصيغة إدراج واحدة، والصور الفعّالة للنسخة المرسَلة (سوق-7).
 */

import type { Db } from "../db/db.ts";
import { effectiveGalleryIds } from "./marketEditorMedia.ts";
import type { ListingContentRow } from "./marketEditorContent.ts";
import { insertMarketNotification } from "./marketNotification.ts";
import type { MarketPushNotice } from "../application/market/noticePush.ts";
import { parseJsonbValue } from "./marketEditorDraft.ts";

/** التنبيه الحرفي 9.1 — moderation_decision بمتغيرات العرض القانونية.
 * أمر ما قبل الإطلاق (امتداد SYS-02): onNotified عند الإدراج الفعلي فقط.
 * سوق-16 (أمر market-part1): extraParams لقرار على نسخة فوق منشور —
 * التنبيه يفتح «منشورة» عند الإعلان لا تبويب «تحتاج إجراء» الفارغ. */
export async function notifyModerationDecision(
  db: Db,
  vendorIdentityId: string,
  decision: "published" | "needs_edit" | "rejected" | "suspended",
  title: string,
  listingId: string,
  now: number,
  onNotified?: (notice: MarketPushNotice) => void,
  extraParams: Record<string, unknown> = {},
): Promise<boolean> {
  const inserted = await insertMarketNotification(
    db,
    {
      identityId: vendorIdentityId,
      kind: "moderation_decision",
      params: { decision, title, ...extraParams },
      listingId,
      dedupeKey: null,
    },
    now,
  );
  if (inserted && onNotified !== undefined) {
    onNotified({
      identityId: vendorIdentityId,
      kind: "moderation_decision",
      params: { decision, title, ...extraParams },
      listingId,
    });
  }
  return inserted;
}

/** الصور الفعّالة للنسخة المرسَلة (سوق-7 — المرحلة 1-ب): الدالة المشتركة
 * نفسها التي يراها المحرر ويحسبها الإرسال — المعلّقة تدخل والمحذوفة
 * تسقط بترتيب السحب (كانت تُبنى يدوياً هنا بلا removed_media_ids فتضيع
 * حذوفات المورد عند القبول). */
export async function effectiveMediaIdsOf(
  db: Db,
  listingId: string,
  row: ListingContentRow,
): Promise<string[]> {
  const galleryRows = await db
    .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(listingId)
    .all<{ media_id: string }>();
  return effectiveGalleryIds(
    galleryRows.results.map(media => media.media_id),
    parseJsonbValue(row.revision_copy),
  );
}
