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
import { fetchAccountSetup } from "@/application/network";
import { useNetworkSession } from "@/app/useNetworkSession";

export function QuickProjectPage() {
  const [, navigate] = useLocation();
  /* مراجعة الكود على PR رقم 479 (الخطأ 5): جلسة الشبكة تُحدَّث بعد نجاح
   * الإنشاء وقبل الانتقال — الحساب والحجوزات ومال المالك تقرأ
   * session.project فتظهر المشروع الجديد بلا إعادة تحميل. */
  const { refresh } = useNetworkSession();
  const params = new URLSearchParams(window.location.search);
  const driverProfileId = params.get("driver") ?? "";
  /* M-13 (أمر 27/12/2026 — الخطوة 1): ما عبَر من منتقي السائق (رقم الطلب
   * والاسم والعنوان إن وُجد) يُحمل إلى نموذج الحجز بعد الإنشاء فلا يضيع
   * ما أدخله صاحب مانج. */
  const sale = params.get("sale") ?? "";
  const customerName = params.get("name") ?? "";
  const customerArea = params.get("address") ?? "";
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /* M-12 «الإعداد مرة واحدة» (أمر 27/12/2026): اسم المشروع الأساسي
   * المحفوظ يظهر هنا جاهزاً قابلاً للتعديل — تعبئة أولية فقط إن كان الحقل
   * فارغاً (لا يدوس ما كتبه المستخدم)؛ الفشل صامت: الإعداد ليس شرطاً. */
  useEffect(() => {
    fetchAccountSetup()
      .then(setup => {
        const saved = setup?.basics.projectName;
        if (saved !== null && saved !== undefined && saved.trim().length > 0) {
          setName(current => (current.trim().length === 0 ? saved : current));
        }
      })
      .catch(() => undefined);
  }, []);

  const create = () => {
    if (name.trim().length < 2) {
      setError(t("v04.name_error"));
      return;
    }
    setBusy(true);
    createDeliveryV2Project(name)
      .then(async project => {
        await refresh();
        const carry = new URLSearchParams();
        if (driverProfileId.length > 0) carry.set("driver", driverProfileId);
        carry.set("project", project.id);
        if (sale.length > 0) carry.set("sale", sale);
        if (customerName.length > 0) carry.set("name", customerName);
        if (customerArea.length > 0) carry.set("address", customerArea);
        navigate(`/v2/booking/new?${carry.toString()}`);
      })
      .catch(() => {
        /* M-13 (الخطوة 4): فشل الإنشاء ليس خطأ في الاسم — رسالة إنشاء
         * مستقلة صادقة (كان أي فشل يظهر كخطأ في الاسم). */
        setError(t("v04.create_error"));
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
