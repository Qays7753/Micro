/**
 * الصفحة التقنية الداخلية (سوق Micro — أمر «أقسام خارج نماذج المال» 2/1/2027،
 * ف36): /settings/technical — التفاصيل التي لا يحتاجها المالك في يومه كلها
 * في صفحة واحدة بدل توزّعها على ثلاث صفحات: حقيقة مكان حفظ البيانات، ومعرّف
 * المالك المحلي، وجلسات الأجهزة، والسجل الأمني. الرجوع إلى الإعدادات.
 */
import { ArrowRight, ChevronLeft } from "lucide-react";
import { useLocation } from "wouter";
import { DecisionPanel } from "@/components/presentation/DecisionPanel";
import { DeviceSessionsSection } from "@/components/profile/DeviceSessionsSection";
import { SecurityLogSection } from "@/components/profile/SecurityLogSection";

export default function SettingsTechnicalPage() {
  const [, navigate] = useLocation();
  return (
    <section className="micro-page micro-settings-page" data-testid="settings-technical-page">
      <button className="micro-back-button" type="button" onClick={() => navigate("/settings")}>
        <ArrowRight aria-hidden="true" /> الإعدادات
      </button>
      <div className="micro-page-heading">
        <h1>التفاصيل التقنية</h1>
      </div>
      <DecisionPanel
        label="مكان حفظ البيانات"
        truth="بيانات مشروعك المالية محفوظة في حسابك. وتبقى حسابات الأدوات وبعض الإعدادات على هذا الجهاز."
        nextAction="تُفقد البيانات المحفوظة على الجهاز عند مسح بيانات المتصفح. احفظ نسخة منها قبل تغيير الهاتف."
        tone="warning"
      />
      <section className="micro-settings-group" aria-labelledby="settings-technical-sessions-title">
        <h2 id="settings-technical-sessions-title" className="micro-settings-group-title">
          جلسات الأجهزة
        </h2>
        <DeviceSessionsSection onSignedOut={() => undefined} />
      </section>
      <section className="micro-settings-group" aria-labelledby="settings-technical-log-title">
        <h2 id="settings-technical-log-title" className="micro-settings-group-title">
          السجل الأمني
        </h2>
        <SecurityLogSection />
      </section>
      <button
        type="button"
        className="micro-settings-group-row"
        data-testid="settings-technical-back"
        onClick={() => navigate("/settings")}
      >
        <ChevronLeft aria-hidden="true" />
        <span>
          <b>العودة إلى الإعدادات</b>
        </span>
      </button>
    </section>
  );
}
