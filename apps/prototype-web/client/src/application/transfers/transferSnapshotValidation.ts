/** Transfer snapshot relation validation: validateSnapshot moved verbatim
 * from localTransferService (Group 10, Phase 10-D). Orchestrates the family
 * validators and the relation/orphan rules - same checks, same order, same
 * acceptance decisions.
 *
 * M6.1 (المرحلة ٦ — قرار D-1): التحقق للعائلات الخمس الباقية فقط —
 * الهوية ومالك المشروع والتفضيلات سجلات مفردة، وتقديرات التكلفة
 * وإيصالات الأوامر عائلتان مصفوفتان بهوية فريدة. فحوص العائلات المحذوفة
 * أُزيلت معها (بوابة الزوج في transferEnvelope ترفض كل ملف أقدم أصلًا).
 */
import { localProfileId, type LocalStoreSnapshot } from "@/storage/local/types";
import {
  isDate,
  isRecord,
  isScheduleDuration,
  isString,
  validCommandReceipt,
  validCostEstimate,
  validateOwnerProfile,
} from "./transferFamilyValidators";

export function validateSnapshot(data: unknown): data is LocalStoreSnapshot {
  if (
    !isRecord(data) ||
    !Array.isArray(data.costEstimates) ||
    /* S14 (DOC-023 / UNIT-002): إيصالات الأوامر اختيارية في الغياب — المصفوفة
     * إن وُجدت (بوابة البنية الخام تفرض حضورها على الملف المقبول قبل هذا). */
    (data.commandReceipts !== undefined &&
      data.commandReceipts !== null &&
      !Array.isArray(data.commandReceipts))
  )
    return false;
  if (
    data.profile !== null &&
    (!isRecord(data.profile) ||
      data.profile.id !== localProfileId ||
      !isString(data.profile.activityName) ||
      data.profile.currency !== "JOD" ||
      data.profile.activityType !== "custom_craft" ||
      !isDate(data.profile.createdAt) ||
      !isDate(data.profile.updatedAt))
  )
    return false;
  /* المجموعة ١: ملف المالك — غيابه مقبول؛ وجوده المعطوب يرفض. */
  if (!validateOwnerProfile(data.ownerProfile)) return false;
  if (
    data.preferences !== null &&
    (!isRecord(data.preferences) ||
      data.preferences.id !== "local-preferences" ||
      !(
        data.preferences.theme === "light" ||
        data.preferences.theme === "dark" ||
        data.preferences.theme === "system"
      ) ||
      !(
        data.preferences.dailyScheduleCapacityMinutes === null ||
        isScheduleDuration(data.preferences.dailyScheduleCapacityMinutes)
      ) ||
      !(
        data.preferences.lastVerifiedExportAt === undefined ||
        data.preferences.lastVerifiedExportAt === null ||
        isDate(data.preferences.lastVerifiedExportAt)
      ) ||
      /* O-001: مفتاح تذكير النسخة اختياري — غائب أو منطقي؛ لا تفسير آخر. */
      !(
        data.preferences.backupReminderEnabled === undefined ||
        typeof data.preferences.backupReminderEnabled === "boolean"
      ) ||
      /* S03 (UNIT-038 P3.2/UNIT-001 P3.2): تفضيل ما يقدمه المشروع — غائب أو
       * null (محايد) أو من المعجم المغلق حصرًا؛ أي قيمة أخرى ترفض الملف
       * بلا استيراد أفضل-جهد. */
      !(
        data.preferences.offeringPreference === undefined ||
        data.preferences.offeringPreference === null ||
        data.preferences.offeringPreference === "products" ||
        data.preferences.offeringPreference === "services" ||
        data.preferences.offeringPreference === "both"
      ) ||
      !isDate(data.preferences.updatedAt))
  )
    return false;
  /* تقديرات التكلفة المستقلة: سجلات أدوات بلا أثر مالي — هوية فريدة وشكل سليم فقط. */
  const costEstimateIds = new Set<string>();
  for (const estimate of data.costEstimates) {
    if (!validCostEstimate(estimate) || costEstimateIds.has(estimate.id)) return false;
    costEstimateIds.add(estimate.id);
  }
  /* S14 (DOC-023 / UNIT-002 — أمر ba2ce7b4 §5): إيصالات الأوامر — معرفُ
   * الإيصال هو أمرُه وفريد داخل الملف (الدمج اليدوي يُرفض قبل المعاينة). */
  const commandIds = new Set<string>();
  for (const receipt of data.commandReceipts ?? []) {
    if (!validCommandReceipt(receipt) || commandIds.has(receipt.commandId)) return false;
    commandIds.add(receipt.commandId);
  }
  return true;
}
