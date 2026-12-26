/**
 * #31 (المرحلة 2-ج — أمر المالك 26/12/2026): إجابات بطاقات «العودة بعد
 * الانقطاع» (P-12/P-13) محفوظة في sessionStorage بمفتاح حدث الانقطاع
 * (startedOn) — أجاب على بطاقة ثم فتح صفحة أخرى ورجع: لا تعود البطاقة.
 * مفاتيح الأحداث الأخرى (وانتهاء التدفق — openAbsence null) تُمسح عند
 * فتح صفحات العودة، فانقطاع جديد يعرض بطاقاته من جديد.
 *
 * حدود: تخزين الجلسة من خدمات Application حصراً (لا لمس مباشر من
 * الصفحات — قاعدة AGENTS §10-6)؛ فشل التخزين مغلق بصمت (تعود الإجابات
 * لحالة المكوّن كما اليوم — لا تعطيل).
 */

/** بادئتا مفاتيح صفحات العودة (حدث الانقطاع startedOn لاحقةً). */
const ORDERS_KEY_PREFIX = "manage:return:orders:";
const BALANCES_KEY_PREFIX = "manage:return:balances:";

function isReturnFlowKey(key: string): boolean {
  return key.startsWith(ORDERS_KEY_PREFIX) || key.startsWith(BALANCES_KEY_PREFIX);
}

/** مفتاح إجابات طلبات العودة (P-12) لحدث انقطاع بعينه. */
export function returnOrdersAnswersKey(absenceStartedOn: string): string {
  return `${ORDERS_KEY_PREFIX}${absenceStartedOn}`;
}

/** مفتاح إجابات مستحقات العودة (P-13) لحدث انقطاع بعينه. */
export function returnBalancesAnswersKey(absenceStartedOn: string): string {
  return `${BALANCES_KEY_PREFIX}${absenceStartedOn}`;
}

/** قراءة الإجابات المحفوظة لمفتاح (كائن فارغ عند الفشل/الغياب). */
export function readReturnFlowAnswers(key: string): Record<string, boolean> {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const answers: Record<string, boolean> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === true) answers[id] = true;
    }
    return answers;
  } catch {
    return {};
  }
}

/** حفظ الإجابات تحت المفتاح (فشل صامت — لا تخزين متاح). */
export function writeReturnFlowAnswers(key: string, answers: Record<string, boolean>): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(answers));
  } catch {
    /* بلا تخزين: الإجابات تبقى حالة مكوّن كما كانت. */
  }
}

/** تنظيف مفاتيح العودة: بعد انتهاء التدفق (openAbsence null) تُمسح كلها،
 *  وعند حدث جديد تُمسح مفاتيح الأحداث الأخرى وحدها. */
export function pruneReturnFlowAnswers(currentStartedOn: string | null): void {
  try {
    const stale: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key === null || !isReturnFlowKey(key)) continue;
      if (currentStartedOn === null || !key.endsWith(`:${currentStartedOn}`)) {
        stale.push(key);
      }
    }
    for (const key of stale) sessionStorage.removeItem(key);
  } catch {
    /* تجاهل — لا تخزين متاح. */
  }
}
