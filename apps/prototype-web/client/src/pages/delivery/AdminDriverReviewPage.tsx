/**
 * A-03 «مراجعة تقديم سائق» (خطة التسليم 3أ — المواصفة §10/A-03): تنبيه
 * التكرار أولاً (سطر لكل تكرار برقم السائق الآخر وحالته)، ثم معاد
 * التقديم (سبب الرفض السابق + ما تغيّر)، والصورة، والمعلومات (مع
 * «اتصل»)، والوثائق (مقبولة/مرفوضة + تاريخ انتهاء إلزامي للقبول)،
 * والأسعار والخطوط واليوم الكامل للقراءة، ثم «اقبل السائق» و«ارفض».
 *
 * القبول معطّل حتى تكون كل الوثائق «مقبولة» ولها تواريخ، ومعه مربع
 * «اتصلت به على {الهاتف} وتأكدت منه» قبل التأكيد. الرفض: سبب إلزامي
 * يصل للسائق حرفيًا + «ماذا يجب أن يصحّح؟» (خطوات D-02 يفتح عليها).
 */
import { useEffect, useMemo, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation, useParams } from "wouter";
import { ApiError } from "@/application/network";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { ContactBar } from "@/components/delivery/ContactBar";
import { t, tf } from "@/application/delivery/strings";
import { adminDeliveryMoneyText } from "@/components/delivery/Money";
import {
  acceptDeliveryApplication,
  fetchDeliveryApplication,
  rejectDeliveryApplication,
  vehicleTypeLabel,
  relativeSince,
  type AdminApplicationDetail,
  type DriverDuplicateDto,
} from "@/application/delivery";
import type { DeliveryStringKey } from "@/application/delivery/strings";

const FIX_STEPS: { step: number; labelKey: DeliveryStringKey }[] = [
  { step: 1, labelKey: "d02.s1.title" },
  { step: 2, labelKey: "d02.s2.title" },
  { step: 3, labelKey: "d02.s3.title" },
  { step: 4, labelKey: "d02.s4.title" },
  { step: 5, labelKey: "d02.s5.title" },
  { step: 6, labelKey: "d02.s6.title" },
];

function statusWord(status: DriverDuplicateDto["status"]): string {
  switch (status) {
    case "approved":
      return t("adm.status_approved");
    case "rejected":
      return t("adm.status_rejected");
    case "suspended_new":
      return t("adm.status_suspended");
    default:
      return t("adm.status_in_review");
  }
}

function dupLine(duplicate: DriverDuplicateDto): string {
  const key: DeliveryStringKey =
    duplicate.kind === "national_id_no"
      ? "a03.dup_national"
      : duplicate.kind === "phone"
        ? "a03.dup_phone"
        : "a03.dup_plate";
  return tf(key, { الرقم: duplicate.driverNo ?? 0, الحالة: statusWord(duplicate.status) });
}

export function AdminDriverReviewPage({
  id: idProp,
  embedded = false,
  onDecided,
  onStale,
}: {
  /** وضع التضمين (أ.3/الخطوة 4): المعرّف كخاصية من «بانتظارك» بدل المسار. */
  id?: string;
  embedded?: boolean;
  /** بعد قرار: تُحدّث قائمة «بانتظارك» (وعلى الهاتف يعود إليها). */
  onDecided?: () => void;
  /** قرار على عنصر لم يعد ينتظر (409): رسالة الصدق وتحديث القائمة (أ.5). */
  onStale?: () => void;
} = {}) {
  const params = useParams<{ id?: string }>();
  const driverProfileId = idProp ?? params.id ?? "";
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [detail, setDetail] = useState<AdminApplicationDetail | null>(null);
  const [decisions, setDecisions] = useState<Record<string, { accepted: boolean; expiresAt: string }>>({});
  const [confirmSheet, setConfirmSheet] = useState(false);
  const [phoneConfirmed, setPhoneConfirmed] = useState(false);
  const [rejectSheet, setRejectSheet] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [fixSteps, setFixSteps] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryApplication(driverProfileId)
      .then(result => {
        if (cancelled) return;
        setDetail(result);
        const initial: Record<string, { accepted: boolean; expiresAt: string }> = {};
        for (const doc of result.evidence) initial[doc.id] = { accepted: false, expiresAt: "" };
        setDecisions(initial);
        setPhase("ready");
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [driverProfileId]);

  const allDocsAccepted = useMemo(
    () =>
      detail !== null &&
      detail.evidence.length > 0 &&
      detail.evidence.every(
        doc => decisions[doc.id]?.accepted === true && (decisions[doc.id]?.expiresAt ?? "") !== "",
      ),
    [detail, decisions],
  );

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (phase === "loading") {
    return <DeliveryLoadingState />;
  }
  if (phase === "error" || detail === null) {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const accept = async () => {
    if (!phoneConfirmed) return;
    setBusy(true);
    setError(null);
    try {
      const evidence = detail.evidence.map(doc => ({
        evidenceId: doc.id,
        accepted: decisions[doc.id]?.accepted === true,
        expiresAt:
          decisions[doc.id]?.expiresAt === "" || decisions[doc.id]?.expiresAt === undefined
            ? null
            : new Date(decisions[doc.id].expiresAt).getTime(),
      }));
      await acceptDeliveryApplication(driverProfileId, evidence);
      /* لوحة الإدارة (أ.3/الخطوة 4): الوضع المضمّن لا ينتقل خارج الشاشة —
       * القرار يُخبر «بانتظارك» فتتحدث قائمتها ويعود إليها على الهاتف. */
      if (embedded) onDecided?.();
      else navigate("/admin/delivery/requests");
    } catch (cause) {
      if (embedded && cause instanceof ApiError && cause.status === 409) onStale?.();
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (rejectReason.trim().length < 3) {
      setError(t("verr.generic"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rejectDeliveryApplication(driverProfileId, rejectReason.trim(), fixSteps);
      if (embedded) onDecided?.();
      else navigate("/admin/delivery/requests");
    } catch (cause) {
      if (embedded && cause instanceof ApiError && cause.status === 409) onStale?.();
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="micro-dl-page" data-testid="a03-review">
      <h1 className="micro-dl-page-title">{detail.displayName}</h1>
      <p className="micro-dl-caption">{tf("adm.driver_no", { الرقم: detail.driverNo })}</p>
      {detail.duplicates.length > 0 ? (
        <Notice tone="error" data-testid="a03-duplicates">
          {detail.duplicates.map(duplicate => (
            <span key={`${duplicate.kind}-${duplicate.driverNo}`} className="micro-dl-block">
              {dupLine(duplicate)}
            </span>
          ))}
        </Notice>
      ) : null}
      {detail.resubmitted && detail.previousRejectReason !== null ? (
        <Notice tone="info" data-testid="a03-prev-reject">
          {tf("a03.prev_reject", { السبب: detail.previousRejectReason })}
          <span className="micro-dl-block">
            {tf("a03.changed_list", { الحقول: detail.changedFields.join("، ") })}
          </span>
        </Notice>
      ) : null}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("a03.info_section")}</h2>
        <dl className="micro-dl-kv">
          <div>
            <dt>{t("d13.name")}</dt>
            <dd>{detail.displayName}</dd>
          </div>
          <div>
            <dt>{t("d13.phone")}</dt>
            <dd>
              <ContactBar phone={detail.phone} channels="call" />
            </dd>
          </div>
          <div>
            <dt>{t("d02.s1.national_label")}</dt>
            <dd>{detail.nationalIdNo}</dd>
          </div>
          <div>
            <dt>{t("d02.s4.area_label")}</dt>
            <dd>{detail.homeArea}</dd>
          </div>
          <div>
            <dt>{t("d02.s4.serve_label")}</dt>
            <dd>{detail.servingGovernorates.join("، ")}</dd>
          </div>
          <div>
            <dt>{t("d13.vehicle_type")}</dt>
            <dd>{vehicleTypeLabel(detail.vehicleType)}</dd>
          </div>
          <div>
            <dt>{t("d13.plate")}</dt>
            <dd>{detail.plateNo}</dd>
          </div>
        </dl>
      </section>

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("a03.documents_section")}</h2>
        {detail.evidence.map(doc => (
          <div key={doc.id} className="micro-dl-doc-row" data-testid={`a03-doc-${doc.category}`}>
            <span className="micro-dl-body-strong">{doc.category}</span>
            <div role="radiogroup" aria-label={doc.category} className="micro-dl-actions-row">
              <label>
                <input
                  type="radio"
                  name={`doc-${doc.id}`}
                  checked={decisions[doc.id]?.accepted === true}
                  onChange={() =>
                    setDecisions(previous => ({
                      ...previous,
                      [doc.id]: { accepted: true, expiresAt: previous[doc.id]?.expiresAt ?? "" },
                    }))
                  }
                />
                {t("a03.doc_accepted")}
              </label>
              <label>
                <input
                  type="radio"
                  name={`doc-${doc.id}`}
                  checked={decisions[doc.id]?.accepted !== true}
                  onChange={() =>
                    setDecisions(previous => ({ ...previous, [doc.id]: { accepted: false, expiresAt: "" } }))
                  }
                />
                {t("a03.doc_rejected")}
              </label>
            </div>
            {decisions[doc.id]?.accepted === true ? (
              <label className="micro-dl-field">
                <span>{t("a03.expiry")}</span>
                <input
                  type="date"
                  value={decisions[doc.id]?.expiresAt ?? ""}
                  onChange={event =>
                    setDecisions(previous => ({
                      ...previous,
                      [doc.id]: { accepted: true, expiresAt: event.target.value },
                    }))
                  }
                  data-testid={`a03-expiry-${doc.category}`}
                />
              </label>
            ) : null}
          </div>
        ))}
        {!allDocsAccepted ? <p className="micro-dl-caption">{t("a03.review_docs_first")}</p> : null}
      </section>

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("a03.read_section")}</h2>
        <ul className="micro-dl-plain-list">
          {detail.prices.map(price => (
            <li key={price.id}>
              {tf("route.pair", { من: price.fromGovernorate, إلى: price.toGovernorate })} —{" "}
              {/* ق6 (27/12/2026): كان يعرض الوحدات الدنيا الخام كأنها دنانير —
               * الآن ثلاث منازل ومع «د» كسائر أسعار السائق. */}
              {adminDeliveryMoneyText(price.priceMinor, "detailed")}
            </li>
          ))}
          {detail.routes.map(route => (
            <li key={route.id}>
              {tf("route.pair", { من: route.fromGovernorate, إلى: route.toGovernorates.join("، ") })} —{" "}
              {route.pickupTime} ({route.days.join("، ")})
            </li>
          ))}
          {detail.fullDayEnabled ? <li>{t("d02.s7.title")}</li> : null}
        </ul>
      </section>

      <div className="micro-dl-actionbar">
        <Button action="secondary" block onClick={() => setRejectSheet(true)} data-testid="a03-reject-open">
          {t("a03.reject")}
        </Button>
        <Button
          block
          disabled={!allDocsAccepted}
          onClick={() => setConfirmSheet(true)}
          data-testid="a03-accept-open"
        >
          {t("a03.accept")}
        </Button>
      </div>
      <p className="micro-dl-caption">
        {tf("a02.since", { المدة: relativeSince(detail.submittedAt, Date.now()) })}
      </p>

      {confirmSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="a03-accept-sheet">
          <h2 className="micro-dl-section-title">{tf("a03.confirm_title", { الاسم: detail.displayName })}</h2>
          <label className="micro-dl-field">
            <input
              type="checkbox"
              checked={phoneConfirmed}
              onChange={event => setPhoneConfirmed(event.target.checked)}
              data-testid="a03-phone-confirmed"
            />
            <span>{tf("a03.phone_confirmed", { الهاتف: detail.phone })}</span>
          </label>
          <Button
            block
            disabled={!phoneConfirmed}
            loading={busy}
            onClick={() => void accept()}
            data-testid="a03-accept"
          >
            {t("a03.accept")}
          </Button>
        </div>
      ) : null}

      {rejectSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="a03-reject-sheet">
          <h2 className="micro-dl-section-title">{t("a03.reject_title")}</h2>
          <label className="micro-dl-field">
            <textarea
              value={rejectReason}
              onChange={event => setRejectReason(event.target.value)}
              maxLength={300}
              data-testid="a03-reject-reason"
            />
            <span className="micro-dl-caption">{t("a03.reject_reason_hint")}</span>
          </label>
          <p className="micro-dl-body-strong">{t("a03.fix_what")}</p>
          {FIX_STEPS.map(step => (
            <label key={step.step} className="micro-dl-field">
              <input
                type="checkbox"
                checked={fixSteps.includes(step.step)}
                onChange={event =>
                  setFixSteps(previous =>
                    event.target.checked
                      ? [...previous, step.step]
                      : previous.filter(item => item !== step.step),
                  )
                }
              />
              <span>{t(step.labelKey)}</span>
            </label>
          ))}
          <Button
            action="destructive"
            block
            loading={busy}
            onClick={() => void reject()}
            data-testid="a03-reject-send"
          >
            {t("a03.reject_button")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default AdminDriverReviewPage;
