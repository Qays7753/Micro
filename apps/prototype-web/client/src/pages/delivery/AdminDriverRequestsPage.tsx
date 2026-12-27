/**
 * A-02 «طلبات السائقين» (خطة التسليم 3أ — المواصفة §10/A-02): رقائق
 * «جديدة/معاد تقديمها/تعديلات الملفات» بالعدادات، وصف لكل طلب (الاسم
 * و«السائق 1042» ونوع السيارة والمحافظة و«منذ {المدة}» وشارة «تكرار»
 * إن وُجد)، الأقدم أولاً. الضغط يفتح A-03 (أو A-04 للتعديلات).
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { vehicleTypeLabel, relativeSince, fetchDeliveryApplications } from "@/application/delivery";
import type { AdminApplicationRow, AdminChangeRow } from "@/application/delivery";
import type { DeliveryStringKey } from "@/application/delivery/strings";

type Filter = "new" | "resubmitted" | "edits";

export function AdminDriverRequestsPage() {
  const [, navigate] = useLocation();
  const search = new URLSearchParams(useSearch());
  const initial = (search.get("filter") as Filter | null) ?? "new";
  const [filter, setFilter] = useState<Filter>(
    initial === "edits" || initial === "resubmitted" ? initial : "new",
  );
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [applications, setApplications] = useState<AdminApplicationRow[]>([]);
  const [edits, setEdits] = useState<AdminChangeRow[]>([]);
  const [newCount, setNewCount] = useState(0);
  const [resubmittedCount, setResubmittedCount] = useState(0);
  const [editsCount, setEditsCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [newResult, resubmittedResult, editsResult] = await Promise.all([
          fetchDeliveryApplications("new"),
          fetchDeliveryApplications("resubmitted"),
          fetchDeliveryApplications("edits"),
        ]);
        if (cancelled) return;
        setNewCount(newResult.applications.length);
        setResubmittedCount(resubmittedResult.applications.length);
        setEditsCount(editsResult.edits.length);
        const active =
          filter === "edits" ? editsResult : filter === "resubmitted" ? resubmittedResult : newResult;
        setApplications(active.applications);
        setEdits(active.edits);
        setPhase("ready");
      } catch {
        if (!cancelled) setPhase("error");
      }
    })();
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

  const chips: { key: Filter; labelKey: DeliveryStringKey; count: number }[] = [
    { key: "new", labelKey: "a02.filter_new", count: newCount },
    { key: "resubmitted", labelKey: "a02.filter_resubmitted", count: resubmittedCount },
    { key: "edits", labelKey: "a02.filter_edits", count: editsCount },
  ];
  const now = Date.now();

  return (
    <section className="micro-dl-page" data-testid="a02-requests">
      <h1 className="micro-dl-page-title">{t("a02.title")}</h1>
      <div className="micro-dl-chips">
        {chips.map(chip => (
          <button
            key={chip.key}
            type="button"
            className="micro-dl-chip"
            data-selected={filter === chip.key ? "true" : "false"}
            onClick={() => setFilter(chip.key)}
            data-testid={`a02-filter-${chip.key}`}
          >
            {tf(chip.labelKey, { N: chip.count })}
          </button>
        ))}
      </div>
      {filter === "edits" ? (
        edits.length === 0 ? (
          <p className="micro-dl-body">{t("a02.empty")}</p>
        ) : (
          <ul className="micro-dl-plain-list">
            {edits.map(edit => (
              <li key={edit.changeId}>
                <button
                  type="button"
                  className="micro-dl-task-row"
                  onClick={() => navigate(`/admin/delivery/changes/${edit.changeId}`)}
                  data-testid="a02-edit-row"
                >
                  <span className="micro-dl-body-strong">{edit.displayName ?? ""}</span>
                  <span className="micro-dl-caption">
                    {tf("adm.driver_no", { الرقم: edit.driverNo ?? 0 })}
                  </span>
                  <span className="micro-dl-caption">
                    {tf("a02.since", { المدة: relativeSince(edit.createdAt, now) })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : applications.length === 0 ? (
        <p className="micro-dl-body">{t("a02.empty")}</p>
      ) : (
        <ul className="micro-dl-plain-list">
          {applications.map(application => (
            <li key={application.driverProfileId}>
              <button
                type="button"
                className="micro-dl-task-row"
                onClick={() => navigate(`/admin/delivery/requests/${application.driverProfileId}`)}
                data-testid="a02-application-row"
              >
                <span className="micro-dl-body-strong">{application.displayName ?? ""}</span>
                <span className="micro-dl-caption">
                  {tf("adm.driver_no", { الرقم: application.driverNo ?? 0 })}
                </span>
                <span className="micro-dl-caption">
                  {application.vehicleType === null ? "" : vehicleTypeLabel(application.vehicleType)} —{" "}
                  {application.homeGovernorate ?? ""}
                </span>
                <span className="micro-dl-caption">
                  {tf("a02.since", { المدة: relativeSince(application.submittedAt, now) })}
                </span>
                {application.hasDuplicates ? (
                  <span className="micro-dl-badge" data-tone="problem">
                    {t("a02.duplicate")}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default AdminDriverRequestsPage;
