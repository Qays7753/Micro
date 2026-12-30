/**
 * أمر «المكونات المحفوظة» (31/12/2026 — م1): المجال النقي للمكوّن المحفوظ —
 * التحقق من النموذج وتطبيع الاسم العربي. Pure: لا قاعدة ولا ساعة ولا نص
 * واجهة.
 *
 * المكوّن المحفوظ مثل المنتج (R-17): كتابة مباشرة — بلا عملية ولا قيد ولا
 * مخزون ولا كميات متبقية (خارج الأمر بنصه). المال بالفلس (المعطى الصحيح ≥ 0)،
 * والاسم نص حر مقصوص (R-14)، والوحدة اختيارية.
 *
 * تطبيع الاسم العربي يخصّ تفرد الأسماء بين المكوّنات الفعّالة في المشروع
 * وحده («الاسم نفسه بعد التطبيع العربي لا يتكرر بين المكونات الفعّالة») —
 * القواعد نفسها المتبعة في بحث السوق (worker/domain/marketText.ts): توحيد
 * الهمزات على الألف والتاء المربوطة هاءً والألف المقصورة ياءً، وحذف التشكيل
 * والتطويل وحروف الصفر العرض، وتكافؤ الأرقام، وتوحيد المسافات. تنفيذ مانج
 * مستقل داخل شجرة مجاله (R11: مجال مانج يستورد شجرته حصراً)، idempotent.
 */
import { reject, requireName } from "./operations/support.js";

/** The unvalidated saved-component form as it arrives from the route layer. */
export interface SavedComponentFormInput {
  name?: unknown;
  unitLabel?: unknown;
  costFils?: unknown;
}

/** The validated saved-component form (§3.3 semantics): name required, cost
 * required (integer fils ≥ 0 — صفر تكلفة قيمة)، unit optional free text. */
export interface SavedComponentForm {
  name: string;
  unitLabel: string | undefined;
  costFils: number;
}

/** أرقام عربية-هندية (٠-٩) وممدودة (۰-۹) إلى لاتينية. */
const ARABIC_DIGITS: Record<string, string> = {};
for (let code = 0x0660; code <= 0x0669; code += 1) {
  ARABIC_DIGITS[String.fromCharCode(code)] = String(code - 0x0660);
}
for (let code = 0x06f0; code <= 0x06f9; code += 1) {
  ARABIC_DIGITS[String.fromCharCode(code)] = String(code - 0x06f0);
}

/** توحيد الحروف: الهمزات على الألف ألفاً، والتاء المربوطة هاءً، والألف المقصورة ياءً. */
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

/** تطبيع اسم المكوّن المحفوظ لغرض تفرد الأسماء الفعّالة في المشروع: توحيد
 * الحروف العربية وتكافؤ الأرقام وحذف التشكيل والتطويل وتوحيد المسافات —
 * idempotent (normalize(normalize(x)) === normalize(x)). */
export function normalizeSavedComponentName(input: string): string {
  if (typeof input !== "string" || input.length === 0) return "";
  let text = input.normalize("NFC");
  for (const [digit, latin] of Object.entries(ARABIC_DIGITS)) {
    text = text.split(digit).join(latin);
  }
  text = text.replace(STRIP_PATTERN, "");
  for (const [from, to] of Object.entries(LETTER_UNIFICATION)) {
    text = text.split(from).join(to);
  }
  text = text.toLowerCase();
  return text.replace(/\s+/g, " ").trim();
}

/** التكلفة المطلوبة: عدد صحيح فلس آمن ≥ 0 (`E-COST-REQUIRED` — الصفر قيمة). */
function requireCostFils(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    reject("E-COST-REQUIRED");
  }
  return value;
}

/** الوحدة الاختيارية: نص حر مقصوص؛ الفارغ → لا وحدة. */
function optionalUnitLabel(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") reject("E-AMOUNT");
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

/** تحقق نموذج المكوّن المحفوظ: الاسم إجباري، والتكلفة إجبارية صحيحة ≥ 0،
 * والوحدة اختيارية مقصوصة. */
export function validateSavedComponentForm(input: SavedComponentFormInput): SavedComponentForm {
  return {
    name: requireName(input.name),
    unitLabel: optionalUnitLabel(input.unitLabel),
    costFils: requireCostFils(input.costFils),
  };
}
