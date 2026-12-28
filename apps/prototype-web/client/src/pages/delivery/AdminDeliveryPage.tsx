/**
 * A-01 «التوصيل: المهام والبحث» (خطة التسليم 3أ — المواصفة §10/A-01):
 * هيكل المهام (الأخطر أولاً) مع العدادات و«أقدمها منذ {المدة}»، وحقل
 * البحث (A-14 — بنيته في 3أ: السائقون بحقولهم والحجوزات والمشاريع)،
 * ورابطا «كل السائقين» و«دعوات السائقين» (A-17 القائم بلا تغيير).
 *
 * المهام التي تقودها الحجوزات (لدى الإدارة/الاعتراضات/البلاغات/الإشارات/
 * طلبات سائق لطريق) تعدّ صفرًا الآن بصدق (جداول 3ب/3ج/4أ فارغة — D-003)
 * وتفتح أسطحها عند بناء أجزائها؛ البند يدوَّج في تقرير الجزء.
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import {
  fetchAdminCases,
  fetchAdminFlags,
  fetchDeliveryAdminQueue,
  relativeSince,
  deliveryAdminSearch,
  type AdminQueueCounts,
  type AdminSearchResultsDto,
  type DeliveryV2AdminCaseQueue as AdminCaseQueue,
  type DeliveryV2AdminCaseRowView as AdminCaseRowView,
  type DeliveryV2RepeatFlagRow as RepeatFlagRow,
} from "@/application/delivery";

export function AdminDeliveryPage() {
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [queue, setQueue] = useState<AdminQueueCounts | null>(null);
  /* 3ج — عدادات طابور الحالات الفعلية (A-08) بجانب عدادات 3أ. */
  const [caseQueue, setCaseQueue] = useState<AdminCaseQueue | null>(null);
  /* 4أ — A-11: صفوف الإشارات المتكررة لعدّاد مهمة «الإشارات المتكررة». */
  const [flags, setFlags] = useState<RepeatFlagRow[] | null>(null);
  /* 4أ — A-14: صفوف الحالات المفتوحة لفتح الحجز المطابقة على حالته. */
  const [casesRows, setCasesRows] = useState<AdminCaseRowView[] | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AdminSearchResultsDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryAdminQueue()
      .then(result => {
        if (!cancelled) {
          setQueue(result);
          setPhase("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    fetchAdminCases("all")
      .then(result => {
        if (!cancelled) {
          setCaseQueue(result.summary);
          setCasesRows(result.cases);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCaseQueue(null);
          setCasesRows(null);
        }
      });
    fetchAdminFlags()
      .then(result => {
        if (!cancelled) setFlags(result);
      })
      .catch(() => {
        if (!cancelled) setFlags(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (phase === "loading") {
    return <DeliveryLoadingState />;
  }
  if (phase === "error" || queue === null) {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const now = Date.now();
  const tasks: { key: string; label: string; count: number; oldest: number | null; open: () => void }[] = [
    /* 3ج — الحجوزات لدى الإدارة واعتراضات «لم يحضر» والبلاغات من
     * طابور delivery_admin_case الفعلي، وتفتح A-08. */
    {
      key: "admin_cases",
      label: t("a01.task_admin_cases"),
      count: caseQueue?.withAdminCases ?? queue.withAdminBookings,
      oldest: caseQueue?.oldestCaseAt ?? null,
      open: () => navigate("/admin/delivery/cases"),
    },
    {
      key: "objections",
      label: t("a01.task_objections"),
      /* 4أ — «لم يحضر» والتقييمات معًا (A-08 المواصفة §10). */
      count: (caseQueue?.objections ?? 0) + (caseQueue?.ratingObjections ?? 0),
      oldest: caseQueue?.oldestCaseAt ?? null,
      open: () => navigate("/admin/delivery/cases?kind=no_show_objection"),
    },
    {
      key: "reports",
      label: t("a01.task_reports"),
      count: caseQueue?.reports ?? 0,
      oldest: caseQueue?.oldestCaseAt ?? null,
      open: () => navigate("/admin/delivery/cases?kind=report"),
    },
    {
      key: "applications",
      label: t("a01.task_driver_applications"),
      count: queue.applicationsNew + queue.applicationsResubmitted,
      oldest: queue.oldestApplicationAt,
      open: () => navigate("/admin/delivery/requests"),
    },
    {
      key: "profile_edits",
      label: t("a01.task_profile_edits"),
      count: queue.profileEditsPending,
      oldest: queue.oldestProfileEditAt,
      open: () => navigate("/admin/delivery/requests?filter=edits"),
    },
    /* 4أ — A-11: الإشارات المتكررة (السائقون والمشاريع التي بلغت العتبة). */
    {
      key: "signals",
      label: t("a01.task_signals"),
      count: flags?.length ?? 0,
      oldest: null,
      open: () => navigate("/admin/delivery/flags"),
    },
    /* 4أ — A-12: الوثائق (المنتهية والتي تنتهي خلال 30 يوماً). */
    {
      key: "documents",
      label: t("a01.task_documents"),
      count: queue.documentsExpiring + queue.documentsExpired,
      oldest: null,
      open: () => navigate("/admin/delivery/documents"),
    },
    /* 4أ — A-13: طلبات سائق لطريق (O-03 مجمّعة بالطريق). */
    {
      key: "route_requests",
      label: t("a01.task_route_requests"),
      count: caseQueue?.routeRequests ?? 0,
      oldest: null,
      open: () => navigate("/admin/delivery/route-requests"),
    },
  ];

  /* 4أ — A-14 الفتح المباشر: رقم سائق كامل مطابق يفتح السجل فورًا؛ ورقم
   * حجز كامل مطابق يفتح حالته لدى الإدارة إن وُجدت (بحث API بلا معرف
   * الحجز — المسجل في تقرير الجزء)، وإلا تظهر صفحة النتائج. */
  const search = async () => {
    if (query.trim() === "") {
      setResults(null);
      return;
    }
    const found = await deliveryAdminSearch(query);
    const digits = /^\d{1,9}$/.test(query.trim()) ? Number(query.trim()) : null;
    if (digits !== null) {
      const driver = found.drivers.find(row => row.driverNo === digits);
      if (driver !== undefined) {
        navigate(`/admin/delivery/drivers/${driver.driverProfileId}`);
        return;
      }
      const booking = found.bookings.find(row => row.bookingNo === digits);
      if (booking !== undefined && casesRows !== null) {
        const open = casesRows.find(row => row.bookingNo === digits);
        if (open !== undefined) {
          navigate(`/admin/delivery/cases/${open.caseId}`);
          return;
        }
      }
    }
    setResults(found);
  };

  return (
    <section className="micro-dl-page" data-testid="a01-admin-delivery">
      <h1 className="micro-dl-page-title">{t("a01.title")}</h1>
      <form
        className="micro-dl-search"
        onSubmit={event => {
          event.preventDefault();
          void search();
        }}
      >
        <input
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder={t("a01.search_placeholder")}
          data-testid="a01-search-input"
        />
        <Button type="submit">{t("a05.search")}</Button>
      </form>
      {queue.applicationsNew + queue.applicationsResubmitted + queue.profileEditsPending === 0 ? (
        <p className="micro-dl-body">{t("a01.nothing")}</p>
      ) : null}
      <ul className="micro-dl-plain-list">
        {tasks.map(task => (
          <li key={task.key}>
            <button
              type="button"
              className="micro-dl-task-row"
              onClick={task.open}
              data-testid={`a01-task-${task.key}`}
            >
              <span className="micro-dl-body-strong">{task.label}</span>
              <span className="micro-dl-count">{String(task.count)}</span>
              {task.count > 0 && task.oldest !== null ? (
                <span className="micro-dl-caption">
                  {tf("a01.oldest", { المدة: relativeSince(task.oldest, now) })}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      {results !== null ? (
        <div className="micro-dl-search-results" data-testid="a01-search-results">
          <p className="micro-dl-section-title">{t("a14.drivers")}</p>
          <ul className="micro-dl-plain-list">
            {results.drivers.map(driver => (
              <li key={driver.driverProfileId}>
                <button
                  type="button"
                  className="micro-dl-link"
                  onClick={() => navigate(`/admin/delivery/drivers/${driver.driverProfileId}`)}
                >
                  {tf("adm.driver_no", { الرقم: driver.driverNo ?? 0 })} — {driver.displayName ?? ""}
                </button>
              </li>
            ))}
          </ul>
          <p className="micro-dl-section-title">{t("a14.bookings")}</p>
          <ul className="micro-dl-plain-list">
            {results.bookings.map(booking => (
              <li key={booking.bookingNo}>{"B-" + booking.bookingNo}</li>
            ))}
          </ul>
          <p className="micro-dl-section-title">{t("a14.projects")}</p>
          <ul className="micro-dl-plain-list">
            {results.projects.map(project => (
              <li key={project.projectId}>{project.name}</li>
            ))}
          </ul>
          {results.drivers.length + results.bookings.length + results.projects.length === 0 ? (
            <p className="micro-dl-body">{tf("a14.empty", { النص: query })}</p>
          ) : null}
        </div>
      ) : null}
      <div className="micro-dl-actions-row">
        <Button
          action="secondary"
          onClick={() => navigate("/admin/delivery/drivers")}
          data-testid="a01-all-drivers"
        >
          {t("a01.all_drivers")}
        </Button>
        <Button action="secondary" onClick={() => navigate("/admin")}>
          {t("a01.invitations")}
        </Button>
      </div>
    </section>
  );
}

export default AdminDeliveryPage;
