/**
 * وسائط محرر السوق (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 1): إلحاق صورة مرفوعة مسبقاً (مسار /api/media القائم — النوع
 * والحجم من إعدادات المستودع هناك) حتى 6 والأولى الغلاف، وحذفها، وترتيبها
 * الكامل بالسحب — والثلاثة على إعلان ذي حالة عامة تُسجَّل في لقطة المراجعة
 * لا في جداول الوسائط (§17.4 — الصور لا تتغير قبل القبول).
 *
 * سوق-7 (أمر المالك 25/12/2026 — المرحلة 1-ب): الإلحاق كان يعيد المعرض
 * الحي وحده فلا يظهر، والحذف كان يمس pending_media_ids فقط فصورة حية لا
 * تُحذف، والترتيب كان يقارن بالمعرض الحي وحده فيفشل مع المعلّقة. الإصلاح
 * بالدالة النقية الواحدة effectiveGalleryIds (نفسها في القراءة والإرسال
 * وقبول الإدارة وفرق النسخة): الحية ثم المعلّقة غير المكررة، ناقص ما في
 * removed_media_ids (مفتاح النسخة الجديد — حذف صورة حية على المنشور)،
 * بترتيب media_order وما ليس فيه في الآخر. وحد الست على المعرض الفعّال،
 * والقراءة والكتابة في معاملة واحدة مع SELECT … FOR UPDATE على صف
 * الإعلان حتى لا يضيع رفع متزامن.
 *
 * انقسام DOC-034 عن marketEditorDraft.ts (نمط cd34bf8ا نفسه — الفصل لا
 * الإرساء). مدخل نقي بلا HTTP — الملكية في api/.
 */

import type { Db } from "../db/db.ts";
import {
  assertNotAdminSuspended,
  EditorDomainError,
  FULL_COLUMNS,
  MAX_LISTING_PHOTOS,
  parseJsonbValue,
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

/** سوق-7: المعرض الفعّال — الدالة النقية الواحدة لكل المستهلكين (أفعال
 * المحرر الثلاثة وقراءته والإرسال وقبول الإدارة وفرق النسخة): ابدأ
 * بالحية، ثم pending_media_ids غير المكررة، واحذف ما في removed_media_ids
 * (مفتاح النسخة الجديد)، ورتّب بـmedia_order إن وُجد وما ليس فيه في الآخر. */
export function effectiveGalleryIds(
  liveIds: readonly string[],
  revision: Record<string, unknown> | null,
): string[] {
  const removed = new Set(
    Array.isArray(revision?.removed_media_ids) ? (revision.removed_media_ids as string[]) : [],
  );
  const effective: string[] = [];
  const push = (mediaId: string): void => {
    if (!removed.has(mediaId) && !effective.includes(mediaId)) effective.push(mediaId);
  };
  for (const mediaId of liveIds) push(mediaId);
  if (Array.isArray(revision?.pending_media_ids)) {
    for (const mediaId of revision.pending_media_ids as string[]) push(mediaId);
  }
  if (Array.isArray(revision?.media_order)) {
    const present = new Set(effective);
    const ordered: string[] = [];
    for (const mediaId of revision.media_order as string[]) {
      if (present.has(mediaId) && !ordered.includes(mediaId)) ordered.push(mediaId);
    }
    for (const mediaId of effective) {
      if (!ordered.includes(mediaId)) ordered.push(mediaId);
    }
    return ordered;
  }
  return effective;
}

/** معرفات المعرض الحي وحده بترتيب sort. */
async function liveGalleryIds(db: Db, listingId: string): Promise<string[]> {
  const rows = await db
    .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(listingId)
    .all<{ media_id: string }>();
  return rows.results.map(media => media.media_id);
}

/** عناصر المعرض من معرفاته — الأولى الغلاف دائماً (نمط التطبيق نفسه). */
function galleryItemsOf(mediaIds: string[]): EditorGalleryItem[] {
  return mediaIds.map((mediaId, index) => ({
    mediaId,
    sort: index + 1,
    kind: index === 0 ? "cover" : "gallery",
    url: `/api/media/${mediaId}`,
  }));
}

/** سوق-7: المعرض الفعّال بروابطه كما يراه المحرر — الحية مع نسخة المراجعة
 * (المعلّقة تُضاف والمحذوفة تسقط وترتيب السحب يسري). تقرأ النسخة من الصف
 * نفسه فتبقى مصدراً واحداً صادقاً بعد كل كتابة. */
export async function readEffectiveGallery(db: Db, listingId: string): Promise<EditorGalleryItem[]> {
  const row = await db
    .prepare("SELECT revision_copy FROM mk_listing WHERE id = ?")
    .bind(listingId)
    .first<{ revision_copy: unknown }>();
  return galleryItemsOf(
    effectiveGalleryIds(await liveGalleryIds(db, listingId), parseJsonbValue(row?.revision_copy ?? null)),
  );
}

/** الصف طازجاً داخل معاملة الوسائط مع قفل صف الإعلان (سوق-7) — كل عمليات
 * الوسائط على الإعلان نفسه تتسلسل على القفل فلا يضيع رفع متزامن. */
async function lockListingRow(db: Db, listingId: string): Promise<FullListingRow> {
  const row = await db
    .prepare(`SELECT ${FULL_COLUMNS} FROM mk_listing WHERE id = ? FOR UPDATE`)
    .bind(listingId)
    .first<FullListingRow>();
  if (row === null || row.status === "deleted") throw new EditorDomainError("not_found", 404);
  return row;
}

/** كتابة لقطة المراجعة — الترميل مرة واحدة هنا وحدها. */
async function writeRevision(
  db: Db,
  listingId: string,
  revision: Record<string, unknown>,
  now: number,
): Promise<void> {
  await db
    .prepare("UPDATE mk_listing SET revision_copy = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(revision), now, listingId)
    .run();
}

/** إلحاق صورة مرفوعة مسبقاً — حتى 6 والأولى الغلاف.
 * حالات النسخة الخاصة (منشور/يحتاج تأكيدًا/موقوف المورد): الإلحاق يسجل في
 * اللقطة لا جداول الوسائط (§17.4 + SYS-60) — ويزيله من removed_media_ids
 * إن كان محذوفاً (سوق-7: إلحاق بعد حذف يعيد الصورة). */
export async function attachListingMedia(
  db: Db,
  row: FullListingRow,
  mediaId: string,
  now: number,
): Promise<{ gallery: EditorGalleryItem[] }> {
  /* ملكية الوسيط فحص مرجعي قبل المعاملة — لا يتغير بالتزامن مع الإعلان. */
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
  /* سوق-7: القراءة والحساب والكتابة في معاملة واحدة مع قفل صف الإعلان. */
  return db.begin(async tx => {
    const locked = await lockListingRow(tx, row.id);
    assertNotAdminSuspended(locked);
    const isSnapshotSave = (SNAPSHOT_SAVE_STATUSES as readonly string[]).includes(locked.status);
    if (isSnapshotSave) {
      /* صور المنشور لا تتغير قبل القبول — الإلحاق يسجل في اللقطة (يعرضه
       * المحرر)، وحد الست على المعرض الفعّال لا على الحي وحده (سوق-7). */
      const revision = readRevision(locked);
      const effective = effectiveGalleryIds(await liveGalleryIds(tx, locked.id), revision);
      if (!effective.includes(mediaId) && effective.length >= MAX_LISTING_PHOTOS) {
        throw new EditorDomainError("media_limit", 409);
      }
      const pending = (
        Array.isArray(revision.pending_media_ids) ? [...(revision.pending_media_ids as string[])] : []
      ).filter(id => id !== mediaId);
      pending.push(mediaId);
      revision.pending_media_ids = pending;
      if (Array.isArray(revision.removed_media_ids)) {
        revision.removed_media_ids = (revision.removed_media_ids as string[]).filter(id => id !== mediaId);
      }
      await writeRevision(tx, locked.id, revision, now);
    } else {
      const liveIds = await liveGalleryIds(tx, locked.id);
      if (liveIds.length >= MAX_LISTING_PHOTOS) throw new EditorDomainError("media_limit", 409);
      await tx
        .prepare(
          "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
        )
        .bind(locked.id, mediaId, liveIds.length + 1, liveIds.length + 1 === 1 ? "cover" : "gallery")
        .run();
    }
    return { gallery: await readEffectiveGallery(tx, locked.id) };
  });
}

/** حذف صورة من المسودة — من جداول الوسائط للإعلان غير ذي النسخة الخاصة.
 * سوق-7 في حالة النسخة: أزل المعرف من pending_media_ids وmedia_order، وإن
 * كان حياً فأضفه إلى removed_media_ids — الحية لا تُمسح من الجدول قبل
 * القبول (§17.4) لكنها تسقط من المعرض الفعّال وفي التطبيق. */
export async function removeListingMedia(
  db: Db,
  row: FullListingRow,
  mediaId: string,
  now: number,
): Promise<{ gallery: EditorGalleryItem[] }> {
  return db.begin(async tx => {
    const locked = await lockListingRow(tx, row.id);
    assertNotAdminSuspended(locked);
    const isSnapshotSave = (SNAPSHOT_SAVE_STATUSES as readonly string[]).includes(locked.status);
    if (isSnapshotSave) {
      const revision = readRevision(locked);
      const liveIds = await liveGalleryIds(tx, locked.id);
      if (Array.isArray(revision.pending_media_ids)) {
        revision.pending_media_ids = (revision.pending_media_ids as string[]).filter(id => id !== mediaId);
      }
      if (Array.isArray(revision.media_order)) {
        revision.media_order = (revision.media_order as string[]).filter(id => id !== mediaId);
      }
      if (liveIds.includes(mediaId)) {
        const removed = Array.isArray(revision.removed_media_ids)
          ? [...(revision.removed_media_ids as string[])]
          : [];
        if (!removed.includes(mediaId)) removed.push(mediaId);
        revision.removed_media_ids = removed;
      }
      await writeRevision(tx, locked.id, revision, now);
    } else {
      await tx
        .prepare("DELETE FROM mk_listing_media WHERE listing_id = ? AND media_id = ?")
        .bind(locked.id, mediaId)
        .run();
      await normalizeMediaOrder(tx, locked.id, now);
    }
    return { gallery: await readEffectiveGallery(tx, locked.id) };
  });
}

/** ترتيب كامل بالسحب — الأولى الغلاف والبقية معرض.
 * سوق-7: يقارن بالمعرض الفعّال لا الحي وحده — المعلّقة جزء من المعرض
 * والمحذوفة ليست منه، وحد الست عليه. */
export async function reorderListingMedia(
  db: Db,
  row: FullListingRow,
  orderedMediaIds: string[],
  now: number,
): Promise<{ gallery: EditorGalleryItem[] }> {
  if (orderedMediaIds.length > MAX_LISTING_PHOTOS) throw new EditorDomainError("media_limit", 409);
  return db.begin(async tx => {
    const locked = await lockListingRow(tx, row.id);
    assertNotAdminSuspended(locked);
    const revision = readRevision(locked);
    const isSnapshotSave = (SNAPSHOT_SAVE_STATUSES as readonly string[]).includes(locked.status);
    const effective = effectiveGalleryIds(await liveGalleryIds(tx, locked.id), revision);
    const effectiveSet = new Set(effective);
    if (orderedMediaIds.some(id => !effectiveSet.has(id)) || orderedMediaIds.length !== effectiveSet.size) {
      throw new EditorDomainError("media_order_mismatch", 400);
    }
    if (isSnapshotSave) {
      revision.media_order = orderedMediaIds;
      await writeRevision(tx, locked.id, revision, now);
    } else {
      for (let index = 0; index < orderedMediaIds.length; index += 1) {
        await tx
          .prepare("UPDATE mk_listing_media SET sort = ?, kind = ? WHERE listing_id = ? AND media_id = ?")
          .bind(index + 1, index === 0 ? "cover" : "gallery", locked.id, orderedMediaIds[index])
          .run();
      }
      await tx.prepare("UPDATE mk_listing SET updated_at = ? WHERE id = ?").bind(now, locked.id).run();
    }
    return { gallery: await readEffectiveGallery(tx, locked.id) };
  });
}

/** إعادة ترقيم الصور بعد حذف — الأولى الغلاف دائماً. */
async function normalizeMediaOrder(db: Db, listingId: string, now: number): Promise<void> {
  const mediaIds = await liveGalleryIds(db, listingId);
  for (let index = 0; index < mediaIds.length; index += 1) {
    await db
      .prepare("UPDATE mk_listing_media SET sort = ?, kind = ? WHERE listing_id = ? AND media_id = ?")
      .bind(index + 1, index === 0 ? "cover" : "gallery", listingId, mediaIds[index])
      .run();
  }
  await db.prepare("UPDATE mk_listing SET updated_at = ? WHERE id = ?").bind(now, listingId).run();
}
