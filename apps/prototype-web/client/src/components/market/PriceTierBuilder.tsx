/**
 * PriceTierBuilder — باني شرائح الكمية (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 3؛ مواصفة 2.1.11 بوضع from حصراً
 * — السوق: الشريحة «من كمية» وسعر الوحدة): الصف «من {كمية} {الوحدة}»
 * بسعر الوحدة مفصّلاً، وورقة الشريحة («من كمية» مقفلة للأولى مع
 * «تبدأ من أقل طلب.»، و«سعر {الوحدة المعرفة}»، و«احفظ الشريحة»
 * و«احذف الشريحة» في الرأس — لا حذف للأولى ولا عند العدد = minItems)،
 * والتحقق داخل الورقة فوراً عند الخروج من الحقل بالرسائل الحرفية
 * (2.1.11)، والصفوف مرتبة بالكمية دائماً (2–6 — §8.3: الحدود تتزايد
 * بلا تداخل وسعر الوحدة لا يزيد كلما كبرت الكمية).
 *
 * lockStructure (S-02 — الموجة 5): الأسعار فقط — بلا إضافة ولا حذف
 * ولا تغيير كميات. النصوص من كتالوج mk.* حصراً.
 */

import { useState } from "react";
import { MARKET_ICONS } from "./marketIcons";
import { t, tf } from "@/application/market/strings";
import { MarketSheet } from "./MarketSheet";
import { unitFormsFor } from "@/application/market";

export interface TierDraft {
  fromQty: string;
  unitPrice: string;
}

export interface PriceTierBuilderProps {
  /** بداية الشريحة الأولى = أقل طلب — مقفلة (2.1.11 firstFrom). */
  firstFrom: string;
  minItems: number;
  maxItems: number;
  /** تعديل الأسعار فقط (S-02 — الموجة 5). */
  lockStructure?: boolean;
  /** الوحدة المختارة — صيغتها المعرفة لتسمية حقل السعر والصفوف. */
  unitId: string | null;
  unitOther: string | null;
  tiers: TierDraft[];
  onChange: (tiers: TierDraft[]) => void;
  error: string | null;
}

/** رسائل تحقق ورقة الشريحة عند الخروج من الحقل (2.1.11 حرفياً) — سوق-9
 * (المرحلة 1-ب): تحرس الإلحاق أيضاً (فهرس الجديدة خارج القيمة بعد —
 * tiers[index+1] وحدها كانت تنفجر) بلا أي رسائل جديدة. */
export function tierSheetErrors(
  index: number,
  fromQty: string,
  unitPrice: string,
  tiers: TierDraft[],
  firstFrom: string,
): { fromQty: string | null; unitPrice: string | null } {
  let fromQtyError: string | null = null;
  let unitPriceError: string | null = null;
  const previous = index === 0 ? null : (tiers[index - 1] ?? null);
  const next = index >= tiers.length - 1 ? null : (tiers[index + 1] ?? null);
  if (fromQty.trim() !== "") {
    if (previous !== null && fromQty.trim() !== "" && Number(fromQty) <= Number(previous.fromQty)) {
      fromQtyError = tf("mk.ed.tier_from_after_prev", { "الكمية السابقة": previous.fromQty });
    }
    if (next !== null && Number(fromQty) >= Number(next.fromQty)) {
      fromQtyError = tf("mk.ed.tier_from_before_next", { "الكمية التالية": next.fromQty });
    }
    if (index === 0 && firstFrom.trim() !== "" && Number(fromQty) !== Number(firstFrom)) {
      fromQtyError = t("mk.ed.tier_from_first_hint");
    }
  }
  if (
    previous !== null &&
    unitPrice.trim() !== "" &&
    previous.unitPrice.trim() !== "" &&
    Number(unitPrice) > Number(previous.unitPrice)
  ) {
    unitPriceError = tf("mk.ed.tier_price_above_prev", { "السعر السابق": previous.unitPrice });
  }
  return { fromQty: fromQtyError, unitPrice: unitPriceError };
}

export function PriceTierBuilder({
  firstFrom,
  minItems,
  maxItems,
  lockStructure = false,
  unitId,
  unitOther,
  tiers,
  onChange,
  error,
}: PriceTierBuilderProps) {
  const [sheetIndex, setSheetIndex] = useState<number | null>(null);
  const [draftFrom, setDraftFrom] = useState("");
  const [draftPrice, setDraftPrice] = useState("");
  /* سوق-9 (المرحلة 1-ب): الفارغ خطأ بعد محاولة الحفظ فقط — لا فور الفتح
   * (2.1.11: التحقق عند الخروج من الحقل) — بنمط OptionSheet نفسه: التسمية
   * للكمية و«اكتب السعر.» للسعر. */
  const [triedSave, setTriedSave] = useState(false);
  const forms = unitFormsFor(unitId ?? "piece", unitOther);
  const unitLabel = forms === null ? t("mk.ed.unit") : forms.definite;

  const openTier = (index: number) => {
    setSheetIndex(index);
    setDraftFrom(tiers[index].fromQty);
    setDraftPrice(tiers[index].unitPrice);
    setTriedSave(false);
  };
  /* سوق-9: «أضف شريحة» يفتح الورقة بمسودة محلية — لا صف فارغ في القيمة:
   * index = tiers.length، وfromQty للأولى من أقل طلب (مقفلة)، والإضافة
   * عند «احفظ الشريحة» فقط، والإغلاق لا يترك أثراً. */
  const addTier = () => {
    setSheetIndex(tiers.length);
    setDraftFrom(tiers.length === 0 ? firstFrom : "");
    setDraftPrice("");
    setTriedSave(false);
  };
  const closeSheet = () => {
    setSheetIndex(null);
    setTriedSave(false);
  };
  const sheet = sheetIndex === null ? null : { index: sheetIndex, fromQty: draftFrom, unitPrice: draftPrice };
  const sheetErrors =
    sheet === null ? null : tierSheetErrors(sheet.index, draftFrom, draftPrice, tiers, firstFrom);
  const fromError =
    (sheetErrors !== null && sheetErrors.fromQty !== null) || sheet === null
      ? (sheetErrors?.fromQty ?? null)
      : triedSave && draftFrom.trim() === ""
        ? t("mk.ed.tier_from")
        : null;
  const priceError =
    (sheetErrors !== null && sheetErrors.unitPrice !== null) || sheet === null
      ? (sheetErrors?.unitPrice ?? null)
      : triedSave && draftPrice.trim() === ""
        ? t("mk.ed.price_required")
        : null;

  const saveSheet = () => {
    if (sheetIndex === null) return;
    /* سوق-9: لا حفظ مع وجود أخطاء (تظهر تحت الحقول) ولا مع الفارغ بعد
     * المحاولة — والورقة تبقى مفتوحة. */
    const errors = tierSheetErrors(sheetIndex, draftFrom, draftPrice, tiers, firstFrom);
    if (
      errors.fromQty !== null ||
      errors.unitPrice !== null ||
      draftFrom.trim() === "" ||
      draftPrice.trim() === ""
    ) {
      setTriedSave(true);
      return;
    }
    const saved = { fromQty: draftFrom, unitPrice: draftPrice };
    const next =
      sheetIndex >= tiers.length
        ? [...tiers, saved]
        : tiers.map((tier, index) => (index === sheetIndex ? saved : tier));
    onChange(next.sort((a, b) => Number(a.fromQty) - Number(b.fromQty)));
    closeSheet();
  };
  const removeSheetTier = () => {
    if (sheetIndex === null) return;
    onChange(tiers.filter((_, index) => index !== sheetIndex));
    closeSheet();
  };
  /* سوق-9: الجديدة (فهرسها خارج القيمة) لا تحمل حذفاً — لا وجود لها بعد. */
  const canDelete =
    sheetIndex !== null && sheetIndex < tiers.length && sheetIndex !== 0 && tiers.length > minItems;
  const TrashIcon = MARKET_ICONS.trash;

  return (
    <div className="market-tier-builder" data-testid="market-tier-builder">
      <span className="market-field__label">{t("mk.ed.tiers")}</span>
      <div className="market-tier-rows" role="list">
        {tiers.map((tier, index) => (
          <button
            key={index}
            type="button"
            className="market-tier-row"
            role="listitem"
            onClick={() => openTier(index)}
            data-testid={`market-tier-row-${index + 1}`}
          >
            <span className="market-tier-row__qty">
              {tf("mk.ed.tier_row", { كمية: tier.fromQty, وحدة: unitLabel })}
            </span>
            <span className="market-tier-row__price">
              {tier.unitPrice} {t("mk.price.currency")}
            </span>
          </button>
        ))}
      </div>
      {error !== null ? (
        <span className="market-field__error" data-testid="market-field-error-tiers">
          {error}
        </span>
      ) : null}
      {!lockStructure && tiers.length < maxItems ? (
        <div>
          <button
            type="button"
            className="market-tier-add"
            onClick={addTier}
            disabled={firstFrom.trim() === ""}
            data-testid="market-tier-add"
          >
            {t("mk.ed.tier_add")}
          </button>
          {/* سوق-9: بلا أقل طلب لا شريحة أولى — الزر معطّل والنص الموجود تحته. */}
          {firstFrom.trim() === "" ? (
            <span className="market-field__hint" data-testid="market-tier-add-hint">
              {t("mk.ed.tier_from_first_hint")}
            </span>
          ) : null}
        </div>
      ) : null}
      {sheet !== null ? (
        <MarketSheet title={t("mk.ed.tiers")} open onDismiss={closeSheet} testId="market-tier-sheet">
          <div className="market-tier-sheet">
            {canDelete ? (
              <button
                type="button"
                className="market-tier-sheet__delete"
                onClick={removeSheetTier}
                aria-label={t("mk.ed.tier_delete")}
                data-testid="market-tier-delete"
              >
                <TrashIcon size={18} strokeWidth={1.5} aria-hidden="true" />
              </button>
            ) : null}
            <label className="market-field">
              <span className="market-field__label">{t("mk.ed.tier_from")}</span>
              <input
                type="text"
                inputMode="decimal"
                className="market-field__input"
                value={draftFrom}
                disabled={sheet.index === 0 || lockStructure}
                onChange={event => setDraftFrom(event.target.value)}
                data-testid="market-tier-from-input"
              />
              {sheet.index === 0 ? (
                <span className="market-field__hint">{t("mk.ed.tier_from_first_hint")}</span>
              ) : null}
              {fromError !== null ? <span className="market-field__error">{fromError}</span> : null}
            </label>
            <label className="market-field">
              <span className="market-field__label">{tf("mk.ed.tier_price", { الوحدة: unitLabel })}</span>
              <input
                type="text"
                inputMode="decimal"
                className="market-field__input"
                value={draftPrice}
                onChange={event => setDraftPrice(event.target.value)}
                data-testid="market-tier-price-input"
              />
              {priceError !== null ? <span className="market-field__error">{priceError}</span> : null}
            </label>
            <button
              type="button"
              className="market-sheet-action--primary"
              onClick={saveSheet}
              data-testid="market-tier-save"
            >
              {t("mk.ed.tier_save")}
            </button>
          </div>
        </MarketSheet>
      ) : null}
    </div>
  );
}
