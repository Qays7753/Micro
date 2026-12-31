/**
 * ديليفري v2 — عرض المال (خطة التسليم 2ب، المواصفة §0.5): كل مبالغ
 * التوصيل نصوص وحدات دنيا (TEXT minor) تُنسّق هنا حصراً — بلا أي تقريب
 * أبداً ولا حساب عائم: المعالجة نصية محضة (المواصفة: «بلا تقريب أبداً»
 * مع 3.500 و0.750 و2.125)، والوحدة «د» بعد الرقم بمسافة.
 *
 *  - detailed: ثلاث منازل دائماً — «4.000 د» و«3.500 د» و«0.750 د»
 *    (النماذج وكتلة المال والأوراق).
 *  - compact مع trimZeros: الصحيح بلا كسور («4 د») وما فيه كسر يظهر كسره
 *    بلا الأصفار في آخره («3.5 د» و«0.75 د» و«2.125 د») — ولا يُقرَّب
 *    (القوائم والبطاقات والجمل والإشعارات).
 *
 * هذا بيت ديليفري وحده (§0.6): لا علاقة له بمانج ولا يستورد تنسيقه —
 * مال التوصيل يعيش داخل التوصيل.
 */
import { t } from "@/application/delivery/strings";
import { visibleMoneyText } from "@/lib/moneyVisibility";

/** عدد الوحدات الدنيا نصاً (أي طول) — أو رقم صحيح آمن. */
export type DeliveryMinorInput = string | number | null | undefined;

function normalizeMinor(minor: DeliveryMinorInput): string | null {
  if (minor === null || minor === undefined) return null;
  if (typeof minor === "number") {
    if (!Number.isSafeInteger(minor)) return null;
    return String(minor);
  }
  const trimmed = minor.trim();
  if (trimmed === "" || !/^-?\d+$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * الرقم بلا وحدة: detailed دائماً ثلاث منازل، وcompact يقص الأصفار
 * الأخيرة في الكسر فقط (ولا يلمس الكسر نفسه — لا تقريب إطلاقاً).
 * السالب مسموح (عمليات العرض قد تظهر فروقات)؛ غير المعرف → null.
 */
export function formatDeliveryMinor(minor: DeliveryMinorInput, mode: "detailed" | "compact"): string | null {
  const normalized = normalizeMinor(minor);
  if (normalized === null) return null;
  const negative = normalized.startsWith("-");
  const digits = negative ? normalized.slice(1) : normalized;
  const padded = digits.padStart(4, "0"); // أدنى «0.000»
  const whole = padded.slice(0, -3);
  const fraction = padded.slice(-3);
  const sign = negative ? "-" : "";
  if (mode === "detailed") return `${sign}${whole}.${fraction}`;
  const trimmedFraction = fraction.replace(/0+$/, "");
  return trimmedFraction === "" ? `${sign}${whole}` : `${sign}${whole}.${trimmedFraction}`;
}

/** النص الكامل بالوحدة «د» — غير المعرف يظهر قيمة الكتالوج الصادقة.
 * د6 (أمر المالك 27/12/2026 — المرحلة 3 المالية): عند تفعيل إخفاء
 * المبالغ يظهر شكل الإخفاء الواحد (lib/moneyVisibility) — هذه الدالة
 * بيت مال التوصيل الوحيد فكل أسطحه تمرّ منها (المكوّن Money وغيره)،
 * وأسعار السوق بيت آخر لا يمرّ من هنا فلا تتأثر، ولا استعمال لها في
 * حقول إدخال (القيمة المدخلة نص المستخدم لا نص العرض). */
export function deliveryMoneyText(minor: DeliveryMinorInput, mode: "detailed" | "compact"): string {
  return visibleMoneyText(adminDeliveryMoneyText(minor, mode));
}

/** عرض مال التوصيل للمدير — التنسيق نفسه بلا إخفاء (أمر «تصحيحات لوحة
 * الإدارة» 31/12/2026 (إ3): كل مبالغ التوصيل مكشوفة للمدير بقرار المالك،
 * وكانت شاشات الإدارة تمرّ من deliveryMoneyText فتُظهر «•••»). تستعملها
 * شاشات الإدارة وحدها (pages/admin/* وpages/delivery/Admin* ومكوّناتها) —
 * حارس الاختبار AdminMoneyVisibility.dom.test.tsx يمنع شاشة إدارة من
 * استيراد النسخة التي تخفي. لا قراءة للمسار هنا: الاختيار عند المستورد. */
export function adminDeliveryMoneyText(minor: DeliveryMinorInput, mode: "detailed" | "compact"): string {
  const formatted = formatDeliveryMinor(minor, mode);
  if (formatted === null) return t("comp.money_empty");
  return `${formatted} ${t("comp.money_unit")}`;
}

export interface MoneyProps {
  /** المبلغ بوحدات دنيا نصاً (أو رقم صحيح) — مصدره دائماً الخادم TEXT. */
  minor: DeliveryMinorInput;
  /** detailed: ثلاث منازل دائماً (نماذج وكتلة مال). compact: بلا أصفار زائدة (قوائم وبطاقات). */
  mode: "detailed" | "compact";
}

/** عرض مبلغ التوصيل — لا تقريب ولا حساب عائم إطلاقاً. الإخفاء (د6
 * 27/12/2026) داخل deliveryMoneyText نفسها فكل أسطح التوصيل تشترك فيه. */
export function Money({ minor, mode }: MoneyProps) {
  return <span className="micro-dl-money">{deliveryMoneyText(minor, mode)}</span>;
}
