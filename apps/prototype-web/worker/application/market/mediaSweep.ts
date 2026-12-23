/**
 * تنظيف وسائط الإعلانات المحذوفة (سوق Micro — أمر ما قبل الإطلاق 2.2/SYS-66،
 * 22/12/2026): مهمة مجدولة تمسح وسائط إعلانات صارت deleted قبل 30 يومًا
 * **بلا أي مرجع آخر** — لا مرفق لإعلان حيّ، ولا دليل سائق، ولا وثيقة مركبة،
 * ولا وثيقة توثيق مورد (نفس مجموعة المراجع التي يحرصها حذف الوسيط اليدوي
 * في api/media.ts). حذف الإعلان نفسه لا يحذف الوسائط فورًا أبدًا (السجلات
 * المشتركة أولاً)؛ هذه المهمة هي مسار التنظيف المؤجل وحده.
 *
 * الحذف عبر deleteMedia نفسه (الصف ثم البايتات — نمط الاسترداد الموثق)،
 * وبعد إزالة مرفقات mk_listing_media للإعلانات المحذوفة المرجِعة إليها
 * (قيد FK يمنع حذف الصف قبلها). مدخل نقي — الاستدعاء من الجدولة
 * (scheduledRun والمعالج المجدول) والاختبارات.
 */

import type { Db } from "../../db/db.ts";
import { deleteMedia, type MediaObjectRow, type MediaPurpose } from "../../media.ts";

/** مدة الاحتفاظ بعد حذف الإعلان قبل مسح وسائطه اليتيمة — 30 يومًا. */
export const DELETED_LISTING_MEDIA_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** حد الدفعة الواحدة — تشغيل متكرر يفرّغ الباقي (لا معاملات طويلة). */
const SWEEP_BATCH_LIMIT = 50;

export interface MarketMediaSweepSummary {
  /** مرشحو هذه الدفعة (قد يبقى بعدها آخرون — الدفعات التالية تكمل). */
  candidates: number;
  /** ما حُذف فعلاً (صفًّا وبايتات R2). */
  deleted: number;
  processedAt: number;
}

interface SweepRow {
  id: string;
  r2_key: string;
  owner_identity_id: string;
  purpose: string;
  content_type: string;
  size_bytes: number;
  status: string;
  created_at: number;
}

/** الوسائط اليتيمة لإعلانات محذوفة مضى عليها مدة الاحتفاظ — بلا أي مرجع آخر. */
export async function deletedListingOrphanMedia(db: Db, now: number): Promise<MediaObjectRow[]> {
  const cutoff = now - DELETED_LISTING_MEDIA_RETENTION_MS;
  const rows = await db
    .prepare(
      "SELECT m.id, m.r2_key, m.owner_identity_id, m.purpose, m.content_type, m.size_bytes, m.status, m.created_at " +
        "FROM media_object m WHERE " +
        /* مرفقة لإعلان محذوف انقضت مدته… */
        "EXISTS (SELECT 1 FROM mk_listing_media lm JOIN mk_listing l ON l.id = lm.listing_id " +
        "WHERE lm.media_id = m.id AND l.status = 'deleted' AND l.deleted_at IS NOT NULL AND l.deleted_at <= ?) " +
        /* …وليس لها أي مرفق لإعلان آخر خارج ذلك (حيّ أو حديث الحذف)… */
        "AND NOT EXISTS (SELECT 1 FROM mk_listing_media lm JOIN mk_listing l ON l.id = lm.listing_id " +
        "WHERE lm.media_id = m.id AND (l.status <> 'deleted' OR l.deleted_at IS NULL OR l.deleted_at > ?)) " +
        /* …ولا مرجع مشترك آخر (أدلة السائقين ووثائق المركبات ووثائق التوثيق —
         * مجموعة مراجع api/media.ts نفسها). */
        "AND NOT EXISTS (SELECT 1 FROM driver_evidence WHERE media_id = m.id) " +
        "AND NOT EXISTS (SELECT 1 FROM driver_vehicle WHERE ownership_proof_media_id = m.id) " +
        "AND NOT EXISTS (SELECT 1 FROM mk_vendor WHERE verified_media_id = m.id) " +
        "LIMIT ?",
    )
    .bind(cutoff, cutoff, SWEEP_BATCH_LIMIT)
    .all<SweepRow>();
  return rows.results.map(row => ({
    id: row.id,
    r2_key: row.r2_key,
    owner_identity_id: row.owner_identity_id,
    purpose: row.purpose as MediaPurpose,
    content_type: row.content_type,
    size_bytes: Number(row.size_bytes),
    status: row.status === "approved" || row.status === "rejected" ? row.status : "pending",
    content_hash: null,
    created_at: Number(row.created_at),
  }));
}

/** مسح دفعة — يُستدعى دوريًّا؛ كل وسائط الباقي تلتقطها الدفعات التالية. */
export async function sweepDeletedListingMedia(
  env: Parameters<typeof deleteMedia>[0],
  db: Db,
  now: number,
): Promise<MarketMediaSweepSummary> {
  const candidates = await deletedListingOrphanMedia(db, now);
  let deleted = 0;
  for (const media of candidates) {
    /* مرفقات الإعلانات المحذوفة أولًا (قيد FK يمنع حذف الصف قبلها) —
     * الاستعلام ضمن أن كل مرفقات الوسيط لإعلانات محذوفة منتهية المدة. */
    await db
      .prepare(
        "DELETE FROM mk_listing_media WHERE media_id = ? AND listing_id IN " +
          "(SELECT id FROM mk_listing WHERE status = 'deleted' AND deleted_at IS NOT NULL AND deleted_at <= ?)",
      )
      .bind(media.id, now - DELETED_LISTING_MEDIA_RETENTION_MS)
      .run();
    await deleteMedia(env, db, media);
    deleted += 1;
  }
  return { candidates: candidates.length, deleted, processedAt: now };
}
