/**
 * ت4 (أمر المالك 28/12/2026 — live-trial-round1): خطاف صغير مشترك يحمي
 * نماذج مانج من الفقد الصامت — تحديث الصفحة أو إغلاق التبويب وسط نموذج
 * مكتوب كان يمسح كل المدخلات بلا أي تنبيه (تقرير التجربة الحية، المشكلة 4).
 *
 * العقد (نص الأمر — بنمط UnsavedChangesGuard.tsx):
 *  - يسجّل beforeunload فقط حين يوجد إدخال لم يُحفظ (isDirty)، ويزيله
 *    فور زواله — بعد الحفظ الناجح أو تفريغ النموذج؛ فلا يبقى مستمع
 *    خاملاً على نموذج نظيف.
 *  - لا يخزّن أي مسودة ولا يعيد ملفات المسودة المحذوفة (useFormDraft
 *    وFormDraftRestoreBanner حُذفا في phase4-final بقرار المالك).
 *  - لا يمنع التنقل داخل التطبيق — ذاك عمل حارس التنقل القائم
 *    (useUnsavedChangesGuard)؛ هذا الحارس للتحديث والإغلاق فقط.
 *  - القيم المعبأة تلقائياً لا تُعد إدخالاً — الصفحة تحسب isDirty بلقطة
 *    بعد اكتمال التعبئة (useFormDirty بresetToken عند التحميل/الحفظ).
 */
import { useEffect } from "react";

export function useBeforeUnloadGuard(isDirty: boolean): void {
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      /* المتصفح القياسي: preventDefault + returnValue فارغ يعرض حوار
       * «التغييرات غير محفوظة» — لا نص مخصص (النص من المتصفح ذاته). */
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);
}
