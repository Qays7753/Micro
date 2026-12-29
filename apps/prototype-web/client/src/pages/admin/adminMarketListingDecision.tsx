/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 2): شاشة قرار الإعلان في مراجعة السوق الجديدة — المعاينة
 * (الإعلان كما يراه المشتري من منشئ الموجة 3)، وبطاقة المورد (الاسم
 * والنوع والثقة والتوثيق وعدد إعلاناته المقبولة — §17.3 للإدارة وحدها)،
 * والرقمان مع وسم «رقم جديد لم يُتحقق» (§14.3) ومربع «تم التحقق
 * بالاتصال»، وأزرار القرار الثلاثة («اقبل» — معطل مع التلميح حين رقم
 * جديد بلا تحقق — و«يحتاج تعديلاً» + سبب إلزامي، و«رفض» + سبب إلزامي
 * 8.3)، وفي المنشورة «أوقف» + سبب و«أعد النشر» (أمر الخطوة 2).
 * idempotent: القرار على إعلان ليس في حالته المتوقعة 409 ← «هذا
 * العنصر لم يعد ينتظر قراراً.» وتحدث القائمة. لا Toast وكل نص من
 * الكتالوج.
 */
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/application/network";
import { t, tf } from "@/application/market/strings";
import type { MkStringKey } from "@/application/market/strings";
import {
  fetchAdminListingDetail,
  postAdminListingDecision,
  postAdminListingSuspend,
  postAdminListingUnsuspend,
  type AdminListingChange,
  type AdminListingDetail,
  type AdminListingPhone,
} from "@/application/admin";
import { Button, Field, Notice } from "@/components/primitives";
import { vendorTypeLabel } from "@/components/market";
import { AdminMarketListingPreview } from "./adminMarketListingPreview";
import type { AdminListingsSubTab } from "./adminMarketListingsTab";

type Phase = "loading" | "ready" | "error" | "missing";

/** أفعال القرار الخمسة — «تم» داخل الزر بعد نجاح أحدها (0.7). */
type DecisionKind = "accept" | "needs_edit" | "reject" | "suspend" | "republish";

/** تسمية حقل تغيير من كتالوج الموجة 7 (سوق-12) — فشل مغلق على المجهول. */
const CHANGE_FIELD_KEYS: Record<string, MkStringKey> = {
  title: "mk.adm.change_title",
  description: "mk.adm.change_description",
  price: "mk.adm.change_price",
  unit: "mk.adm.change_unit",
  min_qty: "mk.adm.change_min_qty",
  contact_phone: "mk.adm.change_contact_phone",
  whatsapp_phone: "mk.adm.change_whatsapp_phone",
  gallery: "mk.adm.change_gallery",
  tiers: "mk.adm.change_tiers",
  options: "mk.adm.change_options",
  properties: "mk.adm.change_properties",
};

/** قائمة تغييرات النسخة المعلّقة (سوق-12) — فوق المعاينة: «{الحقل}: {القديم} ← {الجديد}». */
function AdminListingChanges({ changes }: { changes: AdminListingChange[] }) {
  return (
    <div className="admin-market-changes" data-testid="admin-market-changes">
      <p className="admin-market-changes__title">{t("mk.adm.changes_title")}</p>
      <ul className="admin-market-changes__list">
        {changes.map(change => {
          const key = CHANGE_FIELD_KEYS[change.field];
          if (key === undefined) {
            throw new Error(`Unknown admin listing change field: ${change.field}`);
          }
          return (
            <li
              key={change.field}
              className="admin-market-changes__row"
              data-testid="admin-market-change-row"
            >
              {tf("mk.adm.change_row", {
                الحقل: t(key),
                القديم: change.before ?? t("mk.adm.change_empty"),
                الجديد: change.after ?? t("mk.adm.change_empty"),
              })}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** الرقم مع وسمه (§14.3) — الرقم الجديد غير المحقق يمنع القبول. */
function PhoneRow({ phone, label }: { phone: AdminListingPhone; label: string }) {
  return (
    <p
      className="admin-market-phone"
      data-new-unverified={phone.newUnverified}
      data-testid="admin-market-phone"
    >
      <span className="admin-market-phone__label">{label}</span>
      <bdi dir="ltr" className="admin-market-phone__number">
        {phone.phone}
      </bdi>
      {phone.newUnverified ? (
        <span className="admin-market-phone__tag" data-testid="admin-market-phone-new">
          {t("mk.adm.phone_new")}
        </span>
      ) : null}
    </p>
  );
}

/** بطاقة المورد في شاشة القرار — للإدارة وحدها (§17.3). */
function VendorCard({ detail }: { detail: AdminListingDetail }) {
  const vendor = detail.vendor;
  const verificationKey =
    vendor.verifiedStatus === "none" || vendor.verifiedStatus === "pending"
      ? `mk.adm.vf_state_${vendor.verifiedStatus}`
      : vendor.verifiedStatus === "verified"
        ? "mk.adm.vf_state_verified"
        : "mk.adm.vf_state_rejected";
  return (
    <div className="admin-market-vendor" data-testid="admin-market-vendor">
      <p className="admin-market-vendor__title">{t("mk.adm.vendor_card")}</p>
      <dl className="admin-market-vendor__list">
        <div>
          <dt>{t("mk.adm.vendor_name")}</dt>
          <dd>{vendor.displayName}</dd>
        </div>
        <div>
          <dt>{t("mk.adm.vendor_type")}</dt>
          <dd>{vendorTypeLabel(vendor.vendorType)}</dd>
        </div>
        <div>
          <dt>{t("mk.adm.vendor_trust")}</dt>
          <dd data-testid="admin-market-vendor-trust">
            {vendor.trustLevel === "trusted" ? t("mk.adm.trust_trusted") : t("mk.adm.trust_new")}
          </dd>
        </div>
        <div>
          <dt>{t("mk.adm.vendor_verification")}</dt>
          <dd>{t(verificationKey as "mk.adm.vf_state_none")}</dd>
        </div>
        <div>
          <dt>{t("mk.adm.vendor_accepted_count")}</dt>
          <dd>{vendor.acceptedListings}</dd>
        </div>
      </dl>
    </div>
  );
}

/** شاشة قرار الإعلان الواحدة — تُعرض في جانب التفاصيل (D-010). */
export function AdminMarketListingDecision({
  listingId,
  subTab,
  onDecided,
}: {
  listingId: string;
  subTab: AdminListingsSubTab;
  onDecided: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [detail, setDetail] = useState<AdminListingDetail | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [busy, setBusy] = useState<DecisionKind | null>(null);
  const [done, setDone] = useState<DecisionKind | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(() => {
    setPhase("loading");
    setDone(null);
    fetchAdminListingDetail(listingId)
      .then(result => {
        setDetail(result);
        setPhase("ready");
      })
      .catch(cause => {
        if (cause instanceof ApiError && cause.status === 404) setPhase("missing");
        else setPhase("error");
      });
  }, [listingId]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasNewPhone =
    detail?.contactPhone?.newUnverified === true || detail?.whatsappPhone?.newUnverified === true;
  const acceptDisabled = hasNewPhone === true && !phoneVerified;

  /** التنفيذ الموحد للقرارات — السبب إلزامي لغير القبول (8.3). */
  const run = async (kind: DecisionKind, requireReason: boolean) => {
    const trimmed = reason.trim();
    if (requireReason && trimmed === "") {
      setReasonError(true);
      return;
    }
    setBusy(kind);
    setFailed(null);
    try {
      /* سوق-21 (أمر market-part1): القرار يرسل نضارة الصف (updated_at من
       * تفاصيل المراجعة) — تغيّر الإعلان تحت الطلب يفشل القرار 409. */
      const freshness = detail === null ? null : detail.submittedAt;
      if (kind === "accept") {
        await postAdminListingDecision(listingId, {
          decision: "accept",
          phoneVerified,
          updatedAt: freshness,
        });
      } else if (kind === "needs_edit" || kind === "reject") {
        await postAdminListingDecision(listingId, {
          decision: kind,
          reason: trimmed,
          updatedAt: freshness,
        });
      } else if (kind === "suspend") {
        await postAdminListingSuspend(listingId, trimmed);
      } else {
        await postAdminListingUnsuspend(listingId);
      }
      setDone(kind);
      onDecided();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        /* سوق-21: الإعلان تغيّر تحت القرار — إعادة تحميل ورساء المراجعة
         * من جديد، لا «لم يعد ينتظر قراراً» العام. */
        if ((cause.details as { reason?: string } | null)?.reason === "listing_changed") {
          setFailed(t("mk.adm.changed"));
          load();
        } else {
          setFailed(t("mk.adm.stale"));
          onDecided();
        }
      } else if (cause instanceof ApiError) {
        /* خطأ السيرفر يبقي رسالته كما هي (ص11: باقي الأخطاء كما اليوم). */
        setFailed(t("mk.adm.error"));
      } else {
        /* ص11 (أمر 29/12/2026): فشل الشبكة في قرار الإعلان — رسالة الانقطاع
         * الصادقة «أنت غير متصل. لم يُحفظ شيء.» لا «تعذر التحميل الآن»
         * التي توحي بقراءة لا بقرار. */
        setFailed(t("mk.adm.offline"));
      }
    } finally {
      setBusy(null);
    }
  };

  if (phase === "loading") {
    return (
      <p className="micro-route-loading" role="status">
        {t("mk.adm.loading")}
      </p>
    );
  }
  if (phase === "error" || phase === "missing" || detail === null) {
    return (
      <div className="admin-market-error">
        <Notice tone="error">{t("mk.adm.error")}</Notice>
        <Button action="secondary" onClick={() => void load()}>
          {t("mk.adm.retry")}
        </Button>
      </div>
    );
  }

  return (
    <div className="admin-market-decision" data-testid="admin-market-listing-decision">
      {Array.isArray(detail.changes) && detail.changes.length > 0 ? (
        <AdminListingChanges changes={detail.changes} />
      ) : null}
      <AdminMarketListingPreview d={detail.listing} />
      <VendorCard detail={detail} />
      {detail.contactPhone !== null ? (
        <PhoneRow phone={detail.contactPhone} label={t("mk.adm.phone_contact")} />
      ) : null}
      {detail.whatsappPhone !== null ? (
        <PhoneRow phone={detail.whatsappPhone} label={t("mk.adm.phone_whatsapp")} />
      ) : null}
      {failed !== null ? (
        <Notice tone="error" data-testid="admin-market-decision-error">
          {failed}
        </Notice>
      ) : null}
      {/* السبب إلزامي لغير القبول وللإيقاف (8.3 — قائمة الإدارة أو نص حر).
       * سوق-23 (أمر market-part1): الحقل فوق أزرار القرار لا تحتها. */}
      <Field
        label={t("mk.adm.reason_label")}
        error={reasonError ? t("mk.adm.reason_required") : undefined}
        controlId="admin-market-reason"
        className="admin-market-reason"
      >
        <textarea
          id="admin-market-reason"
          className="admin-market-reason__input"
          rows={2}
          value={reason}
          onChange={event => {
            setReason(event.target.value);
            setReasonError(false);
          }}
          data-testid="admin-market-reason-input"
        />
      </Field>
      {subTab !== "published" ? (
        <div className="admin-market-actions" data-testid="admin-market-listing-actions">
          {hasNewPhone ? (
            <label className="admin-market-phone-confirm">
              <input
                type="checkbox"
                checked={phoneVerified}
                onChange={event => setPhoneVerified(event.target.checked)}
                data-testid="admin-market-phone-confirm"
              />
              {t("mk.adm.phone_confirm")}
            </label>
          ) : null}
          {acceptDisabled ? (
            <p className="admin-market-hint" data-testid="admin-market-accept-hint">
              {t("mk.adm.accept_hint")}
            </p>
          ) : null}
          <Button
            action="commit"
            disabled={acceptDisabled || busy !== null || done !== null}
            onClick={() => void run("accept", false)}
            data-testid="admin-market-accept"
          >
            {done === "accept" ? t("mk.adm.done") : t("mk.adm.accept")}
          </Button>
          <Button
            action="secondary"
            disabled={busy !== null || done !== null}
            onClick={() => void run("needs_edit", true)}
            data-testid="admin-market-needs-edit"
          >
            {done === "needs_edit" ? t("mk.adm.done") : t("mk.adm.needs_edit")}
          </Button>
          <Button
            action="secondary"
            disabled={busy !== null || done !== null}
            onClick={() => void run("reject", true)}
            data-testid="admin-market-reject"
          >
            {done === "reject" ? t("mk.adm.done") : t("mk.adm.reject")}
          </Button>
        </div>
      ) : (
        <div className="admin-market-actions" data-testid="admin-market-published-actions">
          {/* سوق-17 (أمر market-part1): زر «أوقف» للظاهر وموقوف المورد
           * والمخفي، وزر الإعادة للموقوف إدارياً فقط — كانا يظهران معاً. */}
          {detail.status !== "admin_suspended" ? (
            <Button
              action="secondary"
              disabled={busy !== null || done !== null}
              onClick={() => void run("suspend", true)}
              data-testid="admin-market-suspend"
            >
              {done === "suspend" ? t("mk.adm.done") : t("mk.adm.suspend")}
            </Button>
          ) : (
            <Button
              action="secondary"
              disabled={busy !== null || done !== null}
              onClick={() => void run("republish", false)}
              data-testid="admin-market-republish"
            >
              {done === "republish" ? t("mk.adm.done") : t("mk.adm.republish")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
