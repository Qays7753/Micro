/**
 * V-04 «مشروع جديد بسرعة» + V-03 «بوابة الدخول» (خطة التسليم 3ب —
 * المواصفة §7/V-04): مشروع بحقل واحد ثم نموذج الحجز للسائق نفسه.
 * A-15 «إيقاف حجز التوصيل» انتقل (M-17، أمر 26/12/2026) إلى شاشة المشروع
 * الإدارية نفسها (AdminProjectPage) بجانب «إعادة التوصيل» — هذه الشاشة
 * القديمة كانت تطلب «مشاريعي» (مشاريع المدير نفسه!) فتكون فارغة دائماً
 * لأن المدير لا يملك مشاريع، فحُذفت مع مساريها. §0.1: المنطق الآن.
 */
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { t } from "@/application/delivery/strings";
import { createDeliveryV2Project, fetchDeliveryV2Projects } from "@/application/delivery";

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
