/**
 * بوابة ديليفري v2 (خطة التسليم 2أ): غلاف واحد أمام أي سطح ديليفري v2 —
 * يقرأ حالة المفتاح من الخادم (قراءة صادقة تعمل والمفتاح مغلق) ويعرض:
 *  - المفتاح مفتوح → الأبناء (الشاشة نفسها).
 *  - المفتاح مغلق → حالة صادقة «التوصيل الجديد غير مفعّل بعد» مع رابط
 *    الدخول إلى التوصيل القائم — لا ادعاء تفعيل ولا سطح مكسور (نمط
 *    EX-D19: نقاط الدخول المشتركة تبقى ظاهرة بحالتها الصادقة).
 *
 * §0.1 (المنطق الآن والشكل لاحقاً): التحميل/الخطأ بالقواعد العامة 0.7 —
 * مهلة 8 ثوانٍ ثم حالة خطأ وزر إعادة؛ الجمل من الكتالوج حصراً (لا نص
 * عربي حرفي خارج strings/ar.ts في نطاق ديليفري).
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { fetchDeliveryV2State } from "@/application/delivery";
import { Button, EmptyState, LoadingState } from "@/components/primitives";
import { t } from "@/application/delivery/strings";

const LOAD_TIMEOUT_MS = 8_000;

export function DeliveryV2Gate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"loading" | "closed" | "open" | "error">("loading");
  /* نص المالك من الخادم إن وُجد (مركز التحكم — البند 3ب)، وإلا جملة الكتالوج. */
  const [closedMessage, setClosedMessage] = useState<string | null>(null);
  const [, navigate] = useLocation();

  /* 6.6 (SYS-47): إعادة القراءة المشتركة — بلا location.reload(): زر
   * «أعد المحاولة» يعيد القراءة وحده فتبقى الحالة في الذاكرة كما هي. */
  const read = useCallback(() => {
    setState("loading");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
    fetchDeliveryV2State(controller.signal)
      .then(body => {
        /* مركز التحكم (البند 3ب): رسالة المالك تصل مع القراءة إن وُجدت. */
        setClosedMessage(typeof body.message === "string" && body.message.length > 0 ? body.message : null);
        setState(body.enabled ? "open" : "closed");
      })
      .catch(() => {
        setState("error");
      })
      .finally(() => clearTimeout(timer));
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const cancel = read();
    return cancel;
  }, [read]);

  /* 6.6 (SYS-46): مكوّن التحميل الواحد — role=status ونص ظاهر (كان null). */
  if (state === "loading") return <LoadingState label={t("v2.loading")} data-testid="v2-gate-loading" />;
  if (state === "error") {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={read}>{t("v2.error.action")}</Button>}
      />
    );
  }
  if (state === "closed") {
    return (
      <EmptyState
        title={t("v2.closed.title")}
        description={closedMessage ?? t("v2.closed.body")}
        action={
          /* الجزء 4ب (08/12/2026): القائم v1 أُزيل — العودة إلى الرئيسية
           * فقط (لا رابط إلى سطح مزال). */
          <Button action="secondary" onClick={() => navigate("/")}>
            {t("v2.closed.back")}
          </Button>
        }
      />
    );
  }
  return <>{children}</>;
}

export default DeliveryV2Gate;
