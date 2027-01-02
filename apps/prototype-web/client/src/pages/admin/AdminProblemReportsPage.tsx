/**
 * أمر «أبلغ عن مشكلة» (30/12/2026): صفحة «بلاغات المستخدمين»
 * /admin/problem-reports — قائمة البلاغات غير المعالجة أولاً ثم الأحدث،
 * بصفحات 50 مع «عرض المزيد»، وزر «تمت المعالجة» لكل صف (والتراجع عنه).
 *
 * للإدارة وحدها (الحارس الخادمي في نقطة القراءة نفسها — 403 لغيرها)،
 * والحالات الصادقة للتحميل والخطأ والفراغ والرفض كصفحة «الأعطال».
 * النص يظهر كما كُتب — نص عادي لا HTML ولا روابط مفعّلة.
 */
import { useCallback, useEffect, useState } from "react";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import {
  fetchAdminProblemReports,
  setAdminProblemReportHandled,
  type AdminProblemReportRow,
} from "@/application/admin";
import { formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, Notice } from "@/components/primitives";

type LoadPhase = "loading" | "ready" | "error" | "refused";
type MorePhase = "idle" | "loading" | "error";

function timeLabel(at: number): string {
  return formatLocalDateTime(new Date(at).toISOString()) ?? "—";
}

/** ترتيب العرض: غير المعالج أولاً ثم الأحدث — تعليم البلاغ ينقله إلى آخر
 * القائمة (قسم المعالج) فوراً. */
function sortReports(rows: AdminProblemReportRow[]): AdminProblemReportRow[] {
  return [...rows].sort((left, right) => {
    const leftHandled = left.handledAt === null ? 0 : 1;
    const rightHandled = right.handledAt === null ? 0 : 1;
    if (leftHandled !== rightHandled) return leftHandled - rightHandled;
    return right.createdAt - left.createdAt;
  });
}

/** صف واحد: النص كما كُتب (نص عادي) والاسم والشاشة والنسخة والوقت وزر
 * «تمت المعالجة» — لا HTML ولا روابط مفعّلة. */
function ReportRow({
  row,
  busy,
  onToggle,
}: {
  row: AdminProblemReportRow;
  busy: boolean;
  onToggle: (row: AdminProblemReportRow) => void;
}) {
  const handled = row.handledAt !== null;
  return (
    <div
      className="admin-problem-report-row"
      data-testid="admin-problem-report-row"
      data-handled={handled ? "true" : "false"}
    >
      {/* ف38 (أمر 2/1/2027): الرقم نفسه الذي قيل للمرسل — «بلاغ 12». */}
      {row.reportNo !== null ? (
        <span className="admin-problem-report-row__no" data-testid="admin-problem-report-no">
          بلاغ {row.reportNo}
        </span>
      ) : null}
      <p className="admin-problem-report-row__text" data-testid="admin-problem-report-text">
        {row.text}
      </p>
      <span className="admin-problem-report-row__meta">
        {row.reporterName} · <span dir="ltr">{row.screen}</span> · <span dir="ltr">{row.appVersion}</span> ·{" "}
        {timeLabel(row.createdAt)}
      </span>
      <Button
        action={handled ? "ghost" : "secondary"}
        disabled={busy}
        onClick={() => onToggle(row)}
        data-testid="admin-problem-report-handled"
      >
        {handled ? "تراجع عن المعالجة" : "تمت المعالجة"}
      </Button>
    </div>
  );
}

export default function AdminProblemReportsPage() {
  const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const [phase, setPhase] = useState<LoadPhase>("loading");
  const [rows, setRows] = useState<AdminProblemReportRow[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [morePhase, setMorePhase] = useState<MorePhase>("idle");
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markError, setMarkError] = useState(false);

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const body = await fetchAdminProblemReports(0);
      setRows(body.rows);
      setNextOffset(body.nextOffset);
      setPhase("ready");
    } catch (cause) {
      setRows([]);
      setNextOffset(null);
      setPhase(cause instanceof ApiError && cause.status === 403 ? "refused" : "error");
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    void load();
  }, [sessionLoading, session.authenticated, session.isAdmin, load]);

  const loadMore = async (): Promise<void> => {
    if (nextOffset === null || morePhase === "loading") return;
    setMorePhase("loading");
    try {
      const body = await fetchAdminProblemReports(nextOffset);
      setRows(prev => [...prev, ...body.rows]);
      setNextOffset(body.nextOffset);
      setMorePhase("idle");
    } catch {
      setMorePhase("error");
    }
  };

  const toggle = async (row: AdminProblemReportRow): Promise<void> => {
    if (markingId !== null) return;
    setMarkingId(row.id);
    setMarkError(false);
    try {
      const result = await setAdminProblemReportHandled(row.id, row.handledAt === null);
      setRows(prev =>
        sortReports(prev.map(item => (item.id === row.id ? { ...item, handledAt: result.handledAt } : item))),
      );
    } catch {
      setMarkError(true);
    } finally {
      setMarkingId(null);
    }
  };

  if (!sessionLoading && sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-problem-reports-session-failed">
        <h1>بلاغات المستخدمين</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مصرح. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
        <Button action="secondary" onClick={() => void refresh()}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  if (sessionLoading) {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ التحقق من صلاحية الإدارة…
      </div>
    );
  }

  if (!session.authenticated) {
    return (
      <div className="micro-page-pad" data-testid="admin-problem-reports-signin-gate">
        <h1>بلاغات المستخدمين</h1>
        <Notice tone="error">هذه الصفحة لحساب الإدارة وحده — سجّل الدخول بحساب الإدارة.</Notice>
      </div>
    );
  }

  if (session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-problem-reports-refused">
        <h1>بلاغات المستخدمين</h1>
        <Notice tone="error">حسابك لا يملك صلاحية الإدارة — هذه الصفحة لحساب الإدارة المنفصل وحده.</Notice>
      </div>
    );
  }

  return (
    <section className="admin-problem-reports-page" data-testid="admin-problem-reports-page">
      <div className="micro-page-heading">
        <h1>بلاغات المستخدمين</h1>
        <p>ما يبلغه المستخدمون من داخل التطبيق — غير المعالج أولاً ثم الأحدث.</p>
      </div>
      {phase === "error" ? <Notice tone="error">تعذر تحميل البلاغات الآن — أعد المحاولة.</Notice> : null}
      {phase === "refused" ? (
        <Notice tone="error" data-testid="admin-problem-reports-refused">
          حسابك لا يملك صلاحية قراءة البلاغات.
        </Notice>
      ) : null}
      {markError ? <Notice tone="error">تعذّر تحديث البلاغ — أعد المحاولة.</Notice> : null}
      {phase === "loading" ? (
        <p className="micro-route-loading" role="status">
          جارٍ تحميل البلاغات…
        </p>
      ) : null}
      {phase === "ready" && rows.length === 0 ? (
        <EmptyState data-testid="admin-problem-reports-empty" title="لا توجد بلاغات." />
      ) : null}
      {phase === "ready" && rows.length > 0 ? (
        <div className="admin-problem-report-list" data-testid="admin-problem-report-list">
          {rows.map(row => (
            <ReportRow
              key={row.id}
              row={row}
              busy={markingId === row.id}
              onToggle={rowToToggle => void toggle(rowToToggle)}
            />
          ))}
        </div>
      ) : null}
      {phase === "ready" && nextOffset !== null ? (
        <div className="admin-problem-reports-more">
          <Button
            action="outline"
            disabled={morePhase === "loading"}
            onClick={() => void loadMore()}
            data-testid="admin-problem-reports-more"
          >
            عرض المزيد
          </Button>
          {morePhase === "error" ? (
            <p role="alert" className="micro-field-error">
              تعذّر تحميل المزيد — ما ظهر يبقى.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
