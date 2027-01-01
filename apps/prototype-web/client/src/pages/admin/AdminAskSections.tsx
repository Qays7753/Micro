/**
 * أقسام صفحة إدارة «المساعد الذكي» (أمر خادم المساعد الذكي 31/12/2026 —
 * ذ8): الاستهلاك آخر 30 يوماً (الأعداد وأسباب الرفض والفشل بلغة المدير)،
 * وأسئلة التحسين مع «تمت المعالجة». عرض فقط — لا قاعدة مجال هنا، ولا نص
 * سؤال ولا جواب إلا نص أسئلة التحسين التي كتبها المستخدم بنفسه.
 */
import type { AdminAskImprovement, AdminAskUsage } from "@/application/admin";
import { formatInteger, formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { ASK_FAILURE_LABELS, ASK_REJECTION_LABELS, ASK_TASK_LABELS } from "./adminAskLabels";

function timeLabel(at: number): string {
  return formatLocalDateTime(new Date(at).toISOString()) ?? "—";
}

export function AdminAskUsageSection({ usage }: { usage: AdminAskUsage }) {
  return (
    <section className="micro-admin-section" aria-labelledby="admin-ask-usage-title">
      <h2 id="admin-ask-usage-title">الاستهلاك آخر {formatInteger(usage.days)} يوماً</h2>
      <dl className="admin-ask-usage" data-testid="admin-ask-usage">
        <div>
          <dt>نداءات النموذج</dt>
          <dd>{formatInteger(usage.requests)}</dd>
        </div>
        <div>
          <dt>أجوبة قبلها الفحص</dt>
          <dd>{formatInteger(usage.ok)}</dd>
        </div>
        <div>
          <dt>أجوبة رفضها الفحص</dt>
          <dd>{formatInteger(usage.rejected)}</dd>
        </div>
        <div>
          <dt>فشل عند المزوّد</dt>
          <dd>{formatInteger(usage.failed)}</dd>
        </div>
        <div>
          <dt>الاستهلاك (Neurons)</dt>
          <dd>{formatInteger(usage.neurons)}</dd>
        </div>
      </dl>
      <h3>أسباب الرفض بعد الفحص</h3>
      <AskOutcomeList outcomes={usage.outcomes} kind="rejected" labels={ASK_REJECTION_LABELS} />
      <h3>أسباب الفشل</h3>
      <AskOutcomeList outcomes={usage.outcomes} kind="failed" labels={ASK_FAILURE_LABELS} />
      <h3>النداءات حسب المهمة</h3>
      <ul className="admin-ask-outcomes" data-testid="admin-ask-tasks">
        {Object.entries(usage.tasks).map(([task, count]) => (
          <li key={task}>
            {ASK_TASK_LABELS[task] ?? task}: {formatInteger(count)}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AdminAskImprovementsSection({
  improvements,
  markingId,
  markError,
  onToggle,
}: {
  improvements: AdminAskImprovement[];
  markingId: string | null;
  markError: boolean;
  onToggle: (row: AdminAskImprovement) => void;
}) {
  return (
    <section className="micro-admin-section" aria-labelledby="admin-ask-improvements-title">
      <h2 id="admin-ask-improvements-title">أسئلة التحسين</h2>
      {markError ? <Notice tone="error">تعذّر تحديث سؤال التحسين — أعد المحاولة.</Notice> : null}
      {improvements.length === 0 ? (
        <EmptyState data-testid="admin-ask-improvements-empty" title="لا توجد أسئلة تحسين." />
      ) : (
        <div className="admin-ask-improvements" data-testid="admin-ask-improvements">
          {improvements.map(row => (
            <div
              className="admin-problem-report-row"
              key={row.id}
              data-testid="admin-ask-improvement-row"
              data-handled={row.handledAt === null ? "false" : "true"}
            >
              <p className="admin-problem-report-row__text">{row.text}</p>
              <span className="admin-problem-report-row__meta">{timeLabel(row.createdAt)}</span>
              <Button
                action={row.handledAt === null ? "secondary" : "ghost"}
                disabled={markingId === row.id}
                onClick={() => onToggle(row)}
                data-testid="admin-ask-improvement-handled"
              >
                {row.handledAt === null ? "تمت المعالجة" : "تراجع عن المعالجة"}
              </Button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const REJECTED_PREFIX = "rejected:";

/** قائمة أسباب مرتّبة تنازلياً — الأعداد فقط، بلا نصوص أسئلة أو أجوبة.
 * `rejected` = ما بدأ بـrejected: (رمز فحص)، و`failed` = ما عدا النجاح والرفض. */
function AskOutcomeList({
  outcomes,
  kind,
  labels,
}: {
  outcomes: Record<string, number>;
  kind: "rejected" | "failed";
  labels: Record<string, string>;
}) {
  const rows = Object.entries(outcomes)
    .filter(([outcome, count]) => {
      if (count <= 0) return false;
      const rejected = outcome.startsWith(REJECTED_PREFIX);
      return kind === "rejected" ? rejected : !rejected && outcome !== "ok";
    })
    .sort((left, right) => right[1] - left[1]);
  if (rows.length === 0) return <p className="micro-admin-note">لا شيء في هذه الفترة.</p>;
  return (
    <ul className="admin-ask-outcomes">
      {rows.map(([outcome, count]) => {
        const code = kind === "rejected" ? outcome.slice(REJECTED_PREFIX.length) : outcome;
        return (
          <li key={outcome}>
            {labels[code] ?? code}: {formatInteger(count)}
          </li>
        );
      })}
    </ul>
  );
}
