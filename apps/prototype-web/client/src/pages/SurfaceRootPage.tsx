/**
 * M-11 (أمر 26/12/2026): وجهة الفتح «/» حسب الواجهة النشطة — تفتح صفحة
 * السائق إن كانت الواجهة driver (النص حرفياً: «/ يفتح صفحة السائق إذا
 * كانت الواجهة driver»)، وتفتح السوق لمن هو مورد فقط (بلا سائق وبلا
 * مشروع محلي — المورد قسم داخل السوق لا واجهة منفصلة)، وإلا «مشروعي
 * الآن» P-10 كما كان تماماً.
 *
 * التنقّل فقط — الصلاحيات على الخادم كما هي (نص البند حرفياً)، والفحص
 * الفاشل ليس «بلا أدوار» (نمط M-01: أثناء فشل التحقق لا يُحجب شيء عن
 * مستخدم قد يكون داخلاً — يعود إلى P-10 الصادقة).
 */
import { Suspense, lazy, useEffect, useState } from "react";
import { Redirect } from "wouter";
import { LoadingState } from "@/components/primitives";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { resolveActiveSurface } from "@/application/session";
import { driverSurfaceHome } from "@/application/delivery";

const ManageNowPage = lazy(() => import("@/pages/manage/NowPage"));

export default function SurfaceRootPage() {
  const { session, loading, failed } = useNetworkSession();
  const { profiles, dataVersion } = usePrototypeServices();
  const [hasLocalProject, setHasLocalProject] = useState<boolean | null>(null);
  /* M-10 (أمر 26/12/2026): رئيسية واجهة السائق — «الطلبات» إن وُجد طلب
   * جديد وإلا «عملي» (والمتأخر صفحة حالته) — تُحلّ مرة عند الفتح. */
  const [driverHome, setDriverHome] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    profiles
      .load()
      .then(result => {
        if (!active || !result.ok) return;
        setHasLocalProject(result.value !== null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [profiles, dataVersion]);
  useEffect(() => {
    if (session.driver == null) return;
    let active = true;
    void driverSurfaceHome(session.driver.status).then(home => {
      if (active) setDriverHome(home);
    });
    return () => {
      active = false;
    };
  }, [session.driver]);
  /* فشل التحقق: P-10 كما كانت — لا دور معروف فلا تحويل. */
  if (failed) {
    return (
      <Suspense fallback={<LoadingState label="مشروعي الآن" />}>
        <ManageNowPage />
      </Suspense>
    );
  }
  /* الأدوار السحابية معروفة ولم يُحسم المشروع المحلي بعد؟ انتظار القراءة
   * الواحدة قبل قرار الواجهة — لا وميض تحويل. */
  const rolePresent = session.driver != null || session.vendor != null;
  if (loading || (rolePresent && hasLocalProject === null)) {
    return <LoadingState label="مشروعي الآن" />;
  }
  const surface = resolveActiveSurface({ pathname: "/", session, hasLocalProject });
  if (surface === "driver") {
    /* M-10: صفحة السائق رئيسيتها تُحلّ — الطلبات إن وُجد جديد وإلا عملي
     * (وقيد المراجعة صفحة حالته). */
    if (driverHome === null) return <LoadingState label="مشروعي الآن" />;
    return <Redirect to={driverHome} />;
  }
  if (session.vendor != null && session.driver == null && hasLocalProject === false) {
    /* مورد فقط — يفتح على السوق (قسمه داخله). */
    return <Redirect to="/market" />;
  }
  return (
    <Suspense fallback={<LoadingState label="مشروعي الآن" />}>
      <ManageNowPage />
    </Suspense>
  );
}
