/**
 * لوحة الإدارة — الخطوة 4 (أ.4): صفحة «بانتظارك» — قائمة واحدة تجمع
 * الطوابير القائمة من السوق والتوصيل (القراءة الموحدة من نقطة الخادم
 * الواحدة)، وتحل محل لوحة /admin القديمة (أ.13: طوابيرها هنا، وبحث
 * المستخدمين وإيقافهم في البحث وصفحة الشخص — الخطوة 5، وسجل القرارات
 * في السجل).
 *
 *  - سطر العدد «{n} عنصراً» وفلتر واحد: الكل/السوق/التوصيل، وعناوين
 *    الفئات بعددها (أ.4).
 *  - الصف: النوع، والموضوع ورقمه، والسطر («مورد جديد · 6 صور»)،
 *    والعمر («منذ 5 ساعات») — والتنبيه الوحيد على العمر: «حجز لدى
 *    الإدارة» أقدم من 24 ساعة بلون المشكلة وأيقونة تنبيه (باقي حدود
 *    5.2 مؤجل).
 *  - الضغط يفتح شاشة القرار داخل تخطيط قائمة + تفاصيل (D-010): على
 *    الكمبيوتر في جانب التفاصيل بلا مغادرة القائمة، وعلى الهاتف
 *    بالعرض الكامل و«رجوع» يعيد إلى القائمة — وبعد أي قرار تعود
 *    القائمة محدثة (أ.4).
 *  - الحالات الصادقة: «لا شيء ينتظرك.» و«لا شيء ينتظرك في {القسم}.»،
 *    والفشل الجزئي «لم نتمكن من تحميل طوابير {القسم}.» بزر «حاول مرة
 *    أخرى»، وقرارٌ على عنصر لم يعد ينتظر يعرض «هذا العنصر لم يعد
 *    ينتظر قراراً.» ويحدّث القائمة (أ.5).
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { AlertTriangle } from "lucide-react";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import { t } from "@/application/market/strings";
import { fetchMarketAdminQueue, type MarketAdminQueueCounts } from "@/application/admin";
import {
  awaitingAgeLabel,
  AWAITING_CATEGORY_TITLES,
  AWAITING_SECTION_LABELS,
  failedSectionsOf,
  fetchAdminAwaiting,
  isAwaitingAgeAlerted,
  type AdminAwaitingRow,
  type AdminAwaitingSectionFilter,
} from "@/application/admin";
import { AdminQueueLayout } from "@/components/layout/AdminQueueLayout";
import { useAdminAwaitingCount } from "@/components/layout/AdminAwaitingCount";
import { Button, Notice } from "@/components/primitives";
/* شاشات القرار الحالية نفسها (أ.13: بلا نسخ وبلا إعادة كتابة منطق) —
 * تُعرض في وضع التضمين: تستقبل المعرّف كخاصية وتخفي «رجوع» ولا تنتقل
 * خارج الشاشة، ومساراتها المستقلة تعمل كما هي. */
import AdminCaseDetailPage from "@/pages/delivery/AdminCaseDetailPage";
import AdminDriverReviewPage from "@/pages/delivery/AdminDriverReviewPage";
import AdminProfileChangePage from "@/pages/delivery/AdminProfileChangePage";
import AdminFlagsPage from "@/pages/delivery/AdminFlagsPage";
import AdminDocumentsPage from "@/pages/delivery/AdminDocumentsPage";
import AdminRouteRequestsPage from "@/pages/delivery/AdminRouteRequestsPage";

type LoadPhase = "loading" | "ready" | "error" | "refused";

interface AwaitingState {
  phase: LoadPhase;
  rows: AdminAwaitingRow[];
  failed: string[];
}

const SECTION_FILTERS: readonly { key: AdminAwaitingSectionFilter; label: string }[] = [
  { key: "all", label: "الكل" },
  { key: "market", label: AWAITING_SECTION_LABELS.market },
  { key: "delivery", label: AWAITING_SECTION_LABELS.delivery },
];

/* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1): التبديل — قرار السوق
 * انتقل إلى شاشة الإدارة الجديدة /admin/market، فصفوف السوق في «بانتظارك»
 * تفتح تبويبها المعني من الشاشة الجديدة (كعدّادات القسم نفسها — إعلانات
 * المراجعة والنسخ إلى تبويب الإعلانات، والبلاغات إلى تبويب البلاغات)
 * بدل شاشة القرار القديمة المضمّنة التي حُذفت. */
const MARKET_ROW_TABS: Readonly<Record<string, string>> = {
  "market.listing.review": "/admin/market?tab=listings",
  "market.listing.report": "/admin/market?tab=reports",
  /* أمر تصحيحات الإدارة 31/12/2026 (إ7): «توثيق مورد» يعود إلى «بانتظارك»
   * ويفتح تبويب التوثيق من الشاشة الجديدة. */
  "market.vendor.verification": "/admin/market?tab=verification",
};

function marketRowDestination(type: string): string | null {
  return MARKET_ROW_TABS[type] ?? null;
}

/** فتح شاشة القرار الموجودة داخل الإطار — لكل نوع شاشته القائمة (أ.4).
 * صفوف السوق لا تمر هنا بعد الموجة 8 — تفتح تبويب الشاشة الجديدة. */
function AwaitingDecisionScreen({
  row,
  onDecided,
  onStale,
}: {
  row: AdminAwaitingRow;
  onDecided: () => void;
  onStale: () => void;
}) {
  switch (row.type) {
    case "delivery.case":
    case "delivery.booking_report":
    case "delivery.dispute":
      return <AdminCaseDetailPage caseId={row.targetId} embedded onDecided={onDecided} />;
    case "delivery.driver.application":
      return <AdminDriverReviewPage id={row.targetId} embedded onDecided={onDecided} onStale={onStale} />;
    case "delivery.driver.change":
      return <AdminProfileChangePage id={row.targetId} embedded onDecided={onDecided} onStale={onStale} />;
    case "delivery.flag":
      return <AdminFlagsPage embedded onDecided={onDecided} />;
    /* الوثائق والطرق متابعة بلا قرار (A-12/A-13) — الشاشة نفسها كما هي. */
    case "delivery.document":
      return <AdminDocumentsPage />;
    case "delivery.route_request":
      return <AdminRouteRequestsPage />;
    default:
      return null;
  }
}

/** صف واحد من صفوف «بانتظارك» — النوع والموضوع والسطر والعمر (أ.4). */
function AwaitingRowButton({
  row,
  selected,
  onOpen,
}: {
  row: AdminAwaitingRow;
  selected: boolean;
  onOpen: () => void;
}) {
  const now = Date.now();
  const alerted = isAwaitingAgeAlerted(row, now);
  return (
    <button
      type="button"
      className="admin-awaiting-row"
      data-selected={selected}
      data-alert={alerted ? "true" : "false"}
      data-testid="admin-awaiting-row"
      onClick={onOpen}
    >
      <span className="admin-awaiting-row__main">
        <span className="admin-awaiting-row__type">{row.typeName}</span>
        <span className="admin-awaiting-row__subject">{row.subject}</span>
      </span>
      <span className="admin-awaiting-row__side">
        {row.line !== null ? <span className="admin-awaiting-row__line">{row.line}</span> : null}
        <span
          className="admin-awaiting-row__age"
          data-testid="admin-awaiting-age"
          data-alert={alerted ? "true" : "false"}
        >
          {alerted ? <AlertTriangle aria-hidden="true" size={14} /> : null}
          {awaitingAgeLabel(row.createdAt, row.deadlineAt, now)}
        </span>
      </span>
    </button>
  );
}

export default function AdminAwaitingPage() {
  const [, navigate] = useLocation();
  const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const { refreshCount } = useAdminAwaitingCount();
  const [state, setState] = useState<AwaitingState>({ phase: "loading", rows: [], failed: [] });
  const [filter, setFilter] = useState<AdminAwaitingSectionFilter>("all");
  const [staleNotice, setStaleNotice] = useState(false);
  /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2): قسم «السوق» بالعدّادات
   * الثلاثة من GET /queue (شاشة المراجعة الجديدة) — يفتح تبويبه المعني. */
  const [marketQueue, setMarketQueue] = useState<MarketAdminQueueCounts | null>(null);
  const loadMarketQueue = useCallback(() => {
    fetchMarketAdminQueue()
      .then(counts => setMarketQueue(counts))
      .catch(() => setMarketQueue(null));
  }, []);

  const load = useCallback(async () => {
    setState(current => ({ ...current, phase: "loading" }));
    try {
      const body = await fetchAdminAwaiting();
      setState({ phase: "ready", rows: body.rows, failed: body.failed });
    } catch (cause) {
      setState(
        cause instanceof ApiError && cause.status === 403
          ? { phase: "refused", rows: [], failed: [] }
          : { phase: "error", rows: [], failed: [] },
      );
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    void load();
    void loadMarketQueue();
  }, [sessionLoading, session.authenticated, session.isAdmin, load, loadMarketQueue]);

  /* F-15/S12: تعذّر التحقق من الجلسة لا يُعرض أبدًا كأنه «غير مصرح». */
  if (!sessionLoading && sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-awaiting-session-failed">
        <h1>بانتظارك</h1>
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
      <div className="micro-page-pad" data-testid="admin-awaiting-signin-gate">
        <h1>بانتظارك</h1>
        <Notice tone="error">هذه اللوحة لحساب الإدارة وحده — سجّل الدخول بحساب الإدارة.</Notice>
      </div>
    );
  }

  if (state.phase === "refused") {
    return (
      <div className="micro-page-pad" data-testid="admin-awaiting-refused">
        <h1>بانتظارك</h1>
        <Notice tone="error">حسابك لا يملك صلاحية الإدارة — هذه اللوحة لحساب الإدارة المنفصل وحده.</Notice>
      </div>
    );
  }

  const filtered = filter === "all" ? state.rows : state.rows.filter(row => row.section === filter);
  const failedSectionList = failedSectionsOf(state.failed);

  return (
    <section className="admin-awaiting-page" data-testid="admin-awaiting-page">
      <div className="micro-page-heading">
        <h1>بانتظارك</h1>
        <p>القائمة الواحدة لكل ما ينتظر قرار الإدارة من السوق والتوصيل.</p>
      </div>
      {staleNotice ? (
        <Notice tone="error" data-testid="admin-awaiting-stale">
          هذا العنصر لم يعد ينتظر قراراً.
        </Notice>
      ) : null}
      {state.phase === "error" ? <Notice tone="error">تعذر تحميل القائمة الآن — أعد المحاولة.</Notice> : null}
      {marketQueue !== null ? (
        <div className="admin-awaiting-market" data-testid="admin-awaiting-market">
          <p className="admin-awaiting-group__title">{AWAITING_SECTION_LABELS.market}</p>
          <div className="admin-awaiting-market__counters">
            <button
              type="button"
              className="admin-awaiting-market__counter"
              data-testid="admin-awaiting-market-listings"
              onClick={() => navigate("/admin/market?tab=listings")}
              aria-label={t("mk.adm.awaiting_open")}
            >
              <span className="admin-awaiting-market__count">{marketQueue.listings}</span>
              <span className="admin-awaiting-market__label">{t("mk.adm.awaiting_listings")}</span>
            </button>
            <button
              type="button"
              className="admin-awaiting-market__counter"
              data-testid="admin-awaiting-market-reports"
              onClick={() => navigate("/admin/market?tab=reports")}
              aria-label={t("mk.adm.awaiting_open")}
            >
              <span className="admin-awaiting-market__count">{marketQueue.reports}</span>
              <span className="admin-awaiting-market__label">{t("mk.adm.awaiting_reports")}</span>
            </button>
            <button
              type="button"
              className="admin-awaiting-market__counter"
              data-testid="admin-awaiting-market-verification"
              onClick={() => navigate("/admin/market?tab=verification")}
              aria-label={t("mk.adm.awaiting_open")}
            >
              <span className="admin-awaiting-market__count">{marketQueue.verification}</span>
              <span className="admin-awaiting-market__label">{t("mk.adm.awaiting_verification")}</span>
            </button>
          </div>
        </div>
      ) : null}
      <AdminQueueLayout
        testIdPrefix="admin-awaiting"
        onDecisionMade={() => {
          void load();
          void loadMarketQueue();
          void refreshCount();
        }}
        details={(rowId, onDecided) => {
          const row = state.rows.find(item => item.id === rowId);
          if (row === undefined) return null;
          return (
            <AwaitingDecisionScreen
              row={row}
              onDecided={onDecided}
              onStale={() => {
                setStaleNotice(true);
                void load();
                void refreshCount();
              }}
            />
          );
        }}
        list={({ selectedId, open }) => (
          <div className="admin-awaiting-list">
            {state.phase === "loading" ? (
              <p className="micro-route-loading" role="status">
                جارٍ تحميل ما ينتظرك…
              </p>
            ) : null}
            {/* الفلتر الوحيد فوق القائمة: الكل/السوق/التوصيل (أ.4). */}
            <div className="admin-awaiting-filter" role="group" aria-label="فلتر القسم">
              {SECTION_FILTERS.map(entry => (
                <button
                  key={entry.key}
                  type="button"
                  className="admin-awaiting-filter__option"
                  data-active={filter === entry.key}
                  data-testid={`admin-awaiting-filter-${entry.key}`}
                  onClick={() => setFilter(entry.key)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            {/* سطر العدد فوق القائمة (أ.4). */}
            <p className="admin-awaiting-count" data-testid="admin-awaiting-count">
              {filtered.length} عنصراً
            </p>
            {/* الفشل الجزئي: القائمة بالباقي وسطر القسم الفاشل وزر المحاولة (أ.4). */}
            {failedSectionList.length > 0 && state.phase === "ready"
              ? failedSectionList.map(section => (
                  <div
                    key={section}
                    className="admin-awaiting-failed"
                    data-testid="admin-awaiting-partial-failure"
                  >
                    <p>لم نتمكن من تحميل طوابير {AWAITING_SECTION_LABELS[section]}.</p>
                    <Button action="secondary" onClick={() => void load()}>
                      حاول مرة أخرى
                    </Button>
                  </div>
                ))
              : null}
            {state.phase === "ready" && filtered.length === 0 ? (
              <p className="admin-awaiting-empty" data-testid="admin-awaiting-empty">
                {filter === "all"
                  ? "لا توجد مهام بانتظارك."
                  : `لا شيء ينتظرك في ${AWAITING_SECTION_LABELS[filter]}.`}
              </p>
            ) : null}
            {AWAITING_CATEGORY_TITLES.map(({ category, title }) => {
              const rows = filtered.filter(row => row.category === category);
              if (rows.length === 0) return null;
              return (
                <div key={category} className="admin-awaiting-group" data-testid="admin-awaiting-group">
                  <p className="admin-awaiting-group__title">
                    {title} <span className="admin-awaiting-group__count">({rows.length})</span>
                  </p>
                  {rows.map(row => (
                    <AwaitingRowButton
                      key={row.id}
                      row={row}
                      selected={selectedId === row.id}
                      /* الموجة 8 (الخطوة 1): صفوف السوق تفتح تبويب الشاشة
                       * الجديدة مباشرة — قرارها انتقل إلى /admin/market
                       * (كعدّادات القسم نفسها). */
                      onOpen={() => {
                        const destination = marketRowDestination(row.type);
                        if (destination !== null) navigate(destination);
                        else open(row.id);
                      }}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        )}
      />
    </section>
  );
}
