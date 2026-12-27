/**
 * A-11 «الإشارات المتكررة» (خطة التسليم 4أ — المواصفة §10/A-11): السائقون
 * والمشاريع التي بلغت عتبة الإشارات خلال 30 يوماً ([الكونسبت §5.3] —
 * العتبة إعداد قابل للتعديل؛ الخادم يحرسها) — رقاقة السائقون/المشاريع،
 * وصف لكل واحد: الاسم و«{N} إشارات خلال 30 يوماً، من {M} حجزاً» وآخر
 * إشارة نوعها وتاريخها، والضغط يفتح A-06 (أو A-15 للمشروع)، و«⋯» →
 * «تجاهل» يخفي حتى إشارة جديدة (يبقى السجل الدائم) — لا إجراء تلقائي
 * أبدًا: المشرف يقرر.
 */
import { useCallback, useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import {
  adminIgnoreFlags,
  fetchAdminFlags,
  type DeliveryV2RepeatFlagRow as RepeatFlagRow,
} from "@/application/delivery";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";
import { flagKindLabel } from "./AdminDriverLogPage";

export function AdminFlagsPage({
  embedded = false,
  onDecided,
}: {
  /** وضع التضمين (أ.3/الخطوة 4): تُعرض من «بانتظارك» في جانب التفاصيل. */
  embedded?: boolean;
  /** بعد قرار (تجاهل): تُحدّث قائمة «بانتظارك». */
  onDecided?: () => void;
} = {}) {
  const [, navigate] = useLocation();
  const [side, setSide] = useState<"driver" | "project">("driver");
  const [rows, setRows] = useState<RepeatFlagRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    fetchAdminFlags()
      .then(result => setRows(result))
      .catch(() => setFailed(true));
  }, []);
  useEffect(reload, [reload]);

  if (failed) {
    return (
      <section className="micro-dl-page" data-testid="a11-error">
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

  const visible = rows.filter(row => row.side === side);

  const ignore = (row: RepeatFlagRow) => {
    void adminIgnoreFlags(row.side, {
      driverProfileId: row.driverProfileId ?? undefined,
      projectId: row.projectId ?? undefined,
    }).then(() => {
      reload();
      /* لوحة الإدارة (أ.4): بعد التجاهل تتحدث قائمة «بانتظارك» أيضاً. */
      if (embedded) onDecided?.();
    });
  };

  return (
    <section className="micro-dl-page" data-testid="a11-flags">
      <h1 className="micro-dl-page-title">{t("a11.title")}</h1>
      <div className="micro-dl-chips" role="group" aria-label={t("a11.title")} data-testid="a11-side">
        <button
          type="button"
          className="micro-dl-chip"
          data-selected={side === "driver" ? "true" : "false"}
          onClick={() => setSide("driver")}
          data-testid="a11-side-drivers"
        >
          {t("a11.drivers")}
        </button>
        <button
          type="button"
          className="micro-dl-chip"
          data-selected={side === "project" ? "true" : "false"}
          onClick={() => setSide("project")}
          data-testid="a11-side-projects"
        >
          {t("a11.projects")}
        </button>
      </div>
      {rows.length === 0 ? <p className="micro-dl-body">{t("a08.empty")}</p> : null}
      <ul className="micro-dl-plain-list">
        {visible.map(row => (
          <li key={`${row.side}-${row.driverProfileId ?? row.projectId}`}>
            <button
              type="button"
              className="micro-dl-task-row"
              data-testid="a11-row"
              onClick={() =>
                navigate(
                  row.side === "driver"
                    ? `/admin/delivery/drivers/${row.driverProfileId ?? ""}`
                    : `/admin/delivery/projects/${row.projectId ?? ""}`,
                )
              }
            >
              <span className="micro-dl-body-strong">
                {row.name}
                {row.driverNo !== null ? ` · ${tf("adm.driver_no", { الرقم: row.driverNo })}` : ""}
              </span>
              <span className="micro-dl-caption">
                {tf("a11.line", { N: String(row.flags), M: String(row.bookings) })}
              </span>
              <span className="micro-dl-caption">
                {tf("a11.last", {
                  النوع: flagKindLabel(row.lastKind),
                  /* 4ج (الجزء 15 «النصوص»/§0.5): التاريخ عبر النواة الكنونية لا toLocale المحلية. */
                  التاريخ:
                    formatLocalDate(businessDateFromTimestamp(new Date(row.lastAt).toISOString())) ?? "",
                })}
              </span>
            </button>
            <Button action="secondary" data-testid="a11-ignore" onClick={() => ignore(row)}>
              {t("a11.ignore")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default AdminFlagsPage;
