/**
 * أوراق محرر النشر (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 4؛ مواصفة 2.2.5 وS-05.2 والقرار 12): ورقة الأقسام (صفحتان —
 * الرئيسية ثم فرعيات المختار بـpages على MarketSheet، والاختيار يغلق
 * فوراً)، وورقة الاختيار الواحد العامة (الوحدة وخصائص القسم — صفوف
 * ObjectRow والمختار عليه selected)، وورقة الخيار (اسم/سعر/أقل طلب/توفر
 * مع احفظ الخيار والحذف في الرأس). فصل DOC-034 عن أجزاء الخطوات.
 */

import { useState } from "react";
import { t, tf } from "@/application/market/strings";
import { MarketSheet } from "@/components/market/MarketSheet";
import { ObjectRow } from "@/components/market/EditorControls";
import { MARKET_ICONS, categoryIconByName } from "@/components/market/marketIcons";
import type { BrowseCategoryNodeDto } from "@/application/market";
import { marketUnitForms } from "@/application/market";

/* ─── ورقة الأقسام (2.2.5): الرئيسية ثم الفرعية للقسم المختار ─── */

export interface CategoriesSheetProps {
  open: boolean;
  onDismiss: () => void;
  categories: BrowseCategoryNodeDto[];
  selectedCategoryId: number | null;
  onPick: (categoryId: number, subcategoryId: number | null) => void;
}

export function CategoriesSheet({
  open,
  onDismiss,
  categories,
  selectedCategoryId,
  onPick,
}: CategoriesSheetProps) {
  const [mainId, setMainId] = useState<number | null>(null);
  const mains = categories.filter(category => category.parentId === null);
  const subs = mainId === null ? [] : categories.filter(category => category.parentId === mainId);
  const onSubsPage = mainId !== null;
  const title = onSubsPage
    ? (mains.find(category => category.id === mainId)?.nameFull ?? t("mk.ed.category"))
    : t("mk.ed.category_pick");
  const close = () => {
    setMainId(null);
    onDismiss();
  };
  return (
    <MarketSheet
      title={title}
      open={open}
      onDismiss={close}
      onSystemBack={() => {
        if (mainId !== null) {
          setMainId(null);
          return true;
        }
        return false;
      }}
      pages
      testId="market-categories-sheet"
    >
      <div className="market-picker-sheet" role="list">
        {onSubsPage ? (
          <>
            <button
              type="button"
              className="market-loc-back market-picker-sheet__back"
              aria-label={t("mk.nav.back")}
              onClick={() => setMainId(null)}
              data-testid="market-categories-back"
            >
              <MARKET_ICONS.chevron size={20} strokeWidth={1.5} aria-hidden="true" />
            </button>
            {subs.map(sub => (
              <ObjectRow
                key={sub.id}
                as="button"
                label={sub.nameFull}
                selected={selectedCategoryId === sub.id}
                trailing={
                  selectedCategoryId === sub.id ? (
                    <MARKET_ICONS.check size={20} strokeWidth={1.5} />
                  ) : undefined
                }
                onClick={() => {
                  setMainId(null);
                  onPick(mainId as number, sub.id);
                }}
                testId={`market-category-sub-${sub.id}`}
              />
            ))}
          </>
        ) : (
          mains.map(category => {
            const Icon = categoryIconByName(category.icon);
            return (
              <ObjectRow
                key={category.id}
                as="button"
                leading={<Icon size={24} strokeWidth={1.5} aria-hidden="true" />}
                label={category.nameFull}
                selected={selectedCategoryId === category.id}
                trailing={
                  selectedCategoryId === category.id ? (
                    <MARKET_ICONS.check size={20} strokeWidth={1.5} />
                  ) : (
                    <MARKET_ICONS.chevron size={16} strokeWidth={1.5} />
                  )
                }
                onClick={() => {
                  const hasSubs = categories.some(node => node.parentId === category.id);
                  if (hasSubs) {
                    setMainId(category.id);
                  } else {
                    onPick(category.id, null);
                  }
                }}
                testId={`market-category-main-${category.id}`}
              />
            );
          })
        )}
      </div>
    </MarketSheet>
  );
}

/* ─── ورقة الاختيار الواحد (2.2.5): الوحدة وخصائص القسم ─── */

export interface PickOption {
  id: string;
  label: string;
}

export interface SingleChoiceSheetProps {
  open: boolean;
  onDismiss: () => void;
  title: string;
  options: PickOption[];
  selectedId: string | null;
  onPick: (id: string) => void;
  testId?: string;
}

export function SingleChoiceSheet({
  open,
  onDismiss,
  title,
  options,
  selectedId,
  onPick,
  testId,
}: SingleChoiceSheetProps) {
  return (
    <MarketSheet
      title={title}
      open={open}
      onDismiss={onDismiss}
      testId={testId ?? "market-single-choice-sheet"}
    >
      <div className="market-picker-sheet" role="list">
        {options.map(option => (
          <ObjectRow
            key={option.id}
            as="button"
            label={option.label}
            selected={selectedId === option.id}
            trailing={
              selectedId === option.id ? <MARKET_ICONS.check size={20} strokeWidth={1.5} /> : undefined
            }
            onClick={() => onPick(option.id)}
            testId={`market-choice-${option.id}`}
          />
        ))}
      </div>
    </MarketSheet>
  );
}

/* ─── ورقة الخيار (S-05.2): الاسم والسعر وأقل الطلب والتوفر ─── */

export interface OptionDraftValue {
  name: string;
  price: string;
  minQty: string;
  availability: string;
}

export interface OptionSheetProps {
  /** سوق-64: أسماء الخيارات الأخرى — لتكرار الاسم (بلا اسم المعروض). */
  otherNames: string[];
  open: boolean;
  onDismiss: () => void;
  /** سعر الوحدة المعرفة لتسمية حقل السعر. */
  unitLabel: string;
  initial: OptionDraftValue;
  isNew: boolean;
  onSave: (value: OptionDraftValue) => void;
  onDelete: (() => void) | null;
}

export function OptionSheet({
  open,
  onDismiss,
  unitLabel,
  initial,
  isNew,
  onSave,
  onDelete,
  otherNames,
}: OptionSheetProps) {
  const [name, setName] = useState(initial.name);
  const [price, setPrice] = useState(initial.price);
  const [minQty, setMinQty] = useState(initial.minQty);
  const [availability, setAvailability] = useState(initial.availability);
  /* سوق-64 (أمر باقي السوق): تحقق كافٍ تحت كل حقل — الاسم غير مكرر (بقصة
   * المسافات)، والسعر أكبر من صفر وحتى 3 منازل، وأقل طلب أكبر من صفر. */
  const [nameError, setNameError] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [minQtyError, setMinQtyError] = useState<string | null>(null);
  const TrashIcon = MARKET_ICONS.trash;
  const save = () => {
    const trimmed = name.trim();
    const nextNameError =
      trimmed === ""
        ? t("mk.ed.option_name")
        : otherNames.some(other => other.trim() === trimmed)
          ? t("mk.ed.option_name_duplicate")
          : null;
    const nextPriceError =
      price.trim() === "" || Number(price) <= 0 || !/^\d+(\.\d{1,3})?$/.test(price.trim())
        ? price.trim() === ""
          ? t("mk.ed.price_required")
          : t("mk.ed.option_price_invalid")
        : null;
    const nextMinQtyError =
      minQty.trim() !== "" && (!/^\d+(\.\d+)?$/.test(minQty.trim()) || Number(minQty) <= 0)
        ? t("mk.ed.option_min_qty_invalid")
        : null;
    setNameError(nextNameError);
    setPriceError(nextPriceError);
    setMinQtyError(nextMinQtyError);
    if (nextNameError !== null || nextPriceError !== null || nextMinQtyError !== null) return;
    onSave({ name: trimmed, price: price.trim(), minQty: minQty.trim(), availability });
  };
  return (
    <MarketSheet title={t("mk.ed.options")} open={open} onDismiss={onDismiss} testId="market-option-sheet">
      <div className="market-option-sheet">
        {onDelete !== null ? (
          <button
            type="button"
            className="market-option-sheet__delete"
            onClick={onDelete}
            aria-label={t("mk.ed.option_delete")}
            data-testid="market-option-delete"
          >
            <TrashIcon size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        ) : null}
        <label className="market-field">
          <span className="market-field__label">{t("mk.ed.option_name")}</span>
          <input
            type="text"
            className="market-field__input"
            value={name}
            onChange={event => setName(event.target.value)}
            data-testid="market-option-name"
          />
          {nameError !== null ? <span className="market-field__error">{nameError}</span> : null}
        </label>
        <label className="market-field">
          <span className="market-field__label">{tf("mk.ed.tier_price", { الوحدة: unitLabel })}</span>
          <input
            type="text"
            inputMode="decimal"
            className="market-field__input"
            value={price}
            onChange={event => setPrice(event.target.value)}
            data-testid="market-option-price"
          />
          {priceError !== null ? <span className="market-field__error">{priceError}</span> : null}
        </label>
        <label className="market-field">
          <span className="market-field__label">{t("mk.ed.min_qty")}</span>
          <input
            type="text"
            inputMode="decimal"
            className="market-field__input"
            value={minQty}
            onChange={event => setMinQty(event.target.value)}
            data-testid="market-option-min-qty"
          />
          {minQtyError !== null ? <span className="market-field__error">{minQtyError}</span> : null}
        </label>
        <fieldset className="market-field">
          <legend className="market-field__label">{t("mk.ed.availability")}</legend>
          {(
            [
              { id: "available", key: "mk.ed.avail_available" },
              { id: "on_order", key: "mk.ed.avail_on_order" },
              { id: "out_of_stock", key: "mk.ed.avail_out_of_stock" },
            ] as const
          ).map(entry => (
            <label key={entry.id} className="market-radio">
              <input
                type="radio"
                name="market-option-availability"
                value={entry.id}
                checked={availability === entry.id}
                onChange={() => setAvailability(entry.id)}
                data-testid={`market-option-availability-${entry.id}`}
              />
              <span>{t(entry.key)}</span>
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          className="market-sheet-action--primary"
          onClick={save}
          data-testid="market-option-save"
        >
          {t("mk.ed.option_save")}
        </button>
        {isNew ? null : <span className="market-field__hint">{t("mk.ed.option_delete")}</span>}
      </div>
    </MarketSheet>
  );
}

/** خيارات الوحدة لورقة الاختيار الواحد (17 وحدة + «أخرى»). */
export function unitPickOptions(): PickOption[] {
  const ids = [
    "piece",
    "carton",
    "box",
    "pack",
    "dozen",
    "bag",
    "sack",
    "roll",
    "board",
    "kilo",
    "ton",
    "liter",
    "gallon",
    "meter",
    "square_meter",
    "cubic_meter",
    "set",
  ];
  const options = ids.map(id => ({
    id,
    label: (marketUnitForms(id) ?? { singular: id }).singular,
  }));
  options.push({ id: "other", label: t("mk.ed.unit_other") });
  return options;
}

/* ─── أوراق الخروج والحد/التكرار للصفحة (S-07/S-08) ─── */

import { ExitEditorSheet, LimitDuplicateSheet } from "@/components/market/EditorSheets";

export interface EditorExitState {
  open: boolean;
}

export interface S8SheetState {
  open: boolean;
  kind: "limit" | "duplicate";
  activeListings: number;
  duplicateTitle: string | null;
  duplicateId: string | null;
}

/** بناة حالة S-08 — أرقام قصيرة تكتب من الصفحة بلا توسيع تنسيق. */
export function s8Limit(activeListings: number): S8SheetState {
  return { open: true, kind: "limit", activeListings, duplicateTitle: null, duplicateId: null };
}

export function s8Duplicate(duplicateTitle: string, duplicateId: string): S8SheetState {
  return { open: true, kind: "duplicate", activeListings: 0, duplicateTitle, duplicateId };
}

export interface EditorExitSheetsProps {
  exitOpen: boolean;
  onExitDismiss: () => void;
  onExitSaveDraft: () => void;
  onExitDiscard: () => void;
  s8: S8SheetState | null;
  onS8Dismiss: () => void;
  onOpenMine: () => void;
  onOpenDuplicate: (id: string) => void;
}

/** أوراق S-07 وS-08 معاً — تجميع العرض عن الصفحة (فصل DOC-034). */
export function EditorExitSheets({
  exitOpen,
  onExitDismiss,
  onExitSaveDraft,
  onExitDiscard,
  s8,
  onS8Dismiss,
  onOpenMine,
  onOpenDuplicate,
}: EditorExitSheetsProps) {
  return (
    <>
      <ExitEditorSheet
        open={exitOpen}
        onDismiss={onExitDismiss}
        onSaveDraft={onExitSaveDraft}
        onDiscard={onExitDiscard}
      />
      <LimitDuplicateSheet
        open={s8 !== null}
        kind={s8?.kind === "duplicate" ? "duplicate" : "limit"}
        activeListings={s8?.kind === "limit" ? s8.activeListings : 0}
        duplicateTitle={s8?.kind === "duplicate" ? s8.duplicateTitle : null}
        onDismiss={onS8Dismiss}
        onOpenMine={onOpenMine}
        onOpenDuplicate={() => {
          if (s8?.kind === "duplicate" && s8.duplicateId !== null) onOpenDuplicate(s8.duplicateId);
        }}
      />
    </>
  );
}
