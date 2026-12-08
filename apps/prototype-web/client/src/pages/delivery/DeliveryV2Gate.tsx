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
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { fetchDeliveryV2State } from "@/application/delivery";
import { Button, EmptyState } from "@/components/primitives";
import { t } from "@/application/delivery/strings";

const LOAD_TIMEOUT_MS = 8_000;

export function DeliveryV2Gate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"loading" | "closed" | "open" | "error">("loading");
  const [, navigate] = useLocation();

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
    fetchDeliveryV2State(controller.signal)
      .then(body => {
        if (!cancelled) setState(body.enabled ? "open" : "closed");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      })
      .finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  if (state === "loading") return null;
  if (state === "error") {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }
  if (state === "closed") {
    return (
      <EmptyState
        title={t("v2.closed.title")}
        description={t("v2.closed.body")}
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
