/** Transfer counters: export-count calculation and the strict current-file
 * count verification, extracted verbatim from localTransferService
 * (Group 10, Phase 10-D). Keys, order, and rejection rules unchanged.
 *
 * M6.1 (المرحلة ٦ — قرار D-1): العدادات الصارمة للعائلتين المصفوفتين
 * الباقيتين فقط (تقديرات التكلفة وإيصالات الأوامر) — مطابقة لشكل
 * LocalExportCounts في storage/local/types.
 */
import { type LocalExportCounts, type LocalStoreSnapshot } from "@/storage/local/types";
import { isRecord } from "./transferFamilyValidators";

export function exportCountsOf(snapshot: LocalStoreSnapshot): LocalExportCounts {
  return {
    costEstimates: snapshot.costEstimates?.length ?? 0,
    commandReceipts: snapshot.commandReceipts?.length ?? 0,
  };
}

/** تحقق العدادات للملف المقبول (الحالي) — يُعيد رسالة الرفض أو null عند القبول. */
export function verifyTransferCounts(
  candidate: Record<string, unknown>,
  migrated: LocalStoreSnapshot,
): string | null {
  if (!isRecord(candidate.counts))
    return "ملف الإصدار الحالي بلا عدادات تحقق — يبدو أن الملف فُتح وعُدّل وحُذف مظروف التحقق منه؛ لا يعتمد عليه. بقيت بيانات هذا الجهاز دون تغيير.";
  /* المجموعة ٢ (التحصين الكامل — MED-002): العدادات صارمة — كل مفتاح من
   * مفاتيح العد المعروفة يجب أن يكون حاضرًا عددًا صحيحًا غير سالب يطابق
   * البيانات المُرحَّلة، وأي مفتاح غريب إضافي علامة تلاعب؛ الغائب
   * وغير الصحيح والسالب والمتضارب كلها تُرفض قبل أي استبدال. */
  const incomingCounts: Record<string, unknown> = candidate.counts;
  const migratedCounts = exportCountsOf(migrated);
  const expectedKeys = Object.keys(migratedCounts) as Array<keyof LocalExportCounts>;
  const extraKeys = Object.keys(incomingCounts).filter(key => !(key in migratedCounts));
  const invalid = expectedKeys.some(key => {
    const incoming = incomingCounts[key];
    return (
      typeof incoming !== "number" ||
      !Number.isInteger(incoming) ||
      incoming < 0 ||
      incoming !== migratedCounts[key]
    );
  });
  if (extraKeys.length > 0 || invalid)
    return "عدادات الملف لا تطابق بياناته بعد الترحيل — يبدو أن الملف تغيّر أو نقص بعد إنشائه؛ لا يعتمد عليه. بقيت بيانات هذا الجهاز دون تغيير.";
  return null;
}
