/**
 * ورقة توثيق النشاط S-04 (سوق Micro — الموجة 6، أمر docs/market/orders/wave-6.md
 * الخطوتان 0 و3؛ المواصفة S-04 والكونسبت §14.4 و§23.14): الرأس «وثّق نشاطك»،
 * والنص التعريفي، وبحسب الحالة — غير موثّق/مرفوض: النموذج (نوع الوثيقة راديو
 * + «صورة الوثيقة» برافع الصور بmax=1 بقواعد الرفع والتصغير على الجهاز)،
 * والمرفوض يعرض أولاً شريط «لم تُقبل الوثيقة: {السبب}.» وزر «أعد الرفع»؛
 * قيد المراجعة: الشارة والنص بلا أزرار؛ موثّق: الشارة والنص بلا أزرار.
 * الوثيقة لا تُعرض بعد الإرسال ولا للمورد نفسه (§23.14) ولا رابط يعود من
 * أي استجابة. ✓ في الزر (0.7) ثم تُغلق. تُفتح من صف «التوثيق» في S-01 ومن
 * S-03. القبول/الرفض لمسار الإدارة (الموجة 7). فصل DOC-034 عن الصفحة.
 */

import { useEffect, useCallback, useState } from "react";
import { MarketSheet } from "@/components/market/MarketSheet";
import { PhotoUploader, type PhotoTile } from "@/components/market/PhotoUploader";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { Notice } from "@/components/primitives";
import { resizeImageForUpload, submitVendorVerification, uploadVendorDocument } from "@/application/market";
import type { VerificationDocType } from "@/application/market";
import { ApiError } from "@/application/network";
import { t, tf } from "@/application/market/strings";

export interface VerificationSheetProps {
  open: boolean;
  onDismiss: () => void;
  /** الحالة الحالية (none/pending/verified/rejected) وسبب الرفض إن وجد. */
  status: "none" | "pending" | "verified" | "rejected";
  rejectedReason: string | null;
  /** بعد الإرسال الناجح — الصف الأم يحدّث الصف إلى «قيد المراجعة». */
  onSubmitted: (status: "pending") => void;
}

const DOC_TYPES: { id: VerificationDocType; key: "mk.vf.doc_commercial" | "mk.vf.doc_license" }[] = [
  { id: "commercial_registry", key: "mk.vf.doc_commercial" },
  { id: "trade_license", key: "mk.vf.doc_license" },
];

export function VerificationSheet({
  open,
  onDismiss,
  status,
  rejectedReason,
  onSubmitted,
}: VerificationSheetProps) {
  const [docType, setDocType] = useState<VerificationDocType | null>(null);
  const [photos, setPhotos] = useState<PhotoTile[]>([]);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  /* سوق-10 (تكملة — مراجعة Manus): إعلان فشل الإرسال فوق زر الإرسال —
   * failed لكل رد خادم (400/500) وoffline لفشل الشبكة نفسه. */
  const [actionNotice, setActionNotice] = useState<"failed" | "offline" | null>(null);
  /* الملف المختار نفسه — لإعادة المحاولة (الفاشل يبقى بالاسم). */
  const [pickedFile, setPickedFile] = useState<File | null>(null);

  const pick = useCallback(async (files: File[]) => {
    const file = files[0];
    if (file === undefined) return;
    setPickedFile(file);
    /* سوق-8: مفتاح فريد للبلاطة (الاسم وحده لا يصلح — يتكرر من الهواتف). */
    const tileId =
      globalThis.crypto?.randomUUID?.() ?? `tile-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setPhotos([{ tileId, mediaId: null, fileName: file.name, url: null, status: "uploading" }]);
    try {
      if (!navigator.onLine) throw new Error("offline");
      /* تصغير على الجهاز (الملحق 2.3) ثم الرفع بقواعد الرفع نفسها — بغرض
       * وثيقة المورد؛ لا رابط يُعرض من الخادم (المعايرة المحلية وحدها). */
      const resized = await resizeImageForUpload(file);
      const uploaded = await uploadVendorDocument(resized.blob, resized.contentType);
      setPhotos([
        {
          tileId,
          mediaId: uploaded.mediaId,
          fileName: file.name,
          url: URL.createObjectURL(file),
          status: "done",
        },
      ]);
      setFieldError(null);
    } catch {
      setPhotos(current => current.map(entry => ({ ...entry, status: "failed" })));
    }
  }, []);

  /* M-48 (أمر market-part1): روابط المعاينة المحلية (blob:) تُحرَّر عند
   * تغيّر البلاطات أو فك التركيب — لا تتسرب. */
  useEffect(() => {
    return () => {
      for (const entry of photos) {
        if (entry.url !== null) URL.revokeObjectURL(entry.url);
      }
    };
  }, [photos]);

  const submit = useCallback(() => {
    const mediaId = photos[0]?.mediaId ?? null;
    if (docType === null) {
      setFieldError(t("mk.vf.doc_type_required"));
      return;
    }
    if (mediaId === null) {
      setFieldError(t("mk.vf.photo_required"));
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    /* سوق-10 (تكملة): رسالة الفشل السابقة تختفي عند إعادة المحاولة. */
    setActionNotice(null);
    submitVendorVerification({ docType, mediaId })
      .then(() => {
        /* ✓ في الزر (0.7) ثم تُغلق — الحالة قيد المراجعة تظهر في الصف. */
        setDone(true);
        window.setTimeout(() => {
          onDismiss();
          onSubmitted("pending");
        }, 700);
      })
      .catch((error: unknown) => {
        /* سوق-10 (تكملة — مراجعة Manus): الإرسال الفاشل لم يعد صامتاً —
         * كان catch يمسح الخطأ ولا يعرض شيئاً فيبقى المورد أمام زر لا
         * يستجيب. رد الخادم (400/500) يعرض إعلان role=alert «تعذّر الإرسال.»
         * فوق زر الإرسال — نفس مكوّن Notice ومكان إعلان المحرر من سوق-10 —
         * وفشل الشبكة نص الانقطاع نفسه الذي يستخدمه المحرر
         * (mk.ed.offline_banner). الورقة لا تُغلق ونوع الوثيقة والصورة
         * يبقيان كما هما. */
        setSubmitting(false);
        setFieldError(null);
        setActionNotice(error instanceof ApiError ? "failed" : "offline");
      });
  }, [docType, photos, submitting, onDismiss, onSubmitted]);

  const resetOnClose = () => {
    onDismiss();
    setDocType(null);
    setPhotos([]);
    setPickedFile(null);
    setFieldError(null);
    setSubmitting(false);
    setDone(false);
    setActionNotice(null);
  };

  return (
    <MarketSheet
      title={t("mk.vf.title")}
      open={open}
      onDismiss={resetOnClose}
      testId="market-verification-sheet"
    >
      <div className="market-vf">
        <p className="market-vf__body">{t("mk.vf.body")}</p>

        {status === "pending" ? (
          <div className="market-vf__state" data-testid="market-vf-pending">
            <span className="market-vf__badge market-vf__badge--info">{t("mk.ml.verify_pending")}</span>
            <p className="market-vf__state-body">{t("mk.vf.pending_body")}</p>
          </div>
        ) : null}

        {status === "verified" ? (
          <div className="market-vf__state" data-testid="market-vf-verified">
            <span className="market-vf__badge market-vf__badge--done">{t("mk.ml.verify_done")}</span>
            <p className="market-vf__state-body">{t("mk.vf.done_body")}</p>
          </div>
        ) : null}

        {status === "none" || status === "rejected" ? (
          <div className="market-vf__form" data-testid="market-vf-form">
            {status === "rejected" && rejectedReason !== null ? (
              <p className="market-vf__rejected" data-testid="market-vf-rejected" role="alert">
                {tf("mk.vf.rejected_banner", { السبب: rejectedReason })}
              </p>
            ) : null}
            <fieldset className="market-fieldset">
              <legend className="market-field__label">{t("mk.vf.doc_type")}</legend>
              {DOC_TYPES.map(entry => (
                <label key={entry.id} className="market-radio">
                  <input
                    type="radio"
                    name="market-vf-doc-type"
                    value={entry.id}
                    checked={docType === entry.id}
                    onChange={() => setDocType(entry.id)}
                    data-testid={`market-vf-doc-${entry.id}`}
                  />
                  <span>{t(entry.key)}</span>
                </label>
              ))}
              {fieldError !== null && docType === null ? (
                <span className="market-field__error" data-testid="market-vf-error-doc-type">
                  {fieldError}
                </span>
              ) : null}
            </fieldset>
            <PhotoUploader
              photos={photos}
              kind={null}
              categoryIcon={<MARKET_ICONS.image size={32} strokeWidth={1.5} aria-hidden="true" />}
              max={1}
              labelOverride={t("mk.vf.photo")}
              hintOverride={t("mk.vf.photo_hint")}
              documentMode
              onPick={files => void pick(files)}
              onRetry={() => {
                if (pickedFile !== null) void pick([pickedFile]);
              }}
              onRemove={() => {
                setPhotos([]);
                setPickedFile(null);
              }}
              onMoveEarlier={() => undefined}
              onMoveLater={() => undefined}
              /* خطأ الصورة يُعرض عند رافع الصور نفسه (خطوة 4 — كان يُضبط
               * ولا يُرى: الشرط القديم حصره بحالة بلا نوع وثيقة). */
              error={fieldError !== null && docType !== null ? fieldError : null}
            />
            <div className="market-vf__actions">
              {actionNotice !== null ? (
                /* سوق-10 (تكملة): إعلان فشل الإرسال فوق زر الإرسال —
                 * role="alert" من Notice بنبرة الخطأ (R10-B4/F-017)، نفس
                 * مكوّن Notice ومكان إعلان المحرر من سوق-10. */
                <Notice
                  tone="error"
                  className="market-vf__submit-notice"
                  data-testid="market-vf-submit-notice"
                >
                  {actionNotice === "offline" ? t("mk.ed.offline_banner") : t("mk.ed.publish_failed")}
                </Notice>
              ) : null}
              <button
                type="button"
                className="market-sheet-action--primary"
                disabled={submitting}
                onClick={submit}
                data-testid="market-vf-submit"
              >
                {done === true
                  ? t("mk.ml.done")
                  : status === "rejected"
                    ? t("mk.vf.resubmit")
                    : t("mk.vf.submit")}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </MarketSheet>
  );
}
