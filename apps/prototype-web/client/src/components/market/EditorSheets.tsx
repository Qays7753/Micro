/**
 * أوراق المحرر (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 3): VendorProfileSheet (S-03 — الاسم المعروض ونوع المورد السبعة
 * والموافقة على الشروط بإصدارها وتحتها «اقرأ الشروط»)، وTermsSheet (الورقة
 * الثانية بنص الشروط بإصداره)، وExitEditorSheet (S-07 — الخروج بثلاثة
 * أزرار لا ConfirmSheet: الكونسبت §16 يطلب الخيارات الثلاثة)،
 * وLimitDuplicateSheet (S-08 — الحد والتكرار بأزرارها)، وConfirmSheet
 * (القرار 12 — ورقة تأكيد زرين). كلها على MarketSheet والنصوص من كتالوج
 * mk.* حصراً.
 */

import { useEffect, useState } from "react";
import { t, tf } from "@/application/market/strings";
import { MarketSheet } from "./MarketSheet";

/* ─── VendorProfileSheet: بيانات المورد (S-03) ─── */

export interface VendorProfileSheetProps {
  open: boolean;
  onDismiss: () => void;
  /** البداية (تابع ثم المحرر) أو التعديل (احفظ). */
  mode: "start" | "edit";
  initial: {
    displayName: string;
    vendorType: string | null;
    termsAccepted: boolean;
    suggestedDisplayName: string | null;
  };
  verifiedVendor: boolean;
  /* الموجة 6 (أمر wave-6.md الخطوة 3): صف التوثيق في S-3 يفتح ورقة S-4 —
   * null/undefined يخفيه (لا مدخل من بداية المحرر الأولى). */
  verification?: { status: "none" | "pending" | "verified" | "rejected"; onOpen: () => void } | null;
  termsVersion: string;
  termsSections: { title: string; body: string }[];
  onSave: (input: { displayName: string; vendorType: string; termsAccepted: boolean }) => void;
  /* سوق-10 (المرحلة 1-ب): فشل حفظ الملف من الخادم — يُعرض داخل الورقة
   * (role=alert) والورقة تبقى؛ null لا شيء. */
  saveError?: string | null;
}

export function VendorProfileSheet({
  open,
  onDismiss,
  mode,
  initial,
  verifiedVendor,
  verification,
  termsVersion,
  termsSections,
  onSave,
  saveError = null,
}: VendorProfileSheetProps) {
  const [displayName, setDisplayName] = useState(
    initial.displayName !== "" ? initial.displayName : (initial.suggestedDisplayName ?? ""),
  );
  const [vendorType, setVendorType] = useState(initial.vendorType ?? "");
  const [termsAccepted, setTermsAccepted] = useState(initial.termsAccepted);
  const [termsOpen, setTermsOpen] = useState(false);
  const [errors, setErrors] = useState<{ displayName?: string; vendorType?: string; termsAccepted?: string }>(
    {},
  );
  useEffect(() => {
    setDisplayName(initial.displayName !== "" ? initial.displayName : (initial.suggestedDisplayName ?? ""));
    setVendorType(initial.vendorType ?? "");
    setTermsAccepted(initial.termsAccepted);
    setErrors({});
  }, [initial.displayName, initial.vendorType, initial.termsAccepted, initial.suggestedDisplayName]);

  const types: { id: string; label: string }[] = [
    { id: "manufacturer", label: t("mk.ed.s3.type_manufacturer") },
    { id: "importer", label: t("mk.ed.s3.type_importer") },
    { id: "distributor", label: t("mk.ed.s3.type_distributor") },
    { id: "wholesaler", label: t("mk.ed.s3.type_wholesaler") },
    { id: "shop", label: t("mk.ed.s3.type_shop") },
    { id: "local_maker", label: t("mk.ed.s3.type_local_maker") },
    { id: "service_provider", label: t("mk.ed.s3.type_service_provider") },
  ];

  const submit = () => {
    const nextErrors: typeof errors = {};
    if (displayName.trim().length < 2 || displayName.trim().length > 60) {
      nextErrors.displayName = t("mk.ed.s3.display_name_short");
    }
    if (vendorType === "") {
      nextErrors.vendorType = t("mk.ed.s3.vendor_type_pick");
    }
    if (!termsAccepted) {
      nextErrors.termsAccepted = t("mk.ed.s3.terms_required");
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) {
      onSave({ displayName: displayName.trim(), vendorType, termsAccepted });
    }
  };

  return (
    <>
      <MarketSheet
        title={t("mk.ed.s3.title")}
        open={open}
        onDismiss={onDismiss}
        testId="market-vendor-profile-sheet"
      >
        <div className="market-vendor-profile">
          <p className="market-vendor-profile__body">{t("mk.ed.s3.body")}</p>
          {/* الموجة 6 (أمر wave-6.md الخطوة 3): صف التوثيق داخل S-3 — يفتح
           * ورقة S-4 (الحالات الأربع من كتالوج mk.ml.verify_*). */}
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
              value={displayName}
              onChange={event => setDisplayName(event.target.value)}
              data-testid="market-vendor-name-input"
            />
            <span className="market-field__hint">{t("mk.ed.s3.display_name_hint")}</span>
            {/* سوق-65: للموثّق وحده — تغيير الاسم يعيد التوثيق. */}
            {verifiedVendor ? (
              <span className="market-field__hint">{t("mk.ed.s3.name_reverifies")}</span>
            ) : null}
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
            {types.map(type => (
              <label key={type.id} className="market-radio">
                <input
                  type="radio"
                  name="market-vendor-type"
                  value={type.id}
                  checked={vendorType === type.id}
                  onChange={() => setVendorType(type.id)}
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
              checked={termsAccepted}
              onChange={event => setTermsAccepted(event.target.checked)}
              data-testid="market-vendor-terms-check"
            />
            <span>{t("mk.ed.s3.terms_label")}</span>
            <button
              type="button"
              className="market-vendor-profile__terms-link"
              onClick={() => setTermsOpen(true)}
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
          {saveError !== null ? (
            /* سوق-10 (المرحلة 1-ب): فشل حفظ الملف من الخادم — يُعلن داخل
             * الورقة والورقة تبقى (كان يُمسك الصمت). */
            <p className="market-field__error" role="alert" data-testid="market-vendor-profile-save-error">
              {saveError}
            </p>
          ) : null}
          <button
            type="button"
            className="market-sheet-action--primary"
            onClick={submit}
            data-testid="market-vendor-profile-save"
          >
            {mode === "start" ? t("mk.ed.s3.continue") : t("mk.ed.s3.save")}
          </button>
        </div>
      </MarketSheet>
      <TermsSheet
        open={termsOpen}
        version={termsVersion}
        sections={termsSections}
        onDismiss={() => setTermsOpen(false)}
      />
    </>
  );
}

/* ─── TermsSheet: ورقة الشروط الثانية (S-03) ─── */

export interface TermsSheetProps {
  open: boolean;
  version: string;
  sections: { title: string; body: string }[];
  onDismiss: () => void;
}

export function TermsSheet({ open, version, sections, onDismiss }: TermsSheetProps) {
  return (
    <MarketSheet
      title={t("mk.ed.s3.terms_title")}
      open={open}
      onDismiss={onDismiss}
      pages
      testId="market-terms-sheet"
    >
      <div className="market-terms-sheet" data-testid="market-terms-body">
        <p className="market-terms-sheet__version">{tf("mk.ed.s3.terms_version", { الإصدار: version })}</p>
        {sections.map(section => (
          <section key={section.title} className="market-terms-sheet__section">
            <h3>{section.title}</h3>
            <p>{section.body}</p>
          </section>
        ))}
      </div>
    </MarketSheet>
  );
}

/* ─── ExitEditorSheet: الخروج من المحرر (S-07 — ثلاثة أزرار) ─── */

export interface ExitEditorSheetProps {
  open: boolean;
  onDismiss: () => void;
  onSaveDraft: () => void;
  onDiscard: () => void;
}

export function ExitEditorSheet({ open, onDismiss, onSaveDraft, onDiscard }: ExitEditorSheetProps) {
  return (
    <MarketSheet title={t("mk.ed.exit_title")} open={open} onDismiss={onDismiss} testId="market-exit-sheet">
      <div className="market-exit-sheet">
        <button
          type="button"
          className="market-sheet-action--primary"
          onClick={onSaveDraft}
          data-testid="market-exit-save"
        >
          {t("mk.ed.exit_save")}
        </button>
        <button
          type="button"
          className="market-sheet-action--secondary"
          onClick={onDismiss}
          data-testid="market-exit-continue"
        >
          {t("mk.ed.exit_continue")}
        </button>
        <button
          type="button"
          className="market-sheet-action--danger"
          onClick={onDiscard}
          data-testid="market-exit-discard"
        >
          {t("mk.ed.exit_discard")}
        </button>
      </div>
    </MarketSheet>
  );
}

/* ─── LimitDuplicateSheet: الحد أو التكرار (S-08) ─── */

export interface LimitDuplicateSheetProps {
  open: boolean;
  kind: "limit" | "duplicate";
  /** للحد: عدد إعلانات المورّد الفعّالة. */
  activeListings: number;
  /** للتكرار: العنوان والمعرّف. */
  duplicateTitle: string | null;
  onDismiss: () => void;
  onOpenMine: () => void;
  onOpenDuplicate: () => void;
}

export function LimitDuplicateSheet({
  open,
  kind,
  activeListings,
  duplicateTitle,
  onDismiss,
  onOpenMine,
  onOpenDuplicate,
}: LimitDuplicateSheetProps) {
  return (
    <MarketSheet
      title={kind === "limit" ? t("mk.ed.limit_title") : t("mk.ed.duplicate_title")}
      open={open}
      onDismiss={onDismiss}
      testId={kind === "limit" ? "market-limit-sheet" : "market-duplicate-sheet"}
    >
      <div className="market-limit-duplicate">
        {kind === "limit" ? (
          <>
            <p data-testid="market-limit-body">{tf("mk.ed.limit_body", { العدد: activeListings })}</p>
            <button
              type="button"
              className="market-sheet-action--primary"
              onClick={onOpenMine}
              data-testid="market-limit-open-mine"
            >
              {t("mk.ed.limit_open")}
            </button>
          </>
        ) : (
          <>
            <p data-testid="market-duplicate-body">{duplicateTitle}</p>
            <button
              type="button"
              className="market-sheet-action--primary"
              onClick={onOpenDuplicate}
              data-testid="market-duplicate-open"
            >
              {t("mk.ed.duplicate_open")}
            </button>
            <button
              type="button"
              className="market-sheet-action--text"
              onClick={onDismiss}
              data-testid="market-duplicate-back"
            >
              {t("mk.ed.duplicate_back")}
            </button>
          </>
        )}
      </div>
    </MarketSheet>
  );
}

/* ─── ConfirmSheet: ورقة التأكيد بزريها (القرار 12) ─── */

export interface ConfirmSheetProps {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onDismiss: () => void;
  onConfirm: () => void;
}

export function ConfirmSheet({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  danger = false,
  onDismiss,
  onConfirm,
}: ConfirmSheetProps) {
  return (
    <MarketSheet title={title} open={open} onDismiss={onDismiss} testId="market-confirm-sheet">
      <div className="market-confirm-sheet">
        <p>{body}</p>
        <button
          type="button"
          className={danger ? "market-sheet-action--danger" : "market-sheet-action--primary"}
          onClick={onConfirm}
          data-testid="market-confirm-confirm"
        >
          {confirmLabel}
        </button>
        <button
          type="button"
          className="market-sheet-action--secondary"
          onClick={onDismiss}
          data-testid="market-confirm-cancel"
        >
          {cancelLabel}
        </button>
      </div>
    </MarketSheet>
  );
}
