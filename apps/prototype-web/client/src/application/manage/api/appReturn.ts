/**
 * G2 (أمر المالك — الدفعة الأخيرة، R-6): «فتح التطبيق» يعني تشغيله، **أو
 * الرجوع له بعد 60 دقيقة على الأقل وهو بالخلفية** — عند عودة التطبيق للظهور
 * بعد خلفية بلغت العتبة يُشتغّل كشف الانقطاع (absence-detect) مرة واحدة
 * للعودة الواحدة (حدث visibilitychange واحد = استدعاء واحد)، مع بقاء فحص
 * الفتح (P-10 — §7.2-1) كما هو.
 *
 * حدود ملزمة:
 *  - عتبة الـ60 دقيقة **ثابت إعدادات R-6 بالمكان المسموح للواجهة** — هذا
 *    الملف داخل طبقة تطبيق مانج: حارس module-boundaries (R10/§14.3) يمنع
 *    استيراد العميل من `src/domain/manage` فلا يمكن قراءة `config.ts` من
 *    هنا، وترويسة config.ts نفسها توثّق أن ثابتًا بلا قارئ دوميني كودٌ ميت
 *    يرفضه knip — فالمكان المسموح للواجهة هو طبقة تطبيق مانج هنا.
 *  - الزمن المحيطي عبر منفذ systemClock الموثق حصرًا (STR-618 — قرار OD-TIME:
 *    لا Date.now في طبقة التطبيق)؛ والتحليل الصريح Date.parse بوسيط صريح
 *    مسموح (خارج نطاق حارس الزمن المحيطي بقراره).
 *  - الكشف كتابة حالة خلفية (لا عملية مالية — §5.0: ليست من جدول العمليات):
 *    فشلها الشبكي لا يوقف شيئًا (نمط فحص فتح P-10 نفسه)، والخادم يضمن حدث
 *    انقطاع واحد للانقطاع الواحد («المفتوح يتمدد لا يتكرر» — يُثبته اختبار
 *    الخادم المرفق بهذا الإصلاح في manage.v2.absence.test.ts).
 */
import { systemClock, type Clock } from "@/application/time/clock";
import { detectAbsence } from "./writes.js";

/** R-6: عتبة الرجوع بالدقائق — 60 دقيقة بالخلفية قبل أن يعني الظهور «فتحًا». */
export const MANAGE_APP_RETURN_ABSENCE_MINUTES = 60;

/** R-6: العتبة نفسها بالمللي ثانية (60 × 60 × 1000) — داخلية حصرًا
 * (يستهلكها absenceCheckDueOnReturn أدناه؛ بلا مستهلك خارجي فلا تُصدَّر —
 * حارس knip يرفض التصدير بلا قارئ). */
const MANAGE_APP_RETURN_ABSENCE_MS = MANAGE_APP_RETURN_ABSENCE_MINUTES * 60_000;

/** قرار R-6: هل عودة الظهور (nowIso) بعد خلفية بدأت hiddenAtIso توجب فحص
 *  الانقطاع؟ (الحد 60 دقيقة بالضبط موجب — «على الأقل»). */
export function absenceCheckDueOnReturn(hiddenAtIso: string, nowIso: string): boolean {
  return Date.parse(nowIso) - Date.parse(hiddenAtIso) >= MANAGE_APP_RETURN_ABSENCE_MS;
}

/** تسجيل فحص الرجوع — يُستدعى مرة عند إقلاع التطبيق (main.tsx)؛ يعيد دالة
 *  إزالة للمستمع (للاختبار). الساعة قابلة للحقن (الاختبارات) افتراضها
 *  systemClock — الزمن المحيط النشط الوحيد المسموح في طبقة التطبيق. */
export function installManageAppReturnAbsenceCheck(
  targetDocument: Document = document,
  clock: Clock = systemClock,
): () => void {
  let hiddenSince: string | null = targetDocument.visibilityState === "hidden" ? clock() : null;
  const onVisibilityChange = () => {
    if (targetDocument.visibilityState === "hidden") {
      hiddenSince = clock();
      return;
    }
    if (targetDocument.visibilityState !== "visible" || hiddenSince === null) return;
    const hiddenAt = hiddenSince;
    hiddenSince = null;
    /* فحص واحد للعودة الواحدة، وفقط بعد بلوغ العتبة. */
    if (!absenceCheckDueOnReturn(hiddenAt, clock())) return;
    void detectAbsence().catch(() => {
      /* honest: فشل الشبكة لا يوقف شيئًا — القراءات تقول الحقيقة بعدها */
    });
  };
  targetDocument.addEventListener("visibilitychange", onVisibilityChange);
  return () => targetDocument.removeEventListener("visibilitychange", onVisibilityChange);
}
