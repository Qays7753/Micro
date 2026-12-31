/**
 * ح3 (أمر المالك pre-trial-hardening — 28/12/2026): صفحة «الأعطال»
 * /admin/errors — قائمة أعطال الشاشات المسجلة أحدث أولاً: الشاشة، والنوع،
 * والنسخة، والعدد، وآخر مرة. للإدارة وحدها (الحارس الخادمي في نقطة
 * القراءة نفسها — 403 لغيرها)، وعند عدم وجود شيء: «لا أعطال مسجلة.».
 *
 * مكونات الصفحة الموجودة حصراً (بلا شكل جديد): جسم صفحة إدارية بسيط
 * بقائمة صفوف، والحالات الصادقة للتحميل والفشل والفراغ، وأعمار
 * الأسطر منسقة محلياً. لا قرار ولا حذف ولا أي فعل هنا — قارئ فقط.
 */
import { useCallback, useEffect, useState } from "react";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import { fetchAdminCrashes, type AdminCrashRow } from "@/application/admin";
import { formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, Notice } from "@/components/primitives";

type LoadPhase = "loading" | "ready" | "error" | "refused";

/** عرض رمز العطل — جدول تسميات مغلق؛ المجهول برمزه مع تسمية عامة. */
const CRASH_CODE_LABELS: Readonly<Record<string, string>> = {
  render_crash: "تعطّل شاشة",
  uncaught_error: "خطأ برمجي",
  unhandled_rejection: "عملية لم تكتمل",
  chunk_load_failed: "تعذّر تحميل جزء من التطبيق",
};

function codeLabel(code: string): string {
  return CRASH_CODE_LABELS[code] ?? "عطل غير معروف";
}

function timeLabel(at: number): string {
  return formatLocalDateTime(new Date(at).toISOString()) ?? "—";
}

/** صف واحد: الرمز، والشاشة، والنوع، والنسخة، والعدد، وآخر مرة. */
function CrashRow({ row }: { row: AdminCrashRow }) {
  return (
    <div className="admin-crash-row" data-testid="admin-crash-row">
      <span className="admin-crash-row__code">{codeLabel(row.code)}</span>
      <span className="admin-crash-row__screen" dir="ltr">
        {row.screen}
      </span>
      <span className="admin-crash-row__type">{row.errorType}</span>
      <span className="admin-crash-row__version" dir="ltr">
        {row.appVersion}
      </span>
      <span className="admin-crash-row__count">{row.occurrences}</span>
      <span className="admin-crash-row__last">{timeLabel(row.lastSeenAt)}</span>
    </div>
  );
}

export default function AdminErrorsPage() {
  const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const [phase, setPhase] = useState<LoadPhase>("loading");
  const [rows, setRows] = useState<AdminCrashRow[]>([]);

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const body = await fetchAdminCrashes();
      setRows(body.rows);
      setPhase("ready");
    } catch (cause) {
      setRows([]);
      setPhase(cause instanceof ApiError && cause.status === 403 ? "refused" : "error");
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    void load();
  }, [sessionLoading, session.authenticated, session.isAdmin, load]);

  if (!sessionLoading && sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-errors-session-failed">
        <h1>الأعطال</h1>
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
      <div className="micro-page-pad" data-testid="admin-errors-signin-gate">
        <h1>الأعطال</h1>
        <Notice tone="error">هذه الصفحة لحساب الإدارة وحده — سجّل الدخول بحساب الإدارة.</Notice>
      </div>
    );
  }

  if (session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-errors-refused">
        <h1>الأعطال</h1>
        <Notice tone="error">حسابك لا يملك صلاحية الإدارة — هذه الصفحة لحساب الإدارة المنفصل وحده.</Notice>
      </div>
    );
  }

  return (
    <section className="admin-errors-page" data-testid="admin-errors-page">
      <div className="micro-page-heading">
        <h1>الأعطال</h1>
        <p>أعطال الشاشات المبلَّغة من التطبيقات — أحدثها أولاً، بلا أي بيانات شخصية.</p>
      </div>
      {phase === "error" ? <Notice tone="error">تعذر تحميل الأعطال الآن — أعد المحاولة.</Notice> : null}
      {phase === "loading" ? (
        <p className="micro-route-loading" role="status">
          جارٍ تحميل الأعطال…
        </p>
      ) : null}
      {phase === "ready" && rows.length === 0 ? (
        <EmptyState data-testid="admin-errors-empty" title="لا توجد أعطال مسجّلة." />
      ) : null}
      {phase === "ready" && rows.length > 0 ? (
        <div className="admin-crash-list" data-testid="admin-crash-list">
          {rows.map((row, index) => (
            <CrashRow
              key={`${row.code}-${row.errorType}-${row.screen}-${row.appVersion}-${row.location}-${index}`}
              row={row}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
