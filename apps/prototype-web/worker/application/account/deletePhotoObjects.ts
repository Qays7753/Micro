/**
 * مراجعة الكود على PR #479 (27/12/2026 — الخطأ 2): ملفات R2 لصورتي
 * المشروع والشخص عند حذف الحساب. صفوف media_object بالغرضين تُحذف داخل
 * معاملة الحذف الواحدة (api/accountDelete.ts)، ومنظف الوسائط
 * (application/account/mediaSweep.ts) يبدأ من صفوف media_object الباقية
 * فلا يرى صفاً حُذف — فلو تُركت الملفات لبقيت إلى الأبد. المصدر الصادق:
 * المفاتيح تُقرأ داخل المعاملة قبل حذف الصفوف، والملفات تُحذف بعد نجاح
 * المعاملة. فشل حذف ملف واحد لا يُفشل حذف الحساب أبداً ويُسجَّل بلا أي
 * بيانات شخصية (المفاتيح عشوائية غير معرِّفة — لا هوية ولا غرض شخصي).
 */
import type { R2Bucket } from "../../env.ts";
import type { Db } from "../../db/db.ts";

/** مفاتيح R2 لصورتي المشروع والشخص — تُقرأ داخل معاملة الحذف قبل مسح الصفوف. */
export async function photoR2KeysOf(db: Db, identityId: string): Promise<string[]> {
  const rows = await db
    .prepare(
      "SELECT r2_key FROM media_object WHERE owner_identity_id = ? AND purpose IN ('project_photo', 'identity_photo')",
    )
    .bind(identityId)
    .all<{ r2_key: string }>();
  return rows.results.map(row => String(row.r2_key));
}

/** حذف كائنات R2 بعد نجاح المعاملة — الفشل مسجَّل ولا يُفشل الحذف. */
export async function deleteAccountPhotoObjects(env: { MEDIA?: R2Bucket }, keys: string[]): Promise<void> {
  const media = env.MEDIA;
  if (media === undefined || media === null) return;
  for (const key of keys) {
    try {
      await media.delete(key);
    } catch (error) {
      const name = error instanceof Error ? error.name : typeof error;
      console.error(`account photo r2 delete failed key=${key} name=${name}`);
    }
  }
}
