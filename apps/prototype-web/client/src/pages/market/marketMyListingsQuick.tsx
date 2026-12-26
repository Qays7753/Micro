/**
 * S-02 التحديث السريع (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 4؛ مواصفة الجزء 7 S-02 والكونسبت §15.1): ورقة 92% — الرأس بعنوان
 * الإعلان، وسطر «يسري فوراً بلا مراجعة، ويُحتسب تأكيداً للتوفر.»، والسعر
 * بطريقة التسعير نفسها (ثابت/يبدأ من: حقل؛ شرائح: PriceTierBuilder
 * lockStructure الأسعار وحدها؛ عند التواصل: لا حقل)، وأقل طلب والمضاعف
 * والتوفر للمنتجات، والخيارات بورقة ثانية لكل خيار، و«احفظ» — والتحقق
 * قواعد S-05.2 نفسها (validateQuickUpdateClient) ورسائل المحرر نفسها،
 * والخروج بتغييرات عبر ConfirmSheet (القرار 12). القيم الحالية تُقرأ من
 * عرض المالك (M-09) عند الفتح؛ الحفظ عبر نقطة quick-update ويسري فوراً.
 */

import { useEffect, useState } from "react";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { MarketSheet } from "@/components/market/MarketSheet";
import { PriceTierBuilder, type TierDraft } from "@/components/market/PriceTierBuilder";
import { t, tf } from "@/application/market/strings";
import {
  fetchOwnerListingDetail,
  quickUpdateListing,
  unitFormsFor,
  validateQuickUpdateClient,
  type EditorFieldError,
  type MyListingRowDto,
} from "@/application/market";
import { editorErrorMessage } from "./marketEditorMessages";
import { MarketEditorApiError } from "@/application/market";
import { OptionEditSheet, type OptionDraft } from "./marketMyListingsOption";

export interface QuickUpdateSheetProps {
  open: boolean;
  row: MyListingRowDto | null;
  onDismiss: () => void;
  /** بعد «احفظ» الناجح: ✓ في الزر ثم تُغلق (الصفحة تعيد القراءة). */
  onSaved: () => void;
}

function fieldErrorText(errors: EditorFieldError[], field: string): string | null {
  const found = errors.find(error => error.field === field);
  if (found === undefined) return null;
  const message = editorErrorMessage(found);
  return message === null ? null : tf(message.key, message.vars ?? {});
}

export function QuickUpdateSheet({ open, row, onDismiss, onSaved }: QuickUpdateSheetProps) {
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errors, setErrors] = useState<EditorFieldError[]>([]);
  const [exitOpen, setExitOpen] = useState(false);
  const [price, setPrice] = useState("");
  const [minQty, setMinQty] = useState("");
  const [multiplier, setMultiplier] = useState("");
  const [availability, setAvailability] = useState("");
  const [tiers, setTiers] = useState<TierDraft[]>([]);
  const [options, setOptions] = useState<OptionDraft[]>([]);
  const [optionEdit, setOptionEdit] = useState<OptionDraft | null>(null);
  /* سوق-10 (المرحلة 1-ب): فشل الحفظ يُعلن داخل الورقة ولا تُغلق — كان
   * يرفض صامتاً (try/finally بلا catch). */
  const [saveFailed, setSaveFailed] = useState(false);

  const priceMode = row?.priceMode ?? "fixed";
  const product = row?.unitId != null;
  const unitForms = row?.unitId != null ? unitFormsFor(row.unitId ?? "", row.unitOther ?? null) : null;
  const unitLabel = unitForms?.definite ?? t("mk.ed.unit");

  /* القيم الحالية من عرض المالك — مرة عند كل فتح (S-02 يعبّئ جاهزاً). */
  useEffect(() => {
    if (!open || row === null) return;
    setLoaded(false);
    setLoadFailed(false);
    setDirty(false);
    setSaved(false);
    setErrors([]);
    setOptionEdit(null);
    loadCurrent(row.id);
  }, [open, row]);

  const loadCurrent = (id: string) => {
    fetchOwnerListingDetail(id)
      .then(owner => {
        const listing = owner.listing;
        setPrice(listing.price ?? "");
        setMinQty(listing.minQty ?? "");
        setMultiplier(listing.multiplier ?? "");
        setAvailability(listing.availability ?? "");
        setTiers(listing.tiers.map(tier => ({ fromQty: tier.fromQty, unitPrice: tier.unitPrice })));
        setOptions(
          listing.options.map(option => ({
            id: option.id,
            name: option.name,
            price: option.price ?? "",
            minQty: option.minQty ?? "",
            availability: option.availability ?? "",
          })),
        );
        setLoaded(true);
      })
      .catch(() => setLoadFailed(true));
  };

  /* «احفظ»: تحقق S-05.2 نفسه ثم الإرسال — ✓ في الزر ثم الإغلاق. */
  const save = async () => {
    if (row === null) return;
    const validation = validateQuickUpdateClient({
      priceMode,
      product,
      price,
      minQty,
      multiplier,
      availability,
      tiers,
      options: options.map(option => ({
        id: option.id,
        name: option.name,
        price: option.price === "" ? null : option.price,
        minQty: option.minQty === "" ? null : option.minQty,
        availability: option.availability === "" ? null : option.availability,
      })),
    });
    if (validation.length > 0) {
      setErrors(validation);
      return;
    }
    setErrors([]);
    setSaveFailed(false);
    setSaving(true);
    try {
      await quickUpdateListing(row.id, {
        price: priceMode === "fixed" || priceMode === "from" ? price : undefined,
        minQty: product ? minQty : undefined,
        multiplier: product ? multiplier : undefined,
        availability,
        tiers: priceMode === "tiered" ? tiers : undefined,
        options:
          options.length > 0
            ? options.map(option => ({
                id: option.id,
                price: option.price === "" ? null : option.price,
                minQty: option.minQty === "" ? null : option.minQty,
                availability: option.availability === "" ? null : option.availability,
              }))
            : undefined,
      });
      setSaved(true);
      window.setTimeout(() => {
        onSaved();
      }, 600);
    } catch (error) {
      /* سوق-10: 400 أخطاء حقول تحت الحقول، وغيره إعلان — والورقة تبقى. */
      if (error instanceof MarketEditorApiError && error.status === 400) {
        setErrors(error.errors);
      } else {
        setSaveFailed(true);
      }
    } finally {
      setSaving(false);
    }
  };

  const patch = (setter: () => void) => {
    setter();
    setDirty(true);
  };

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

  const dismissRequested = () => {
    if (dirty) setExitOpen(true);
    else onDismiss();
  };

  return (
    <MarketSheet title={t("mk.ml.q.title")} open={open} onDismiss={dismissRequested} testId="market-ml-quick">
      {row === null ? null : loadFailed ? (
        <div className="market-ml-quick__fail">
          <p>{t("mk.ml.q.load_failed")}</p>
          <button
            type="button"
            className="market-sheet-action--secondary"
            onClick={() => loadCurrent(row.id)}
            data-testid="market-ml-quick-retry"
          >
            {t("mk.ml.q.retry")}
          </button>
        </div>
      ) : !loaded ? null : (
        <div className="market-ml-quick">
          <p className="market-ml-quick__subtitle">
            {tf("mk.ml.q.subtitle", { العنوان: row.title, الرقم: String(row.listingNo) })}
          </p>
          <p className="market-ml-quick__note">
            <MARKET_ICONS.info size={16} strokeWidth={1.5} aria-hidden="true" />
            {t("mk.ml.q.note")}
          </p>

          {priceMode === "fixed" || priceMode === "from" ? (
            <label className="market-field">
              <span className="market-field__label">
                {priceMode === "from"
                  ? t("mk.ml.q.price_from")
                  : product
                    ? tf("mk.ml.q.price_unit", { الوحدة: unitLabel })
                    : t("mk.ml.q.price_service")}
              </span>
              <input
                type="text"
                inputMode="decimal"
                className="market-field__input"
                value={price}
                onChange={event => patch(() => setPrice(event.target.value))}
                data-testid="market-ml-quick-price"
              />
              {fieldErrorText(errors, "price") !== null ? (
                <span className="market-field__error">{fieldErrorText(errors, "price")}</span>
              ) : null}
            </label>
          ) : null}

          {priceMode === "tiered" ? (
            <div className="market-field market-ml-quick__tiers">
              <PriceTierBuilder
                firstFrom={minQty}
                minItems={2}
                maxItems={6}
                lockStructure
                unitId={row.unitId}
                unitOther={row.unitOther}
                tiers={tiers}
                onChange={next => patch(() => setTiers(next))}
                error={fieldErrorText(errors, "tiers")}
              />
            </div>
          ) : null}

          {product ? (
            <>
              <label className="market-field">
                <span className="market-field__label">{t("mk.ml.q.min_qty")}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className="market-field__input"
                  value={minQty}
                  onChange={event => patch(() => setMinQty(event.target.value))}
                  data-testid="market-ml-quick-min-qty"
                />
                {fieldErrorText(errors, "minQty") !== null ? (
                  <span className="market-field__error">{fieldErrorText(errors, "minQty")}</span>
                ) : null}
              </label>
              <label className="market-field">
                <span className="market-field__label">{t("mk.ml.q.multiplier")}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className="market-field__input"
                  value={multiplier}
                  onChange={event => patch(() => setMultiplier(event.target.value))}
                  data-testid="market-ml-quick-multiplier"
                />
                {fieldErrorText(errors, "multiplier") !== null ? (
                  <span className="market-field__error">{fieldErrorText(errors, "multiplier")}</span>
                ) : null}
              </label>
            </>
          ) : null}

          <fieldset className="market-field">
            <legend className="market-field__label">{t("mk.ml.q.availability")}</legend>
            {availabilityEntries.map(entry => (
              <label key={entry.id} className="market-radio">
                <input
                  type="radio"
                  name="market-ml-quick-availability"
                  value={entry.id}
                  checked={availability === entry.id}
                  onChange={() => patch(() => setAvailability(entry.id))}
                  data-testid={`market-ml-quick-availability-${entry.id}`}
                />
                <span>{t(entry.key)}</span>
              </label>
            ))}
            {fieldErrorText(errors, "availability") !== null ? (
              <span className="market-field__error">{fieldErrorText(errors, "availability")}</span>
            ) : null}
          </fieldset>

          {options.length > 0 ? (
            <section className="market-ml-quick__options">
              <h2 className="market-ml-quick__options-title">{t("mk.ml.q.options")}</h2>
              <ul className="market-ml-quick__options-list">
                {options.map(option => (
                  <li key={option.id}>
                    <button
                      type="button"
                      className="market-ml-quick__option"
                      onClick={() => setOptionEdit(option)}
                      data-testid={`market-ml-quick-option-${option.id}`}
                    >
                      <span className="market-ml-quick__option-name">{option.name}</span>
                      <span className="market-ml-quick__option-price">
                        <bdi dir="ltr">{option.price === "" ? t("mk.price.on_contact") : option.price}</bdi>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className="market-ml-quick__other-note">{t("mk.ml.q.other_note")}</p>

          {saveFailed ? (
            /* سوق-10: فشل الحفظ يُعلن — role="alert" من span بنمط الأخطاء
             * الحرفية داخل الورقة. */
            <p className="market-field__error" role="alert" data-testid="market-ml-quick-save-error">
              {t("mk.ml.q.save_failed")}
            </p>
          ) : null}

          <div className="market-ml-quick__actions">
            <button
              type="button"
              className="market-sheet-action--primary market-ml-quick__save"
              onClick={() => void save()}
              disabled={saving || saved}
              data-testid="market-ml-quick-save"
            >
              {saved ? t("mk.ml.done") : t("mk.ml.q.save")}
            </button>
          </div>
        </div>
      )}

      {/* الخروج بتغييرات (القرار 12) — تابع التعديل أو تجاهل التغييرات. */}
      <MarketSheet
        title={t("mk.ml.q.changes")}
        open={exitOpen}
        onDismiss={() => setExitOpen(false)}
        testId="market-ml-quick-exit"
      >
        <div className="market-exit-sheet">
          <button
            type="button"
            className="market-sheet-action--secondary"
            onClick={() => setExitOpen(false)}
            data-testid="market-ml-quick-exit-continue"
          >
            {t("mk.ml.q.keep_editing")}
          </button>
          <button
            type="button"
            className="market-sheet-action--danger"
            onClick={() => {
              setExitOpen(false);
              onDismiss();
            }}
            data-testid="market-ml-quick-exit-discard"
          >
            {t("mk.ml.q.discard")}
          </button>
        </div>
      </MarketSheet>

      {/* ورقة الخيار الثانية (S-02.6): سعر الوحدة وأقل طلب والتوفر وحدها. */}
      <OptionEditSheet
        option={optionEdit}
        product={product}
        unitLabel={unitLabel}
        onDismiss={() => setOptionEdit(null)}
        onSave={next => {
          setOptions(current => current.map(option => (option.id === next.id ? next : option)));
          setDirty(true);
          setOptionEdit(null);
        }}
      />
    </MarketSheet>
  );
}
