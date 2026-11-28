/** R10-B2/RC-1 (+ R10B-NF-009 + عائلة غسل إعادة الختم): سجل أدوار عائلات
 * المصفوفات في ملف النقل — المصدر الكنوني الواحد لقواعد بوابة البنية الخام
 * ولعدّ العدادات الصارمة، مشتقًا من شكل اللقطة نفسها.
 *
 * قبل R10-B2 كانت بوابات البنية العلوية تعمل على البيانات *بعد الترحيل*
 * (migrateTransferSnapshot يسوّي كل عائلة غائبة/معطوبة إلى [])، فكان ملف
 * حالٍ «مُعاد ختمه» (بصمة وعدادات معاد حسابهما) يستطيع حذف أي عائلة أو
 * جعلها غير مصفوفة ويمر — فتُمحى مخازن المالك عند الاستبدال ثم يعاد
 * التصدير فيغسل التاريخ (سلسلة R10A-F-009). البوابة هنا تعمل على البيانات
 * *الخام* قبل الترحيل، فتصبح دلالة «الموجود يجب أن يكون مصفوفة» حقيقية،
 * و«الغائب» يُرفض — الملف الحالي الصادق يحمل كل العائلات.
 *
 * M6.1 (المرحلة ٦ — قرار D-1): العائلات المصفوفية الباقية عائلتان فقط
 * (تقديرات التكلفة وإيصالات الأوامر)؛ الملف الحالي ٣٥ يحملهما معًا دائمًا،
 * ولا مسار موروث بعد اليوم (بوابة الزوج في transferEnvelope تقبل الحالي
 * وحده) فحضور العائلتين مفروض على كل ملف مقبول.
 *
 * الاكتمال مفروض وقت الترجمة عبر satisfies على مفاتيح LocalStoreSnapshot
 * ذات النوع المصفوفي: أي عائلة مصفوفية جديدة تُضاف للمخطط تكسر البناء
 * حتى تُسجَّل هنا صراحة بقرارها (بوابةً وعدًّا). أما تطابق مفاتيح
 * LocalExportCounts مع المعدودات فيثبته اختبار الاشتقاق في
 * transferTopLevelKeys.w2b.rejection.test.ts (تطابق Runtime، لا تأكيد
 * نوعي هنا — تصحيح RV1/B2 للصياغة).
 */
import type { LocalStoreSnapshot } from "@/storage/local/types";

/** كل مفاتيح اللقطة التي قيمتها مصفوفة (اختيارية أو إلزامية). (-? يزيل
 * اختيارية المفتاح من نتيجة الخريطة وإلا تسربت undefined إلى اتحاد
 * المفاتيح فكسرت satisfies — مكتشف بوابة RV1/B2.) */
type ArrayFamilyKey = {
  [K in keyof LocalStoreSnapshot]-?: LocalStoreSnapshot[K] extends readonly unknown[] | undefined ? K : never;
}[keyof LocalStoreSnapshot];

export type TransferArrayFamilyRole = {
  /** هل تدخل العائلة في عدادات التصدير الصارمة (LocalExportCounts)؟ */
  counted: boolean;
  /** الاسم العربي — يظهر في رسائل الرفض والتشخيص. */
  label: string;
  /** تصنيف تاريخي موثق فقط (صارمة/اختيارية في بوابة validateSnapshot
   * القديمة): سياسة العصر تفرض حضور كل العائلات على الملف المقبول الوحيد
   * (الحالي). لا تقرأها البوابة. */
  historicalClass: "strict" | "optional";
};

export const TRANSFER_ARRAY_FAMILY_ROLES = {
  costEstimates: { historicalClass: "strict", counted: true, label: "تقديرات التكلفة" },
  /* S14 (DOC-023 / UNIT-002 — أمر ba2ce7b4 §5): إيصالات الأوامر — دليل
   * استرداد نتيجة المعاملة المنسقة؛ الاستعادة لا تعيد تنفيذ أثرًا (فحص
   * الجيل الحي يسبق استرداد النتيجة). */
  commandReceipts: { historicalClass: "optional", counted: true, label: "إيصالات الأوامر" },
} as const satisfies Record<ArrayFamilyKey, TransferArrayFamilyRole>;

/** مفاتيح العائلات المعدودة (تُشتق من السجل — لا تُعدّ يدويًا). */
export type CountedArrayFamilyKey = {
  [
    K in keyof typeof TRANSFER_ARRAY_FAMILY_ROLES
  ]: (typeof TRANSFER_ARRAY_FAMILY_ROLES)[K]["counted"] extends true ? K : never;
}[keyof typeof TRANSFER_ARRAY_FAMILY_ROLES];

/** مفاتيح العائلات المعدودة بترتيب السجل — لاختبار التطابق الكنوني
 * (الحارس النوعي مرسل الترميز أدناه يفرض الاتحاد). */
export function countedArrayFamilyKeys(): readonly CountedArrayFamilyKey[] {
  return (Object.keys(TRANSFER_ARRAY_FAMILY_ROLES) as Array<keyof typeof TRANSFER_ARRAY_FAMILY_ROLES>).filter(
    (key): key is CountedArrayFamilyKey => TRANSFER_ARRAY_FAMILY_ROLES[key].counted,
  );
}

/** بوابة البنية الخام قبل الترحيل (R10-B2/RC-1).
 *
 * تُستدعى على data الخام داخل prepareImport بعد فحص تكامل المظروف وقبل
 * migrateTransferSnapshot: الموجود من كل عائلة مصفوفية يجب أن يكون مصفوفة،
 * والغائب مرفوض — الملف المقبول الوحيد (الحالي) يصدر دائمًا بالعائلات
 * كلها. تُعيد رسالة الرفض أو null عند القبول. */
export function verifyTransferArrayFamilies(data: Record<string, unknown>): string | null {
  for (const key of Object.keys(TRANSFER_ARRAY_FAMILY_ROLES) as Array<
    keyof typeof TRANSFER_ARRAY_FAMILY_ROLES
  >) {
    const role: TransferArrayFamilyRole = TRANSFER_ARRAY_FAMILY_ROLES[key];
    const value = data[key];
    if (value === undefined || value === null)
      return `بنية الملف الحالي ناقصة — عائلة «${role.label}» غائبة وهذا لا يصدر عن تصدير Micro؛ يبدو أن الملف فُتح وحُذفت منه بيانات ثم أُعيد ختمه؛ لا يعتمد عليه. بقيت بيانات هذا الجهاز دون تغيير.`;
    if (!Array.isArray(value))
      return `بنية الملف غير سليمة — قيمة عائلة «${role.label}» ليست مصفوفة كما تقتضي بنية Micro؛ لا يعتمد عليه. بقيت بيانات هذا الجهاز دون تغيير.`;
  }
  return null;
}
