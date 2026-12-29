/**
 * وحدة «وقت الأعمال» — المجموعة ٩ (STR-029/STR-031): العقد الكنسي لاشتقاق
 * تاريخ الأعمال من لحظة زمنية، خارج طبقة العرض نهائيًا.
 *
 * العقد المجمد (اختُبر بتوثيف المجموعة ٩ قبل النقل وثبت أن النقل لا يغير
 * أي متجه):
 *
 * 1) الخوارزمية: أجزاء Intl بتوقيت `Asia/Amman` (سنة رقمية، شهر ويوم
 *    بمنزلتين) بصيغة `YYYY-MM-DD` — نفس الخوارزمية الحرفية التي كانت
 *    تسع نسخ موزعة قبل التوحيد.
 * 2) التوقيت: عمّان UTC+3 طول العام في ICU وقت التشغيل (التوقيت الصيفي
 *    الدائم منذ 2022) — حدّ اليوم المحلي 21:00:00Z ثابتًا؛ الدقة تتبع
 *    بيانات المنطقة الزمنية للمنصة، والخوارزمية لا تفترض إزاحة ثابتة.
 * 3) المدخل: `Date` أو نص تاريخ/وقت — **صريح إلزامي** لا افتراض
 *    إطلاقًا (R2 — M-11/D13، 2026-10-08: قلب المالك للاستثناء الموثق
 *    سابقًا؛ قراءة «اليوم» الجارية تعبر حدّها المسماى الوحيد في طبقة
 *    التطبيق `todayInAmman` المبني على `systemClock` — لا زمن محيط في
 *    المجال بتاتًا، ويحرسه الحارس الخامس عشر R6).
 * 4) مفتاح الشهر/الفترة: مشتق دائمًا من أول سبعة أحرف من تاريخ الأعمال
 *    (`YYYY-MM`) — لا توجد خوارزمية شهر مستقلة ولا يجوز اختراعها.
 * 5) المدخل غير الصالح لهذا التاريخ — هوية الخطأ التي يفرّع عليها
 *    المستهلكون — متغيران معتمدان فقط:
 *    • `localDateInAmman` (متغيّر الرمي): خطأ صريح `Invalid instant` —
 *      لمدخلات موثوقة الإنشاء (دالة `now` أو سجلات مُتحقق منها)؛ الفشل
 *      الصادق أرفع من كتم بيانات فاسدة.
 *    • `ammanDateOrNull` (متغيّر الفارغ): `null` — لقراءات احتياطية
 *      تعلن غياب المعرفة لا تفترضها (تحديث سجل التصحيحات، فحص الصلاحية).
 *
 * هذه الوحدة نقية: لا React ولا UI ولا استيراد خارج نطاق المجال — يفرضه
 * حارس نقاء المجال (ESLint) ويُثبته اختبار حدود الطبقات بعينات موجبة
 * وسالبة. عرض التنسيق (DD/MM/YYYY وغيره) يبقى في طبقة العرض وحدها.
 */
const ammanDateFormatter = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Amman",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/* R2 (M-08/D12، 2026-10-08): هوية الخطأ الدلالية منظمة ومصدَّرة — كانت
 * نصًا حرًا داخل الرمي فقط. المرتكزات الحرفية في الاختبارات المجمدة تبقى
 * عمدًا (كما أوصت المراجعة الخمسية) كي لا يغير خطأ مطبعي في الثابت الهوية
 * بصمت؛ هذا الثابت هو المرجع لكل مستهلك مستقبلي. */
export const INVALID_INSTANT_MESSAGE = "Invalid instant";

/**
 * س5 (أمر المالك 29/12/2026 — customer-debt-name): اللحظة بالمللي ثانية
 * منذ الحقبة — لفروق الأعمار القصيرة وحدها (نافذة «تراجع» 60 ثانية
 * بساعة السيرفر)، لا لا شيء آخر. المدخل صريح إلزامي (R2): `Date` أو نص
 * تاريخ/وقت أو رقم ميلي ثانية أصلاً؛ غير الصالح يرمي `Invalid instant`
 * (فشل صادق لا قيمة مفترضة).
 */
export function epochMsOf(instant: Date | string | number): number {
  const ms =
    typeof instant === "number"
      ? instant
      : instant instanceof Date
        ? instant.getTime()
        : new Date(instant).getTime();
  if (!Number.isSafeInteger(ms)) throw new Error(INVALID_INSTANT_MESSAGE);
  return ms;
}

/** تاريخ الأعمال بتوقيت عمّان بصيغة `YYYY-MM-DD` — يرمي `Invalid instant` للمدخل غير الصالح؛ اللحظة صريحة إلزامية (M-11). */
export function localDateInAmman(instant: Date | string): string {
  const parsed = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(parsed.valueOf())) throw new Error(INVALID_INSTANT_MESSAGE);
  const parts = ammanDateFormatter.formatToParts(parsed);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** تاريخ الأعمال بتوقيت عمّان أو `null` للمدخل غير الصالح — إعلان غياب المعرفة لا افتراضها. */
export function ammanDateOrNull(instant: Date | string): string | null {
  const parsed = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(parsed.valueOf())) return null;
  const parts = ammanDateFormatter.formatToParts(parsed);
  const year = parts.find(item => item.type === "year")?.value ?? null;
  const month = parts.find(item => item.type === "month")?.value ?? null;
  const day = parts.find(item => item.type === "day")?.value ?? null;
  return year && month && day ? `${year}-${month}-${day}` : null;
}
