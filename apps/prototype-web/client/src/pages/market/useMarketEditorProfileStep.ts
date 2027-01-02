/**
 * الخطوة الأولى في محرر الإعلان: الاسم والهاتف (سوق Micro — أمر «أقسام
 * خارج نماذج المال» 2/1/2027، ف33). حالة الخطوة وحدها هنا ليبقى
 * MarketEditor.tsx في شريطه:
 * - التعبئة: الاسم من الملف ثم الاقتراح (المشروع ثم المالك)، والهاتف من
 *   آخر إعلان ثم بيانات الحساب — والمعروف معبأ.
 * - ما كُتب فيها يبقى على الجهاز (مسودة الجهاز، قسم profile) بعد كل
 *   تغيير، فإغلاق الخطوة أو الخروج منها أو انقطاع الاتصال لا يضيع حرفاً.
 * - «تابع» يتحقق (الخطأ بجانب خانته ويقول ما العمل) ثم يحفظ الملف
 *   بالموافقة على الشروط القائمة، ثم يكتب الرقم في الإعلان وينتقل.
 * - «ينقص: …» قائمة بأسماء ما لم يكتمل، تُقال في ورقة الخروج وعند العودة.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t, tf } from "@/application/market/strings";
import {
  eraseLocalEditorDraft,
  isJordanianPhoneNumber,
  putVendorProfile,
  readLocalEditorDraft,
  writeLocalEditorDraft,
  type VendorProfileViewDto,
} from "@/application/market";
import {
  joinArabicList,
  missingVendorProfileLabels,
  vendorProfileErrors,
  type VendorProfileValues,
} from "@/components/market/VendorProfileFields";
import type { EditorProfileStepErrors } from "./marketEditorProfile";

export interface ProfileStepOptions {
  /** الخطوة الأولى ظاهرة الآن (الملف ناقص أو شروطه قديمة). */
  active: boolean;
  /** null فقط حين لم يصل الملف بعد — والخطوة لا تكون ظاهرة حينها. */
  profile: VendorProfileViewDto | null;
  /** اسم المشروع أو المالك من بيانات الحساب — null إن لم تصل أو لم تُعرف. */
  accountName: string | null;
  /** رقم الهاتف من بيانات الحساب — null إن لم تُعرف. */
  accountPhone: string | null;
  /** رقم الاتصال الحالي في الإعلان (من قالب آخر إعلان أو مسودة). */
  listingPhone: string | null;
  patch: (part: { contactPhone?: string }) => void;
  onSaved: (profile: VendorProfileViewDto) => void;
  onComplete: () => void;
}

/** خطأ الرقم في الخطوة الأولى: مطلوب وصحيح — كما في خطوة التواصل. */
export function contactPhoneStepError(phone: string): string | undefined {
  const value = phone.trim();
  if (value === "") return t("mk.ed.phone_invalid");
  if (!isJordanianPhoneNumber(value)) return t("mk.ed.phone_invalid");
  return undefined;
}

function sameValues(a: VendorProfileValues, b: VendorProfileValues): boolean {
  return (
    a.displayName === b.displayName && a.vendorType === b.vendorType && a.termsAccepted === b.termsAccepted
  );
}

export function useMarketEditorProfileStep(options: ProfileStepOptions) {
  const { active, profile, accountName, accountPhone, listingPhone, patch, onSaved, onComplete } = options;
  /* القيم الابتدائية مرة واحدة عند تفعيل الخطوة: من مسودة الجهاز إن وُجدت
   * (فما كُتب يعود كما هو)، وإلا من الملف ثم الحساب. */
  const initial = useRef<{ values: VendorProfileValues; phone: string; restored: boolean } | null>(null);
  if (active && profile !== null && initial.current === null) {
    const local = readLocalEditorDraft();
    const fromDevice = local !== null && local.step === 0 && local.profile !== undefined;
    const vendor = profile.vendor;
    initial.current = fromDevice
      ? {
          values: { ...local.profile! },
          phone: typeof local.fields.contactPhone === "string" ? local.fields.contactPhone : "",
          restored: true,
        }
      : {
          values: {
            displayName: vendor?.displayName ?? profile.suggestedDisplayName ?? accountName ?? "",
            vendorType: vendor?.vendorType ?? null,
            termsAccepted: false,
          },
          phone: listingPhone ?? accountPhone ?? "",
          restored: false,
        };
  }
  const start = initial.current;
  const [values, setValues] = useState<VendorProfileValues>(
    start?.values ?? { displayName: "", vendorType: null, termsAccepted: false },
  );
  const [phone, setPhone] = useState(start?.phone ?? "");
  const [errors, setErrors] = useState<EditorProfileStepErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [restored, setRestored] = useState(start?.restored ?? false);

  /* القيم الابتدائية تُثبَّت حين تتفعل الخطوة (بعد وصول الملف وبيانات الحساب)
   * — مرة واحدة لكل تفعيل. */
  useEffect(() => {
    if (start === null) return;
    setValues(start.values);
    setPhone(start.phone);
    setRestored(start.restored);
  }, [start]);

  const typed = start !== null && (!sameValues(values, start.values) || phone !== start.phone);
  const missing = useMemo(
    () => missingVendorProfileLabels(values, contactPhoneStepError(phone) !== undefined),
    [values, phone],
  );

  /* ما كُتب يبقى على الجهاز بعد كل تغيير — وما عاد إلى حالته الأولى يمسح
   * نسخة الخطوة الأولى وحدها (مسودة خطوة أخرى تبقى كما هي). */
  useEffect(() => {
    if (!active || start === null) return;
    if (!typed) {
      const local = readLocalEditorDraft();
      if (local !== null && local.step === 0) eraseLocalEditorDraft();
      return;
    }
    const local = readLocalEditorDraft();
    writeLocalEditorDraft({
      listingId: null,
      step: 0,
      fields: { ...(local?.step === 0 ? local.fields : {}), contactPhone: phone },
      pendingPhotoIds: [],
      savedAt: Date.now(),
      profile: values,
    });
  }, [active, start, typed, phone, values]);

  const submit = useCallback(async (): Promise<boolean> => {
    if (saving || profile === null) return false;
    const fieldErrors = vendorProfileErrors(values);
    const phoneError = contactPhoneStepError(phone);
    const nextErrors: EditorProfileStepErrors = { ...fieldErrors };
    if (phoneError !== undefined) nextErrors.contactPhone = phoneError;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return false;
    setSaving(true);
    setSaveError(null);
    try {
      const response = await putVendorProfile({
        displayName: values.displayName.trim(),
        vendorType: values.vendorType ?? "",
        termsAccepted: true,
      });
      /* الملف اكتمل على الخادم: نسخة الخطوة الأولى لم تعد لازمة، والرقم
       * يدخل الإعلان فيحفظه الحفظ الذاتي مع أول مسودة. */
      eraseLocalEditorDraft();
      patch({ contactPhone: phone.trim() });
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
          removedAt: null,
        },
      });
      setRestored(false);
      onComplete();
      return true;
    } catch {
      setSaveError(t(!navigator.onLine ? "mk.ed.offline_banner" : "mk.ed.profile_save_failed"));
      return false;
    } finally {
      setSaving(false);
    }
  }, [saving, values, phone, patch, onSaved, onComplete, profile]);

  return {
    values,
    phone,
    errors,
    saving,
    saveError,
    typed,
    restored,
    missing,
    missingLine:
      missing.length === 0 ? null : tf("mk.ed.s3.exit_missing", { النواقص: joinArabicList(missing) }),
    setValues,
    setPhone,
    submit,
  };
}
