/**
 * Market Arabic text normalization (سوق Micro — الموجة 0، أمر
 * docs/market/orders/wave-0.md الخطوة 4؛ القواعد من الكونسبت §10.1
 * ومواصفة الشاشات M-16):
 * - أ إ آ ا حرف واحد، وكذلك ة ه، وكذلك ى ي.
 * - التشكيل يُتجاهل (مع تطويل الكلمة ـ).
 * - الأرقام العربية والإنجليزية متكافئة.
 * - توحيد المسافات (مسافة واحدة، وحذف الفراغ في الطرفين).
 * - إضافة الموجة 8 (الخطوة 0، MK-06 منفّذ): التطبيع اللاتيني بلا مسافات
 *   ولا شرطات (normalizeLatinText) ومطابقة اسم المنطقة/المدينة عبره
 *   (areaNameMatches) — العربية كما هي واللاتينية للمطابقة وحدها.
 * مدخل واحد نقي بلا HTTP ولا تخزين — يُستعمل في البحث والفهرسة
 * (title_norm وdescription_norm) وبحث المناطق بالاسم اللاتيني.
 */

/** أرقام عربية-هندية (٠-٩) وممدودة (۰-۹) إلى لاتينية. */
const ARABIC_DIGITS: Record<string, string> = {};
for (let code = 0x0660; code <= 0x0669; code += 1) {
  ARABIC_DIGITS[String.fromCharCode(code)] = String(code - 0x0660);
}
for (let code = 0x06f0; code <= 0x06f9; code += 1) {
  ARABIC_DIGITS[String.fromCharCode(code)] = String(code - 0x06f0);
}

/** توحيد الحروف: الهمزات على الألف ألفاً، والتاء المربوطة هاءً، وألى ياءً. */
const LETTER_UNIFICATION: Record<string, string> = {
  "\u0623": "\u0627", // أ -> ا
  "\u0625": "\u0627", // إ -> ا
  "\u0622": "\u0627", // آ -> ا
  "\u0671": "\u0627", // ٱ (ألف وصل) -> ا
  "\u0629": "\u0647", // ة -> ه
  "\u0649": "\u064a", // ى -> ي
};

/** تشكيل وتطويل وحروف صفرية العرض — تُحذف قبل توحيد المسافات. */
const STRIP_PATTERN = /[\u064b-\u065f\u0670\u0640\u200b-\u200f\u2060\ufeff]/g;

/**
 * Normalize a string for market search and indexing. Pure: no I/O, no locale
 * services, idempotent (normalize(normalize(x)) === normalize(x)).
 */
export function normalizeArabicText(input: string): string {
  if (typeof input !== "string" || input.length === 0) return "";
  let text = input;
  for (const [digit, latin] of Object.entries(ARABIC_DIGITS)) {
    text = text.split(digit).join(latin);
  }
  text = text.replace(STRIP_PATTERN, "");
  for (const [from, to] of Object.entries(LETTER_UNIFICATION)) {
    text = text.split(from).join(to);
  }
  // Latin names like «khalda» must match «Khalda» (concept §7.2).
  text = text.toLowerCase();
  return text.replace(/\s+/g, " ").trim();
}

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
 * قاعدة المطابقة الواحدة للبحث داخل الصفحات (أمر المالك 30/12/2026 «البحث
 * داخل الصفحات» ش1 — DOC-071): التطبيع للطرفين بهذه الدالة نفسها، ثم:
 *  - نص من أكثر من كلمة: كل كلمة يجب أن توجد، بأي ترتيب، في أي حقل من
 *    حقول الصف (الحقل الفارغ أو المجهول لا يطابق شيئاً — المجهول ليس صفراً).
 *  - نص فارغ أو مسافات: كل الصفوف (true).
 * التوأم العميلي في client/src/application/searchText.ts يعيد النتيجة نفسها
 * (اختبار التوائم searchText.test.ts يثبت ذلك). نقية: بلا I/O ولا تخزين
 * لنص البحث.
 */
export function matchesSearchText(query: string, fields: ReadonlyArray<string | null | undefined>): boolean {
  const words = normalizeArabicText(query)
    .split(" ")
    .filter(word => word.length > 0);
  if (words.length === 0) return true;
  const haystacks = fields.map(field => normalizeArabicText(field ?? "")).filter(text => text.length > 0);
  return words.every(word => haystacks.some(text => text.includes(word)));
}

/** سوق-11 (أمر المرحلة 1-ب): تحويل أرقام المدخل العربية-الهندية
 * (٠-٩ والفارسية ۰-۹) إلى لاتينية والفاصلة العشرية العربية (٫) إلى
 * نقطة — قبل أي تحقق رقمي في حفظ المسودة، فلا يُرفض «١٢.٥» وهو رقم
 * صحيح. الفاصلة اللاتينية «,» لا تُحوَّل (تبقى رفضاً صريحاً: «12,5»). */
export function normalizeDigitsInput(input: string): string {
  let text = input;
  for (const [digit, latin] of Object.entries(ARABIC_DIGITS)) {
    text = text.split(digit).join(latin);
  }
  return text.replace(/\u066b/g, ".");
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
