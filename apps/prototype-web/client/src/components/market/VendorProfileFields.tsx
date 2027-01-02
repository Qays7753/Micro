/**
 * حقول بيانات المورد المشتركة (سوق Micro — أمر «أقسام خارج نماذج المال»
 * 2/1/2027، ف33): الاسم المعروض ونوع المورد السبعة والموافقة على الشروط
 * — مكوَّن واحد تتحكم به الورقة (S-03 في تعديل الملف من «إعلاناتي») والخطوة
 * الأولى في المحرر، فلا نسخة ثانية من الحقول ولا من تحققها. ورقة «اقرأ
 * الشروط» يفتحها الأب (onOpenTerms) فتبقى الوحدة بلا استيراد دائري.
 * النصوص من كتالوج mk.ed.s3.* حصراً.
 */

import { t } from "@/application/market/strings";

export type VendorType =
  "manufacturer" | "importer" | "distributor" | "wholesaler" | "shop" | "local_maker" | "service_provider";

export const VENDOR_TYPES: { id: VendorType; label: string }[] = [
  { id: "manufacturer", label: t("mk.ed.s3.type_manufacturer") },
  { id: "importer", label: t("mk.ed.s3.type_importer") },
  { id: "distributor", label: t("mk.ed.s3.type_distributor") },
  { id: "wholesaler", label: t("mk.ed.s3.type_wholesaler") },
  { id: "shop", label: t("mk.ed.s3.type_shop") },
  { id: "local_maker", label: t("mk.ed.s3.type_local_maker") },
  { id: "service_provider", label: t("mk.ed.s3.type_service_provider") },
];

export interface VendorProfileValues {
  displayName: string;
  vendorType: string | null;
  termsAccepted: boolean;
}

export interface VendorProfileErrors {
  displayName?: string;
  vendorType?: string;
  termsAccepted?: string;
}

/** تحقق واحد للحقول — الأخطاء بجانب كل حقل وتقول ما العمل. */
export function vendorProfileErrors(values: VendorProfileValues): VendorProfileErrors {
  const errors: VendorProfileErrors = {};
  if (values.displayName.trim().length < 2 || values.displayName.trim().length > 60) {
    errors.displayName = t("mk.ed.s3.display_name_short");
  }
  if (values.vendorType === null || values.vendorType === "") {
    errors.vendorType = t("mk.ed.s3.vendor_type_pick");
  }
  if (!values.termsAccepted) {
    errors.termsAccepted = t("mk.ed.s3.terms_required");
  }
  return errors;
}

export function hasVendorProfileErrors(errors: VendorProfileErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** أسماء الحقول الناقصة بترتيبها — لسطر «ينقص: …» (خطوة كُتب فيها ولم تكتمل). */
export function missingVendorProfileLabels(values: VendorProfileValues, phoneMissing: boolean): string[] {
  const errors = vendorProfileErrors(values);
  const labels: string[] = [];
  if (errors.displayName !== undefined) labels.push(t("mk.ed.s3.display_name"));
  if (phoneMissing) labels.push(t("mk.ed.phone"));
  if (errors.vendorType !== undefined) labels.push(t("mk.ed.s3.vendor_type"));
  if (errors.termsAccepted !== undefined) labels.push(t("mk.ed.s3.terms_missing_label"));
  return labels;
}

/** عطف عربي: «أ، ب، وج» — لسطر النواقص. */
export function joinArabicList(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0]!;
  return `${items.slice(0, -1).join("، ")}، و${items[items.length - 1]}`;
}

export interface VendorProfileFieldsProps {
  values: VendorProfileValues;
  onChange: (values: VendorProfileValues) => void;
  errors: VendorProfileErrors;
  verifiedVendor: boolean;
  /* صف التوثيق (S-4) — null يخفيه. */
  verification?: { status: "none" | "pending" | "verified" | "rejected"; onOpen: () => void } | null;
  onOpenTerms: () => void;
}

export function VendorProfileFields({
  values,
  onChange,
  errors,
  verifiedVendor,
  verification = null,
  onOpenTerms,
}: VendorProfileFieldsProps) {
  return (
    <>
      {verification !== null && verification !== undefined ? (
        <button
          type="button"
          className="market-vendor-profile__verification"
          onClick={verification.onOpen}
          data-testid="market-vendor-profile-verification"
        >
          <span className="market-vendor-profile__verification-label">{t("mk.ml.verification")}</span>
          <span className="market-vendor-profile__verification-caption">
            {t(
              verification.status === "verified"
                ? "mk.ml.verify_done"
                : verification.status === "pending"
                  ? "mk.ml.verify_pending"
                  : verification.status === "rejected"
                    ? "mk.ml.verify_rejected"
                    : "mk.ml.verify_none",
            )}
          </span>
          <span className="market-vendor-profile__verification-arrow" aria-hidden="true">
            ›
          </span>
        </button>
      ) : null}
      <label className="market-field">
        <span className="market-field__label">{t("mk.ed.s3.display_name")}</span>
        <input
          type="text"
          className="market-field__input"
          value={values.displayName}
          onChange={event => onChange({ ...values, displayName: event.target.value })}
          data-testid="market-vendor-name-input"
        />
        <span className="market-field__hint">{t("mk.ed.s3.display_name_hint")}</span>
        {/* سوق-65: للموثّق وحده — تغيير الاسم يعيد التوثيق. */}
        {verifiedVendor ? <span className="market-field__hint">{t("mk.ed.s3.name_reverifies")}</span> : null}
        {errors.displayName !== undefined ? (
          <span className="market-field__error" data-testid="market-field-error-displayName">
            {errors.displayName}
          </span>
        ) : null}
      </label>
      {verifiedVendor ? (
        <span className="market-vendor-profile__reset">{t("mk.ed.s3.verified_reset")}</span>
      ) : null}
      <fieldset className="market-field">
        <legend className="market-field__label">{t("mk.ed.s3.vendor_type")}</legend>
        {VENDOR_TYPES.map(type => (
          <label key={type.id} className="market-radio">
            <input
              type="radio"
              name="market-vendor-type"
              value={type.id}
              checked={values.vendorType === type.id}
              onChange={() => onChange({ ...values, vendorType: type.id })}
              data-testid={`market-vendor-type-${type.id}`}
            />
            <span>{type.label}</span>
          </label>
        ))}
        {errors.vendorType !== undefined ? (
          <span className="market-field__error" data-testid="market-field-error-vendorType">
            {errors.vendorType}
          </span>
        ) : null}
      </fieldset>
      <label className="market-check">
        <input
          type="checkbox"
          checked={values.termsAccepted}
          onChange={event => onChange({ ...values, termsAccepted: event.target.checked })}
          data-testid="market-vendor-terms-check"
        />
        <span>{t("mk.ed.s3.terms_label")}</span>
        <button
          type="button"
          className="market-vendor-profile__terms-link"
          onClick={onOpenTerms}
          data-testid="market-terms-open"
        >
          {t("mk.ed.s3.terms_read")}
        </button>
      </label>
      {errors.termsAccepted !== undefined ? (
        <span className="market-field__error" data-testid="market-field-error-termsAccepted">
          {errors.termsAccepted}
        </span>
      ) : null}
    </>
  );
}
