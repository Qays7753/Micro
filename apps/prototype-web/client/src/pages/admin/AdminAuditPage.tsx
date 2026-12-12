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
import { useLocation } from "wouter";
import { apiFetch } from "@/application/network";
import { formatLocalDateTime } from "@/presentation/formatters";
import { LocalDateField } from "@/components/forms/LocalDateField";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, EmptyState, Notice } from "@/components/primitives";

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
}

const EMPTY_QUERY: AuditQuery = { section: "", from: "", to: "", objectId: "" };

/** أقسام الفلتر (أ.7) — أسماؤها كما في المواصفة. */
const SECTION_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "", label: "كل الأقسام" },
  { value: "market", label: "السوق" },
  { value: "delivery", label: "التوصيل" },
  { value: "accounts", label: "الحسابات" },
  { value: "settings", label: "الإعدادات" },
];

/** الإجراءات المعروفة بفعل ماضٍ (أ.7) — الإجراء غير المعروف يُعرض برمزه
 * مع «إجراء إداري»؛ لا نص مختلق. */
const ACTION_LABELS: Record<string, string> = {
  /* التوصيل v2 — قرارات الإدارة */
  delivery_v2_application_accepted: "قبول تقديم سائق",
  delivery_v2_application_rejected: "رفض تقديم سائق",
  delivery_v2_profile_edit_accepted: "قبول تعديل ملف سائق",
  delivery_v2_profile_edit_rejected: "رفض تعديل ملف سائق",
  delivery_v2_driver_suspended: "إيقاف سائق",
  delivery_v2_driver_reactivated: "إعادة سائق",
  delivery_v2_driver_warned: "تنبيه سائق",
  delivery_v2_case_closed: "إغلاق بلاغ",
  delivery_v2_no_show_decision: "قرار «لم يحضر»",
  delivery_v2_admin_closed_booking: "إغلاق حجز",
  delivery_v2_admin_rating_decision: "قرار اعتراض التقييم",
  delivery_v2_admin_alert: "تنبيه إداري",
  delivery_v2_admin_flags_ignored: "تجاهل الإشارات",
  delivery_v2_project_suspended: "إيقاف حجز مشروع",
  delivery_v2_project_delivery_restored: "إعادة حجز مشروع",
  delivery_v2_price_approved: "قبول سعر",
  delivery_v2_price_rejected: "رفض سعر",
  /* السوق — قرارات مراجعة السوق */
  review_profile_suspend: "إيقاف مورد في السوق",
  review_profile_unsuspend: "رفع إيقاف مورد",
  review_listing_approve: "قبول إعلان",
  review_listing_changes_requested: "طلب تعديل إعلان",
  review_listing_reject: "رفض إعلان",
  review_listing_admin_suspend: "إيقاف إعلان",
  review_media_approve: "قبول صورة",
  review_media_reject: "رفض صورة",
  review_report_acknowledge: "إشعار بلاغ",
  review_report_request_information: "طلب معلومات عن بلاغ",
  review_report_restrict: "تقييد بلاغ",
  review_report_close: "إغلاق بلاغ",
  /* الحسابات والإعدادات */
  identity_suspended: "إيقاف هوية",
  identity_suspension_lifted: "رفع إيقاف هوية",
  admin_booking_cancelled: "إلغاء إداري لحجز",
  admin_setting_update: "تغيير إعداد",
  admin_business_action_denied: "رفض عمل تجاري من حساب الإدارة",
  signin_bootstrap_admin_refused: "رفض منح الإدارة",
};

/** أنواع الموضوعات التي لها شاشة متاحة اليوم — الباقي بلا رابط (لا روابط ميتة). */
const SUBJECT_ROUTES: Partial<Record<string, (objectId: string) => string>> = {
  driver_profile: objectId => `/v2/admin/delivery/drivers/${objectId}`,
  driver_profile_change: objectId => `/v2/admin/delivery/changes/${objectId}`,
  delivery_admin_case: objectId => `/v2/admin/delivery/cases/${objectId}`,
  network_project: objectId => `/v2/admin/delivery/projects/${objectId}`,
  network_settings: () => "/admin/settings",
};

const OBJECT_TYPE_LABELS: Record<string, string> = {
  supplier_profile: "مورد",
  supplier_listing: "إعلان",
  media_object: "صورة",
  market_report: "بلاغ",
  driver_profile: "سائق",
  driver_profile_change: "تعديل ملف سائق",
  delivery_booking: "حجز",
  delivery_admin_case: "بلاغ حجز",
  delivery_flag: "إشارة",
  network_project: "مشروع",
  driver_invitation: "دعوة سائق",
  delivery_route_request: "طلب طريق",
  task_rating: "تقييم",
  network_identity: "هوية",
  network_membership: "عضوية",
  workspace: "مساحة عمل",
  network_settings: "إعداد",
};

const SECTION_LABELS: Record<string, string> = {
  market: "السوق",
  delivery: "التوصيل",
  accounts: "الحسابات",
  settings: "الإعدادات",
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? `إجراء إداري (${action})`;
}

function objectLabel(objectType: string): string {
  return OBJECT_TYPE_LABELS[objectType] ?? objectType;
}

/** سبب مختصر للعمود/السطر؛ الكامل يُفتح بضغط السطر. */
function shortReason(reason: string | null): string | null {
  if (reason === null) return null;
  return reason.length > 48 ? `${reason.slice(0, 48)}…` : reason;
}

function eventTimeLabel(createdAt: number): string {
  return formatLocalDateTime(new Date(createdAt).toISOString()) ?? "—";
}

/** فلتر التاريخ: من منتصف ليل اليوم (UTC) — الفارغ لا يُرسل. */
function queryFor(query: AuditQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.section !== "") params.set("section", query.section);
  if (query.from !== "") params.set("from", String(new Date(query.from).getTime()));
  if (query.to !== "") params.set("to", String(new Date(query.to).getTime() + 86_399_999));
  if (query.objectId.trim() !== "") params.set("objectId", query.objectId.trim());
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
  const [, navigate] = useLocation();
  const [draft, setDraft] = useState<AuditQuery>(EMPTY_QUERY);
  const [applied, setApplied] = useState<AuditQuery>(EMPTY_QUERY);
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

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    load(applied, page);
  }, [sessionLoading, session.authenticated, session.isAdmin, applied, page, load]);

  const applyFilters = () => {
    setPage(1);
    setExpandedId(null);
    setApplied({ ...draft });
  };

  const resetFilters = () => {
    setDraft(EMPTY_QUERY);
    setPage(1);
    setExpandedId(null);
    setApplied(EMPTY_QUERY);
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
        <EmptyState title="لا شيء في السجل بهذا الفلتر." data-testid="admin-audit-empty" />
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
