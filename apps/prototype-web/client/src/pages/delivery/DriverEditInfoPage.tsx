/**
 * D-16 «عدّل معلوماتي» (خطة التسليم 3أ — المواصفة §9/D-16): تعديل ما
 * يحتاج مراجعة — «حتى توافق الإدارة، يبقى ملفك بالمعلومات الحالية».
 * الحقول (D-02.1/2/3): الاسم والهاتف والصورة ونوع السيارة واللوحة
 * والوثائق. «أرسل للمراجعة» معطل حتى يتغير شيء؛ ومع تعديل معلق:
 * «لديك تعديل بانتظار المراجعة. إن أرسلت هذا، يحل محله.»
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t } from "@/application/delivery/strings";
import {
  DELIVERY_VEHICLE_TYPES,
  vehicleTypeLabel,
  fetchDeliveryDriverState,
  submitDeliveryProfileEdit,
  uploadDeliveryMedia,
  type DeliveryVehicleType,
  type DriverStateView,
} from "@/application/delivery";

export function DriverEditInfoPage() {
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [view, setView] = useState<DriverStateView | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [photoMediaId, setPhotoMediaId] = useState<string | null>(null);
  const [vehicleType, setVehicleType] = useState<DeliveryVehicleType | null>(null);
  const [plateNo, setPlateNo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryDriverState()
      .then(result => {
        if (cancelled) return;
        setView(result);
        setName(result.profile.displayName ?? "");
        setPhone(result.profile.phone ?? "");
        setPhotoMediaId(result.profile.photoMediaId);
        setVehicleType(result.profile.vehicleType);
        setPlateNo(result.profile.plateNo ?? "");
        setPhase("ready");
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
        action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const changed =
    name !== (view.profile.displayName ?? "") ||
    phone !== (view.profile.phone ?? "") ||
    photoMediaId !== view.profile.photoMediaId ||
    vehicleType !== view.profile.vehicleType ||
    plateNo !== (view.profile.plateNo ?? "");

  const send = async () => {
    if (!changed) return;
    const fields: Record<string, unknown> = {};
    if (name !== (view.profile.displayName ?? "")) fields.displayName = name;
    if (phone !== (view.profile.phone ?? "")) fields.phone = phone;
    if (photoMediaId !== view.profile.photoMediaId && photoMediaId !== null)
      fields.photoMediaId = photoMediaId;
    if (vehicleType !== view.profile.vehicleType && vehicleType !== null) fields.vehicleType = vehicleType;
    if (plateNo !== (view.profile.plateNo ?? "")) fields.plateNo = plateNo;
    setBusy(true);
    setError(null);
    try {
      await submitDeliveryProfileEdit(fields);
      navigate("/v2/driver/profile");
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="micro-dl-page" data-testid="d16-edit">
      <h1 className="micro-dl-page-title">{t("d16.title")}</h1>
      <Notice tone="info">{t("d16.banner")}</Notice>
      {view.pendingChange !== null ? (
        <Notice tone="info" data-testid="d16-pending">
          {t("d16.pending_note")}
        </Notice>
      ) : null}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <label className="micro-dl-field">
        <span>{t("d13.name")}</span>
        <input value={name} onChange={event => setName(event.target.value)} data-testid="d16-name" />
        {name !== (view.profile.displayName ?? "") ? (
          <span className="micro-dl-badge">{t("d16.changed")}</span>
        ) : null}
      </label>
      <label className="micro-dl-field">
        <span>{t("d13.phone")}</span>
        <input
          value={phone}
          onChange={event => setPhone(event.target.value)}
          inputMode="tel"
          data-testid="d16-phone"
        />
        <span className="micro-dl-caption">{t("d16.phone_hint")}</span>
      </label>
      <div className="micro-dl-field">
        <span>{t("d02.s1.photo_label")}</span>
        <input
          type="file"
          accept="image/*"
          onChange={async event => {
            const file = event.target.files?.[0];
            if (file === undefined) return;
            setBusy(true);
            try {
              const { mediaId } = await uploadDeliveryMedia("driver_photo", file);
              setPhotoMediaId(mediaId);
            } catch {
              setError(t("verr.generic"));
            } finally {
              setBusy(false);
            }
          }}
          data-testid="d16-photo"
        />
      </div>
      <label className="micro-dl-field">
        <span>{t("d13.vehicle_type")}</span>
        <select
          value={vehicleType ?? ""}
          onChange={event => setVehicleType(event.target.value as DeliveryVehicleType | null)}
          data-testid="d16-vehicle"
        >
          <option value="" />
          {DELIVERY_VEHICLE_TYPES.map(type => (
            <option key={type} value={type}>
              {vehicleTypeLabel(type)}
            </option>
          ))}
        </select>
      </label>
      <label className="micro-dl-field">
        <span>{t("d13.plate")}</span>
        <input value={plateNo} onChange={event => setPlateNo(event.target.value)} data-testid="d16-plate" />
      </label>
      <Button block disabled={!changed} loading={busy} onClick={() => void send()} data-testid="d16-send">
        {t("d16.send")}
      </Button>
    </section>
  );
}

export default DriverEditInfoPage;
