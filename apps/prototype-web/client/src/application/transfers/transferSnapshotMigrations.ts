/** Transfer snapshot migrations: the null-coalescing upgrade of imported
 * data to the current LocalStoreSnapshot shape, extracted verbatim from
 * localTransferService.prepareImport (Group 10, Phase 10-D).
 *
 * M6.1 (المرحلة ٦ — قرار S6/D-11): لا سلسلة ترحيل بعد اليوم — الملف
 * المقبول وحده هو الحالي (٣٥)، فالتطبيع هنا لشكل ٣٥ نفسه فقط: حقول
 * العائلات الخمس الباقية وعداداتها. كتل ترحيل الأزواج الأقدم والعائلات
 * المحذوفة أُزيلت معها (الرفض الصريح في بوابة الزوج يسبق هذا الحد).
 */
import { type LocalStoreSnapshot } from "@/storage/local/types";
import { isRecord } from "./transferFamilyValidators";

export function migrateTransferSnapshot(raw: Record<string, unknown>): LocalStoreSnapshot {
  const migrated: LocalStoreSnapshot = {
    ...raw,
    ownerProfile: raw.ownerProfile ?? null,
    preferences: isRecord(raw.preferences)
      ? { ...raw.preferences, lastVerifiedExportAt: raw.preferences.lastVerifiedExportAt ?? null }
      : raw.preferences,
    costEstimates: Array.isArray(raw.costEstimates) ? raw.costEstimates : [],
    /* S14 (DOC-023 / UNIT-002 — أمر ba2ce7b4 §5): إيصالات الأوامر — الغياب
     * = قائمة فارغة بلا اختراع؛ والحقول الاختيارية تسوّى null صادقة.
     * الإيصال المستعاد دليل تاريخي لا يعيد تنفيذ أثر. */
    commandReceipts: Array.isArray(raw.commandReceipts)
      ? raw.commandReceipts.map((receipt: Record<string, unknown>) =>
          isRecord(receipt)
            ? {
                ...receipt,
                failureCode: receipt.failureCode ?? null,
                failureMessage: receipt.failureMessage ?? null,
              }
            : receipt,
        )
      : [],
  } as unknown as LocalStoreSnapshot;
  return migrated;
}
