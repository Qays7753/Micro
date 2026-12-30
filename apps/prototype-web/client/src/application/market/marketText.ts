/**
 * تطبيع النص العربي لسوق Micro v2 — التوأم العميلي للدالة نفسها في
 * `worker/domain/marketText.ts` (الموجة 0)، بنفس القواعد من الكونسبت §10.1
 * ومواصفة الشاشات M-16:
 * - أ إ آ ا حرف واحد، وكذلك ة ه، وكذلك ى ي.
 * - التشكيل والتطويل يُتجاهلان.
 * - الأرقام العربية والإنجليزية متكافئة.
 * - توحيد المسافات، والاسم اللاتيني lowercase (بحث المناطق §7.2).
 * - إضافة الموجة 8 (الخطوة 0، MK-06 منفّذ): التطبيع اللاتيني بلا مسافات
 *   ولا شرطات (normalizeLatinText) ومطابقة اسم المنطقة/المدينة عبره
 *   (areaNameMatches) — العربية كما هي واللاتينية للمطابقة وحده.
 *
 * أمر «البحث داخل الصفحات» (30/12/2026 — DOC-071، ش1): تعريف العميل لـ
 * `normalizeArabicText` نُقل إلى ملف جذر التطبيق المشترك
 * `../searchText.ts` (ملفات الجذر مشتركة بالتعريف في جرد R9) لأن حارس
 * حدود الوحدات يمنع صفحات مانج من استيراد ملف بيت السوق مباشرة؛ وهذا
 * الملف يعيد تصديره كما كان فلا تنكسر واجهته ولا تُكتب نسخة ثالثة من
 * التطبيع. تحتاجه مطابقة الأقسام داخل M-16 قبل أي طلب شبكي (الأقسام على
 * الجهاز)، أما تطبيع البحث على الخادم فيبقى في مرمى الخادم نفسه.
 * القيمتان يجب أن تبقيا متطابقتين حرفيًا — اختبار التوائم
 * (application/searchText.test.ts) يثبت ذلك على الحالات نفسها.
 */

export { normalizeArabicText } from "../searchText";

import { normalizeArabicText } from "../searchText";

/**
 * تطبيع المباراة اللاتينية (الكونسبت §7.2 — الموجة 8 الخطوة 0): حروف
 * صغيرة بلا مسافات ولا شرطات — «abdallahghosheh» يجد «Abdallah Ghosheh
 * Street» و«aldabousiyeh» يجد «Al-Dabousiyeh». تطبيع العربية كما هو
 * (§10.1) — هذا مسار اللاتيني وحده؛ التطبيق idempotent.
 */
export function normalizeLatinText(input: string): string {
  return normalizeArabicText(input).replace(/[\s-]+/g, "");
}

/**
 * مطابقة اسم المنطقة أو المدينة للبحث (§7.2 — الموجة 8): العربية دائماً
 * بتطبيعها، واللاتيني للمطابقة وحده بعد تطبيعه (MK-06 منفّذ — العرض
 * بالعربية فقط). الاستعلام الفارغ يطابق كل شيء (سلوك القوائم الحية).
 */
export function areaNameMatches(query: string, nameAr: string, nameLatin: string | null): boolean {
  const normalized = normalizeArabicText(query);
  if (normalized === "") return true;
  if (normalizeArabicText(nameAr).includes(normalized)) return true;
  if (nameLatin === null || nameLatin.trim() === "") return false;
  const latinQuery = normalizeLatinText(query);
  return latinQuery !== "" && normalizeLatinText(nameLatin).includes(latinQuery);
}
