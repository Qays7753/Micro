/**
 * D-07 «وافق على الكل» (خطة التسليم 4أ — المواصفة §9/D-07): ورقة موافقة
 * السائق على طلبات المشروع نفسه في اليوم نفسه بضغطة — وقت جلب واحد داخل
 * تقاطع حدود كل الطلبات المختارة، وصف لكل طلب بمربّع اختيار (محدد
 * افتراضيًا) وسعر قابل للتحرير (المطابق للمتوقع يتأكد والباقي ينتقل
 * لموافقة المشروع)، والمجموع — «المجموع {المجموع}»، وإن لم يوجد تقاطع
 * في الأوقات: شريط المشكلة والزر معطل («أزل أحدها، أو وافق على كل طلب
 * وحده»).
 */
import { useState } from "react";
import { Button, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { formatDeliveryMinor } from "@/components/delivery/Money";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";
import { driverApproveAll, type DeliveryV2BookingRow as BookingRow } from "@/application/delivery";

export /** 4أ — D-07 «وافق على الكل»: وقت جلب واحد داخل تقاطع الحدود، وكل طلب
 *  بسعره القابل للتحرير (المطابق للمتوقع يتأكد والباقي بانتظار المشروع). */
function ApproveAllSheet({
  group,
  onDone,
  onClose,
}: {
  group: BookingRow[];
  onDone: () => void;
  onClose: () => void;
}) {
  const [pickupAt, setPickupAt] = useState(() => {
    const bound = new Date(Math.max(...group.map(row => row.readyFrom)));
    bound.setMinutes(bound.getMinutes() < 30 ? 30 : 0, 0, 0);
    if (bound.getMinutes() === 0) bound.setHours(bound.getHours() + 1, 0, 0, 0);
    return bound.toISOString().slice(0, 16);
  });
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = group.map(row => ({ row, on: checked[row.bookingId] !== false }));
  const selected = rows.filter(entry => entry.on);
  /* الحدود = تقاطع حدود كل الطلبات المختارة (§9/D-07). */
  const boundsFrom = selected.length > 0 ? Math.max(...selected.map(entry => entry.row.readyFrom)) : 0;
  const boundsTo = selected.length > 0 ? Math.min(...selected.map(entry => entry.row.arrivalEnd)) : 0;
  const hasIntersection = selected.length > 0 && boundsFrom <= boundsTo;
  const totalMinor = selected.reduce((sum, entry) => {
    const text = prices[entry.row.bookingId] ?? entry.row.offeredFareMinor ?? "0";
    const parsed = Number(text);
    return Number.isFinite(parsed) && parsed > 0 ? sum + parsed : sum;
  }, 0);
  const missingPrice = selected.some(
    entry => (prices[entry.row.bookingId] ?? entry.row.offeredFareMinor ?? "").length === 0,
  );

  const send = async () => {
    setError(null);
    if (missingPrice) {
      setError(t("v2.error.title"));
      return;
    }
    const pickup = new Date(pickupAt).getTime();
    if (!Number.isFinite(pickup)) {
      setError(t("v2.error.title"));
      return;
    }
    const items = selected.map(entry => ({
      bookingId: entry.row.bookingId,
      priceMinor: prices[entry.row.bookingId] ?? entry.row.offeredFareMinor ?? "",
    }));
    setBusy(true);
    try {
      await driverApproveAll(items, pickup);
      onDone();
    } catch {
      setError(t("v2.error.title"));
    } finally {
      setBusy(false);
    }
  };

  /* 4ج (الجزء 15 «النصوص»/§0.5): التاريخ عبر النواة الكنونية لا toLocale المحلية. */
  const day =
    group[0] !== undefined
      ? (formatLocalDate(businessDateFromTimestamp(new Date(group[0].arrivalStart).toISOString())) ?? "")
      : "";

  return (
    <section className="micro-dl-sheet" data-testid="d07-sheet" aria-label={t("d07.group")}>
      <h2 className="micro-dl-section-title">{tf("d07.title", { المشروع: group[0]?.projectName ?? "—" })}</h2>
      <p className="micro-dl-caption">{tf("d07.caption", { اليوم: day, N: String(selected.length) })}</p>
      <label className="micro-dl-field">
        <span>{t("d06.pickup_time")}</span>
        <input
          type="datetime-local"
          data-testid="d07-pickup"
          value={pickupAt}
          onChange={event => setPickupAt(event.target.value)}
        />
      </label>
      <ul className="micro-dl-plain-list">
        {rows.map(({ row, on }) => (
          <li key={row.bookingId} className="micro-dl-row" data-testid="d07-row">
            <label className="micro-dl-field">
              <input
                type="checkbox"
                checked={on}
                onChange={event =>
                  setChecked(current => ({ ...current, [row.bookingId]: event.target.checked }))
                }
              />
              <span>
                {row.fromGovernorate} ← {row.toGovernorate || row.fromGovernorate}
              </span>
            </label>
            <label className="micro-dl-field">
              <span>{t("d06.price")}</span>
              <input
                data-testid={`d07-price-${row.bookingNo}`}
                inputMode="numeric"
                value={prices[row.bookingId] ?? row.offeredFareMinor ?? ""}
                onChange={event =>
                  setPrices(current => ({
                    ...current,
                    [row.bookingId]: event.target.value.replace(/[^\d.]/g, ""),
                  }))
                }
              />
            </label>
          </li>
        ))}
      </ul>
      <p className="micro-dl-body" data-testid="d07-total">
        {tf("d07.total", {
          المجموع: formatDeliveryMinor(String(totalMinor), "compact") ?? String(totalMinor),
        })}
      </p>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      {!hasIntersection ? (
        <Notice tone="error" data-testid="d07-no-intersection">
          {t("d07.no_intersection")}
        </Notice>
      ) : null}
      <Button
        block
        loading={busy}
        data-testid="d07-send"
        disabled={!hasIntersection || selected.length === 0 || missingPrice}
        onClick={() => void send()}
      >
        {tf("d07.button", { N: String(selected.length) })}
      </Button>
      <Button action="secondary" onClick={onClose}>
        {t("o11.back")}
      </Button>
    </section>
  );
}
