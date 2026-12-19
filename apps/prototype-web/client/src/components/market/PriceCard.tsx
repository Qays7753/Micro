/**
 * PriceCard — بطاقة سعر التفاصيل وحاسبة الكمية (سوق Micro — الموجة 3،
 * أمر docs/market/orders/wave-3.md الخطوة 2؛ مواصفة M-09 البند 6 والقرار 8
 * حرفياً): طرائق التسعير الأربع (ثابت للمنتجات بالوحدة، وحسب الكمية
 * بجدول PriceTierTable «من» مع إبراز الشريحة المطابقة، و«يبدأ من»، وعند
 * التواصل بملاحظة المورد)، والحاسبة للمنتجات بسعر ثابت أو حسب الكمية:
 * حقل الكمية بالتسمية «الكمية ({الوحدة})» وقيمته الأولى أقل طلب، وخطوة
 * المضاعف، وعند الخروج من الحقل كميةٌ أقل من أقل طلب تصير أقل طلب مع
 * السطر «أقل طلب لهذا الإعلان {N} {الوحدة}.»، وكمية لا توافق المضاعف
 * تصير أقرب مضاعف أعلى مع «يُطلب بمضاعفات {N}.»، والسطر يبقى حتى التغيير
 * التالي، والقيمة التقديرية «القيمة التقديرية: {المبلغ}» منطقة
 * aria-live=polite، والسطر الثابت (2.2.7). الحساب بأعداد BigInt فقط
 * (عقد المال) بلا Float. النصوص من كتالوج mk.*.
 */

import { useState } from "react";
import { t, tf } from "@/application/market/strings";
import { unitFormsFor, type MarketUnitForms } from "@/application/market";

/** شريحة سعر حسب الكمية كما تصل من الخادم («من 10 كراتين» و«سعر الوحدة»). */
export interface PriceTier {
  fromQty: string;
  unitPrice: string;
}

export interface PriceCardData {
  priceMode: "fixed" | "tiered" | "from" | "contact";
  /** المبلغ بثلاث منازل نصاً — null عند التواصل. */
  price: string | null;
  /** ملاحظة المورد عند التواصل. */
  priceNote: string | null;
  tiers: PriceTier[];
  unitId: string | null;
  unitOther: string | null;
  /** أقل طلب نصاً («10») — المنتجات وحدها. */
  minQty: string | null;
  /** المضاعف نصاً («10») — 1 حين لا مضاعف. */
  multiplier: string | null;
  /** منتج أم خدمة — الحاسبة للمنتجات وحدها. */
  kind: "product" | "service";
}

/** المبلغ من نص الثلاث منازل إلى مَلي دينار BigInt (12.500 → 12500n). */
function priceToMilli(price: string): bigint {
  const negative = price.trim().startsWith("-") ? -1n : 1n;
  const digits = price.replace(/[^\d.]/g, "");
  const [whole, fraction = ""] = digits.split(".");
  const padded = (fraction + "000").slice(0, 3);
  return negative * BigInt(`${whole || "0"}${padded}`);
}

/** الكمية من نص/رقم إلى مَلي وحدة BigInt (10.5 → 10500n). */
function qtyToMilli(qty: number): bigint {
  const text = String(qty);
  const [whole, fraction = ""] = text.split(".");
  const padded = (fraction + "000").slice(0, 3);
  return BigInt(`${whole || "0"}${padded}`);
}

/** التقدير: الكمية × سعر الوحدة، مقرباً نصفيًا للأعلى إلى 0.001 د. */
function estimateText(qty: number, unitPrice: string): string {
  const totalMilli = (qtyToMilli(qty) * priceToMilli(unitPrice) + 500n) / 1000n;
  const sign = totalMilli < 0n ? "-" : "";
  const absolute = (sign === "-" ? -totalMilli : totalMilli).toString().padStart(4, "0");
  return `${sign}${absolute.slice(0, -3) || "0"}.${absolute.slice(-3)}`;
}

/** الشريحة المطابقة لكمية ما: أعلى شريحة بدايتها ≤ الكمية (§8.3). */
function matchingTier(tiers: PriceTier[], qty: number): number {
  let matched = -1;
  for (let index = 0; index < tiers.length; index += 1) {
    if (Number(tiers[index]!.fromQty) <= qty) matched = index;
  }
  return matched;
}

/** جدول الشرائح (2.1.4): عمودان «الكمية» و«سعر الوحدة»، وإبراز المطابقة. */
function PriceTierTable({
  tiers,
  unitForms,
  highlight,
}: {
  tiers: PriceTier[];
  unitForms: MarketUnitForms | null;
  highlight: number;
}) {
  return (
    <table className="market-price__tiers" aria-label={t("mk.d.price_tiered_title")}>
      <thead>
        <tr>
          <th scope="col">{t("mk.d.tier_qty_col")}</th>
          <th scope="col">{t("mk.d.tier_unit_price")}</th>
        </tr>
      </thead>
      <tbody>
        {tiers.map((tier, index) => (
          <tr
            key={tier.fromQty + tier.unitPrice}
            className={
              index === highlight ? "market-price__tier market-price__tier--matched" : "market-price__tier"
            }
          >
            <td>
              {index === highlight ? (
                <span className="market-sr-only">{t("mk.d.tier_matched_aria")} </span>
              ) : null}
              {tf("mk.d.tier_qty", {
                N: tier.fromQty,
                الوحدة:
                  unitForms === null
                    ? ""
                    : Number(tier.fromQty) >= 3 && Number(tier.fromQty) <= 10
                      ? unitForms.plural
                      : unitForms.singular,
              })}
            </td>
            <td>
              <bdi dir="ltr">{tier.unitPrice}</bdi> {t("mk.price.currency")}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** الحاسبة (القرار 8): الكمية والتقدير ورسالتا الخطأ والسطر الثابت —
 * الجدول نفسه في البطاقة (لا نسخة ثانية)؛ الإبراز يمرر من الحالة هنا. */
function QuantityCalculator({
  unitPrice,
  unitForms,
  minQty,
  multiplier,
  tiers,
  onQuantityChange,
  onQuantity,
}: {
  unitPrice: string;
  unitForms: MarketUnitForms | null;
  minQty: number;
  multiplier: number;
  tiers: PriceTier[];
  onQuantityChange: (qty: number) => void;
  /** الكمية الحالية بعد كل تطبيع — لتحديث إبراز الجدول في البطاقة. */
  onQuantity: (qty: number) => void;
}) {
  const [value, setValue] = useState(String(minQty));
  const [note, setNote] = useState<"min" | "multiplier" | null>(null);
  const unitText = unitForms === null ? "" : unitForms.singular;
  const label = tf("mk.d.qty_label", { الوحدة: unitText });
  const qty = Number(value);
  const valid = Number.isFinite(qty) && qty > 0;
  const tierIndex = tiers.length > 0 ? matchingTier(tiers, valid ? qty : 0) : -1;
  const activePrice = tiers.length > 0 && tierIndex >= 0 ? tiers[tierIndex]!.unitPrice : unitPrice;
  const estimate = valid ? estimateText(qty, activePrice) : null;

  function applyNormalization(rawValue: string) {
    const parsed = Number(rawValue.replace(/[^\d.]/g, ""));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setValue(String(minQty));
      setNote(null);
      onQuantityChange(minQty);
      return;
    }
    let normalized = parsed;
    let nextNote: "min" | "multiplier" | null = null;
    if (parsed < minQty) {
      normalized = minQty;
      nextNote = "min";
    }
    if (multiplier > 1) {
      const remainder = normalized % multiplier;
      if (remainder !== 0) {
        normalized = normalized - remainder + multiplier;
        nextNote = "multiplier";
      }
    }
    setValue(String(normalized));
    setNote(nextNote);
    onQuantityChange(normalized);
    onQuantity(normalized);
  }

  function step(direction: 1 | -1) {
    const current = Number(value);
    const next = Math.max(minQty, current + direction * multiplier);
    setValue(String(next));
    setNote(next < minQty ? "min" : null);
    onQuantityChange(next);
    onQuantity(next);
  }

  const unitWord = (count: number): string =>
    unitForms === null
      ? ""
      : Number.isInteger(count) && count >= 3 && count <= 10
        ? unitForms.plural
        : unitForms.singular;

  return (
    <div className="market-price__calculator">
      <div className="market-price__qty-row">
        <button type="button" className="market-price__step" onClick={() => step(-1)} aria-label="-">
          −
        </button>
        <label className="market-price__qty-field">
          <span className="market-price__qty-label">{label}</span>
          <input
            type="text"
            inputMode="decimal"
            className="market-price__qty-input"
            value={value}
            onChange={event => {
              setValue(event.target.value);
            }}
            onBlur={event => applyNormalization(event.target.value)}
            data-testid="market-qty-input"
          />
        </label>
        <button type="button" className="market-price__step" onClick={() => step(1)} aria-label="+">
          +
        </button>
      </div>
      {note === "min" ? (
        <p className="market-price__note" data-testid="market-qty-min-note">
          {tf("mk.d.min_order_note", { N: String(minQty), الوحدة: unitWord(minQty) })}
        </p>
      ) : null}
      {note === "multiplier" ? (
        <p className="market-price__note" data-testid="market-qty-multiplier-note">
          {tf("mk.d.multiplier_note", { N: String(multiplier) })}
        </p>
      ) : null}
      <p className="market-price__estimate" aria-live="polite" data-testid="market-estimate">
        {estimate === null ? null : tf("mk.d.estimate", { المبلغ: `${estimate} ${t("mk.price.currency")}` })}
      </p>
      <p className="market-fixed-line" data-testid="market-estimate-disclaimer">
        {t("mk.d.estimate_disclaimer")}
      </p>
    </div>
  );
}

export function PriceCard({
  data,
  onQuantityChange,
}: {
  data: PriceCardData;
  onQuantityChange?: (qty: number) => void;
}) {
  const unitForms = data.unitId === null ? null : unitFormsFor(data.unitId, data.unitOther);
  const minQty = data.minQty === null ? null : Number(data.minQty);
  const multiplier = data.multiplier === null ? 1 : Number(data.multiplier);
  const calculator =
    data.kind === "product" &&
    minQty !== null &&
    minQty > 0 &&
    (data.priceMode === "fixed" || data.priceMode === "tiered");
  /* الكمية الحالية — لإبراز الشريحة المطابقة في الجدول الواحد (M-09). */
  const [qty, setQty] = useState(minQty ?? 0);
  const matchedTier = calculator && data.priceMode === "tiered" ? matchingTier(data.tiers, qty) : -1;
  return (
    <div className="market-price" data-testid="market-price-card">
      {data.priceMode === "fixed" && data.price !== null ? (
        <p className="market-price__main">
          <bdi dir="ltr" className="market-price__amount-lg">
            {data.price}
          </bdi>{" "}
          {t("mk.price.currency")}
          {unitForms !== null ? (
            <span className="market-price__per-unit"> / {unitForms.definite}</span>
          ) : null}
        </p>
      ) : null}
      {data.priceMode === "tiered" ? (
        <>
          <p className="market-price__tiered-title">{t("mk.d.price_tiered_title")}</p>
          <PriceTierTable tiers={data.tiers} unitForms={unitForms} highlight={matchedTier} />
        </>
      ) : null}
      {data.priceMode === "from" && data.price !== null ? (
        <p className="market-price__main">
          <span className="market-price__prefix">{t("mk.price.starts_at")}</span>{" "}
          <bdi dir="ltr" className="market-price__amount-lg">
            {data.price}
          </bdi>{" "}
          {t("mk.price.currency")}
        </p>
      ) : null}
      {data.priceMode === "contact" ? (
        <div className="market-price__contact" data-testid="market-price-contact">
          <p className="market-price__contact-title">{t("mk.d.price_on_contact_title")}</p>
          {data.priceNote !== null ? <p className="market-price__contact-note">{data.priceNote}</p> : null}
        </div>
      ) : null}
      {calculator ? (
        <QuantityCalculator
          unitPrice={data.price ?? ""}
          unitForms={unitForms}
          minQty={minQty ?? 1}
          multiplier={multiplier > 0 ? multiplier : 1}
          tiers={data.priceMode === "tiered" ? data.tiers : []}
          onQuantityChange={onQuantityChange ?? (() => undefined)}
          onQuantity={setQty}
        />
      ) : null}
    </div>
  );
}
