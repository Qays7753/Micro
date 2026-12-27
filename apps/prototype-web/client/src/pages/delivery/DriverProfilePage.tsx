/**
 * D-13 «ملفي» (خطة التسليم 3أ — المواصفة §9/D-13): واجهة السائق الرئيسية
 * بعد القبول — رأس الملف (الصورة والاسم و«السائق 1042» وشارة «مقبول»)،
 * وزرّا «شارك ملفي» و«اعرض ملفي»، ومفتاح «أستقبل الطلبات» (إطفاؤه بورقة
 * تأكيد: يختفي من الدليل)، وخطوطه الثابتة (مع «أخرج هذا الأسبوع» الذي
 * يعود وحده يوم السبت)، وأسعاره (أول 3 + رابط الكل → D-14)، وأين يعمل
 * (عدّل فوري)، ويوم كامل، ومعلوماته (تعديلها يذهب للإدارة → D-16)،
 * والإشعارات. الأقسام الفورية تحفظ مباشرة و«يُطبَّق التعديل على الطلبات
 * الجديدة فقط».
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { DELIVERY_GOVERNORATES, shareDriverProfile } from "@/application/delivery";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { minorToDinars } from "./DriverApplicationPage";
import {
  fetchDeliveryDriverState,
  saveDeliveryWorkArea,
  saveDeliveryFullDay,
  setDeliveryAcceptingNew,
  setDeliveryRouteWeek,
  type DriverStateView,
} from "@/application/delivery";

type AreaSheet = null | { homeGovernorate: string; homeArea: string; serving: string[] };

export function DriverProfilePage() {
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [view, setView] = useState<DriverStateView | null>(null);
  const [acceptSheet, setAcceptSheet] = useState(false);
  const [areaSheet, setAreaSheet] = useState<AreaSheet>(null);
  const [fullDayEnabled, setFullDayEnabled] = useState(false);
  const [fullDayPrice, setFullDayPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* 6.2 (SYS-43): تأكيد النسخ الاحتياطي أو الفشل الصادق لمشاركة الملف —
   * الإلغاء والنجاح في قائمة الجهاز بلا رسالة (النظام أعلنها بنفسه). */
  const [shareNote, setShareNote] = useState<"copied" | "failed" | null>(null);

  const reload = () => {
    setPhase("loading");
    fetchDeliveryDriverState()
      .then(result => {
        setView(result);
        setFullDayEnabled(result.profile.fullDayEnabled);
        setFullDayPrice(
          result.profile.fullDayPriceMinor === null ? "" : minorToDinars(result.profile.fullDayPriceMinor),
        );
        setPhase("ready");
      })
      .catch(() => setPhase("error"));
  };

  useEffect(reload, []);

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (phase === "loading") {
    return <DeliveryLoadingState />;
  }
  if (
    phase === "error" ||
    view === null ||
    view.application === null ||
    view.application.status !== "approved"
  ) {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const toggleAccepting = async (next: boolean) => {
    if (!next) {
      setAcceptSheet(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setDeliveryAcceptingNew(true);
      reload();
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const confirmStopAccepting = async () => {
    setBusy(true);
    setError(null);
    try {
      await setDeliveryAcceptingNew(false);
      setAcceptSheet(false);
      reload();
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const toggleRouteWeek = async (routeId: string, paused: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await setDeliveryRouteWeek(routeId, paused);
      reload();
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const saveArea = async () => {
    if (areaSheet === null) return;
    setBusy(true);
    setError(null);
    try {
      await saveDeliveryWorkArea({
        homeGovernorate: areaSheet.homeGovernorate,
        homeArea: areaSheet.homeArea,
        servingGovernorates: areaSheet.serving,
      });
      setAreaSheet(null);
      reload();
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const saveFullDay = async () => {
    setBusy(true);
    setError(null);
    try {
      const { dinarsToMinor } = await import("./DriverApplicationPage");
      const minor = fullDayEnabled ? dinarsToMinor(fullDayPrice) : null;
      await saveDeliveryFullDay(fullDayEnabled, minor);
      reload();
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const evidenceExpiresIn = (
    expiresAt: number | null,
    now: number,
  ): { text: string; tone: "waiting" | "problem" } | null => {
    if (expiresAt === null) return null;
    const days = Math.ceil((expiresAt - now) / 86_400_000);
    if (days < 0) return { text: t("d13.doc_expired"), tone: "problem" };
    if (days <= 30) return { text: tf("d13.doc_expires_in", { N: days }), tone: "waiting" };
    return null;
  };
  const now = Date.now();
  /* بعد حاجز الحالة: الرقم ثابت محلي — تضييق TS لا يعبر closures على الخاصائص. */
  const driverNo = view.application.driverNo ?? 0;

  const prices = view.prices.slice(0, 3);

  return (
    <section className="micro-dl-page" data-testid="d13-profile">
      <header className="micro-dl-profile-head">
        <span className="micro-dl-body-strong">{view.profile.displayName}</span>
        <span className="micro-dl-caption">
          {tf("d13.driver_no", { الرقم: view.application.driverNo ?? 0 })}
        </span>
        <span className="micro-dl-badge" data-tone="done">
          {t("d13.accepted")}
        </span>
      </header>
      <div className="micro-dl-actions-row">
        {/* 6.2 (SYS-43): مشاركة الجهاز لرابط الملف العام ‎/d/{الرقم} مع نسخ
         * احتياطي — لا تنقّل إلى الإشعارات؛ مركز الإشعارات لهدفه. */}
        <Button
          action="secondary"
          onClick={() => {
            setShareNote(null);
            void shareDriverProfile({
              driverNo,
              title: t("profile.share_sheet_title"),
            }).then(outcome => {
              if (outcome === "copied") setShareNote("copied");
              else if (outcome === "failed") setShareNote("failed");
            });
          }}
          data-testid="d13-share"
        >
          {t("d13.share")}
        </Button>
        <Button action="secondary" onClick={() => navigate("/v2/driver/prices")}>
          {t("d13.prices_section")}
        </Button>
      </div>
      {shareNote === "copied" ? <Notice tone="success">{t("profile.share_copied")}</Notice> : null}
      {shareNote === "failed" ? <Notice tone="error">{t("profile.share_failed")}</Notice> : null}
      <label className="micro-dl-toggle">
        <input
          type="checkbox"
          checked={view.profile.acceptingNew}
          onChange={event => void toggleAccepting(event.target.checked)}
          disabled={busy}
          data-testid="d13-accepting"
        />
        <span>
          <span className="micro-dl-body-strong">{t("d13.accepting_label")}</span>
          <span className="micro-dl-caption">
            {view.profile.acceptingNew ? t("d13.accepting_on_sub") : t("d13.accepting_off_sub")}
          </span>
        </span>
      </label>

      {error !== null ? <Notice tone="error">{error}</Notice> : null}

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("d13.routes_section")}</h2>
        {view.routes.length === 0 ? (
          <p className="micro-dl-caption">{t("d02.s6.hint")}</p>
        ) : (
          <ul className="micro-dl-plain-list">
            {view.routes.map(route => (
              <li key={route.id} className="micro-dl-route-row" data-testid="d13-route">
                <button
                  type="button"
                  className="micro-dl-link"
                  onClick={() => navigate(`/v2/driver/route?id=${route.id}`)}
                >
                  {tf("route.pair", { من: route.fromGovernorate, إلى: route.toGovernorates.join("، ") })} —{" "}
                  {route.pickupTime}
                </button>
                <label className="micro-dl-toggle-small">
                  <input
                    type="checkbox"
                    checked={!route.pausedWeek}
                    onChange={event => void toggleRouteWeek(route.id, !event.target.checked)}
                    disabled={busy}
                  />
                  <span>{t("d13.route_this_week")}</span>
                </label>
                {!route.pausedWeek ? null : (
                  <span className="micro-dl-caption">{t("d13.route_returns")}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <Button
          action="secondary"
          block
          onClick={() => navigate("/v2/driver/route")}
          data-testid="d13-add-route"
        >
          {t("d13.add_route")}
        </Button>
      </section>

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("d13.prices_section")}</h2>
        <ul className="micro-dl-plain-list">
          {prices.map(price => (
            <li key={price.id} data-testid="d13-price-row">
              {tf("route.pair", { من: price.fromGovernorate, إلى: price.toGovernorate })} —{" "}
              {/* ق6 (27/12/2026): أسعار السائق بالمنازل الثلاث نفسها ومع «د». */}
              {deliveryMoneyText(price.priceMinor, "detailed")}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="micro-dl-link"
          onClick={() => navigate("/v2/driver/prices")}
          data-testid="d13-prices-more"
        >
          {tf("d13.prices_more", { N: view.prices.length })}
        </button>
      </section>

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("d13.areas_section")}</h2>
        <p className="micro-dl-body">
          {view.profile.homeGovernorate} — {view.profile.homeArea}
        </p>
        <p className="micro-dl-caption">{view.profile.servingGovernorates.join("، ")}</p>
        <button
          type="button"
          className="micro-dl-link"
          onClick={() =>
            setAreaSheet({
              homeGovernorate: view.profile.homeGovernorate ?? "",
              homeArea: view.profile.homeArea ?? "",
              serving: view.profile.servingGovernorates,
            })
          }
          data-testid="d13-area-edit"
        >
          {t("d13.areas_edit")}
        </button>
      </section>

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("d13.full_day_section")}</h2>
        <label className="micro-dl-toggle">
          <input
            type="checkbox"
            checked={fullDayEnabled}
            onChange={event => setFullDayEnabled(event.target.checked)}
          />
          <span>{t("d02.s7.accept")}</span>
        </label>
        {fullDayEnabled ? (
          <label className="micro-dl-field">
            <span>{t("d02.s7.price")}</span>
            <input
              value={fullDayPrice}
              onChange={event => setFullDayPrice(event.target.value)}
              inputMode="decimal"
            />
          </label>
        ) : null}
        <Button block loading={busy} onClick={() => void saveFullDay()} data-testid="d13-save-full-day">
          {t("d14.save")}
        </Button>
      </section>

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("d13.info_section")}</h2>
        <p className="micro-dl-caption">{t("d13.info_hint")}</p>
        <dl className="micro-dl-kv">
          <div>
            <dt>{t("d13.name")}</dt>
            <dd>{view.profile.displayName}</dd>
          </div>
          <div>
            <dt>{t("d13.phone")}</dt>
            <dd>{view.profile.phone}</dd>
          </div>
          <div>
            <dt>{t("d13.vehicle_type")}</dt>
            <dd>{view.profile.vehicleType}</dd>
          </div>
          <div>
            <dt>{t("d13.plate")}</dt>
            <dd>{view.profile.plateNo}</dd>
          </div>
          {view.evidence.map(doc => {
            const expiresIn = evidenceExpiresIn(doc.expiresAt, now);
            return (
              <div key={doc.id}>
                <dt>{doc.category}</dt>
                <dd>
                  {expiresIn === null ? null : (
                    <span className="micro-dl-badge" data-tone={expiresIn.tone}>
                      {expiresIn.text}
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
        {view.pendingChange !== null ? (
          <Notice tone="info" data-testid="d13-pending-change">
            {t("d13.pending_note")}
          </Notice>
        ) : null}
        {view.rejectedChangeReason !== null ? (
          <Notice tone="error" data-testid="d13-rejected-change">
            {tf("d13.edit_rejected", { السبب: view.rejectedChangeReason })}
          </Notice>
        ) : null}
        <Button
          action="secondary"
          block
          onClick={() => navigate("/v2/driver/edit")}
          data-testid="d13-edit-info"
        >
          {t("d13.edit_info")}
        </Button>
      </section>

      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("d13.notifications_section")}</h2>
        <Button action="secondary" block onClick={() => navigate("/v2/notifications/setup")}>
          {t("d13.try_notification")}
        </Button>
      </section>
      <p className="micro-dl-caption">{t("d13.applies_now")}</p>

      {acceptSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="d13-accepting-sheet">
          <h2 className="micro-dl-section-title">{t("d13.accepting_confirm")}</h2>
          <p className="micro-dl-body">{t("d13.accepting_confirm_body")}</p>
          <Button
            action="destructive"
            block
            loading={busy}
            onClick={() => void confirmStopAccepting()}
            data-testid="d13-accepting-off"
          >
            {t("d13.accepting_off")}
          </Button>
          <Button action="secondary" block onClick={() => setAcceptSheet(false)}>
            {t("d02.back")}
          </Button>
        </div>
      ) : null}

      {areaSheet !== null ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="d13-area-sheet">
          <h2 className="micro-dl-section-title">{t("d13.areas_section")}</h2>
          <label className="micro-dl-field">
            <span>{t("d02.s4.area_label")}</span>
            <input
              value={areaSheet.homeArea}
              onChange={event => setAreaSheet({ ...areaSheet, homeArea: event.target.value })}
            />
          </label>
          {/* 6.8 (SYS-57/59): «منطقتي» تسمح بتعديل محافظات الخدمة من القائمة
           * المسموحة نفسها — اختيار صريح بلا أي تغيير تلقائي. */}
          <fieldset className="micro-dl-fieldset">
            <legend className="micro-dl-field">{t("d13.serving_label")}</legend>
            {DELIVERY_GOVERNORATES.map(governorate => {
              const checked = areaSheet.serving.includes(governorate);
              return (
                <label
                  key={governorate}
                  className="micro-dl-field"
                  data-testid={`d13-serving-${governorate}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setAreaSheet({
                        ...areaSheet,
                        serving: checked
                          ? areaSheet.serving.filter(item => item !== governorate)
                          : [...areaSheet.serving, governorate],
                      })
                    }
                  />
                  <span>{governorate}</span>
                </label>
              );
            })}
          </fieldset>
          <Button block loading={busy} onClick={() => void saveArea()}>
            {t("d14.save")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default DriverProfilePage;
