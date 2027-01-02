/**
 * الصفحة التقنية الداخلية (أمر «أقسام خارج نماذج المال» 2/1/2027، ف36):
 * /settings/technical — التفاصيل التي لا يحتاجها المالك في يومه كلها في صفحة
 * واحدة بدل توزّعها على ثلاث صفحات: حقيقة مكان حفظ البيانات، ومعرّفات هذا
 * الجهاز (المالك والمشروع)، وجلسات الأجهزة، وسجل الأمان. الرجوع إلى
 * الإعدادات. النصوص هنا هي نفسها القائمة في صفحتي الملف والإعدادات القديمتين.
 */
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { DecisionPanel } from "@/components/presentation/DecisionPanel";
import { DeviceSessionsSection } from "@/components/profile/DeviceSessionsSection";
import { SecurityLogSection } from "@/components/profile/SecurityLogSection";

const shortId = (id: string) => (id.length > 14 ? `${id.slice(0, 14)}…` : id);

type IdentifierState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; ownerId: string | null; projectId: string | null };

/** معرّفات هذا الجهاز — قراءة فقط من مصدر الهوية المحلي نفسه (لا كتابة). */
function TechnicalIdentifiers() {
  const { ownerProfile, profiles, dataVersion } = usePrototypeServices();
  const [state, setState] = useState<IdentifierState>({ phase: "loading" });
  useEffect(() => {
    let active = true;
    Promise.all([ownerProfile.ensureLocal(), profiles.load()]).then(([owner, profile]) => {
      if (!active) return;
      if (!owner.ok) {
        setState({ phase: "error", message: owner.message });
        return;
      }
      if (!profile.ok) {
        setState({ phase: "error", message: profile.message });
        return;
      }
      setState({
        phase: "ready",
        ownerId: owner.value?.ownerId ?? null,
        projectId: profile.value?.id ?? null,
      });
    });
    return () => {
      active = false;
    };
  }, [ownerProfile, profiles, dataVersion]);
  if (state.phase === "loading") {
    return (
      <p className="micro-route-loading" role="status">
        جارٍ قراءة المعرّفات…
      </p>
    );
  }
  if (state.phase === "error") {
    return (
      <div className="micro-storage-error" role="alert">
        <strong>تعذر قراءة المعرّفات</strong>
        <p>{state.message}</p>
      </div>
    );
  }
  return (
    <dl className="micro-profile-facts">
      <div>
        <dt>معرّف المالك المحلي</dt>
        <dd dir="ltr" data-testid="settings-technical-owner-id">
          {state.ownerId ? shortId(state.ownerId) : "—"}
        </dd>
      </div>
      <div>
        <dt>معرّف المشروع المحلي</dt>
        <dd dir="ltr" data-testid="settings-technical-project-id">
          {state.projectId ? shortId(state.projectId) : "—"}
        </dd>
      </div>
      <div>
        <dt>ثبات الهوية</dt>
        <dd>لا يتغير المعرّف عند تعديل الاسم.</dd>
      </div>
    </dl>
  );
}

export default function SettingsTechnicalPage() {
  const [, navigate] = useLocation();
  return (
    <section className="micro-page micro-settings-page" data-testid="settings-technical-page">
      <button
        className="micro-back-button"
        type="button"
        data-testid="settings-technical-back"
        onClick={() => navigate("/settings")}
      >
        <ArrowRight aria-hidden="true" /> الإعدادات
      </button>
      <div className="micro-page-heading">
        <h1>التفاصيل التقنية</h1>
      </div>
      {/* حقيقة مكان الحفظ — اللوحة نفسها التي كانت أعلى صفحة الإعدادات
          القديمة، نقلت كما هي إلى صفحتها التقنية. */}
      <DecisionPanel
        label="مكان حفظ البيانات"
        truth="بيانات مشروعك المالية محفوظة في حسابك. وتبقى حسابات الأدوات وبعض الإعدادات على هذا الجهاز."
        nextAction="تُفقد البيانات المحفوظة على الجهاز عند مسح بيانات المتصفح. احفظ نسخة منها قبل تغيير الهاتف."
        tone="warning"
      />
      <section
        className="micro-settings-group"
        aria-label="معرّفات هذا الجهاز"
        data-testid="settings-technical-identifiers"
      >
        <TechnicalIdentifiers />
      </section>
      <DeviceSessionsSection onSignedOut={() => undefined} />
      <SecurityLogSection />
    </section>
  );
}
