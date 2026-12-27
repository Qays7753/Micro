/**
 * D-14 «أسعاري» (خطة التسليم 3أ — المواصفة §9/D-14): سعر المحافظة
 * (لا يُحذف) وباقي الأسعار بحذف لكل صف، و«أضف سعراً» بورقة من/إلى/السعر
 * (من محافظاته)، و«احفظ الأسعار» عند وجود تغيير. «كل سعر للاتجاهين».
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { dinarsToMinor, minorToDinars } from "./DriverApplicationPage";
import {
  DELIVERY_GOVERNORATES,
  fetchDeliveryDriverState,
  saveDeliveryDriverPrices,
} from "@/application/delivery";

interface PriceRow {
  from: string;
  to: string;
  price: string;
}

export function DriverPricesPage() {
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [homeGov, setHomeGov] = useState("");
  const [homePrice, setHomePrice] = useState("");
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [addSheet, setAddSheet] = useState(false);
  const [newFrom, setNewFrom] = useState("");
  const [newTo, setNewTo] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [routeExists, setRouteExists] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryDriverState()
      .then(view => {
        if (cancelled) return;
        setHomeGov(view.profile.homeGovernorate ?? "");
        const homeRow = view.prices.find(price => price.fromGovernorate === price.toGovernorate);
        setHomePrice(homeRow === undefined ? "" : minorToDinars(homeRow.priceMinor));
        setRows(
          view.prices
            .filter(price => price.fromGovernorate !== price.toGovernorate)
            .map(price => ({
              from: price.fromGovernorate,
              to: price.toGovernorate,
              price: minorToDinars(price.priceMinor),
            })),
        );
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
  if (phase === "error") {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const save = async () => {
    const homeMinor = dinarsToMinor(homePrice);
    if (homeMinor === null || Number(homeMinor) <= 0) {
      setError(t("verr.price_positive"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const prices = [{ fromGovernorate: homeGov, toGovernorate: homeGov, priceMinor: homeMinor }];
      for (const row of rows) {
        const minor = dinarsToMinor(row.price);
        if (minor === null || Number(minor) <= 0) continue;
        prices.push({ fromGovernorate: row.from, toGovernorate: row.to, priceMinor: minor });
      }
      await saveDeliveryDriverPrices(prices);
      navigate("/v2/driver/profile");
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const removeRow = (index: number) => setRows(previous => previous.filter((_, i) => i !== index));

  const addPrice = () => {
    if (!newFrom || !newTo || !newPrice) {
      setError(t("verr.required"));
      return;
    }
    const exists =
      rows.some(row => row.from === newFrom && row.to === newTo) ||
      (newFrom === newTo && newFrom === homeGov);
    if (exists) {
      setRouteExists(true);
      return;
    }
    setRouteExists(false);
    setRows(previous => [...previous, { from: newFrom, to: newTo, price: newPrice }]);
    setAddSheet(false);
    setNewFrom("");
    setNewTo("");
    setNewPrice("");
  };

  return (
    <section className="micro-dl-page" data-testid="d14-prices">
      <h1 className="micro-dl-page-title">{t("d14.title")}</h1>
      <p className="micro-dl-caption">{t("d14.hint")}</p>
      {error !== null ? (
        <Notice tone="error" data-testid="d14-error-notice">
          {error}
        </Notice>
      ) : null}
      <label className="micro-dl-field">
        <span>{tf("d14.inside", { المحافظة: homeGov })}</span>
        <input
          value={homePrice}
          onChange={event => setHomePrice(event.target.value)}
          inputMode="decimal"
          data-testid="d14-home-price"
        />
      </label>
      <ul className="micro-dl-plain-list">
        {rows.map((row, index) => (
          <li key={`${row.from}-${row.to}`} className="micro-dl-price-row" data-testid="d14-price-row">
            <span>{tf("route.pair", { من: row.from, إلى: row.to })}</span>
            <input
              value={row.price}
              onChange={event =>
                setRows(previous =>
                  previous.map((item, i) => (i === index ? { ...item, price: event.target.value } : item)),
                )
              }
              inputMode="decimal"
            />
            <button
              type="button"
              className="micro-dl-link"
              onClick={() => removeRow(index)}
              data-testid="d14-delete"
            >
              {t("d14.delete")}
            </button>
          </li>
        ))}
      </ul>
      <Button action="secondary" block onClick={() => setAddSheet(true)} data-testid="d14-add">
        {t("d14.add_price")}
      </Button>
      <Button block loading={busy} onClick={() => void save()} data-testid="d14-save">
        {t("d14.save")}
      </Button>

      {addSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="d14-add-sheet">
          <h2 className="micro-dl-section-title">{t("d14.add_price")}</h2>
          {routeExists ? <Notice tone="error">{t("d14.route_exists")}</Notice> : null}
          <label className="micro-dl-field">
            <span>{t("d02.s5.from")}</span>
            <select value={newFrom} onChange={event => setNewFrom(event.target.value)}>
              <option value="" />
              {DELIVERY_GOVERNORATES.filter(gov => gov !== homeGov).map(gov => (
                <option key={gov} value={gov}>
                  {gov}
                </option>
              ))}
            </select>
          </label>
          <label className="micro-dl-field">
            <span>{t("d02.s5.to")}</span>
            <select value={newTo} onChange={event => setNewTo(event.target.value)}>
              <option value="" />
              {DELIVERY_GOVERNORATES.filter(gov => gov !== homeGov).map(gov => (
                <option key={gov} value={gov}>
                  {gov}
                </option>
              ))}
            </select>
          </label>
          <label className="micro-dl-field">
            <span>{t("d02.s5.price")}</span>
            <input value={newPrice} onChange={event => setNewPrice(event.target.value)} inputMode="decimal" />
          </label>
          <Button block onClick={addPrice} data-testid="d14-add-save">
            {t("d14.add_price")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default DriverPricesPage;
