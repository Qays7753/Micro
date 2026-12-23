/**
 * ديليفري v2 — الجزء 6.2 من أمر ما قبل الإطلاق (SYS-43/91/94): مشاركة
 * ملف السائق العام `‎/d/{driverNo}` عبر مشاركة الجهاز (Web Share API)
 * مع نسخ احتياطي إلى الحافظة.
 *
 * العقد (حكم التدقيق: «مشاركة `/d/${driverNo}}` ونسخها بديلًا، وتعديل
 * الإنجاز فقط بعد نجاح مؤكد، مع التعامل مع `AbortError` كإلغاء»):
 *  - «shared»: قائمة مشاركة الجهاز أُغلقت بنجاح — إنجاز مؤكد.
 *  - «copied»: المشاركة غائبة/فشلت (بلا إلغاء) فنُسخ الرابط احتياطًا —
 *    وصول مؤكد للرابط يستحق الإنجاز.
 *  - «cancelled»: المستخدم ألغى قائمة المشاركة (AbortError) — إلغاء لا
 *    إنجاز ولا نسخ (غيّر رأيه؛ لا نلصق شيئًا في حافظته بلا طلب).
 *  - «failed»: المشاركة فشلت والنسخ فشل — لا إنجاز؛ السطح يعرض رسالة
 *    صادقة من الكتالوج.
 *
 * لا نصوص هنا إطلاقًا (حارس الحرفيات + كثافة النص): العنوان والنص
 * الاختياري من الكتالوج عند المستدعي، والرابط يُبنى من أصل الصفحة الحية
 * (location.origin — لا أصل مثبت داخل الطبقة).
 */

/** نتيجة محاولة مشاركة ملف السائق — كل مستهلك يفسرها بعقده الخاص. */
export type DriverProfileShareOutcome = "shared" | "copied" | "cancelled" | "failed";

/** رابط ملف السائق العام المطلق من أصل الصفحة الحية — `‎https://…/d/1042`. */
export function driverProfileShareUrl(driverNo: number): string {
  return `${window.location.origin}/d/${driverNo}`;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/**
 * شارك ملف السائق العام: مشاركة الجهاز أولًا (`{title, url}` — والنص
 * الاختياري إن مُرّر)، فالنسخ احتياطًا. الإلغاء (AbortError) يُعاد كما هو
 * ولا يلمس الحافظة؛ أي فشل آخر بعد المحاولتين يُعاد «failed» صادقًا.
 */
export async function shareDriverProfile(input: {
  driverNo: number;
  title: string;
  text?: string;
}): Promise<DriverProfileShareOutcome> {
  const url = driverProfileShareUrl(input.driverNo);
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: input.title,
        ...(input.text === undefined ? {} : { text: input.text }),
        url,
      });
      return "shared";
    } catch (error) {
      if (isAbortError(error)) return "cancelled";
      /* فشل غير إلغاء (مثل NotAllowedError) — محاولة النسخ الأخيرة. */
    }
  }
  if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(url);
      return "copied";
    } catch {
      return "failed";
    }
  }
  return "failed";
}
