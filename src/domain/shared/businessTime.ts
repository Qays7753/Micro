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
import { localDateDayNumber } from "./numeric.js";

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

/* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): الوقت المكتوب بتوقيت عمّان
 * بصيغة `YYYY-MM-DDTHH:mm` (قيمة حقل datetime-local) وليس التاريخ وحده —
 * نافذة رسالة المستخدمين تُدخل بدايةً ونهاية بهذه الصيغة. المالك هنا كما
 * هو: الصحة والحساب أعداد صحيحة من numeric (لا Date.UTC أبدًا بحذر R1)، وإزاحة
 * عمّان تُقرأ من Intl عند اللحظة نفسها لا تُفترض ثابتة. */
const ammanWallTimeFormatter = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Amman",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const WALL_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** أجزاء الوقت المكتوب بعمّان عند لحظة معينة (من Intl، لا افتراض إزاحة). */
function ammanWallPartsOf(instant: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const parts = ammanWallTimeFormatter.formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find(item => item.type === type)?.value);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
  };
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

/** ملي ثانية منذ الحقبة كأن أجزاء الوقت بتوقيت UTC؛ null ليوم غير صالح تقويميًا أو ساعة مستحيلة. */
function wallMsOf(year: number, month: number, day: number, hour: number, minute: number): number | null {
  if (hour > 23 || minute > 59) return null;
  const days = localDateDayNumber(`${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`);
  return days === null ? null : days * DAY_MS + hour * HOUR_MS + minute * MINUTE_MS;
}

/**
 * الوقت المكتوب بتوقيت عمّان `YYYY-MM-DDTHH:mm` إلى اللحظة (ملي ثانية منذ
 * الحقبة)؛ `null` للصيغة غير الصالحة أو اليوم غير الموجود (30 فبراير) أو
 * الساعة المستحيلة — إعلان غياب المعرفة لا قيمة مفترضة.
 */
export function ammanWallTimeToEpochMs(text: string): number | null {
  const match = WALL_TIME_PATTERN.exec(text.trim());
  if (match === null) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const wall = wallMsOf(year, month, day, hour, minute);
  if (wall === null) return null;
  /* الإزاحة عند اللحظة: وقت عمّان الفعلي (Intl) للّحظة المقدَّرة ناقص وقتها
   * كأنه UTC؛ تُطرح مرة واحدة ثم يُتحقق بالعودة (الوقت المستحيل لا يعود). */
  const amman = ammanWallPartsOf(wall);
  const ammanWall = wallMsOf(amman.year, amman.month, amman.day, amman.hour, amman.minute);
  if (ammanWall === null) return null;
  const instant = wall - (ammanWall - wall);
  const back = ammanWallPartsOf(instant);
  return back.year === year &&
    back.month === month &&
    back.day === day &&
    back.hour === hour &&
    back.minute === minute
    ? instant
    : null;
}

/** اللحظة (ملي ثانية منذ الحقبة) إلى الوقت المكتوب بتوقيت عمّان `YYYY-MM-DDTHH:mm`؛ `null` للّحظة غير الصالحة. */
export function ammanWallTimeOrNull(instant: number): string | null {
  if (!Number.isSafeInteger(instant)) return null;
  const parts = ammanWallPartsOf(instant);
  return `${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}T${pad(parts.hour, 2)}:${pad(parts.minute, 2)}`;
}
