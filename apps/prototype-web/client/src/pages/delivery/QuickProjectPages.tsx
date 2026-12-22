/**
 * V-04 «مشروع جديد بسرعة» + A-15 «إيقاف حجز التوصيل للمشروع»
 * (خطة التسليم 3ب — المواصفة §7/V-04 و§10/ر-أ7): مشروع بحقل واحد ثم
 * نموذج الحجز للسائق نفسه، وإيقاف/إعادة حجز التوصيل للمشروع للإدارة
 * (الأثر: إلغاء المفتوح وإبقاء المؤكد — ر-ص12). §0.1: المنطق الآن.
 */
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import {
  createDeliveryV2Project,
  fetchDeliveryV2Projects,
  suspendProjectDeliveryApi,
} from "@/application/delivery";

export function QuickProjectPage() {
  const [, navigate] = useLocation();
  const driverProfileId = new URLSearchParams(window.location.search).get("driver") ?? "";
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = () => {
    if (name.trim().length < 2) {
      setError(t("v04.name_error"));
      return;
    }
    setBusy(true);
    createDeliveryV2Project(name)
      .then(project => {
        navigate(`/v2/booking/new?driver=${driverProfileId ?? ""}&project=${project.id}`);
      })
      .catch(() => {
        setError(t("v04.name_error"));
        setBusy(false);
      });
  };

  return (
    <section className="micro-dl-page" data-testid="v04-quick-project">
      <h1 className="micro-dl-page-title">{t("v04.title")}</h1>
      <p className="micro-dl-body">{t("v04.body")}</p>
      <label className="micro-dl-field">
        <span>{t("v04.name")}</span>
        <input data-testid="v04-name" value={name} onChange={e => setName(e.target.value)} />
      </label>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button block data-testid="v04-create" disabled={busy} onClick={create}>
        {t("v04.create")}
      </Button>
    </section>
  );
}

export function AdminProjectSuspendPage() {
  const [projects, setProjects] = useState<Awaited<ReturnType<typeof fetchDeliveryV2Projects>> | null>(null);
  const [selected, setSelected] = useState<string>("");
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    fetchDeliveryV2Projects()
      .then(result => setProjects(result))
      .catch(() => setProjects(null));
  }, []);

  if (projects === null) {
    return (
      <section className="micro-dl-page">
        <EmptyState title={t("v2.error.title")} />
      </section>
    );
  }

  const suspend = () => {
    if (selected.length === 0 || reason.trim().length < 3) return;
    void suspendProjectDeliveryApi(selected, reason).then(impact => {
      setDone(tf("a15.cancelled_n", { N: String(impact.cancelledOpenRequests) }));
    });
  };

  return (
    <section className="micro-dl-page" data-testid="a15-suspend">
      <h1 className="micro-dl-page-title">{t("a15.title")}</h1>
      <label className="micro-dl-field">
        <span>{t("o01.results")}</span>
        <select data-testid="a15-project" value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">—</option>
          {projects.map(project => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label className="micro-dl-field">
        <span>{t("a15.reason")}</span>
        <input data-testid="a15-reason" value={reason} onChange={e => setReason(e.target.value)} />
      </label>
      {done !== null ? (
        <Notice tone="info" data-testid="a15-done">
          {done}
        </Notice>
      ) : null}
      <Button
        block
        data-testid="a15-suspend-btn"
        disabled={selected.length === 0 || reason.trim().length < 3}
        onClick={suspend}
      >
        {t("a15.suspend")}
      </Button>
    </section>
  );
}

export function DirectoryLoginPage() {
  const [, navigate] = useLocation();
  useEffect(() => {
    void fetchDeliveryV2Projects()
      .then(() => {
        /* مجرد فحص الجلسة — الدخول نفسه بواجهة التطبيق القائمة */
      })
      /* أمر ما قبل الإطلاق 3.1 (SYS-09): الزائر بلا جلسة يُرفض هنا (401)
       * وهذا متوقع لا خطأ — الصفحة تعمل له كما للمسجل، بلا وعد معلّق بلا
       * معالج ولا حالة خطأ تُعرض. */
      .catch(() => {
        /* الزائر: لا جلسة — لا شيء يُعرض */
      });
  }, []);
  return (
    <section className="micro-dl-page" data-testid="v03-login">
      <h1 className="micro-dl-page-title">{t("v03.title")}</h1>
      <p className="micro-dl-body">{t("v03.body")}</p>
      <Button block onClick={() => navigate("/")}>
        {t("v03.google")}
      </Button>
      <Button action="secondary" data-testid="v03-later" onClick={() => navigate("/v2/directory")}>
        {t("v03.later")}
      </Button>
    </section>
  );
}
