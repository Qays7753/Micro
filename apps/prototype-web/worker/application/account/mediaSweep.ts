/**
 * تنظيف وسائط الحساب المحذوف (أمر ما قبل الإطلاق 4.4/SYS-78، 22/12/2026):
 * مهمة مجدولة تمسح وسائط **غير مشتركة** لهوية مضى على حذفها (شاهد القبر
 * network_identity.deleted_at — خطوة 1 من حذف الحساب) 30 يومًا — الوسيط
 * الذي لا يشير إليه أي سجل مشترك باقٍ: لا مرفق إعلان (mk_listing_media —
 * ولو كان الإعلان نفسه محذوفًا: صفه باقٍ شاهد قبر)، ولا دليل سائق
 * (driver_evidence)، ولا وثيقة مركبة (driver_vehicle)، ولا وثيقة توثيق مورد
 * (mk_vendor.verified_media_id)، ولا صورة ملف سائق (driver_profile.
 * photo_media_id). الوسائط المرجَعة من سجلات مشتركة باقية تبقى ما بقي
 * مرجعها (تنظيف وسائط الإعلانات المحذوفة نفسه له مهمته الخاصة — 2.2/SYS-66
 * تعُدّ من deleted_at الإعلان لا الهوية).
 *
 * الحذف عبر deleteMedia نفسه (الصف ثم بايتات R2 — نمط الاسترداد الموثق).
 * مدخل نقي — الاستدعاء من الجدولة (scheduledRun والمعالج المجدول)
 * والاختبارات. حذف الحساب نفسه لا يحذف الوسائط فورًا أبدًا (مهلة الثلاثين
 * يومًا فرصة العودة بالإحياء — دخول Google نفسها يمسح العلامة فيمسك
 * المهمة عن المسح).
 */

import type { Db } from "../../db/db.ts";
import { deleteMedia, type MediaObjectRow, type MediaPurpose } from "../../media.ts";

/** مدة الاحتفاظ بعد حذف الحساب قبل مسح وسائطه غير المشتركة — 30 يومًا. */
export const DELETED_ACCOUNT_MEDIA_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** حد الدفعة الواحدة — تشغيل متكرر يفرّغ الباقي (لا معاملات طويلة). */
const SWEEP_BATCH_LIMIT = 50;

export interface AccountMediaSweepSummary {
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

/** مراجع السجلات المشتركة الباقية بعد حذف الحساب — الوسيط المشار إليه من
 * أيٍّ منها «مشترك» لا يُمسح (المجموعة الكنونية نفسها التي يحرسها الحذف
 * اليدوي في api/media.ts + صورة الملف التي يمنعها قيد FK). */
const SHARED_REFERENCE_PREDICATE =
  "EXISTS (SELECT 1 FROM mk_listing_media lm WHERE lm.media_id = m.id) OR " +
  "EXISTS (SELECT 1 FROM driver_evidence de WHERE de.media_id = m.id) OR " +
  "EXISTS (SELECT 1 FROM driver_vehicle dv WHERE dv.ownership_proof_media_id = m.id) OR " +
  "EXISTS (SELECT 1 FROM mk_vendor v WHERE v.verified_media_id = m.id) OR " +
  "EXISTS (SELECT 1 FROM driver_profile dp WHERE dp.photo_media_id = m.id)";

/** الوسائط غير المشتركة لحساب حُذف وانقضت مدته — دفعة واحدة محدودة. */
export async function deletedAccountOrphanMedia(db: Db, now: number): Promise<MediaObjectRow[]> {
  const cutoff = new Date(now - DELETED_ACCOUNT_MEDIA_RETENTION_MS);
  const rows = await db
    .prepare(
      "SELECT m.id, m.r2_key, m.owner_identity_id, m.purpose, m.content_type, m.size_bytes, m.status, m.created_at " +
        "FROM media_object m JOIN network_identity i ON i.id = m.owner_identity_id " +
        "WHERE i.deleted_at IS NOT NULL AND i.deleted_at <= ? " +
        "AND NOT (" +
        SHARED_REFERENCE_PREDICATE +
        ") " +
        "LIMIT ?",
    )
    .bind(cutoff, SWEEP_BATCH_LIMIT)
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
export async function sweepDeletedAccountMedia(
  env: Parameters<typeof deleteMedia>[0],
  db: Db,
  now: number,
): Promise<AccountMediaSweepSummary> {
  const candidates = await deletedAccountOrphanMedia(db, now);
  let deleted = 0;
  for (const media of candidates) {
    /* لا مرفقات تُزال أولًا: المرشح بلا أي مرجع مشترك بحكم الاستعلام —
     * لا قيد FK يمنع حذف الصف. */
    await deleteMedia(env, db, media);
    deleted += 1;
  }
  return { candidates: candidates.length, deleted, processedAt: now };
}
