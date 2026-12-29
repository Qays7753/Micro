/**
 * #31 (المرحلة 2-ج — أمر المالك 26/12/2026): إجابات بطاقات «العودة بعد
 * الانقطاع» (P-12/P-13) محفوظة في sessionStorage بمفتاح حدث الانقطاع
 * (startedOn) — أجاب على بطاقة ثم فتح صفحة أخرى ورجع: لا تعود البطاقة.
 * مفاتيح الأحداث الأخرى (وانتهاء التدفق — openAbsence null) تُمسح عند
 * فتح صفحات العودة، فانقطاع جديد يعرض بطاقاته من جديد.
 *
 * أمر «راجع فلوسك» 29/12/2026 (ر4): عُمِّم الجهاز نفسه لجواب «ما زال
 * قائماً» في شاشة المراجعة — «يُحفظ لهذه المراجعة فقط ... بمفتاح المشروع
 * وآخر مراجعة، ويُمسح بعد «إنهاء» العدّ»: مفاتيح المراجعة تحمل المشروع
 * وآخر مراجعة، فأي مراجعة جديدة (تاريخ آخر مراجعة تغير بعد «إنهاء»
 * العدّ) تمسك مفاتيحها وحدها وتمسح ما عداها — والعدّ المنتهي هو الذي
 * يغيّر «آخر مراجعة» فتنتهي حياة الجواب معه.
 *
 * حدود: تخزين الجلسة من خدمات Application حصراً (لا لمس مباشر من
 * الصفحات — قاعدة AGENTS §10-6)؛ فشل التخزين مغلق بصمت (تعود الإجابات
 * لحالة المكوّن كما اليوم — لا تعطيل).
 */

/** بادئات مفاتيح إجابات البطاقات (الأحداث: بادئة + حدث الانقطاع؛
 *  المراجعة: بادئة + المشروع + آخر مراجعة). */
const ORDERS_KEY_PREFIX = "manage:return:orders:";
const BALANCES_KEY_PREFIX = "manage:return:balances:";
const REVIEW_KEY_PREFIX = "manage:review:";

/** بادئات الجهاز المشترك — أي مفتاح تحتها يُنظَّف بالمنطق نفسه. */
const ANSWER_KEY_PREFIXES: readonly string[] = [ORDERS_KEY_PREFIX, BALANCES_KEY_PREFIX, REVIEW_KEY_PREFIX];

function isAnswersKey(key: string): boolean {
  return ANSWER_KEY_PREFIXES.some(prefix => key.startsWith(prefix));
}

/** مفتاح إجابات طلبات العودة (P-12) لحدث انقطاع بعينه. */
export function returnOrdersAnswersKey(absenceStartedOn: string): string {
  return `${ORDERS_KEY_PREFIX}${absenceStartedOn}`;
}

/** مفتاح إجابات مستحقات العودة (P-13) لحدث انقطاع بعينه. */
export function returnBalancesAnswersKey(absenceStartedOn: string): string {
  return `${BALANCES_KEY_PREFIX}${absenceStartedOn}`;
}

/** مفتاح إجابات «ما زال قائماً» في مراجعة بعينها (ر4): المشروع وآخر
 *  مراجعة (null قبل أول مطابقة — «البداية» هوية كاملة). */
export function reviewAnswersKey(projectId: string, lastReviewOn: string | null): string {
  return `${REVIEW_KEY_PREFIX}${projectId}:${lastReviewOn ?? "start"}`;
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
export function saveReturnFlowAnswers(key: string, answers: Record<string, boolean>): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(answers));
  } catch {
    /* بلا تخزين: الإجابات تبقى حالة مكوّن كما كانت. */
  }
}

/** تنظيف مفاتيح الجهاز المشترك: يبقى المفتاح الحالي (ومن معه إن ذُكر)
 *  وحده، وتمسح مفاتيح الأحداث والمراجعات الأخرى كلها. */
export function pruneReturnFlowAnswers(...keepKeys: string[]): void {
  try {
    const keep = new Set(keepKeys.filter(key => isAnswersKey(key)));
    const stale: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key === null || !isAnswersKey(key) || keep.has(key)) continue;
      stale.push(key);
    }
    for (const key of stale) sessionStorage.removeItem(key);
  } catch {
    /* تجاهل — لا تخزين متاح. */
  }
}

/** مسح إجابات مراجعة بعينها (بعد «إنهاء» العدّ: المفتاح يموت معها). */
export function clearReviewAnswers(projectId: string, lastReviewOn: string | null): void {
  try {
    sessionStorage.removeItem(reviewAnswersKey(projectId, lastReviewOn));
  } catch {
    /* تجاهل — لا تخزين متاح. */
  }
}
