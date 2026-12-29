/**
 * حقول الخطوة 1 «الإعلان» (سوق Micro — الموجة 4، أمر docs/market/orders/
 * wave-4.md الخطوة 4؛ مواصفة S-05.1 والكونسبت §16 و§8.2): الصور (رافع
 * الصور حتى 6 والغلاف والتقديم/التأخير)، فالعنوان بعدّاده ونصه الإرشادي،
 * فالقسم الرئيسي ثم الفرعي بورقة الأقسام (2.2.4/2.2.5)، فسؤال «منتج أم
 * خدمة؟» في «أخرى» وحدها، فخصائص القسم (حتى 3) بورقة لكل خاصية، فالحالة
 * و«صنع في الأردن» للمنتجات، فالوصف بعدّاده ونصه المساعد بحسب النوع.
 * الأخطاء تحت الحقول (S-05). فصل DOC-034 عن الصفحة.
 */

import { useEffect, useState } from "react";
import { t, tf } from "@/application/market/strings";
import { PhotoUploader, type PhotoTile } from "@/components/market/PhotoUploader";
import { ChoiceField } from "@/components/market/EditorControls";
import { categoryIconByName } from "@/components/market/marketIcons";
import {
  marketCategoryProperties,
  type BrowseCategoryNodeDto,
  type EditorFieldError,
  type ListingEditorInput,
  type MarketPropertyRefDto,
} from "@/application/market";
import { CategoriesSheet, SingleChoiceSheet } from "./marketEditorSheets";
import { editorErrorMessage } from "./marketEditorMessages";

/** نوع القسم الفعال: من القسم، أو من سؤال «أخرى». */
export function effectiveKind(
  categories: BrowseCategoryNodeDto[],
  categoryId: number | null | undefined,
  kind: "product" | "service" | null | undefined,
): "product" | "service" | null {
  if (categoryId === null) return null;
  const node = categories.find(category => category.id === categoryId);
  if (node === undefined) return null;
  if (node.kind === "product" || node.kind === "service") return node.kind;
  return kind ?? null;
}

/** سوق-62 (أمر باقي السوق): ما يُمسح عند تغيّر النوع الفعّال — للخدمة
 * حقول المنتج (الحالة، وصنع في الأردن، والوحدة، وأقل طلب، والمضاعف،
 * والشرائح، والخيارات، والتوصيل)، وللمنتج «يخدم في» و«يبدأ من». */
export function kindClearPatch(
  before: "product" | "service" | null,
  after: "product" | "service" | null,
  input: ListingEditorInput,
): Partial<ListingEditorInput> {
  if (after === null || before === after) return {};
  if (after === "service") {
    return {
      condition: null,
      madeInJordan: null,
      unitId: null,
      unitOther: null,
      minQty: null,
      multiplier: null,
      tiers: [],
      options: [],
      deliveryMode: null,
      deliverCityIds: null,
    };
  }
  return {
    servesCityIds: null,
    priceMode: input.priceMode === "from" ? null : input.priceMode,
  };
}

export interface StepFieldsProps {
  input: ListingEditorInput;
  patch: (part: Partial<ListingEditorInput>) => void;
  errors: EditorFieldError[];
}

function fieldError(errors: EditorFieldError[], field: string): string | null {
  const error = errors.find(entry => entry.field === field);
  if (error === undefined) return null;
  const message = editorErrorMessage(error);
  return message === null
    ? null
    : message.vars === undefined
      ? t(message.key)
      : tf(message.key, message.vars);
}

export interface EditorStepOneProps extends StepFieldsProps {
  photos: PhotoTile[];
  onPickFiles: (files: File[]) => void;
  onRetryPhoto: (tileId: string) => void;
  onRemovePhoto: (tileId: string) => void;
  onMovePhoto: (tileId: string, direction: -1 | 1) => void;
  /** ص7: فتح ورقة ملف المورد من بلاطة الصورة الفاشلة به. */
  onOpenVendorProfile?: () => void;
  categories: BrowseCategoryNodeDto[];
}

export function EditorStepOne({
  input,
  patch,
  errors,
  photos,
  onPickFiles,
  onRetryPhoto,
  onRemovePhoto,
  onMovePhoto,
  onOpenVendorProfile,
  categories,
}: EditorStepOneProps) {
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [propertySheet, setPropertySheet] = useState<number | null>(null);
  const categoryId = input.categoryId ?? null;
  const selected =
    categoryId !== null
      ? categories.find(category => category.id === (input.subcategoryId ?? categoryId))
      : undefined;
  const mainSelected =
    categoryId !== null ? categories.find(category => category.id === categoryId) : undefined;
  const kind = effectiveKind(categories, input.categoryId, input.kind ?? null);
  /* «أخرى» (وكل قسم غير منتج/خدمة): سؤال النوع (قرار 20). */
  const showKindQuestion =
    mainSelected !== undefined && mainSelected.kind !== "product" && mainSelected.kind !== "service";
  const mainId = categoryId;

  /* خصائص القسم الرئيسي (§6.3) — تُحمَّل مرة لكل قسم وتُحفظ في الذاكرة. */
  const [properties, setProperties] = useState<MarketPropertyRefDto[]>([]);
  useEffect(() => {
    if (mainId === null) {
      setProperties([]);
      return;
    }
    marketCategoryProperties(mainId)
      .then(setProperties)
      .catch(() => setProperties([]));
  }, [mainId]);

  const categoryValue =
    selected === undefined
      ? null
      : (input.subcategoryId ?? null) !== null && mainSelected !== undefined
        ? `${mainSelected.nameFull} · ${selected.nameFull}`
        : selected.nameFull;
  const KindIcon = categoryIconByName(mainSelected?.icon ?? null);
  const propertySheetOpen = properties.find(property => property.id === propertySheet);
  const descriptionHelp =
    kind === "service" ? "mk.ed.description_help_service" : "mk.ed.description_help_product";
  const photosHintKind = kind === "service" ? "service" : "product";

  return (
    <div className="market-editor-step" data-testid="market-editor-step-1">
      <h2 className="market-editor-step__title">{t("mk.ed.step1")}</h2>
      <PhotoUploader
        photos={photos}
        kind={photosHintKind}
        categoryIcon={<KindIcon size={32} strokeWidth={1.5} aria-hidden="true" />}
        max={6}
        onPick={onPickFiles}
        onRetry={onRetryPhoto}
        onRemove={onRemovePhoto}
        onMoveEarlier={tileId => onMovePhoto(tileId, -1)}
        onMoveLater={tileId => onMovePhoto(tileId, 1)}
        onOpenVendorProfile={onOpenVendorProfile}
        error={fieldError(errors, "photos")}
      />
      <label className="market-field">
        <span className="market-field__label">
          {t("mk.ed.title")}
          <span className="market-field__counter">{`${(input.title ?? "").length}/80`}</span>
        </span>
        <input
          type="text"
          className="market-field__input"
          maxLength={80}
          placeholder={t("mk.ed.title_placeholder")}
          value={input.title ?? ""}
          onChange={event => patch({ title: event.target.value })}
          data-testid="market-editor-title"
        />
        {fieldError(errors, "title") !== null ? (
          <span className="market-field__error" data-testid="market-field-error-title">
            {fieldError(errors, "title")}
          </span>
        ) : null}
      </label>
      <ChoiceField
        label={t("mk.ed.category")}
        value={categoryValue}
        error={fieldError(errors, "category")}
        onClick={() => setCategoriesOpen(true)}
        testId="market-editor-category"
      />
      {showKindQuestion ? (
        <fieldset className="market-field">
          <legend className="market-field__label">{t("mk.ed.kind_question")}</legend>
          {(
            [
              { id: "product", key: "mk.ed.kind_product" },
              { id: "service", key: "mk.ed.kind_service" },
            ] as const
          ).map(entry => (
            <label key={entry.id} className="market-radio">
              <input
                type="radio"
                name="market-editor-kind"
                value={entry.id}
                checked={input.kind === entry.id}
                onChange={() => {
                  /* سوق-62: تغيير النوع الصريح يمسح ما لا ينطبق كذلك. */
                  const before = effectiveKind(categories, input.categoryId, input.kind ?? null);
                  const after = effectiveKind(categories, input.categoryId, entry.id);
                  patch({ kind: entry.id, ...kindClearPatch(before, after, input) });
                }}
                data-testid={`market-editor-kind-${entry.id}`}
              />
              <span>{t(entry.key)}</span>
            </label>
          ))}
          {fieldError(errors, "kind") !== null ? (
            <span className="market-field__error">{fieldError(errors, "kind")}</span>
          ) : null}
        </fieldset>
      ) : null}
      {properties.slice(0, 3).map((property, index) => {
        const chosenValue = property.values.find(value => (input.propertyValueIds ?? []).includes(value.id));
        return (
          <ChoiceField
            key={property.id}
            label={property.name}
            value={chosenValue?.value ?? null}
            error={
              index === 0
                ? fieldError(errors, "properties") === null
                  ? null
                  : tf("mk.ed.properties_pick", { الخاصية: property.name })
                : null
            }
            onClick={() => setPropertySheet(property.id)}
            testId={`market-editor-property-${property.id}`}
          />
        );
      })}
      {kind === "product" ? (
        <fieldset className="market-field">
          <legend className="market-field__label">{t("mk.ed.condition")}</legend>
          {(
            [
              { id: "new", key: "mk.ed.condition_new" },
              { id: "used", key: "mk.ed.condition_used" },
            ] as const
          ).map(entry => (
            <label key={entry.id} className="market-radio">
              <input
                type="radio"
                name="market-editor-condition"
                value={entry.id}
                checked={input.condition === entry.id}
                onChange={() => patch({ condition: entry.id })}
                data-testid={`market-editor-condition-${entry.id}`}
              />
              <span>{t(entry.key)}</span>
            </label>
          ))}
          {fieldError(errors, "condition") !== null ? (
            <span className="market-field__error">{fieldError(errors, "condition")}</span>
          ) : null}
        </fieldset>
      ) : null}
      {kind === "product" ? (
        <label className="market-check">
          <input
            type="checkbox"
            checked={input.madeInJordan ?? false}
            onChange={event => patch({ madeInJordan: event.target.checked })}
            data-testid="market-editor-made-in-jordan"
          />
          <span>{t("mk.ed.made_in_jordan")}</span>
        </label>
      ) : null}
      <label className="market-field">
        <span className="market-field__label">
          {t("mk.ed.description")}
          <span className="market-field__counter">{`${(input.description ?? "").length}/2000`}</span>
        </span>
        <textarea
          className="market-field__textarea"
          maxLength={2000}
          value={input.description ?? ""}
          onChange={event => patch({ description: event.target.value })}
          data-testid="market-editor-description"
        />
        <span className="market-field__hint">{t(descriptionHelp)}</span>
        {fieldError(errors, "description") !== null ? (
          <span className="market-field__error" data-testid="market-field-error-description">
            {fieldError(errors, "description")}
          </span>
        ) : null}
      </label>

      <CategoriesSheet
        open={categoriesOpen}
        onDismiss={() => setCategoriesOpen(false)}
        categories={categories}
        selectedCategoryId={input.subcategoryId ?? input.categoryId ?? null}
        onPick={(categoryId, subcategoryId) => {
          setCategoriesOpen(false);
          /* سوق-62: القسم يمسح الفرع والخصائص كما كان، وتغيّر النوع الفعّال
           * يمسح ما لا ينطبق (العنوان والصور والسعر تبقى). */
          const before = effectiveKind(categories, input.categoryId, input.kind ?? null);
          const after = effectiveKind(categories, categoryId, input.kind ?? null);
          patch({
            categoryId,
            subcategoryId,
            propertyValueIds: [],
            ...kindClearPatch(before, after, input),
          });
        }}
      />
      {propertySheetOpen !== undefined ? (
        <SingleChoiceSheet
          open={propertySheet !== null}
          onDismiss={() => setPropertySheet(null)}
          title={propertySheetOpen.name}
          options={propertySheetOpen.values.map(value => ({ id: String(value.id), label: value.value }))}
          selectedId={
            propertySheetOpen.values.find(value => (input.propertyValueIds ?? []).includes(value.id))?.id ===
            undefined
              ? null
              : String(
                  propertySheetOpen.values.find(value => (input.propertyValueIds ?? []).includes(value.id))
                    ?.id,
                )
          }
          onPick={id => {
            setPropertySheet(null);
            const others = (input.propertyValueIds ?? []).filter(
              valueId => !propertySheetOpen.values.some(value => value.id === valueId),
            );
            patch({ propertyValueIds: [...others, Number(id)] });
          }}
          testId="market-property-sheet"
        />
      ) : null}
    </div>
  );
}
