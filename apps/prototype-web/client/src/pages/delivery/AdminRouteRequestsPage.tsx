/**
 * A-13 «طلبات سائق لطريق» (خطة التسليم 4أ — المواصفة §10/A-13 — O-03
 * مجمّعة): صف لكل طريق — «{من} ← {إلى}»، و«{N} طلبات من {K} مشاريع»،
 * ورقائق الأيام المطلوبة مع عددها («الثلاثاء 4» و«أي يوم 2»)، و«آخر طلب
 * {التاريخ}»، و«السائقون على هذا الطريق الآن: {العدد}»؛ الترتيب الأكثر
 * طلبات خلال آخر 30 يوماً أولاً (الخادم)، وزر «ادعُ سائقين» يفتح A-17
 * (دعوات السائقين القائمة بلا تغيير).
 */
import { useCallback, useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import {
  fetchAdminRouteRequests,
  type DeliveryV2RouteRequestRow as RouteRequestRow,
} from "@/application/delivery";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";

const DAY_LABEL: Record<string, DeliveryStringKey> = {
  sat: "day.sat",
  sun: "day.sun",
  mon: "day.mon",
  tue: "day.tue",
  wed: "day.wed",
  thu: "day.thu",
  fri: "day.fri",
};

export function AdminRouteRequestsPage() {
  const [, navigate] = useLocation();
  const [rows, setRows] = useState<RouteRequestRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    fetchAdminRouteRequests()
      .then(result => setRows(result))
      .catch(() => setFailed(true));
  }, []);
  useEffect(reload, [reload]);

  if (failed) {
    return (
      <section className="micro-dl-page" data-testid="a13-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (rows === null) {
    return <DeliveryLoadingState />;
  }

  return (
    <section className="micro-dl-page" data-testid="a13-route-requests">
      <h1 className="micro-dl-page-title">{t("a13.title")}</h1>
      <div className="micro-dl-actions-row">
        <Button action="secondary" data-testid="a13-invite" onClick={() => navigate("/admin")}>
          {t("a13.invite")}
        </Button>
      </div>
      {rows.length === 0 ? <p className="micro-dl-body">{t("a08.empty")}</p> : null}
      <ul className="micro-dl-plain-list">
        {rows.map(row => (
          <li key={`${row.fromGovernorate}-${row.toGovernorate}`} data-testid="a13-row">
            <p className="micro-dl-body-strong">
              {row.fromGovernorate} ← {row.toGovernorate}
            </p>
            <p className="micro-dl-caption">
              {tf("a13.line", { N: String(row.requests), K: String(row.projects) })}
            </p>
            <div className="micro-dl-chips" data-testid="a13-days">
              {row.days.map(entry =>
                entry.day === null ? (
                  <span key="any" className="micro-dl-chip" data-testid="a13-day-any">
                    {tf("a13.any_day", { العدد: String(entry.count) })}
                  </span>
                ) : (
                  <span key={entry.day} className="micro-dl-chip">
                    {tf("a13.days", {
                      اليوم: t(DAY_LABEL[entry.day] ?? "day.sat"),
                      العدد: String(entry.count),
                    })}
                  </span>
                ),
              )}
            </div>
            <p className="micro-dl-caption">
              {/* 4ج (الجزء 15 «النصوص»/§0.5): التاريخ عبر النواة الكنونية لا toLocale المحلية. */}
              {tf("a13.last", {
                التاريخ:
                  formatLocalDate(businessDateFromTimestamp(new Date(row.lastRequestAt).toISOString())) ?? "",
              })}
            </p>
            <p className="micro-dl-body">{tf("a13.drivers_now", { العدد: String(row.driversOnRoute) })}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default AdminRouteRequestsPage;
