/**
 * لوحة الإدارة — الخطوة 5 (أ.6): صفحة الشخص /admin/people/:id — النسخة
 * الأساسية من 7.4 بلا 360 كاملة:
 *
 *  - البيانات: الاسم، وإيميل Google، والهاتف، وتاريخ التسجيل، وحالة
 *    الحساب («نشط» أو «موقوف منذ {التاريخ}»).
 *  - الصفات وروابطها: صاحب مشروع (اسم كل مشروع ودوره ورابط «حجز التوصيل
 *    للمشروع» A-15)، وسائق («السائق {الرقم} · {الحالة}» ورابط «سجل
 *    السائق» A-06)، ومورد (حالته في السوق وقائمة إعلاناته — كل صف يفتح
 *    عرض الإعلان).
 *  - رابط «سجله» يفتح السجل مفلتراً بهذا الشخص (فلتر person الواحد).
 *  - الإيقاف بكل نطاقاته، بالتدفقات الموجودة وبسبب إلزامي
 *    (ADMIN_REASON_MIN = 3): «أوقف الحساب»/«أعد الحساب» (الهوية عبر نقاط
 *    /api/admin/panel القائمة)، و«أوقف السائق» (تدفق A-07 نفسه بشاشته)
 *    و«أعد السائق» (إعادة السائق القائمة بسببها)، و«أوقفه في السوق»/
 *    «أعده إلى السوق» (نقطة مراجعة السوق القائمة — منفصل عن إيقاف
 *    الحساب). وبعد كل قرار: الصفحة تتحدث والسطر في السجل من الخادم.
 *  - الحالات: حساب الإدارة: الاسم و«مدير» فقط (أ.6).
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import { formatLocalDate, formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, Notice } from "@/components/primitives";
import {
  ADMIN_LISTING_STATUS_LABELS,
  fetchAdminPerson,
  liftAdminIdentitySuspension,
  suspendAdminIdentity,
  suspendMarketVendor,
  type AdminPersonResponse,
} from "@/application/admin";
import { reactivateDeliveryDriver } from "@/application/delivery";

/** حد السبب الإداري الموحد (أ.14.4) — الخادم يتحقق منه. */
const REASON_MIN = 3;

type DecisionTarget = "identity" | "identity_lift" | "market" | "market_lift" | "driver_reactivate" | null;

function statusLabelOfDriver(status: string): string {
  if (status === "approved") return "نشط";
  if (status === "suspended_new") return "موقوف";
  if (status === "submitted" || status === "under_review") return "قيد المراجعة";
  return status;
}

function statusLabelOfSupplier(status: string): string {
  if (status === "active") return "فعّال";
  if (status === "suspended") return "موقوف";
  if (status === "draft" || status === "submitted") return "قيد الإعداد";
  return status;
}

export default function AdminPersonPage() {
  const params = useParams<{ identityId?: string }>();
  const identityId = params.identityId ?? "";
  const [, navigate] = useLocation();
  const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const [person, setPerson] = useState<AdminPersonResponse | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "refused" | "missing">("loading");
  const [sheet, setSheet] = useState<DecisionTarget>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    setPhase("loading");
    fetchAdminPerson(identityId)
      .then(body => {
        setPerson(body);
        setPhase("ready");
      })
      .catch(cause => {
        if (cause instanceof ApiError && cause.status === 403) setPhase("refused");
        else if (cause instanceof ApiError && cause.status === 404) setPhase("missing");
        else setPhase("error");
      });
  }, [identityId]);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    load();
  }, [sessionLoading, session.authenticated, session.isAdmin, load]);

  if (sessionLoading) {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ التحقق من صلاحية الإدارة…
      </div>
    );
  }

  if (sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-person-session-failed">
        <h1>الشخص</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مصرح. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
        <Button action="secondary" onClick={() => void refresh()}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  if (!session.authenticated || session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-person-refused">
        <h1>الشخص</h1>
        <Notice tone="error">هذه الشاشة لحساب الإدارة وحده.</Notice>
      </div>
    );
  }

  if (phase === "loading") {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ فتح صفحة الشخص…
      </div>
    );
  }

  if (phase === "missing") {
    return (
      <section className="admin-person-page" data-testid="admin-person-missing">
        <EmptyState title="لا يوجد شخص بهذا المعرّف." />
        <Button action="secondary" onClick={() => navigate("/admin")}>
          ارجع إلى بانتظارك
        </Button>
      </section>
    );
  }

  if (phase === "refused") {
    return (
      <div className="micro-page-pad" data-testid="admin-person-refused">
        <h1>الشخص</h1>
        <Notice tone="error">حسابك لا يملك صلاحية الإدارة.</Notice>
      </div>
    );
  }

  if (phase === "error" || person === null) {
    return (
      <section className="admin-person-page" data-testid="admin-person-error">
        <EmptyState title="تعذر فتح صفحة الشخص الآن." />
        <Button action="secondary" onClick={load}>
          أعد المحاولة
        </Button>
      </section>
    );
  }

  /* حساب الإدارة: الاسم و«مدير» فقط (أ.6 الحالات). */
  if (person.isAdmin === true) {
    return (
      <section className="admin-person-page" data-testid="admin-person-admin">
        <div className="micro-page-heading">
          <span className="micro-overline">لوحة الإدارة</span>
          <h1>{person.displayName ?? "الإدارة"}</h1>
          <p>مدير</p>
        </div>
      </section>
    );
  }

  const identity = person.identity!;
  const driver = person.driver ?? null;
  const supplier = person.supplier ?? null;
  const projects = person.projects ?? [];
  const listings = person.listings ?? [];

  const closeSheet = () => {
    setSheet(null);
    setReason("");
    setError(null);
  };

  /* كل قرار: التدفق القائم نفسه بسبب إلزامي، ثم تحديث الصفحة (أ.6). */
  const runDecision = async (target: DecisionTarget) => {
    if (target === null) return;
    setBusy(true);
    setError(null);
    try {
      if (target === "identity") await suspendAdminIdentity(identity.identityId, reason.trim());
      if (target === "identity_lift") await liftAdminIdentitySuspension(identity.identityId, reason.trim());
      if (target === "market") await suspendMarketVendor(supplier!.profileId, "suspend", reason.trim());
      if (target === "market_lift")
        await suspendMarketVendor(supplier!.profileId, "unsuspend", reason.trim());
      if (target === "driver_reactivate") await reactivateDeliveryDriver(driver!.profileId, reason.trim());
      setDone("سُجل القرار بسببه في السجل.");
      closeSheet();
      load();
    } catch {
      setError("تعذر تسجيل القرار — أعد المحاولة.");
    } finally {
      setBusy(false);
    }
  };

  const sheetTitle: Record<Exclude<DecisionTarget, null>, string> = {
    identity: "أوقف الحساب",
    identity_lift: "أعد الحساب",
    market: "أوقفه في السوق",
    market_lift: "أعده إلى السوق",
    driver_reactivate: "أعد السائق",
  };

  return (
    <section className="admin-person-page" data-testid="admin-person-page">
      <div className="micro-page-heading">
        <span className="micro-overline">لوحة الإدارة</span>
        <h1>{identity.displayName}</h1>
      </div>
      {done !== null ? (
        <Notice tone="success" data-testid="admin-person-decided">
          {done}
        </Notice>
      ) : null}
      {error !== null && sheet === null ? <Notice tone="error">{error}</Notice> : null}

      {/* البيانات (أ.6): الاسم والإيميل والهاتف وتاريخ التسجيل وحالة الحساب. */}
      <section className="admin-person-facts" data-testid="admin-person-facts">
        <dl>
          <div>
            <dt>الاسم</dt>
            <dd>{identity.displayName}</dd>
          </div>
          <div>
            <dt>إيميل Google</dt>
            <dd>
              <bdi dir="ltr">{identity.email}</bdi>
            </dd>
          </div>
          <div>
            <dt>الهاتف</dt>
            <dd>
              <bdi dir="ltr">{identity.phone ?? "—"}</bdi>
            </dd>
          </div>
          <div>
            <dt>تاريخ التسجيل</dt>
            <dd>{formatLocalDate(new Date(identity.createdAt).toISOString()) ?? "—"}</dd>
          </div>
          <div>
            <dt>حالة الحساب</dt>
            <dd data-testid="admin-person-account-status" data-suspended={identity.suspended}>
              {identity.suspended
                ? `موقوف منذ ${formatLocalDate(new Date(identity.suspendedAt ?? identity.createdAt).toISOString()) ?? "—"}`
                : "نشط"}
            </dd>
          </div>
        </dl>
        <div className="admin-person-actions">
          {/* رابط «سجله» (أ.6/أ.7): السجل مفلتراً بهذا الشخص. */}
          <Button
            action="secondary"
            data-testid="admin-person-log"
            onClick={() => navigate(`/admin/audit?person=${encodeURIComponent(identity.identityId)}`)}
          >
            سجله
          </Button>
          {identity.suspended ? (
            <Button
              action="save"
              data-testid="admin-person-lift-open"
              onClick={() => setSheet("identity_lift")}
            >
              أعد الحساب
            </Button>
          ) : (
            <Button
              action="destructive"
              data-testid="admin-person-suspend-open"
              onClick={() => setSheet("identity")}
            >
              أوقف الحساب
            </Button>
          )}
        </div>
      </section>

      {/* صاحب مشروع أو عضو: اسم كل مشروع ودوره فيه ورابط «حجز التوصيل للمشروع» (A-15). */}
      {projects.length > 0 ? (
        <section className="admin-person-projects" data-testid="admin-person-projects">
          <h2>المشاريع</h2>
          <ul>
            {projects.map(project => (
              <li key={project.id} data-testid="admin-person-project">
                <span>
                  {project.name} · صاحب المشروع
                  {project.deliverySuspended ? " · حجز التوصيل موقوف" : ""}
                </span>
                <Button
                  action="secondary"
                  data-testid="admin-person-project-link"
                  onClick={() => navigate(`/admin/delivery/projects/${project.id}`)}
                >
                  حجز التوصيل للمشروع
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* سائق: «السائق 1042 · {الحالة}» ورابط «سجل السائق» (A-06). */}
      {driver !== null ? (
        <section className="admin-person-driver" data-testid="admin-person-driver">
          <h2>السائق</h2>
          <p data-testid="admin-person-driver-line">
            السائق {driver.driverNo ?? "—"} · {statusLabelOfDriver(driver.status)}
          </p>
          <div className="admin-person-actions">
            <Button
              action="secondary"
              data-testid="admin-person-driver-log"
              onClick={() => navigate(`/admin/delivery/drivers/${driver.profileId}`)}
            >
              سجل السائق
            </Button>
            {driver.status === "suspended_new" ? (
              <Button
                action="save"
                data-testid="admin-person-driver-reactivate-open"
                onClick={() => setSheet("driver_reactivate")}
              >
                أعد السائق
              </Button>
            ) : (
              /* «أوقف السائق»: تدفق A-07 نفسه بشاشته (فحص الأثر والتأكيد
               * على خطوتين هناك — لا يُعاد بناؤه هنا). */
              <Button
                action="destructive"
                data-testid="admin-person-driver-suspend-open"
                onClick={() => navigate(`/admin/delivery/drivers/${driver.profileId}/suspend`)}
              >
                أوقف السائق
              </Button>
            )}
          </div>
        </section>
      ) : null}

      {/* مورد: حالته في السوق وقائمة إعلاناته (كل صف يفتح عرض الإعلان). */}
      {supplier !== null ? (
        <section className="admin-person-supplier" data-testid="admin-person-supplier">
          <h2>السوق</h2>
          <p data-testid="admin-person-supplier-status">المورد · {statusLabelOfSupplier(supplier.status)}</p>
          <div className="admin-person-actions">
            {supplier.status === "suspended" ? (
              <Button
                action="save"
                data-testid="admin-person-market-lift-open"
                onClick={() => setSheet("market_lift")}
              >
                أعده إلى السوق
              </Button>
            ) : (
              <Button
                action="destructive"
                data-testid="admin-person-market-suspend-open"
                onClick={() => setSheet("market")}
              >
                أوقفه في السوق
              </Button>
            )}
          </div>
          {listings.length > 0 ? (
            <ul className="admin-person-listings" data-testid="admin-person-listings">
              {listings.map(listing => (
                <li key={listing.id}>
                  <button
                    type="button"
                    data-testid="admin-person-listing-row"
                    onClick={() => navigate(`/admin/market/review/listing/${listing.id}`)}
                  >
                    <span className="admin-person-listing-title">{listing.title}</span>
                    <span className="admin-person-listing-id">
                      <bdi dir="ltr">{listing.id}</bdi>
                    </span>
                    <span className="admin-person-listing-status">
                      {ADMIN_LISTING_STATUS_LABELS[listing.status] ?? listing.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="admin-person-empty">لا إعلانات له.</p>
          )}
        </section>
      ) : null}

      {/* ورقة السبب (أ.6): السبب إلزامي (3 أحرف) — لا زر قرار قبلها. */}
      {sheet !== null ? (
        <section
          className="admin-person-sheet"
          role="alertdialog"
          aria-label={sheetTitle[sheet]}
          data-testid="admin-person-sheet"
        >
          <h2>{sheetTitle[sheet]}</h2>
          <label className="micro-field">
            <span className="micro-field-label">السبب (إلزامي)</span>
            <textarea
              rows={3}
              maxLength={300}
              data-testid="admin-person-reason"
              value={reason}
              onChange={event => setReason(event.target.value)}
            />
          </label>
          {reason.trim().length === 0 ? <p className="admin-person-hint">اكتب السبب.</p> : null}
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <div className="admin-person-actions">
            <Button
              action="destructive"
              loading={busy}
              disabled={reason.trim().length < REASON_MIN}
              data-testid="admin-person-confirm"
              onClick={() => void runDecision(sheet)}
            >
              {sheetTitle[sheet]}
            </Button>
            <Button action="secondary" onClick={closeSheet}>
              تراجع
            </Button>
          </div>
        </section>
      ) : null}
      <p className="micro-admin-note">كل قرار هنا يسجل سطره في السجل بفاعله وسببه.</p>
    </section>
  );
}
