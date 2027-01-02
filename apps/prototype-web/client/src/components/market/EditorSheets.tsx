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
import {
  VendorProfileFields,
  hasVendorProfileErrors,
  vendorProfileErrors,
  type VendorProfileErrors,
  type VendorProfileValues,
} from "./VendorProfileFields";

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
  const [values, setValues] = useState<VendorProfileValues>({
    displayName: initial.displayName !== "" ? initial.displayName : (initial.suggestedDisplayName ?? ""),
    vendorType: initial.vendorType,
    termsAccepted: initial.termsAccepted,
  });
  const [errors, setErrors] = useState<VendorProfileErrors>({});
  const [termsOpen, setTermsOpen] = useState(false);
  useEffect(() => {
    setValues({
      displayName: initial.displayName !== "" ? initial.displayName : (initial.suggestedDisplayName ?? ""),
      vendorType: initial.vendorType,
      termsAccepted: initial.termsAccepted,
    });
    setErrors({});
  }, [initial.displayName, initial.vendorType, initial.termsAccepted, initial.suggestedDisplayName]);

  /* أمر «أقسام خارج نماذج المال» (ف33): الحقول والتحقق من الوحدة المشتركة
   * VendorProfileFields — الورقة والخطوة الأولى في المحرر نسخة واحدة. */
  const submit = () => {
    const nextErrors = vendorProfileErrors(values);
    setErrors(nextErrors);
    if (!hasVendorProfileErrors(nextErrors)) {
      onSave({
        displayName: values.displayName.trim(),
        vendorType: values.vendorType ?? "",
        termsAccepted: values.termsAccepted,
      });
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
          <VendorProfileFields
            values={values}
            onChange={setValues}
            errors={errors}
            verifiedVendor={verifiedVendor}
            verification={verification}
            onOpenTerms={() => setTermsOpen(true)}
          />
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
