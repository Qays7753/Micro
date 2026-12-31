/**
 * صفحة السجل (أ.7 — لوحة الإدارة، الخطوة 3): الأحدث أولاً من نقطة قراءة
 * الخطوة 2 `GET /api/admin/audit` (50 لكل صفحة)، بفلاتر القسم والتاريخ
 * من-إلى ورقم الموضوع. الكمبيوتر: جدول أعمدته الوقت والمدير والإجراء بفعل
 * ماضٍ والموضوع برابط والسبب مختصراً؛ والهاتف: صفوف مختصرة بلا جدول عريض
 * ولا تمرير أفقي. الضغط على السطر يفتح السبب كاملاً وقيمتي قبل/بعد إن
 * وُجدتا. جدول تسميات للإجراءات المعروفة، والمجهول يُعرض برمزه مع «إجراء
 * إداري» — لا نص مختلق. رابط الموضوع يفتح ما هو متاح اليوم فقط؛ وما لا
 * شاشة له بعد يظهر بلا رابط (لا روابط ميتة).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { apiFetch } from "@/application/network";
import { formatLocalDateTime } from "@/presentation/formatters";
import { LocalDateField } from "@/components/forms/LocalDateField";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { SECTION_LABELS, SUBJECT_ROUTES, actionLabel, objectLabel } from "./adminAuditLabels";

interface AuditEvent {
  id: number;
  createdAt: number;
  actorName: string | null;
  action: string;
  objectType: string;
  objectId: string | null;
  result: string;
  reason: string | null;
  before: unknown;
  after: unknown;
  section: string | null;
}

interface AuditResponse {
  events: AuditEvent[];
  page: number;
  hasMore: boolean;
  pageSize: number;
}

/** فلاتر الطلب كما تُرسل إلى نقطة القراءة (الفارغ لا يُرسل). */
interface AuditQuery {
  section: string;
  from: string;
  to: string;
  objectId: string;
  /** الخطوة 5 (أ.6): فلتر الشخص من رابط «سجله» في صفحة الشخص — يأتي من
   * *مسار* الصفحة (?person=…) فلا يُحرّك من حقول النموذج. */
  person: string | null;
}

const EMPTY_QUERY: AuditQuery = { section: "", from: "", to: "", objectId: "", person: null };

/** أقسام الفلتر (أ.7) — أسماؤها كما في المواصفة. */
const SECTION_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "", label: "كل الأقسام" },
  { value: "market", label: "السوق" },
  { value: "delivery", label: "التوصيل" },
  { value: "accounts", label: "الحسابات" },
  { value: "settings", label: "الإعدادات" },
];

/** سبب مختصر للعمود/السطر؛ الكامل يُفتح بضغط السطر. */
function shortReason(reason: string | null): string | null {
  if (reason === null) return null;
  return reason.length > 48 ? `${reason.slice(0, 48)}…` : reason;
}

function eventTimeLabel(createdAt: number): string {
  return formatLocalDateTime(new Date(createdAt).toISOString()) ?? "—";
}

/** فلتر التاريخ: من منتصف ليل اليوم (UTC) — الفارغ لا يُرسل. وفلتر الشخص
 * يُرسل كما جاء من الرابط (أ.6 — الخطوة 5). */
function queryFor(query: AuditQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.section !== "") params.set("section", query.section);
  if (query.from !== "") params.set("from", String(new Date(query.from).getTime()));
  if (query.to !== "") params.set("to", String(new Date(query.to).getTime() + 86_399_999));
  if (query.objectId.trim() !== "") params.set("objectId", query.objectId.trim());
  if (query.person !== null) params.set("person", query.person);
  params.set("page", String(page));
  return `/api/admin/audit?${params.toString()}`;
}

function valueLabel(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export default function AdminAuditPage() {
  const { session, loading: sessionLoading, failed: sessionFailed } = useNetworkSession();
  /* الخطوة 5 (أ.6): فلتر الشخص يأتي من رابط «سجله» في صفحة الشخص (?person=…) —
   * يُطبّق فور فتح الصفحة ويُزال بزر «مسح الفلاتر» بالعودة إلى مسار السجل.
   * (useSearch من wouter — فالـuseLocation يعيد المسار بلا الاستعلام.) */
  const personParam = new URLSearchParams(useSearch()).get("person");
  const [, navigate] = useLocation();
  const [draft, setDraft] = useState<AuditQuery>(EMPTY_QUERY);
  const [applied, setApplied] = useState<AuditQuery>({ ...EMPTY_QUERY, person: personParam });
  const [page, setPage] = useState(1);
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const load = useCallback((query: AuditQuery, nextPage: number) => {
    setEvents(null);
    setFailed(false);
    apiFetch<AuditResponse>(queryFor(query, nextPage))
      .then(body => {
        setEvents(body.events);
        setHasMore(Boolean(body.hasMore));
      })
      .catch(() => {
        setEvents([]);
        setFailed(true);
      });
  }, []);

  /* الرابط نفسه قد يتغير (شخص آخر من صفحة شخصية أخرى) — الفلتر يتبعه. */
  useEffect(() => {
    setApplied(current => (current.person === personParam ? current : { ...current, person: personParam }));
  }, [personParam]);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    load(applied, page);
  }, [sessionLoading, session.authenticated, session.isAdmin, applied, page, load]);

  const applyFilters = () => {
    setPage(1);
    setExpandedId(null);
    /* فلتر الشخص من الرابط يبقى مع فلاتر النموذج — هما يؤلفان معاً. */
    setApplied({ ...draft, person: applied.person });
  };

  const resetFilters = () => {
    setDraft(EMPTY_QUERY);
    setPage(1);
    setExpandedId(null);
    setApplied(EMPTY_QUERY);
    /* فلتر الشخص جاء من المسار — مسحه يعيد إلى مسار السجل المجرد. */
    if (personParam !== null) navigate("/admin/audit");
  };

  const goToPage = (nextPage: number) => {
    setPage(nextPage);
    setExpandedId(null);
  };

  const sectionLabel = useMemo(
    () => (applied.section === "" ? null : (SECTION_LABELS[applied.section] ?? applied.section)),
    [applied.section],
  );

  if (sessionLoading) {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ التحقق من صلاحية الإشراف…
      </div>
    );
  }

  if (sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-audit-session-failed">
        <h1>السجل</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مصرح. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
      </div>
    );
  }

  if (!session.authenticated || session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-audit-refused">
        <h1>السجل</h1>
        <Notice tone="error">هذه الشاشة لحساب الإدارة وحده.</Notice>
      </div>
    );
  }

  return (
    <section className="micro-page admin-audit" data-testid="admin-audit-page">
      <div className="micro-page-heading">
        <span className="micro-overline">لوحة الإدارة</span>
        <h1>السجل</h1>
        <p>كل قرار وإجراء إداري — الأحدث أولاً، 50 لكل صفحة.</p>
      </div>

      {/* الخطوة 5 (أ.6): مؤشر فلتر الشخص النشط من رابط «سجله». */}
      {applied.person !== null ? (
        <p className="admin-audit-person-filter" data-testid="admin-audit-person-filter">
          يعرض السجل قرارات شخص واحد. اضغط «مسح الفلاتر» لعرض السجل كاملاً.
        </p>
      ) : null}
      <form
        className="admin-audit-filters"
        data-testid="admin-audit-filters"
        onSubmit={event => {
          event.preventDefault();
          applyFilters();
        }}
      >
        <label className="micro-field">
          <span className="micro-field-label">القسم</span>
          <select
            data-testid="admin-audit-section"
            value={draft.section}
            onChange={event => setDraft(current => ({ ...current, section: event.target.value }))}
          >
            {SECTION_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <LocalDateField
          label="من تاريخ"
          value={draft.from}
          onChange={event => setDraft(current => ({ ...current, from: event.target.value }))}
        />
        <LocalDateField
          label="إلى تاريخ"
          value={draft.to}
          onChange={event => setDraft(current => ({ ...current, to: event.target.value }))}
        />
        <label className="micro-field">
          <span className="micro-field-label">رقم الموضوع</span>
          <input
            type="text"
            inputMode="text"
            data-testid="admin-audit-object-id"
            value={draft.objectId}
            onChange={event => setDraft(current => ({ ...current, objectId: event.target.value }))}
          />
        </label>
        <div className="admin-audit-filter-actions">
          <Button action="create" type="submit" data-testid="admin-audit-apply">
            تصفية
          </Button>
          <Button action="secondary" type="button" onClick={resetFilters} data-testid="admin-audit-reset">
            مسح الفلاتر
          </Button>
        </div>
      </form>

      {failed ? (
        <Notice tone="error" data-testid="admin-audit-error">
          تعذر تحميل السجل الآن — أعد المحاولة.
        </Notice>
      ) : null}

      {events === null && !failed ? (
        <div className="micro-route-loading" role="status">
          جارٍ تحميل السجل…
        </div>
      ) : null}

      {events !== null && !failed && events.length === 0 ? (
        <EmptyState title="لا توجد نتائج بهذا الفلتر." data-testid="admin-audit-empty" />
      ) : null}

      {events !== null && !failed && events.length > 0 ? (
        <>
          <ul className="admin-audit-list" data-testid="admin-audit-list">
            <li className="admin-audit-row admin-audit-headline" aria-hidden="true">
              <span>الوقت</span>
              <span>المدير</span>
              <span>الإجراء</span>
              <span>الموضوع</span>
              <span>السبب</span>
            </li>
            {events.map(event => {
              const expanded = expandedId === event.id;
              const subjectHref =
                event.objectId !== null ? (SUBJECT_ROUTES[event.objectType]?.(event.objectId) ?? null) : null;
              return (
                <li key={event.id} className="admin-audit-item">
                  <button
                    type="button"
                    className="admin-audit-row"
                    data-testid="admin-audit-row"
                    data-expanded={expanded}
                    aria-expanded={expanded}
                    onClick={() => setExpandedId(expanded ? null : event.id)}
                  >
                    <span className="admin-audit-time">{eventTimeLabel(event.createdAt)}</span>
                    <span>{event.actorName ?? "—"}</span>
                    <span className="admin-audit-action">{actionLabel(event.action)}</span>
                    <span className="admin-audit-subject">
                      {subjectHref !== null ? (
                        <a
                          href={subjectHref}
                          data-testid="admin-audit-subject-link"
                          onClick={linkEvent => linkEvent.stopPropagation()}
                        >
                          {objectLabel(event.objectType)}
                          {event.objectId !== null ? ` ${event.objectId}` : ""}
                        </a>
                      ) : (
                        <>
                          {objectLabel(event.objectType)}
                          {event.objectId !== null ? ` ${event.objectId}` : ""}
                        </>
                      )}
                    </span>
                    <span className="admin-audit-reason">{shortReason(event.reason) ?? "—"}</span>
                  </button>
                  {expanded ? (
                    <div className="admin-audit-detail" data-testid="admin-audit-detail">
                      <p>
                        <bdi dir="ltr">{eventTimeLabel(event.createdAt)}</bdi>
                        {sectionLabel !== null ? ` · ${sectionLabel}` : null}
                        {event.result !== "success" ? ` · ${event.result}` : ""}
                      </p>
                      {event.reason !== null ? (
                        <p data-testid="admin-audit-full-reason">{event.reason}</p>
                      ) : null}
                      {event.before !== null || event.after !== null ? (
                        <p data-testid="admin-audit-before-after">
                          <bdi dir="ltr">
                            قبل: {valueLabel(event.before)} · بعد: {valueLabel(event.after)}
                          </bdi>
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="admin-audit-pager" data-testid="admin-audit-pager">
            <Button
              action="secondary"
              disabled={page <= 1}
              onClick={() => goToPage(page - 1)}
              data-testid="admin-audit-prev"
            >
              الأحدث
            </Button>
            <span className="admin-audit-page-no" data-testid="admin-audit-page-no">
              صفحة {page}
            </span>
            <Button
              action="secondary"
              disabled={!hasMore}
              onClick={() => goToPage(page + 1)}
              data-testid="admin-audit-next"
            >
              الأقدم
            </Button>
          </div>
        </>
      ) : null}

      <p className="micro-admin-note">السجل يُضاف إليه فقط، ويُحفظ 5 سنوات — لا تعديل ولا حذف لأي سطر فيه.</p>
      <Button
        action="secondary"
        onClick={() => navigate("/admin")}
        data-testid="admin-audit-back"
        className="admin-audit-back"
      >
        ارجع إلى بانتظارك
      </Button>
    </section>
  );
}
