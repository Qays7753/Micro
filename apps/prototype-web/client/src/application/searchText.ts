/**
 * تطبيع النص العربي وقاعدة المطابقة الواحدة للبحث — ملف جذر التطبيق المشترك
 * بالتعريف (أمر المالك 30/12/2026 «البحث داخل الصفحات» ش1 — DOC-071).
 *
 * لماذا هنا: التعريف كان توأمين حرفيين في سوق Micro (العميل
 * application/market/marketText.ts والخادم worker/domain/marketText.ts)،
 * ومنع حارس حدود الوحدات (R6/R9) صفحات مانج من استيراد ملف بيت السوق
 * مباشرة. نص الأمر: «إن منع حارس حدود الاستيراد، انقل التعريف إلى مكان
 * مشترك وأبقِ الملف القديم يعيد تصديره» — فنُقل تعريف العميل إلى هذا الملف
 * الجذري (ملفات جذر التطبيق مشتركة بالتعريف في جرد R9)، وملف السوق القديم
 * يعيد تصديره من هنا فلا نسخة ثالثة من التطبيع. توأم الخادم باقٍ في
 * مكانه (worker/domain/marketText.ts) واختبار التوائم searchText.test.ts
 * يثبت تطابق الجهتين على الحالات نفسها.
 *
 * القواعد (من الكونسبت §10.1 ومواصفة الشاشات M-16):
 * - أ إ آ ا حرف واحد، وكذلك ة ه، وكذلك ى ي.
 * - التشكيل يُتجاهل (مع تطويل الكلمة ـ).
 * - الأرقام العربية والإنجليزية متكافئة.
 * - توحيد المسافات (مسافة واحدة، وحذف الفراغ في الطرفين)، واللاتيني lowercase.
 *
 * قاعدة المطابقة (ش1): بعد التطبيع للطرفين، نص من أكثر من كلمة: كل كلمة
 * يجب أن توجد، بأي ترتيب، في أي حقل من حقول الصف؛ نص فارغ أو مسافات: كل
 * الصفوف. مدخل واحد نقي بلا HTTP ولا تخزين — لا يُحفظ نص البحث على الجهاز.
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
 * Normalize a string for search and indexing. Pure: no I/O, no locale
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
 * قاعدة المطابقة الواحدة للبحث داخل الصفحات (ش1): التطبيع للطرفين، ثم كل
 * كلمة من نص البحث يجب أن توجد — بأي ترتيب — في أي حقل من حقول الصف
 * (الحقل الفارغ أو المجهول لا يطابق شيئاً: «لا يوجد اسم» ليس اسماً).
 * نص فارغ أو مسافات يعيد كل الصفوف (true). التوأم الخادمي في
 * worker/domain/marketText.ts يعيد النتيجة نفسها.
 */
export function matchesSearchText(query: string, fields: ReadonlyArray<string | null | undefined>): boolean {
  const words = normalizeArabicText(query)
    .split(" ")
    .filter(word => word.length > 0);
  if (words.length === 0) return true;
  const haystacks = fields.map(field => normalizeArabicText(field ?? "")).filter(text => text.length > 0);
  return words.every(word => haystacks.some(text => text.includes(word)));
}
