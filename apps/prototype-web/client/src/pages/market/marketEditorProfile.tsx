/**
 * بيانات المورد S-03 في المحرر (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 4؛ المواصفة S-03 والكونسبت §14):
 * ورقة البداية — تفتح عند أول «أضف إعلاناً» بلا مورد؛ الحفظ عبر
 * putVendorProfile ويحدّث الملف المحلي للصفحة (نجاح)، والفشل يعيد فتح
 * الورقة (لا صمت). فصل DOC-034 عن الصفحة.
 */

import { useState } from "react";
import { t } from "@/application/market/strings";
import { putVendorProfile, type VendorProfileViewDto } from "@/application/market";
import { VendorProfileSheet } from "@/components/market/EditorSheets";
import {
  VendorProfileFields,
  type VendorProfileErrors,
  type VendorProfileValues,
} from "@/components/market/VendorProfileFields";
import { LoginSheet } from "@/components/market/SafetyLoginSheets";
import { Button, Notice } from "@/components/primitives";

/** أخطاء الخطوة الأولى: حقول المورد + رقم الاتصال (في الإعلان لا الملف). */
export type EditorProfileStepErrors = VendorProfileErrors & { contactPhone?: string };

export interface EditorProfileStepProps {
  profile: VendorProfileViewDto;
  values: VendorProfileValues;
  phone: string;
  errors: EditorProfileStepErrors;
  onChange: (values: VendorProfileValues) => void;
  onPhoneChange: (phone: string) => void;
  onOpenTerms: () => void;
}

/** الخطوة الأولى في المحرر (ف33 — أمر «أقسام خارج نماذج المال» 2/1/2027):
 * الاسم والهاتف أولاً، معبأين من الحساب عند معرفتهما، مع الموافقة على
 * الشروط القائمة — صفحة داخل المحرر لا ورقة تُغلق، فلا يصل المستخدم إلى
 * الصور والمسودة قبل اكتمال الملف (كان الإغلاق يؤدي إلى 409 ورسالة عامة). */
export function EditorProfileStep({
  profile,
  values,
  phone,
  errors,
  onChange,
  onPhoneChange,
  onOpenTerms,
}: EditorProfileStepProps) {
  return (
    <div className="market-vendor-profile" data-testid="market-editor-step-0">
      <h2 className="market-editor__step-title">{t("mk.ed.s3.title")}</h2>
      <p className="market-vendor-profile__body">{t("mk.ed.s3.body")}</p>
      <VendorProfileFields
        values={values}
        onChange={onChange}
        errors={errors}
        verifiedVendor={profile.vendor?.verifiedStatus === "verified"}
        onOpenTerms={onOpenTerms}
      />
      <label className="market-field">
        <span className="market-field__label">{t("mk.ed.phone")}</span>
        <input
          type="tel"
          inputMode="tel"
          dir="ltr"
          className="market-field__input"
          value={phone}
          onChange={event => onPhoneChange(event.target.value)}
          data-testid="market-editor-contact-phone"
        />
        <span className="market-field__hint">{t("mk.ed.phone_placeholder")}</span>
        {errors.contactPhone !== undefined ? (
          <span className="market-field__error" data-testid="market-field-error-contactPhone">
            {errors.contactPhone}
          </span>
        ) : null}
      </label>
    </div>
  );
}

export interface EditorGuestGateProps {
  onSignIn: () => void;
}

/** بوابة الضيف للمحرر (سوق-71 — أمر باقي السوق): عنوان «أضف إعلاناً»
 * وورقة الدخول M-12 (mk.m12.add) تشرح السبب — بعد الدخول المحرر كما
 * كان، والإغلاق يبقي زر الدخول ليعيدها. */
export function EditorGuestGate({ onSignIn }: EditorGuestGateProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <section className="market-editor market-editor--gate" data-testid="market-editor-gate">
      <h1 className="market-editor__title">{t("mk.qa.add")}</h1>
      <Notice tone="neutral" className="market-guest-bar">
        <Button action="quiet" onClick={() => setSheetOpen(true)}>
          {t("mk.guest.signin")}
        </Button>
      </Notice>
      {sheetOpen ? (
        <LoginSheet open action="add" onDismiss={() => setSheetOpen(false)} onSignIn={onSignIn} />
      ) : null}
    </section>
  );
}

export interface EditorProfileSheetProps {
  profile: VendorProfileViewDto;
  open: boolean;
  onDismiss: () => void;
  onSaved: (profile: VendorProfileViewDto) => void;
  /* الموجة 6 (أمر wave-6.md الخطوة 3): من S-3 — يفتح ورقة S-4. */
  onOpenVerification?: () => void;
}

export function EditorProfileSheet({
  profile,
  open,
  onDismiss,
  onSaved,
  onOpenVerification,
}: EditorProfileSheetProps) {
  const [saving, setSaving] = useState(false);
  /* سوق-10 (المرحلة 1-ب): فشل الحفظ يُعرض داخل الورقة — كان catch يخفي
   * الخطأ فلا يرى المستخدم شيئاً. */
  const [saveError, setSaveError] = useState<string | null>(null);
  const save = (value: { displayName: string; vendorType: string; termsAccepted: boolean }) => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    putVendorProfile(value)
      .then(response => {
        setSaving(false);
        /* سوق-65 (أمر باقي السوق): حالة التوثيق والثقة من رد الخادم — لا
         * قيماً محلية ثابتة (كانت none/new دائماً فتضيع حالة الموثّق). */
        onSaved({
          ...profile,
          vendor: {
            displayName: response.vendor.displayName,
            vendorType: response.vendor.vendorType,
            termsVersion: response.vendor.termsVersion ?? profile.terms.version,
            verifiedStatus: response.vendor.verifiedStatus,
            verifiedDocType: response.vendor.verifiedDocType,
            verifiedReason: response.vendor.verifiedReason,
            trustLevel: response.vendor.trustLevel,
            memberSince: response.vendor.memberSince,
          },
        });
      })
      .catch(() => {
        /* سوق-10: الفشل يُعلن والورقة تبقى — لا صمت. */
        setSaving(false);
        setSaveError(t("mk.ed.profile_save_failed"));
      });
  };
  return (
    <VendorProfileSheet
      open={open}
      onDismiss={onDismiss}
      /* سوق-65: وضعان — البداية بالشروط و«تابع»، والتعديل بلا شروط و«احفظ». */
      mode={profile.vendor === null ? "start" : "edit"}
      initial={{
        displayName: profile.vendor?.displayName ?? "",
        vendorType: profile.vendor?.vendorType ?? null,
        termsAccepted: false,
        suggestedDisplayName: profile.suggestedDisplayName,
      }}
      verifiedVendor={profile.vendor?.verifiedStatus === "verified"}
      saveError={saveError}
      verification={
        onOpenVerification !== undefined && profile.vendor !== null
          ? { status: profile.vendor.verifiedStatus, onOpen: onOpenVerification }
          : null
      }
      termsVersion={profile.terms.version}
      termsSections={profile.terms.sections}
      onSave={save}
    />
  );
}
