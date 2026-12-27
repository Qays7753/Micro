/**
 * ورقة خيار التحديث السريع (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 4؛ مواصفة S-02.6): الورقة الثانية
 * داخل S-02 — «سعر {الوحدة المعرفة}» و«أقل طلب» و«التوفر» وActionBar
 * «احفظ الخيار» وحدها (ما عداها من بيانات الخيار لا يُمس). النصوص من
 * كتالوج mk.ml.q.* حصراً؛ فصل DOC-034 عن ورقة S-02 الأم.
 */

import { useEffect, useState } from "react";
import { MarketSheet } from "@/components/market/MarketSheet";
import { t, tf } from "@/application/market/strings";

/** قيم الخيار الجارية (S-02 — السعر وأقل طلب والتوفر وحدها). */
export interface OptionDraft {
  id: string;
  name: string;
  price: string;
  minQty: string;
  availability: string;
}

/** ورقة الخيار الثانية — «سعر {الوحدة}» و«أقل طلب» و«التوفر» و«احفظ الخيار». */
export function OptionEditSheet({
  option,
  product,
  unitLabel,
  onDismiss,
  onSave,
}: {
  option: OptionDraft | null;
  product: boolean;
  unitLabel: string;
  onDismiss: () => void;
  onSave: (option: OptionDraft) => void;
}) {
  const [price, setPrice] = useState("");
  const [minQty, setMinQty] = useState("");
  const [availability, setAvailability] = useState("");
  /* سوق-70 (أمر باقي السوق): أخطاء الخيار تحت حقوله — نفس قواعد ورقة
   * المحرر (سوق-64): السعر أكبر من صفر وحتى 3 منازل، وأقل طلب أكبر من صفر. */
  const [priceError, setPriceError] = useState<string | null>(null);
  const [minQtyError, setMinQtyError] = useState<string | null>(null);
  const saveOption = () => {
    if (option === null) return;
    const nextPriceError =
      price.trim() === "" || !/^\d+(\.\d{1,3})?$/.test(price.trim()) || Number(price) <= 0
        ? t("mk.ed.option_price_invalid")
        : null;
    const nextMinQtyError =
      product && minQty.trim() !== "" && (!/^\d+(\.\d+)?$/.test(minQty.trim()) || Number(minQty) <= 0)
        ? t("mk.ed.option_min_qty_invalid")
        : null;
    setPriceError(nextPriceError);
    setMinQtyError(nextMinQtyError);
    if (nextPriceError !== null || nextMinQtyError !== null) return;
    onSave({ ...option, price: price.trim(), minQty: minQty.trim(), availability });
  };

  useEffect(() => {
    if (option === null) return;
    setPrice(option.price);
    setMinQty(option.minQty);
    setAvailability(option.availability);
  }, [option]);

  const availabilityEntries = (
    product
      ? [
          { id: "available", key: "mk.ed.avail_available" },
          { id: "on_order", key: "mk.ed.avail_on_order" },
          { id: "out_of_stock", key: "mk.ed.avail_out_of_stock" },
        ]
      : [
          { id: "available", key: "mk.ed.avail_available_service" },
          { id: "busy", key: "mk.ed.avail_busy" },
        ]
  ) as {
    id: string;
    key:
      | "mk.ed.avail_available"
      | "mk.ed.avail_on_order"
      | "mk.ed.avail_out_of_stock"
      | "mk.ed.avail_available_service"
      | "mk.ed.avail_busy";
  }[];

  return (
    <MarketSheet
      title={option?.name ?? ""}
      open={option !== null}
      onDismiss={onDismiss}
      testId="market-ml-option"
    >
      {option === null ? null : (
        <div className="market-ml-quick">
          <label className="market-field">
            <span className="market-field__label">{tf("mk.ml.q.price_unit", { الوحدة: unitLabel })}</span>
            <input
              type="text"
              inputMode="decimal"
              className="market-field__input"
              value={price}
              onChange={event => setPrice(event.target.value)}
              data-testid="market-ml-option-price"
            />
            {priceError !== null ? <span className="market-field__error">{priceError}</span> : null}
          </label>
          {product ? (
            <label className="market-field">
              <span className="market-field__label">{t("mk.ml.q.min_qty")}</span>
              <input
                type="text"
                inputMode="decimal"
                className="market-field__input"
                value={minQty}
                onChange={event => setMinQty(event.target.value)}
                data-testid="market-ml-option-min-qty"
              />
              {minQtyError !== null ? <span className="market-field__error">{minQtyError}</span> : null}
            </label>
          ) : null}
          <fieldset className="market-field">
            <legend className="market-field__label">{t("mk.ml.q.availability")}</legend>
            {availabilityEntries.map(entry => (
              <label key={entry.id} className="market-radio">
                <input
                  type="radio"
                  name="market-ml-option-availability"
                  value={entry.id}
                  checked={availability === entry.id}
                  onChange={() => setAvailability(entry.id)}
                  data-testid={`market-ml-option-availability-${entry.id}`}
                />
                <span>{t(entry.key)}</span>
              </label>
            ))}
          </fieldset>
          <div className="market-ml-quick__actions">
            <button
              type="button"
              className="market-sheet-action--primary"
              onClick={saveOption}
              data-testid="market-ml-option-save"
            >
              {t("mk.ml.q.save_option")}
            </button>
          </div>
        </div>
      )}
    </MarketSheet>
  );
}
