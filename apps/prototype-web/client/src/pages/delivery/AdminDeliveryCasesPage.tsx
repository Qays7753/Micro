/**
 * A-08 «لدى الإدارة» (خطة التسليم 3ج — المواصفة §10/A-08): طابور الحالات
 * بفلاتره (الكل/هناك مشكلة/الغرض لم يصل/عالقة/اعتراض لم يحضر/بلاغات)
 * وصفوفه (رقم الحجز والطرفان والسبب والعمر) تفتح A-09.
 */
import { useCallback, useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import {
  fetchAdminCases,
  type DeliveryV2AdminCaseRowView as AdminCaseRow,
  type DeliveryV2AdminCaseQueue as AdminCaseQueue,
} from "@/application/delivery";

const FILTERS: { key: string; label: string }[] = [
  { key: "all", label: "a08.filter_all" },
  { key: "problem", label: "a08.filter_problem" },
  { key: "not_arrived", label: "a08.filter_not_arrived" },
  { key: "stuck", label: "a08.filter_stuck" },
  { key: "no_show_objection", label: "a08.filter_objection" },
  /* 4أ — A-08: رقاقة «اعتراض تقييم» (rating_objection). */
  { key: "rating_objection", label: "a08.filter_rating" },
  { key: "report", label: "a08.filter_report" },
];

function ageOf(at: number): string {
  const hours = Math.max(1, Math.round((Date.now() - at) / (60 * 60 * 1000)));
  /* 4ج (الجزء 15 «النصوص»): وحدتا اختصار المدة من الكتالوج لا حرفيتي قالب. */
  return hours >= 48
    ? tf("a08.since", { المدة: `${Math.round(hours / 24)} ${t("a08.unit_days")}` })
    : tf("a08.since", { المدة: `${hours} ${t("a08.unit_hours")}` });
}

export function AdminDeliveryCasesPage() {
  const [, navigate] = useLocation();
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState<{ cases: AdminCaseRow[]; summary: AdminCaseQueue } | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    fetchAdminCases(filter)
      .then(result => setView(result))
      .catch(() => setFailed(true));
  }, [filter]);
  useEffect(reload, [reload]);

  if (failed) {
    return (
      <section className="micro-dl-page" data-testid="a08-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={reload}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (view === null) {
    return <DeliveryLoadingState />;
  }

  return (
    <section className="micro-dl-page" data-testid="a08-cases">
      <h1 className="micro-dl-page-title">{t("a08.title")}</h1>
      <nav aria-label={t("a08.title")} data-testid="a08-filters">
        {FILTERS.map(entry => (
          <button
            key={entry.key}
            type="button"
            data-testid={`a08-filter-${entry.key}`}
            aria-pressed={filter === entry.key}
            onClick={() => setFilter(entry.key)}
          >
            {t(entry.label as never)}
          </button>
        ))}
      </nav>
      {view.cases.length === 0 ? <EmptyState title={t("a08.empty")} /> : null}
      <ul data-testid="a08-rows">
        {view.cases.map(row => (
          <li key={row.caseId} className="micro-dl-row" data-testid="a08-row">
            <button
              type="button"
              className="micro-dl-row-main"
              onClick={() => navigate(`/admin/delivery/cases/${row.caseId}`)}
            >
              {String(row.bookingNo)} · {row.projectName} · {row.driverName ?? "—"} ·{" "}
              {row.kind === "report"
                ? t("a08.filter_report")
                : row.kind === "stuck"
                  ? t("a08.filter_stuck")
                  : row.kind === "rating_objection"
                    ? t("a08.filter_rating")
                    : ""}{" "}
              · {ageOf(row.openedAt)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default AdminDeliveryCasesPage;
