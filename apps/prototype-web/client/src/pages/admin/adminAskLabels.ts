/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ8: تسميات صفحة إدارة «المساعد
 * الذكي» — أسماء الحقول، ونص الحالة الصادقة لكل مفتاح، وترجمة رموز الرفض
 * وأسباب فشل المزوّد، وصياغة القيمة قبل وبعد. عرض فقط: لا قاعدة مجال هنا.
 */
import type { AdminAskSettingsPatch, AdminAskState } from "@/application/admin";
import { formatInteger } from "@/presentation/formatters";

export const ASK_FIELD_LABELS: Record<keyof AdminAskSettingsPatch, string> = {
  assistantEnabled: "تشغيل المساعد",
  voiceEnabled: "تشغيل الصوت",
  modelUnderstand: "نموذج فهم الكلام",
  modelExplain: "نموذج الشرح والاستشارة",
  modelFallback: "النموذج الاحتياطي",
  modelVoice: "نموذج الصوت",
  dailyNeuronsCap: "سقف الاستهلاك اليومي للحساب (Neurons)",
  userDailyAdvice: "أسئلة الشرح والاستشارة لكل مستخدم في اليوم",
  userDailyUnderstand: "طلبات فهم الكلام لكل مستخدم في اليوم",
  userDailyVoice: "التسجيلات الصوتية لكل مستخدم في اليوم",
};

/** نص الحالة كما هي في الحقيقة — المفتاح المشغَّل بلا ربط لا «يعمل». */
export function askStateText(kind: "assistant" | "voice", state: AdminAskState): string {
  const name = kind === "assistant" ? "المساعد" : "الصوت";
  switch (state) {
    case "on":
      return `${name} يعمل الآن.`;
    case "no_binding":
      return `${name} مُشغَّل في الإعدادات لكنه لا يعمل: ربط الذكاء الاصطناعي غير موجود في بيئة النشر.`;
    case "unavailable":
      return "إعدادات المساعد غير متاحة: ترحيل قاعدة البيانات المطلوب غير مطبَّق.";
    default:
      return `${name} مطفأ ولا يصل إلى أي مستخدم.`;
  }
}

/** رموز رفض الفحص (من مجموعة الخادم المغلقة) بلغة المدير. */
export const ASK_REJECTION_LABELS: Record<string, string> = {
  not_object: "الجواب ليس بصيغة صحيحة",
  field_outside_schema: "حقل خارج الصيغة المطلوبة",
  field_types: "أنواع الحقول غير صحيحة",
  token_unknown: "رمز رقم غير موجود في الحزمة",
  used_token_unknown: "رقم مُستعمَل غير موجود في الحزمة",
  number_in_text: "رقم في النص ليس من الحزمة",
  number_word: "عدد مكتوب بالكلمات يصف بيانات المشروع",
  fraction: "«نصف» أو «ربع» بجانب رقم من المشروع",
  direction: "اتجاه الكلام يخالف الرقم",
  person_unknown: "اسم شخص غير موجود في الحزمة",
  save_claim: "ادّعى أنه سجّل أو حفظ أو حذف",
  law_order: "أمر مباشر في قرض أو ضريبة أو قانون",
  law_specialist: "نصيحة بلا سؤال المختص",
  gap_not_mentioned: "لم يذكر نقص البيانات",
  too_long: "جواب أطول من المسموح",
  link: "روابط في النص",
  phone: "رقم هاتف في النص",
  instruction_leak: "جزء من التعليمات في النص",
  invalid_ask: "سؤال غير صالح",
  number_in_ask: "رقم في السؤال لم يكتبه المستخدم",
  ask_options: "خيارات سؤال أكثر من المسموح",
};

/** أسباب فشل المزوّد بلغة المدير. */
export const ASK_FAILURE_LABELS: Record<string, string> = {
  timeout: "مهلة الطلب",
  quota: "حصة الحساب",
  empty: "رد فارغ",
  truncated: "رد مقطوع",
  invalid: "رد ليس بصيغة JSON",
  json_mode: "وضع JSON لم يتحقق",
  failed: "فشل في الطلب",
  reserved: "طلب لم يُختم",
};

/** صياغة قيمة حقل للعرض قبل وبعد. */
export function askValueText(key: keyof AdminAskSettingsPatch, value: unknown): string {
  if (typeof value === "boolean") return value ? "مُشغَّل" : "مطفأ";
  if (key === "modelVoice") return String(value);
  if (typeof value === "string") return value;
  if (typeof value === "number") return formatInteger(value);
  return "—";
}

/** أسماء المهام في سجل الطلبات. */
export const ASK_TASK_LABELS: Record<string, string> = {
  understand: "فهم الكلام",
  explain: "الشرح",
  consult: "الاستشارة",
  voice: "الصوت",
};
