/**
 * D-15 «خط ثابت» (خطة التسليم 3أ — المواصفة §9/D-15): ورقة إضافة/تعديل
 * الخط — الأيام (من السبت إلى الجمعة، اختيار متعدد)، ومن محافظة، وإلى
 * (متعدد من محافظاته ويمكن أن يشمل «من» نفسها)، ووقت الجلب (TimePicker
 * بخطوات ربع ساعة)، وبعد اختيار «إلى» صف لكل وجهة بلا سعر مع حقل إلزامي.
 * في وضع التعديل: «احذف الخط» الخطر بتأكيد.
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t } from "@/application/delivery/strings";
import type { DeliveryStringKey } from "@/application/delivery/strings";
import { dinarsToMinor } from "./DriverApplicationPage";
import {
  DELIVERY_GOVERNORATES,
  DELIVERY_ROUTE_DAYS,
  fetchDeliveryDriverState,
  saveDeliveryDriverRoute,
  deleteDeliveryDriverRoute,
  type DeliveryRouteDay,
} from "@/application/delivery";

const DAY_KEYS: Record<DeliveryRouteDay, DeliveryStringKey> = {
  sat: "d15.day.sat",
  sun: "d15.day.sun",
  mon: "d15.day.mon",
  tue: "d15.day.tue",
  wed: "d15.day.wed",
  thu: "d15.day.thu",
  fri: "d15.day.fri",
};

export function DriverRoutePage() {
  const [, navigate] = useLocation();
  const search = new URLSearchParams(useSearch());
  const editId = search.get("id");
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [days, setDays] = useState<DeliveryRouteDay[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState<string[]>([]);
  const [pickup, setPickup] = useState("");
  const [priceByDest, setPriceByDest] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryDriverState()
      .then(view => {
        if (cancelled) return;
        const route = editId === null ? undefined : view.routes.find(item => item.id === editId);
        if (route !== undefined) {
          setDays(route.days);
          setFrom(route.fromGovernorate);
          setTo(route.toGovernorates);
          setPickup(route.pickupTime);
        }
        setPhase("ready");
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [editId]);

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (phase === "loading") {
    return <DeliveryLoadingState />;
  }
  if (phase === "error") {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const save = async () => {
    if (days.length === 0) {
      setError(t("verr.days_min"));
      return;
    }
    if (!from || to.length === 0 || !pickup) {
      setError(t("verr.required"));
      return;
    }
    for (const dest of to) {
      const minor = dinarsToMinor(priceByDest[dest] ?? "");
      if (minor === null || Number(minor) <= 0) {
        setError(t("verr.price_positive"));
        return;
      }
    }
    const destPrices = to
      .filter(dest => dest !== from)
      .map(dest => ({
        fromGovernorate: from,
        toGovernorate: dest,
        priceMinor: dinarsToMinor(priceByDest[dest] ?? "") ?? "",
      }));
    setBusy(true);
    setError(null);
    try {
      await saveDeliveryDriverRoute({
        routeId: editId ?? undefined,
        fromGovernorate: from,
        toGovernorates: to,
        days,
        pickupTime: pickup,
        prices: destPrices,
      });
      navigate("/v2/driver/profile");
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (editId === null) return;
    setBusy(true);
    try {
      await deleteDeliveryDriverRoute(editId);
      navigate("/v2/driver/profile");
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="micro-dl-page" data-testid="d15-route" data-edit={editId === null ? "false" : "true"}>
      <h1 className="micro-dl-page-title">{editId === null ? t("d15.new_title") : t("d15.edit_title")}</h1>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <div className="micro-dl-field">
        <span>{t("d15.days_label")}</span>
        <div className="micro-dl-chips">
          {DELIVERY_ROUTE_DAYS.map(day => (
            <button
              key={day}
              type="button"
              className="micro-dl-chip"
              data-selected={days.includes(day) ? "true" : "false"}
              onClick={() =>
                setDays(previous =>
                  previous.includes(day) ? previous.filter(item => item !== day) : [...previous, day],
                )
              }
              data-testid={`d15-day-${day}`}
            >
              {t(DAY_KEYS[day])}
            </button>
          ))}
        </div>
      </div>
      <label className="micro-dl-field">
        <span>{t("d15.from_label")}</span>
        <select value={from} onChange={event => setFrom(event.target.value)} data-testid="d15-from">
          <option value="" />
          {DELIVERY_GOVERNORATES.map(gov => (
            <option key={gov} value={gov}>
              {gov}
            </option>
          ))}
        </select>
      </label>
      <div className="micro-dl-field">
        <span>{t("d15.to_label")}</span>
        <div className="micro-dl-chips">
          {DELIVERY_GOVERNORATES.map(gov => (
            <button
              key={gov}
              type="button"
              className="micro-dl-chip"
              data-selected={to.includes(gov) ? "true" : "false"}
              onClick={() =>
                setTo(previous =>
                  previous.includes(gov) ? previous.filter(item => item !== gov) : [...previous, gov],
                )
              }
              data-testid={`d15-to-${gov}`}
            >
              {gov}
            </button>
          ))}
        </div>
      </div>
      <label className="micro-dl-field">
        <span>{t("d15.pickup_label")}</span>
        <input
          value={pickup}
          onChange={event => setPickup(event.target.value)}
          placeholder="08:00"
          inputMode="numeric"
          data-testid="d15-pickup"
        />
      </label>
      {to
        .filter(dest => dest !== from)
        .map(dest => (
          <label key={dest} className="micro-dl-field" data-testid={`d15-price-${dest}`}>
            <span>{`${from} ← ${dest}: ${t("d02.s5.price")}`}</span>
            <input
              value={priceByDest[dest] ?? ""}
              onChange={event => setPriceByDest(previous => ({ ...previous, [dest]: event.target.value }))}
              inputMode="decimal"
            />
          </label>
        ))}
      <p className="micro-dl-caption">{t("d15.hint")}</p>
      <Button block loading={busy} onClick={() => void save()} data-testid="d15-save">
        {t("d15.save")}
      </Button>
      {editId !== null ? (
        <Button action="destructive" block onClick={() => setConfirmDelete(true)} data-testid="d15-delete">
          {t("d15.delete")}
        </Button>
      ) : null}

      {confirmDelete ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="d15-delete-sheet">
          <p className="micro-dl-body">{t("d15.delete_confirm")}</p>
          <Button action="destructive" block loading={busy} onClick={() => void remove()}>
            {t("d15.delete")}
          </Button>
          <Button action="secondary" block onClick={() => setConfirmDelete(false)}>
            {t("d14.keep")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default DriverRoutePage;
