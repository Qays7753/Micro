/**
 * الصفحة التقنية الداخلية (أمر «أقسام خارج نماذج المال» 2/1/2027، ف36):
 * /settings/technical — التفاصيل التي لا يحتاجها المالك في يومه كلها في صفحة
 * واحدة بدل توزّعها على ثلاث صفحات: حقيقة مكان حفظ البيانات، ومعرّفات هذا
 * الجهاز (المالك والمشروع)، وجلسات الأجهزة، والسجل الأمني. الرجوع إلى
 * الإعدادات. النصوص هنا هي نفسها القائمة في صفحتي الملف والإعدادات القديمتين.
 */
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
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
      <section className="micro-settings-group" aria-labelledby="settings-technical-storage-title">
        <h2 id="settings-technical-storage-title" className="micro-settings-group-title">
          مكان حفظ البيانات
        </h2>
        <div className="micro-local-truth" aria-label="حقيقة التخزين">
          <ShieldCheck aria-hidden="true" />
          <p>
            <b>مكان حفظ بياناتك:</b> بيانات مشروعك وإعلاناتك وحجوزاتك محفوظة في حسابك على خادم Micro، وحسابات
            الأدوات محفوظة على هذا الجهاز.
          </p>
        </div>
        <TechnicalIdentifiers />
      </section>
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
    </section>
  );
}
