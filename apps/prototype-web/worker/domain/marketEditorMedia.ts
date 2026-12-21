/**
 * وسائط محرر السوق (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 1): إلحاق صورة مرفوعة مسبقاً (مسار /api/media القائم — النوع
 * والحجم من إعدادات المستودع هناك) حتى 6 والأولى الغلاف، وحذفها، وترتيبها
 * الكامل بالسحب — والثلاثة على إعلان ذي حالة عامة تُسجَّل في لقطة المراجعة
 * لا في جداول الوسائط (§17.4 — الصور لا تتغير قبل القبول).
 *
 * انقسام DOC-034 عن marketEditorDraft.ts (نمط cd34bf8ا نفسه — الفصل لا
 * الإرساء). مدخل نقي بلا HTTP — الملكية في api/.
 */

import type { Db } from "../db/db.ts";
import {
  assertNotAdminSuspended,
  EditorDomainError,
  MAX_LISTING_PHOTOS,
  readRevision,
  SNAPSHOT_SAVE_STATUSES,
  type FullListingRow,
} from "./marketEditorDraft.ts";

/** شكل عنصر المعرض كما يُعاد للعميل. */
export interface EditorGalleryItem {
  mediaId: string;
  sort: number;
  kind: "cover" | "gallery";
  url: string;
}

export async function readGallery(db: Db, listingId: string): Promise<EditorGalleryItem[]> {
  const rows = await db
    .prepare("SELECT media_id, sort, kind FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(listingId)
    .all<{ media_id: string; sort: number; kind: "cover" | "gallery" }>();
  return rows.results.map(media => ({
    mediaId: media.media_id,
    sort: Number(media.sort),
    kind: media.kind,
    url: `/api/media/${media.media_id}`,
  }));
}

/** إلحاق صورة مرفوعة مسبقاً — حتى 6 والأولى الغلاف.
 * حالات النسخة الخاصة (منشور/يحتاج تأكيدًا/موقوف المورد): الإلحاق يسجل في
 * اللقطة لا جداول الوسائط (§17.4 + SYS-60). */
export async function attachListingMedia(
  db: Db,
  row: FullListingRow,
  mediaId: string,
  now: number,
): Promise<{ gallery: EditorGalleryItem[] }> {
  assertNotAdminSuspended(row);
  const media = await db
    .prepare("SELECT id, owner_identity_id, purpose FROM media_object WHERE id = ?")
    .bind(mediaId)
    .first<{ id: string; owner_identity_id: string; purpose: string }>();
  /* الوسيط ملك حساب المورّد نفسه وبغرض إعلان السوق حصراً — وإلا فلا إلحاق. */
  if (media === null) throw new EditorDomainError("not_found", 404);
  const vendorRow = await db
    .prepare("SELECT identity_id FROM mk_vendor WHERE id = ?")
    .bind(row.vendor_id)
    .first<{ identity_id: string }>();
  if (
    vendorRow === null ||
    media.owner_identity_id !== vendorRow.identity_id ||
    media.purpose !== "market_listing_media"
  ) {
    throw new EditorDomainError("not_owner", 403);
  }
  const countRow = await db
    .prepare("SELECT COUNT(*) AS n FROM mk_listing_media WHERE listing_id = ?")
    .bind(row.id)
    .first<{ n: number }>();
  const count = Number(countRow?.n ?? 0);
  if (count >= MAX_LISTING_PHOTOS) throw new EditorDomainError("media_limit", 409);
  const isSnapshotSave = (SNAPSHOT_SAVE_STATUSES as readonly string[]).includes(row.status);
  if (isSnapshotSave) {
    /* صور المنشور لا تتغير قبل القبول — الإلحاق يسجل في اللقطة (يعرضه المحرر). */
    const revision = readRevision(row);
    const pending = Array.isArray(revision.pending_media_ids) ? (revision.pending_media_ids as string[]) : [];
    if (pending.length + count >= MAX_LISTING_PHOTOS) throw new EditorDomainError("media_limit", 409);
    pending.push(mediaId);
    revision.pending_media_ids = pending;
    await db
      .prepare("UPDATE mk_listing SET revision_copy = ?, updated_at = ? WHERE id = ?")
      .bind(JSON.stringify(revision), now, row.id)
      .run();
  } else {
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
      )
      .bind(row.id, mediaId, count + 1, count + 1 === 1 ? "cover" : "gallery")
      .run();
  }
  const gallery = await readGallery(db, row.id);
  return { gallery };
}

/** حذف صورة من المسودة — من جداول الوسائط للإعلان غير ذي النسخة الخاصة. */
export async function removeListingMedia(
  db: Db,
  row: FullListingRow,
  mediaId: string,
  now: number,
): Promise<{ gallery: EditorGalleryItem[] }> {
  assertNotAdminSuspended(row);
  const isSnapshotSave = (SNAPSHOT_SAVE_STATUSES as readonly string[]).includes(row.status);
  if (isSnapshotSave) {
    const revision = readRevision(row);
    const pending = Array.isArray(revision.pending_media_ids) ? (revision.pending_media_ids as string[]) : [];
    revision.pending_media_ids = pending.filter(id => id !== mediaId);
    await db
      .prepare("UPDATE mk_listing SET revision_copy = ?, updated_at = ? WHERE id = ?")
      .bind(JSON.stringify(revision), now, row.id)
      .run();
  } else {
    await db
      .prepare("DELETE FROM mk_listing_media WHERE listing_id = ? AND media_id = ?")
      .bind(row.id, mediaId)
      .run();
    await normalizeMediaOrder(db, row.id, now);
  }
  const gallery = await readGallery(db, row.id);
  return { gallery };
}

/** ترتيب كامل بالسحب — الأولى الغلاف والبقية معرض. */
export async function reorderListingMedia(
  db: Db,
  row: FullListingRow,
  orderedMediaIds: string[],
  now: number,
): Promise<{ gallery: EditorGalleryItem[] }> {
  assertNotAdminSuspended(row);
  if (orderedMediaIds.length > MAX_LISTING_PHOTOS) throw new EditorDomainError("media_limit", 409);
  const existing = await readGallery(db, row.id);
  const existingIds = new Set(existing.map(media => media.mediaId));
  if (orderedMediaIds.some(id => !existingIds.has(id)) || orderedMediaIds.length !== existingIds.size) {
    throw new EditorDomainError("media_order_mismatch", 400);
  }
  const isSnapshotSave = (SNAPSHOT_SAVE_STATUSES as readonly string[]).includes(row.status);
  if (isSnapshotSave) {
    const revision = readRevision(row);
    revision.media_order = orderedMediaIds;
    await db
      .prepare("UPDATE mk_listing SET revision_copy = ?, updated_at = ? WHERE id = ?")
      .bind(JSON.stringify(revision), now, row.id)
      .run();
  } else {
    for (let index = 0; index < orderedMediaIds.length; index += 1) {
      await db
        .prepare("UPDATE mk_listing_media SET sort = ?, kind = ? WHERE listing_id = ? AND media_id = ?")
        .bind(index + 1, index === 0 ? "cover" : "gallery", row.id, orderedMediaIds[index])
        .run();
    }
    await db.prepare("UPDATE mk_listing SET updated_at = ? WHERE id = ?").bind(now, row.id).run();
  }
  const gallery = await readGallery(db, row.id);
  return { gallery };
}

/** إعادة ترقيم الصور بعد حذف — الأولى الغلاف دائماً. */
async function normalizeMediaOrder(db: Db, listingId: string, now: number): Promise<void> {
  const gallery = await readGallery(db, listingId);
  for (let index = 0; index < gallery.length; index += 1) {
    await db
      .prepare("UPDATE mk_listing_media SET sort = ?, kind = ? WHERE listing_id = ? AND media_id = ?")
      .bind(index + 1, index === 0 ? "cover" : "gallery", listingId, gallery[index].mediaId)
      .run();
  }
  await db.prepare("UPDATE mk_listing SET updated_at = ? WHERE id = ?").bind(now, listingId).run();
}
