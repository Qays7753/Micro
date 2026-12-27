/**
 * حقول الخطوة 2 «السعر» (سوق Micro — الموجة 4، أمر docs/market/orders/
 * wave-4.md الخطوة 4؛ مواصفة S-05.2 والكونسبت §8.3): بالترتيب — طريقة
 * التسعير (خيارات المنتجات بخياراتها الثلاثة وخدماتها الثلاثة بسطر شرح
 * تحت كل خيار)، فالوحدة (ورقة اختيار واحد + «أخرى» باسمها)، فأقل طلب قبل
 * السعر (الشريحة الأولى تبدأ منه)، فالمضاعف، فالسعر بحسب الطريقة، فشرائح
 * الكمية ببانيها، فملاحظة السعر عند التواصل، فالتوفر، فالخيارات داخل قسم
 * قابل للطي حتى 20 بورقة الخيار. الأخطاء تحت الحقول. فصل DOC-034.
 */

import { useState } from "react";
import { t, tf } from "@/application/market/strings";
import { ChoiceField } from "@/components/market/EditorControls";
import { ObjectRow } from "@/components/market/EditorControls";
import { PriceTierBuilder } from "@/components/market/PriceTierBuilder";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { unitFormsFor } from "@/application/market";
import type { ListingEditorInput } from "@/application/market";
import type { EditorFieldError } from "@/application/market";
import { SingleChoiceSheet, OptionSheet, unitPickOptions, type OptionDraftValue } from "./marketEditorSheets";
import { editorErrorMessage } from "./marketEditorMessages";
import type { StepFieldsProps } from "./marketEditorFields";

function errorText(errors: EditorFieldError[], field: string): string | null {
  const error = errors.find(entry => entry.field === field);
  if (error === undefined) return null;
  const message = editorErrorMessage(error);
  return message === null
    ? null
    : message.vars === undefined
      ? t(message.key)
      : tf(message.key, message.vars);
}

export interface EditorStepTwoProps extends StepFieldsProps {
  kind: "product" | "service" | null;
}

export function EditorStepTwo({ input, patch, errors, kind }: EditorStepTwoProps) {
  const [unitOpen, setUnitOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [optionIndex, setOptionIndex] = useState<number | null>(null);
  const priceModes =
    kind === "service"
      ? ([
          { id: "fixed", label: "mk.ed.pricing_fixed_service", help: "mk.ed.pricing_fixed_help_service" },
          { id: "from", label: "mk.ed.pricing_from", help: "mk.ed.pricing_from_help" },
          { id: "contact", label: "mk.ed.pricing_contact", help: "mk.ed.pricing_contact_help" },
        ] as const)
      : ([
          { id: "fixed", label: "mk.ed.pricing_fixed_product", help: "mk.ed.pricing_fixed_help_product" },
          { id: "tiered", label: "mk.ed.pricing_tiered", help: "mk.ed.pricing_tiered_help" },
          { id: "contact", label: "mk.ed.pricing_contact", help: "mk.ed.pricing_contact_help" },
        ] as const);
  const unitForms =
    (input.unitId ?? null) !== null ? unitFormsFor(input.unitId as string, input.unitOther ?? null) : null;
  const unitLabel = unitForms?.definite ?? t("mk.ed.unit");
  const options = input.options ?? [];
  const editingOption = optionIndex !== null ? (options[optionIndex] ?? null) : null;

  const minQtyError = errorText(errors, "minQty");
  const notMultiple =
    errors.find(entry => entry.field === "minQty" && entry.code === "not_multiple") !== undefined
      ? tf("mk.ed.min_qty_not_multiple", {
          العدد: (input.multiplier ?? "") === "" ? "1" : (input.multiplier ?? "1"),
        })
      : null;

  const setOption = (index: number, value: OptionDraftValue) => {
    const next = options.map((option, position) =>
      position === index
        ? { name: value.name, price: value.price, minQty: value.minQty, availability: value.availability }
        : option,
    );
    patch({ options: next });
  };

  return (
    <div className="market-editor-step" data-testid="market-editor-step-2">
      <h2 className="market-editor-step__title">{t("mk.ed.step2")}</h2>
      <fieldset className="market-field">
        <legend className="market-field__label">{t("mk.ed.pricing")}</legend>
        {priceModes.map(entry => (
          <label key={entry.id} className="market-radio market-radio--wide">
            <input
              type="radio"
              name="market-editor-price-mode"
              value={entry.id}
              checked={input.priceMode === entry.id}
              onChange={() => patch({ priceMode: entry.id as ListingEditorInput["priceMode"] })}
              data-testid={`market-editor-price-mode-${entry.id}`}
            />
            <span className="market-radio__body">
              <span>{t(entry.label)}</span>
              <span className="market-field__hint">{t(entry.help)}</span>
            </span>
          </label>
        ))}
        {errorText(errors, "priceMode") !== null ? (
          <span className="market-field__error">{errorText(errors, "priceMode")}</span>
        ) : null}
      </fieldset>

      {kind === "product" ? (
        <>
          <ChoiceField
            label={t("mk.ed.unit")}
            value={(input.unitId ?? null) !== null ? (unitForms?.singular ?? t("mk.ed.unit_other")) : null}
            error={errorText(errors, "unit")}
            onClick={() => setUnitOpen(true)}
            testId="market-editor-unit"
          />
          {(input.unitId ?? null) === "other" ? (
            <label className="market-field">
              <span className="market-field__label">{t("mk.ed.unit_other_name")}</span>
              <input
                type="text"
                className="market-field__input"
                maxLength={15}
                value={input.unitOther ?? ""}
                onChange={event => patch({ unitOther: event.target.value })}
                data-testid="market-editor-unit-other"
              />
              {errorText(errors, "unitOther") !== null ? (
                <span className="market-field__error">{errorText(errors, "unitOther")}</span>
              ) : null}
            </label>
          ) : null}
          <label className="market-field">
            <span className="market-field__label">{t("mk.ed.min_qty")}</span>
            <input
              type="text"
              inputMode="decimal"
              className="market-field__input"
              value={input.minQty ?? ""}
              onChange={event => {
                const minQty = event.target.value;
                /* سوق-9 (المرحلة 1-ب): الشريحة الأولى تساوي أقل طلب دائماً
                 * (2.1.11 firstFrom وS-05.2) — تغييره يحدّث بداية الأولى. */
                const tiers = input.tiers ?? [];
                patch(
                  tiers.length > 0
                    ? {
                        minQty,
                        tiers: tiers.map((tier, index) =>
                          index === 0 ? { ...tier, fromQty: minQty } : tier,
                        ),
                      }
                    : { minQty },
                );
              }}
              data-testid="market-editor-min-qty"
            />
            <span className="market-field__hint">{tf("mk.ed.min_qty_by", { الوحدة: unitLabel })}</span>
            {minQtyError !== null && notMultiple === null ? (
              <span className="market-field__error">{minQtyError}</span>
            ) : null}
            {notMultiple !== null ? (
              <span className="market-field__error" data-testid="market-field-error-minQty">
                {notMultiple}
              </span>
            ) : null}
          </label>
          <label className="market-field">
            <span className="market-field__label">{t("mk.ed.multiplier")}</span>
            <input
              type="text"
              inputMode="decimal"
              className="market-field__input"
              placeholder="1"
              value={input.multiplier ?? ""}
              onChange={event => patch({ multiplier: event.target.value })}
              data-testid="market-editor-multiplier"
            />
            <span className="market-field__hint">{t("mk.ed.multiplier_hint")}</span>
          </label>
        </>
      ) : null}

      {input.priceMode === "fixed" || input.priceMode === "from" ? (
        <label className="market-field">
          <span className="market-field__label">
            {input.priceMode === "from"
              ? t("mk.ed.price_from")
              : kind === "service"
                ? t("mk.ed.price_service")
                : tf("mk.ed.price", { الوحدة: unitLabel })}
          </span>
          <input
            type="text"
            inputMode="decimal"
            className="market-field__input"
            value={input.price ?? ""}
            onChange={event => patch({ price: event.target.value })}
            data-testid="market-editor-price"
          />
          {errorText(errors, "price") !== null ? (
            <span className="market-field__error">{errorText(errors, "price")}</span>
          ) : null}
        </label>
      ) : null}

      {kind === "product" && input.priceMode === "tiered" ? (
        <PriceTierBuilder
          firstFrom={input.minQty ?? ""}
          minItems={2}
          maxItems={6}
          unitId={input.unitId ?? null}
          unitOther={input.unitOther ?? null}
          tiers={(input.tiers ?? []).map(tier => ({ fromQty: tier.fromQty, unitPrice: tier.unitPrice }))}
          onChange={tiers =>
            patch({
              tiers: tiers.map(tier => ({ fromQty: tier.fromQty, unitPrice: tier.unitPrice })),
            })
          }
          error={errorText(errors, "tiers")}
        />
      ) : null}

      {input.priceMode === "contact" ? (
        <label className="market-field">
          <span className="market-field__label">{t("mk.ed.price_note")}</span>
          <input
            type="text"
            className="market-field__input"
            maxLength={120}
            placeholder={t("mk.ed.price_note_placeholder")}
            value={input.priceNote ?? ""}
            onChange={event => patch({ priceNote: event.target.value })}
            data-testid="market-editor-price-note"
          />
          {errorText(errors, "priceNote") !== null ? (
            <span className="market-field__error">{errorText(errors, "priceNote")}</span>
          ) : null}
        </label>
      ) : null}

      <fieldset className="market-field">
        <legend className="market-field__label">{t("mk.ed.availability")}</legend>
        {(kind === "service"
          ? ([
              { id: "available", key: "mk.ed.avail_available_service" },
              { id: "busy", key: "mk.ed.avail_busy" },
            ] as const)
          : ([
              { id: "available", key: "mk.ed.avail_available" },
              { id: "on_order", key: "mk.ed.avail_on_order" },
              { id: "out_of_stock", key: "mk.ed.avail_out_of_stock" },
            ] as const)
        ).map(entry => (
          <label key={entry.id} className="market-radio">
            <input
              type="radio"
              name="market-editor-availability"
              value={entry.id}
              checked={input.availability === entry.id}
              onChange={() => patch({ availability: entry.id })}
              data-testid={`market-editor-availability-${entry.id}`}
            />
            <span>{t(entry.key)}</span>
          </label>
        ))}
        {errorText(errors, "availability") !== null ? (
          <span className="market-field__error">{errorText(errors, "availability")}</span>
        ) : null}
      </fieldset>

      {kind === "product" ? (
        <div className="market-editor-disclosure">
          <button
            type="button"
            className="market-editor-disclosure__head"
            aria-expanded={optionsOpen}
            onClick={() => setOptionsOpen(current => !current)}
            data-testid="market-editor-options-toggle"
          >
            <span>{t("mk.ed.options_title")}</span>
            <MARKET_ICONS.chevron size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
          {optionsOpen ? (
            <div className="market-editor-disclosure__body">
              <div role="list">
                {options.map((option, index) => (
                  <ObjectRow
                    key={`${index}-${option.name}`}
                    as="button"
                    label={option.name}
                    caption={tf("mk.ed.option_min", {
                      العدد: option.minQty ?? "—",
                      التوفر: option.availability ?? "",
                    })}
                    trailing={
                      <span className="market-object-row__money">
                        {option.price} {t("mk.price.currency")}
                      </span>
                    }
                    onClick={() => setOptionIndex(index)}
                    testId={`market-editor-option-row-${index + 1}`}
                  />
                ))}
              </div>
              {options.length > 0 ? <span className="market-field__hint">{t("mk.ed.options")}</span> : null}
              {errorText(errors, "options") !== null ? (
                <span className="market-field__error">{errorText(errors, "options")}</span>
              ) : null}
              {options.length < 20 ? (
                <button
                  type="button"
                  className="market-tier-add"
                  onClick={() => setOptionIndex(options.length)}
                  data-testid="market-editor-option-add"
                >
                  {t("mk.ed.options_add")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <SingleChoiceSheet
        open={unitOpen}
        onDismiss={() => setUnitOpen(false)}
        title={t("mk.ed.unit")}
        options={unitPickOptions()}
        selectedId={input.unitId ?? null}
        onPick={id => {
          setUnitOpen(false);
          patch({ unitId: id, unitOther: id === "other" ? "" : null });
        }}
        testId="market-unit-sheet"
      />
      {optionIndex !== null ? (
        <OptionSheet
          open
          onDismiss={() => setOptionIndex(null)}
          /* سوق-64: أسماء الخيارات الأخرى — تعديل خيار بلا تغيير اسمه لا
           * يُحسب تكراراً. */
          otherNames={options.filter((_, position) => position !== optionIndex).map(option => option.name)}
          unitLabel={unitLabel}
          isNew={optionIndex >= options.length}
          initial={
            editingOption !== null
              ? {
                  name: editingOption.name,
                  price: editingOption.price ?? "",
                  minQty: editingOption.minQty ?? "",
                  availability: editingOption.availability ?? "available",
                }
              : { name: "", price: "", minQty: "", availability: "available" }
          }
          onSave={value => {
            if (optionIndex >= options.length) {
              patch({
                options: [
                  ...options,
                  {
                    name: value.name,
                    price: value.price,
                    minQty: value.minQty,
                    availability: value.availability,
                  },
                ],
              });
            } else {
              setOption(optionIndex, value);
            }
            setOptionIndex(null);
          }}
          onDelete={
            optionIndex < options.length
              ? () => {
                  patch({ options: options.filter((_, index) => index !== optionIndex) });
                  setOptionIndex(null);
                }
              : null
          }
        />
      ) : null}
    </div>
  );
}
