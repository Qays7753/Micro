/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 2): شاشة مراجعة السوق بالنموذج الجديد على /admin/market (التصميم
 * المعتمد MK-28) — شاشة واحدة بأربعة تبويبات: الإعلانات والبلاغات
 * والتوثيق والأقسام (التبويب من ?tab= — رابط قابل للمشاركة تفتحه عدّادات
 * «بانتظارك»). الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1): التبديل —
 * الشاشة القديمة حُذفت ومسارها صار إحالة دائمة إلى تبويب الإعلانات هنا.
 *
 * الإطار: داخل AdminShell (المسار الإداري) وتخطيط قائمة + تفاصيل
 * AdminQueueLayout (D-010) داخل كل تبويب طابوري — على الكمبيوتر القائمة
 * والتفاصيل جنباً إلى جنب والضغط يعرض القرار بلا مغادرة القائمة وبعد
 * القرار تتحدث القائمة، وعلى الهاتف عمود واحد والقرار بالعرض الكامل
 * و«رجوع» يعيد إلى القائمة (MK-28). تبويب الأقسام محرر شجرة لا طابور
 * قرار — عمود واحد بلا تخطيط القائمة. أزرار القرار داخل كل شاشة لا
 * شريطاً موحداً (D-010). 320 بلا تمرير أفقي، ولا Toast، وكل نص من
 * الكتالوج (mk.adm.* حصراً — لا نص عربي حرفي هنا).
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { t } from "@/application/market/strings";
import { Button, Notice } from "@/components/primitives";
import { AdminMarketListingsTab } from "./adminMarketListingsTab";
import { AdminMarketReportsTab } from "./adminMarketReportsTab";
import { AdminMarketVerificationTab } from "./adminMarketVerificationTab";
import { AdminMarketCategoriesTab } from "./adminMarketCategoriesTab";

/** التبويبات الأربعة (MK-28) — مفتاح ?tab= نفسه الذي تفتحه عدّادات «بانتظارك». */
export type AdminMarketTab = "listings" | "reports" | "verification" | "categories";

const TABS: readonly {
  key: AdminMarketTab;
  labelKey:
    "mk.adm.tab_listings" | "mk.adm.tab_reports" | "mk.adm.tab_verification" | "mk.adm.tab_categories";
}[] = [
  { key: "listings", labelKey: "mk.adm.tab_listings" },
  { key: "reports", labelKey: "mk.adm.tab_reports" },
  { key: "verification", labelKey: "mk.adm.tab_verification" },
  { key: "categories", labelKey: "mk.adm.tab_categories" },
];

/** التبويب من ?tab= — غير المعروف يسقط إلى الإعلانات (لا فشل مغلق على الرابط). */
function tabOfSearch(search: string): AdminMarketTab {
  const value = new URLSearchParams(search).get("tab");
  return value === "reports" || value === "verification" || value === "categories" ? value : "listings";
}

export default function AdminMarketPage() {
  const search = useSearch();
  const tab = tabOfSearch(search);
  const [, navigate] = useLocation();
  const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const [titleSet, setTitleSet] = useState(false);

  useEffect(() => {
    document.title = t("mk.adm.doc_title");
    setTitleSet(true);
  }, []);

  /* بوابة الجلسة الإدارية نفسها («بانتظارك») — الصادقة لا الافتراضية. */
  if (!sessionLoading && sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-market-session-failed">
        <h1>{t("mk.adm.title")}</h1>
        <Notice tone="error">{t("mk.adm.error")}</Notice>
        <Button action="secondary" onClick={() => void refresh()}>
          {t("mk.adm.retry")}
        </Button>
      </div>
    );
  }

  if (sessionLoading || !titleSet) {
    return (
      <div className="micro-route-loading" role="status">
        {t("mk.adm.loading")}
      </div>
    );
  }

  if (!session.authenticated) {
    return (
      <div className="micro-page-pad" data-testid="admin-market-signin-gate">
        <h1>{t("mk.adm.title")}</h1>
        <Notice tone="error">{t("mk.adm.error")}</Notice>
      </div>
    );
  }

  if (session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-market-refused">
        <h1>{t("mk.adm.title")}</h1>
        <Notice tone="error">{t("mk.adm.error")}</Notice>
      </div>
    );
  }

  return (
    <section className="admin-market-page" data-testid="admin-market-page" data-tab={tab}>
      <div className="micro-page-heading">
        <h1>{t("mk.adm.title")}</h1>
      </div>
      <div className="admin-market-tabs" role="tablist" aria-label={t("mk.adm.title")}>
        {TABS.map(entry => (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={tab === entry.key}
            className="admin-market-tabs__option"
            data-active={tab === entry.key}
            data-testid={`admin-market-tab-${entry.key}`}
            /* بلا انتقال للمسار: التبويب حالة الرابط (?tab=) — عدّادات «بانتظارك»
             * تفتح تبويبه بنفس المعلمة (نمط ?tab= في إعلاناتي نفسه). */
            onClick={() => navigate(`/admin/market?tab=${entry.key}`, { replace: true })}
          >
            {t(entry.labelKey)}
          </button>
        ))}
      </div>
      <AdminMarketTabPanel tab={tab} />
    </section>
  );
}

/** لوح التبويب النشط — كل تبويب يدير بياناته وحالاته بنفسه. */
function AdminMarketTabPanel({ tab }: { tab: AdminMarketTab }) {
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey(key => key + 1), []);
  switch (tab) {
    case "listings":
      return <AdminMarketListingsTab key={`listings-${reloadKey}`} />;
    case "reports":
      return <AdminMarketReportsTab key={`reports-${reloadKey}`} />;
    case "verification":
      return <AdminMarketVerificationTab key={`verification-${reloadKey}`} />;
    case "categories":
      return <AdminMarketCategoriesTab key={`categories-${reloadKey}`} />;
  }
}
