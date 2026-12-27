/**
 * د6 (أمر المالك 27/12/2026 — المرحلة 3 المالية، عبر DOC-055): قسم إخفاء
 * المبالغ في مجموعة «الاستخدام» — مفتاح واحد على الجهاز يسري فوراً على كل
 * شاشات المشروع (مشروعي الآن والمالية والطلبات والسجل ومبالغ التوصيل) ولا
 * يشمل أسعار السوق ولا حقول الإدخال.
 *
 * الحالة من مزوّد MoneyVisibilityContext مباشرة (التبديل فوري بلا إعادة
 * تحميل والحفظ على الجهاز داخل المزوّد) — الصفحة توزّع فقط كما فعلت مع
 * المظهر.
 */
import { EyeOff, Eye } from "lucide-react";

import { useMoneyVisibility } from "@/contexts/MoneyVisibilityContext";
import { Button } from "@/components/primitives";

export function SettingsAmountVisibilitySection() {
  const { hidden, toggleAmountsHidden } = useMoneyVisibility();
  return (
    <details className="micro-decision-layer" open>
      <summary className="micro-decision-layer-summary">
        <span>
          <b>إخفاء المبالغ</b>
          <small>لعينك فقط — يظهر «•••» بدل كل مبلغ في شاشات المشروع.</small>
        </span>
        <strong>افتح الإخفاء</strong>
      </summary>
      <section className="micro-settings-list" aria-label="إخفاء المبالغ">
        <article className="micro-setting-row">
          <span className="micro-setting-icon">
            {hidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </span>
          <div>
            <h2>إخفاء المبالغ</h2>
            <p>
              {hidden
                ? "المبالغ مخفية الآن في كل شاشات المشروع: مشروعي الآن والمالية والطلبات والسجل ومبالغ التوصيل. حقول الإدخال وأسعار السوق لا تتأثر."
                : "المبالغ ظاهرة. اخفِها مرة واحدة في كل شاشات المشروع — حقول الإدخال وأسعار السوق لا تتأثر، والتبديل فوري."}
            </p>
          </div>
          <Button action="secondary" onClick={toggleAmountsHidden}>
            {hidden ? "إظهار المبالغ" : "إخفاء المبالغ"}
          </Button>
        </article>
      </section>
    </details>
  );
}
