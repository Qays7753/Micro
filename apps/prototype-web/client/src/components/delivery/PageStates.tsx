/**
 * حالتا تحميل وخطه موحدتان لصفحات التوصيل (M-23 — أمر phase4-final):
 * مكوّن التحميل القائم نفسه (SessionCheckLoading)، والخطأ بنصّي الكتالوج
 * v2.error.title وv2.error.action مع إعادة المحاولة — لا شاشة بيضاء ولا
 * window.location.reload.
 */
import { Button, EmptyState } from "@/components/primitives";
import { SessionCheckLoading } from "@/components/network/ConnectionFailedState";
import { t } from "@/application/delivery/strings";

export function DeliveryLoadingState({ testId = "dl-loading" }: { testId?: string }) {
  return (
    <section className="micro-dl-page" data-testid={testId}>
      <SessionCheckLoading />
    </section>
  );
}

export function DeliveryErrorState({
  onRetry,
  testId = "dl-error",
}: {
  onRetry: () => void;
  testId?: string;
}) {
  return (
    <section className="micro-dl-page" data-testid={testId}>
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={onRetry}>{t("v2.error.action")}</Button>}
      />
    </section>
  );
}
