/**
 * S10 (UNIT-030 — أمر b56967d8): «أدوات المشروع» — وجهة أدوات التخطيط
 * الخمس فقط: التكلفة والتسعير (T01)، قيمة ساعة العمل (T02)، كمية البيع
 * المطلوبة (T03)، نصيب المشروع من فاتورة مشتركة (T04)، وفحص الفكرة
 * الأولي (T05). لا أداة سادسة ولا جسر إلى معاملة (الجسور القديمة أزيلت
 * مداخلها من التجربة الجديدة وسجلاتها محفوظة عند صاحبها — U030-ACD06)؛
 * ومحفوظات T01 داخل الحاسبة لا في مقعد مستقل (UNIT-032). الهجرة النهائية
 * للتنقل ملك S16 — هذا السطح يبقى في مقعده الحالي بلا إعادة تصميم.
 */
import { ArrowLeft, Calculator, Clock, Lightbulb, Receipt, TrendingUp } from "lucide-react";
import { useLocation } from "wouter";
import { withReturnTo } from "@/app/navigationContract";

const TOOLS = [
  {
    id: "t01",
    title: "احسب التكلفة وحدد السعر",
    description: "احسب تكلفة المنتج، ثم جرّب سعر البيع لمعرفة الربح المتوقع وهامشه.",
    href: "/tools/calculator",
    icon: Calculator,
  },
  {
    id: "t02",
    title: "احسب قيمة ساعة عملك",
    description: "قيمة ساعة تقديرية من مقابل عملك ووقتك المنتج.",
    href: "/tools/hour-value",
    icon: Clock,
  },
  {
    id: "t03",
    title: "كم أحتاج أن أبيع؟",
    description: "كم وحدة تغطي مصاريف فترتك أو تحقق هدفًا.",
    href: "/tools/sales-quantity",
    icon: TrendingUp,
  },
  {
    id: "t04",
    title: "احسب حصة المشروع من فاتورة مشتركة",
    description: "تقدير حصة المشروع من فاتورة مشتركة.",
    href: "/tools/invoice-share",
    icon: Receipt,
  },
  {
    id: "t05",
    title: "راجع فكرتك قبل البدء",
    description: "ملخص إجاباتك وما ينقصك وخطوة التحقق التالية.",
    href: "/tools/idea-review",
    icon: Lightbulb,
  },
] as const;

export default function Tools() {
  const [, navigate] = useLocation();
  return (
    <section className="micro-page micro-tools-page">
      <div className="micro-page-heading">
        {/* UXR-05 (F-008/SOP-02): عنوان المهمة واحد — اسم الوجهة يحمله التنقل. */}
        <h1>احسب قبل أن تلتزم</h1>
        <p>أدوات للتخطيط بنتائج تقديرية، ولا تغيّر سجلات مشروعك.</p>
      </div>

      <section className="micro-decision-card" aria-label="قاعدة الأدوات">
        <span>قاعدة هذه الأدوات</span>
        <strong>نتائجها تقديرية، ولا تُسجَّل في مالية مشروعك أو مخزونه أو طلباته.</strong>
        <p>لتسجيل عملية فعلية، استخدم «المالية» أو «الطلبات».</p>
      </section>

      <section
        className="micro-settings-list"
        aria-label="أدوات المشروع الخمس"
        data-testid="project-tools-list"
      >
        {TOOLS.map(tool => (
          <article className="micro-setting-row" key={tool.id} data-testid={`tool-entry-${tool.id}`}>
            <span className="micro-setting-icon">
              <tool.icon aria-hidden="true" />
            </span>
            <div>
              <strong>{tool.title}</strong>
              <p className="micro-home-quiet">{tool.description}</p>
              <div className="micro-form-actions">
                <button
                  className="micro-text-action"
                  type="button"
                  onClick={() => navigate(withReturnTo(tool.href, "/tools"))}
                >
                  افتح الأداة <ArrowLeft aria-hidden="true" />
                </button>
              </div>
            </div>
          </article>
        ))}
      </section>
      <p className="micro-local-truth">لا تستخدم هذه الأدوات أرصدة مشروعك. وتُحفظ حساباتك على هذا الجهاز.</p>
    </section>
  );
}
