/**
 * O-14 «من يوصّل الطلب؟» (خطة التسليم 4أ — المواصفة §8/O-14): ورقة
 * اختيار سائق من طلبات مانج — «المفضلون» و«استعملتهم مؤخراً» (آخر 5
 * بلا غير المتاحين وبلا المستخدم نفسه — الخادم يحرس)، وcaption «إلى
 * {اسم العميل}، {المنطقة}»؛ القسمان فارغان؟ لا تظهر الصفحة وتفتح
 * O-01 مباشرة؛ اختيار سائق يفتح O-05 بنوع «توصيل لعميل» معبّأ بالمستلم
 * والعنوان من الطلب — **الاسم والعنوان فقط، بلا أي مبلغ** (0.6/O-14).
 */
import { useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { deliveryMoneyText } from "@/components/delivery/Money";
import {
  fetchDeliveryV2Projects,
  fetchDriverPickList,
  type DeliveryV2DriverPickRow as DriverPickRow,
} from "@/application/delivery";

export function DriverPickerPage() {
  const [, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  /* الاسم والعنوان فقط من طلب مانج (بلا مبالغ — 0.6 حرفيًا). */
  const sale = params.get("sale") ?? "";
  const customerName = params.get("name") ?? "";
  const customerArea = params.get("address") ?? "";
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [list, setList] = useState<{ favorites: DriverPickRow[]; recent: DriverPickRow[] } | null>(null);

  useEffect(() => {
    fetchDeliveryV2Projects()
      .then(projects => {
        if (projects.length === 0) {
          setPhase("error");
          return null;
        }
        return fetchDriverPickList(projects[0]!.id);
      })
      .then(result => {
        if (result === null) return;
        /* القسمان فارغان؟ لا تظهر الورقة — فتح O-01 مباشرة (المواصفة). */
        if (result.favorites.length === 0 && result.recent.length === 0) {
          navigate("/v2/directory");
          return;
        }
        setList(result);
        setPhase("ready");
      })
      .catch(() => setPhase("error"));
  }, [navigate]);

  if (phase === "error") {
    return (
      <section className="micro-dl-page" data-testid="o14-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  if (phase !== "ready" || list === null) return null;

  const pick = (row: DriverPickRow) =>
    navigate(
      `/v2/booking/new?driver=${row.driverProfileId}&sale=${encodeURIComponent(sale)}` +
        `&name=${encodeURIComponent(customerName)}&address=${encodeURIComponent(customerArea)}`,
    );

  const rowOf = (row: DriverPickRow) => (
    <li key={row.driverProfileId} className="micro-dl-row">
      <button type="button" className="micro-dl-row-main" data-testid="o14-row" onClick={() => pick(row)}>
        {row.displayName}
        {row.driverNo !== null ? ` · ${row.driverNo}` : ""}
        {row.routePriceMinor !== null ? ` · ${deliveryMoneyText(row.routePriceMinor, "compact")}` : ""}
      </button>
    </li>
  );

  return (
    <section className="micro-dl-page" data-testid="o14-picker">
      <h1 className="micro-dl-page-title">{t("o14.title")}</h1>
      <p className="micro-dl-caption" data-testid="o14-caption">
        {tf("o14.to_customer", { العميل: customerName, المنطقة: customerArea })}
      </p>
      {list.favorites.length > 0 ? (
        <section aria-label={t("o14.favorites")} data-testid="o14-favorites">
          <h2 className="micro-dl-section-title">{t("o14.favorites")}</h2>
          <ul className="micro-dl-plain-list">{list.favorites.map(rowOf)}</ul>
        </section>
      ) : null}
      {list.recent.length > 0 ? (
        <section aria-label={t("o14.recent")} data-testid="o14-recent">
          <h2 className="micro-dl-section-title">{t("o14.recent")}</h2>
          <ul className="micro-dl-plain-list">{list.recent.map(rowOf)}</ul>
        </section>
      ) : null}
      <div className="micro-dl-actions-row">
        <Button action="secondary" data-testid="o14-all-drivers" onClick={() => navigate("/v2/directory")}>
          {t("a01.all_drivers")}
        </Button>
      </div>
    </section>
  );
}

export default DriverPickerPage;
