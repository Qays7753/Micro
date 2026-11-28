/** Transfer envelope rules: the current export/schema pair gate and the
 * integrity (sha256) verification, extracted verbatim from
 * localTransferService.prepareImport (Group 10, Phase 10-D).
 *
 * M6.1 (المرحلة ٦ — قرار S6/D-11، IMPACT §13 صف S6 والمتعقب D-11): مسار
 * الأزواج الموروثة أُلغي كليًا — الاستيراد يقبل الزوج الحالي وحده، وكل
 * نسخة أقدم (ما قبل حذف إدارة مانج القديمة) تُرفض صراحةً برسالة صادقة،
 * ولا ترحيل بيانات. الزوج يُقرأ من الثابتين في storage/local/types
 * (localSchemaVersion/localExportVersion) فيبقى صحيحًا تلقائيًا عبر
 * ترقية المخطط اللاحقة (M6.3).
 */
import { syncSha256Hex } from "@/lib/syncSha256";
import { localExportVersion, localSchemaVersion } from "@/storage/local/types";
import { isRecord } from "./transferFamilyValidators";

/** بوابة الزوج: الحالي وحده مقبول — رقمًا لا نصًا (لا مطابقة نصية أبدًا). */
export function isCurrentPair(candidate: Record<string, unknown>): boolean {
  return candidate.version === localExportVersion && candidate.schemaVersion === localSchemaVersion;
}

/* M6.1 (S6/D-11): حمولة رفض الإصدار غير المدعوم — صريحة عن قرار عدم
 * الترحيل: النسخ الاحتياطية الأقدم (ما قبل حذف إدارة مانج القديمة) لا
 * تُرحَّل ولا تُستورد في هذا الإصدار. الرقم من الثابت فلا يتقادم. */
export const UNSUPPORTED_EXPORT_VERSION_MESSAGE = `إصدار ملف النسخة غير مدعوم في هذا الإصدار من التطبيق: الاستيراد يقبل مظروف النسخة ${localExportVersion} فقط، والنسخ الاحتياطية الأقدم (ما قبل حذف إدارة مانج القديمة) لا تُرحَّل ولا تُستورد — بقيت بيانات هذا الجهاز دون تغيير.`;

/** تحقق التكامل — يُعيد رسالة الرفض أو null عند القبول (نفس منطق
 * prepareImport الحرفي: البصمة الحاضرة تُتحقق، والمعطوبة تُرفض، والغائبة
 * رفض أيضًا — الملف الحالي يُنشأ دومًا ببصمة تكامل وعدادات). */
export function verifyTransferIntegrity(candidate: Record<string, unknown>): string | null {
  if (isRecord(candidate.integrity)) {
    const algorithm = candidate.integrity["algorithm"];
    const digest = candidate.integrity["digest"];
    if (algorithm !== "sha256" || typeof digest !== "string")
      return "كتلة التكامل في الملف معطوبة (خوارزمية أو بصمة غير صالحة)؛ لا يمكن الاعتماد عليه. بقيت بيانات هذا الجهاز دون تغيير.";
    if (syncSha256Hex(JSON.stringify(candidate.data)) !== digest)
      return "تُغيّر الملف بعد إنشائه فبصمة التكامل لا تطابقه؛ لا تعتمد عليه. بقيت بيانات هذا الجهاز دون تغيير.";
    return null;
  }
  /* عقد الإغلاق العميق (AV-04 — تلاعب المظروف): ملف الإصدار الحالي يُنشأ
   * دومًا ببصمة تكامل وعدادات — حذفهما من الملف تلاعبٌ يتخطى الفحصين؛
   * يُرفض كما تُرفض البصمة المعطوبة. */
  return "ملف الإصدار الحالي بلا بصمة تكامل — يبدو أن الملف فُتح وعُدّل وحُذف مظروف التحقق منه؛ لا يعتمد عليه. بقيت بيانات هذا الجهاز دون تغيير.";
}
