/**
 * A-05 «كل السائقين» (خطة التسليم 3أ — المواصفة §10/A-05): رقائق الحالة
 * (مقبول/قيد المراجعة/مرفوض/موقوف/أوقف الاستقبال)، وصف لكل سائق (الصورة
 * والاسم و«السائق 1042» وشارة الحالة والتقييم — لا تقييمات في 3أ، صفر
 * صادق)، بالترتيب برقم السائق الأحدث أولاً. الضغط يفتح A-06.
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { fetchDeliveryAdminDrivers, type AdminDriverRowDto } from "@/application/delivery";
import type { DeliveryStringKey } from "@/application/delivery/strings";

type Filter = "approved" | "in_review" | "rejected" | "suspended" | "paused";

function statusBadge(status: AdminDriverRowDto["status"]): string {
  switch (status) {
    case "approved":
      return t("adm.status_approved");
    case "rejected":
      return t("adm.status_rejected");
    case "suspended_new":
      return t("adm.status_suspended");
    default:
      return t("adm.status_in_review");
  }
}

export function AdminDriversPage() {
  const [, navigate] = useLocation();
  const search = new URLSearchParams(useSearch());
  const initial = (search.get("filter") as Filter | null) ?? "approved";
  const [filter, setFilter] = useState<Filter>(
    ["approved", "in_review", "rejected", "suspended", "paused"].includes(initial) ? initial : "approved",
  );
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [drivers, setDrivers] = useState<AdminDriverRowDto[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryAdminDrivers(filter)
      .then(result => {
        if (!cancelled) {
          setDrivers(result);
          setPhase("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [filter]);

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (phase === "loading") {
    return <DeliveryLoadingState />;
  }
  if (phase === "error") {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const chips: { key: Filter; labelKey: DeliveryStringKey }[] = [
    { key: "approved", labelKey: "adm.status_approved" },
    { key: "in_review", labelKey: "adm.status_in_review" },
    { key: "rejected", labelKey: "adm.status_rejected" },
    { key: "suspended", labelKey: "adm.status_suspended" },
    { key: "paused", labelKey: "adm.status_paused" },
  ];

  return (
    <section className="micro-dl-page" data-testid="a05-drivers">
      <h1 className="micro-dl-page-title">{t("a05.title")}</h1>
      <div className="micro-dl-chips">
        {chips.map(chip => (
          <button
            key={chip.key}
            type="button"
            className="micro-dl-chip"
            data-selected={filter === chip.key ? "true" : "false"}
            onClick={() => setFilter(chip.key)}
            data-testid={`a05-filter-${chip.key}`}
          >
            {t(chip.labelKey)}
          </button>
        ))}
      </div>
      {drivers.length === 0 ? (
        <p className="micro-dl-body">{t("a05.empty")}</p>
      ) : (
        <ul className="micro-dl-plain-list">
          {drivers.map(driver => (
            <li key={driver.driverProfileId}>
              <button
                type="button"
                className="micro-dl-task-row"
                onClick={() => navigate(`/admin/delivery/drivers/${driver.driverProfileId}`)}
                data-testid="a05-driver-row"
              >
                <span className="micro-dl-body-strong">{driver.displayName ?? ""}</span>
                <span className="micro-dl-caption">
                  {tf("adm.driver_no", { الرقم: driver.driverNo ?? 0 })}
                </span>
                <span
                  className="micro-dl-badge"
                  data-tone={driver.status === "approved" ? "done" : "neutral"}
                >
                  {statusBadge(driver.status)}
                </span>
                {driver.signals30 > 0 ? (
                  <span className="micro-dl-caption">{tf("a06.signals", { N: driver.signals30 })}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default AdminDriversPage;
