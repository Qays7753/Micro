/**
 * المرحلة 1 (M-01 — أمر المالك 25/12/2026): مكوّن واحد لحالة «تعذّر
 * الاتصال» مع زر إعادة المحاولة — المرجع الصحيح الموجود (بوابة صفحات
 * Manage) عمّم هنا لتستهلكه كل الأسطح المذكورة في الأمر (صفحات السوق
 * وصفحتا التوصيل اللتان كانتا تناديان fetchSession مباشرة) قبل فحص
 * authenticated، بدل أن يظهر أي فشل شبكة كأنه «غير مسجّل».
 *
 * الحدود: هذا مكوّن بنية تحتية عام على مستوى التطبيق (خارج نطاق حراس
 * النص الحرفي لمقاطع مانج/ديليفري) — نمط بوابة RequireNetworkSession نفسها.
 */
import { Button, Notice } from "@/components/primitives";

export function ConnectionFailedState({
  onRetry,
  title = "تعذّر الاتصال",
  testId = "network-connection-failed",
}: {
  onRetry: () => void;
  title?: string;
  testId?: string;
}) {
  return (
    <section className="micro-page" data-testid={testId}>
      <div className="micro-page-heading">
        <h1>{title}</h1>
      </div>
      <Notice tone="error">تعذّر الوصول إلى الخدمة الآن — تحقق من اتصالك ثم أعد المحاولة.</Notice>
      <Button action="secondary" onClick={onRetry}>
        إعادة المحاولة
      </Button>
    </section>
  );
}

/** حالة تحميل فحص الجلسة — تمنع وميض بوابة الدخول قبل معرفة الحالة. */
export function SessionCheckLoading({ testId = "network-session-loading" }: { testId?: string }) {
  return (
    <div className="micro-route-loading" role="status" data-testid={testId}>
      جارٍ التحقق من الجلسة…
    </div>
  );
}
