/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 3): نماذج تبويب الأقسام المفصولة (قسمة راتشة الحجم بعد دخول
 * الملف الموحد شريط WATCH) — نموذج القسم (الإنشاء والتحرير: الاسم
 * الكامل والمختصر حتى 12 حرفاً والأيقونة والنوع والترتيب) ونموذج
 * الخاصية (الاسم والقيم) وحقل الإدخال المضغوط المشترك. الحدود تفرضها
 * نقاط الخطوة 1 (§6.1) والنصوص من الكتالوج حصراً.
 */
import { useState } from "react";
import { t } from "@/application/market/strings";
import { Button } from "@/components/primitives";
import type { AdminCategoryNode } from "@/application/admin";

const KIND_OPTIONS = [
  { key: "product", labelKey: "mk.adm.cat_kind_product" },
  { key: "service", labelKey: "mk.adm.cat_kind_service" },
  { key: "both", labelKey: "mk.adm.cat_kind_both" },
] as const;

/** نمط الإدخال الواحد — الحقول الخمسة القانونية للقسم. */
export interface CategoryFormState {
  nameFull: string;
  nameShort: string;
  icon: string;
  kind: "product" | "service" | "both" | "";
  sort: string;
}

export const EMPTY_FORM: CategoryFormState = { nameFull: "", nameShort: "", icon: "", kind: "", sort: "0" };

export function formOf(node: AdminCategoryNode): CategoryFormState {
  return {
    nameFull: node.nameFull,
    nameShort: node.nameShort ?? "",
    icon: node.icon ?? "",
    kind: node.kind ?? "",
    sort: String(node.sort),
  };
}

/** القيم بفواصل عربية/غربية إلى مصفوفة (قيم الخاصية). */
export function parseValues(raw: string): string[] {
  return raw
    .split(/[،,]/)
    .map(part => part.trim())
    .filter(part => part !== "");
}

/** حقل نص واحد مضغوط — تسمية وإدخال. */
function CatInput({
  label,
  value,
  onChange,
  testId,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  testId: string;
  maxLength?: number;
}) {
  return (
    <label className="admin-market-cat-field">
      <span className="admin-market-cat-field__label">{label}</span>
      <input
        type="text"
        className="admin-market-cat-field__input"
        value={value}
        maxLength={maxLength}
        onChange={event => onChange(event.target.value)}
        data-testid={testId}
      />
    </label>
  );
}

/** نموذج القسم (إنشاء أو تحرير) — الخادم يفرض حدود §6.1 ويقيّد المختصر. */
export function CategoryForm({
  initial,
  submitting,
  onSubmit,
  testPrefix,
}: {
  initial: CategoryFormState;
  submitting: boolean;
  onSubmit: (state: CategoryFormState) => void;
  testPrefix: string;
}) {
  const [state, setState] = useState<CategoryFormState>(initial);
  return (
    <form
      className="admin-market-cat-form"
      onSubmit={event => {
        event.preventDefault();
        onSubmit(state);
      }}
      data-testid={`${testPrefix}-form`}
    >
      <CatInput
        label={t("mk.adm.cat_name_full")}
        value={state.nameFull}
        onChange={next => setState(current => ({ ...current, nameFull: next }))}
        testId={`${testPrefix}-name-full`}
      />
      <CatInput
        label={t("mk.adm.cat_name_short")}
        value={state.nameShort}
        onChange={next => setState(current => ({ ...current, nameShort: next }))}
        testId={`${testPrefix}-name-short`}
        maxLength={12}
      />
      <p className="admin-market-hint">{t("mk.adm.cat_limit_short")}</p>
      <CatInput
        label={t("mk.adm.cat_icon")}
        value={state.icon}
        onChange={next => setState(current => ({ ...current, icon: next }))}
        testId={`${testPrefix}-icon`}
      />
      <div className="admin-market-cat-field">
        <span className="admin-market-cat-field__label">{t("mk.adm.cat_kind")}</span>
        <div className="admin-market-cat-kind" role="radiogroup" aria-label={t("mk.adm.cat_kind")}>
          {KIND_OPTIONS.map(option => (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-checked={state.kind === option.key}
              className="admin-market-cat-kind__option"
              data-active={state.kind === option.key}
              onClick={() => setState(current => ({ ...current, kind: option.key }))}
            >
              {t(option.labelKey)}
            </button>
          ))}
        </div>
      </div>
      <CatInput
        label={t("mk.adm.cat_sort")}
        value={state.sort}
        onChange={next => setState(current => ({ ...current, sort: next }))}
        testId={`${testPrefix}-sort`}
      />
      <Button action="commit" type="submit" disabled={submitting} data-testid={`${testPrefix}-save`}>
        {t("mk.adm.cat_save")}
      </Button>
    </form>
  );
}

/** نموذج خاصية (إنشاء أو تحرير) — الاسم والقيم. */
export function PropertyForm({
  initialName,
  initialValues,
  submitting,
  onSubmit,
  testPrefix,
}: {
  initialName: string;
  initialValues: string;
  submitting: boolean;
  onSubmit: (name: string, values: string[]) => void;
  testPrefix: string;
}) {
  const [name, setName] = useState(initialName);
  const [values, setValues] = useState(initialValues);
  return (
    <form
      className="admin-market-prop"
      onSubmit={event => {
        event.preventDefault();
        onSubmit(name, parseValues(values));
      }}
      data-testid={`${testPrefix}-form`}
    >
      <CatInput
        label={t("mk.adm.cat_prop_name")}
        value={name}
        onChange={setName}
        testId={`${testPrefix}-name`}
      />
      <CatInput
        label={t("mk.adm.cat_prop_values")}
        value={values}
        onChange={setValues}
        testId={`${testPrefix}-values`}
      />
      <Button action="secondary" type="submit" disabled={submitting} data-testid={`${testPrefix}-save`}>
        {t("mk.adm.cat_save")}
      </Button>
    </form>
  );
}
