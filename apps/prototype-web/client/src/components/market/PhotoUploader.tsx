/**
 * PhotoUploader — رافع صور المحرر (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 3؛ مواصفة S-05.1 والكونسبت §8.6
 * والملحق 2.3): حتى 6 صور، الأولى «الغلاف»، وترتيبها بالتقديم والتأخير
 * («قدّمها/أخّرها» — بدل السحب المسموح في المواصفة)، وتقدم الرفع لكل
 * صورة في بلاطتها، والفشل بالاسم مع «أعد المحاولة» و«أزل» (§20)،
 * والاختيار من الكاميرا أو المعرض، وبديل القسم عند تعذر التحميل
 * (لا مساحة فارغة). النصوص من كتالوج mk.* حصراً.
 */

import { useId } from "react";
import { MARKET_ICONS } from "./marketIcons";
import { t, tf } from "@/application/market/strings";

export interface PhotoTile {
  /** مفتاح البلاطة الفريد (سوق-8 — المرحلة 1-ب): هواتف كثيرة تسمي كل
   * الصور image.jpg فالاسم لا يصلح مفتاحاً ولا معرّفاً — المفتاح فريد
   * دائماً والاسم للعرض وحده. */
  tileId: string;
  /** معرّف الوسيط بعد رفعه (فاشل الرفع → null مع الاسم). */
  mediaId: string | null;
  fileName: string;
  /** عنوان URL للعرض بعد الرفع. */
  url: string | null;
  status: "pending" | "uploading" | "failed" | "done";
  /** سبب الفشل الصريح (ص7 — أمر 29/12/2026): 409 ملف المورد يُعرض برسالته
   * وزر فتح الورقة؛ باقي الأخطاء تبقى الرسالة العامة. */
  failReason?: "vendor_profile" | null;
}

export interface PhotoUploaderProps {
  photos: PhotoTile[];
  /** نوع القسم لسطر النص المساعد (منتجات/خدمات) وبديل الأيقونة. */
  kind: "product" | "service" | null;
  categoryIcon: React.ReactNode;
  max: number;
  onPick: (files: File[]) => void;
  onRetry: (tileId: string) => void;
  onRemove: (tileId: string) => void;
  onMoveEarlier: (tileId: string) => void;
  onMoveLater: (tileId: string) => void;
  /** ص7: فتح ورقة ملف المورد عند فشل الرفع بـ409 ملف المورد الناقص. */
  onOpenVendorProfile?: () => void;
  error: string | null;
  /* ─── الموجة 6 (S-04 — أمر wave-6.md الخطوة 3): تجاوز التسمية والسطر
   * المساعد من كتالوج الموجة (وثيقة واحدة بلا وسم «الغلاف» ولا ترتيب) —
   * كلها اختيارية وبلا قيم تبقى سلوك المحرر كما هو حرفياً. ─── */
  /** بديل التسمية («صورة الوثيقة» بدل «الصور"). */
  labelOverride?: string;
  /** بديل السطر المساعد. */
  hintOverride?: string;
  /** بلا وسم «الغلاف» وأزرار التقديم/التأخير — وثيقة واحدة. */
  documentMode?: boolean;
}

export function PhotoUploader({
  photos,
  kind,
  categoryIcon,
  max,
  onPick,
  onRetry,
  onRemove,
  onMoveEarlier,
  onMoveLater,
  onOpenVendorProfile,
  error,
  labelOverride,
  hintOverride,
  documentMode = false,
}: PhotoUploaderProps) {
  const inputId = useId();
  const hintKey = kind === "service" ? "mk.ed.photos_hint_service" : "mk.ed.photos_hint_product";
  const CameraIcon = MARKET_ICONS.camera;
  const TrashIcon = MARKET_ICONS.trash;
  return (
    <div className="market-photo-uploader" data-testid="market-photo-uploader">
      <span className="market-field__label">{labelOverride ?? t("mk.ed.photos")}</span>
      <div className="market-photo-grid" role="list">
        {photos.map((photo, index) => (
          <div
            key={photo.tileId}
            className={
              photo.status === "failed" ? "market-photo-tile market-photo-tile--failed" : "market-photo-tile"
            }
            role="listitem"
            data-testid="market-photo-tile"
            data-name={photo.fileName}
          >
            {photo.url !== null ? (
              <img src={photo.url} alt={photo.fileName} className="market-photo-tile__image" />
            ) : (
              <span className="market-photo-tile__fallback" aria-hidden="true">
                {categoryIcon}
              </span>
            )}
            {index === 0 && !documentMode ? (
              <span className="market-photo-tile__cover">{t("mk.ed.photos_cover")}</span>
            ) : null}
            {photo.status === "uploading" ? (
              <span
                className="market-photo-tile__progress"
                data-testid="market-photo-progress"
                aria-hidden="true"
              >
                <span className="market-photo-tile__bar" />
              </span>
            ) : null}
            {photo.status === "failed" && photo.failReason === "vendor_profile" ? (
              <span className="market-photo-tile__error" data-testid="market-photo-error">
                {t("mk.ed.photos_vendor_profile_required")}
                <button
                  type="button"
                  className="market-photo-tile__action"
                  data-testid="market-photo-open-vendor-profile"
                  onClick={() => onOpenVendorProfile?.()}
                >
                  {t("mk.ed.photos_vendor_profile_open")}
                </button>
              </span>
            ) : null}
            {photo.status === "failed" && photo.failReason !== "vendor_profile" ? (
              <span className="market-photo-tile__error" data-testid="market-photo-error">
                {tf("mk.ed.photos_upload_failed", { "اسم الصورة": photo.fileName })}
              </span>
            ) : null}
            {photo.status === "failed" ? (
              <div className="market-photo-tile__actions">
                <button
                  type="button"
                  className="market-photo-tile__action"
                  onClick={() => onRetry(photo.tileId)}
                >
                  {t("mk.ed.photos_retry")}
                </button>
                <button
                  type="button"
                  className="market-photo-tile__action"
                  onClick={() => onRemove(photo.tileId)}
                >
                  {t("mk.ed.photos_remove")}
                </button>
              </div>
            ) : (
              <div className="market-photo-tile__actions">
                <button
                  type="button"
                  className="market-photo-tile__action"
                  onClick={() => onMoveEarlier(photo.tileId)}
                  disabled={index === 0}
                  aria-label={`${t("mk.ed.photos_move_earlier")} ${photo.fileName}`}
                >
                  <MARKET_ICONS.grip size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="market-photo-tile__action"
                  onClick={() => onMoveLater(photo.tileId)}
                  disabled={index === photos.length - 1}
                  aria-label={`${t("mk.ed.photos_move_later")} ${photo.fileName}`}
                >
                  <MARKET_ICONS.forward size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="market-photo-tile__action market-photo-tile__action--remove"
                  onClick={() => onRemove(photo.tileId)}
                  aria-label={`${t("mk.ed.photos_remove")} ${photo.fileName}`}
                >
                  <TrashIcon size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        ))}
        {photos.length < max ? (
          <label className="market-photo-add" htmlFor={inputId} data-testid="market-photo-add">
            <CameraIcon size={20} strokeWidth={1.5} aria-hidden="true" />
            <span>{t("mk.ed.photos_add")}</span>
            <input
              id={inputId}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple={documentMode ? undefined : true}
              className="market-photo-add__input"
              onChange={event => {
                const files = Array.from(event.target.files ?? []);
                if (files.length > 0) onPick(files);
                event.target.value = "";
              }}
            />
          </label>
        ) : (
          <span className="market-photo-limit">{t("mk.ed.photos_limit")}</span>
        )}
      </div>
      <span className="market-field__hint">{hintOverride ?? t(hintKey)}</span>
      {error !== null ? (
        <span className="market-field__error" data-testid="market-field-error-photos">
          {error}
        </span>
      ) : null}
    </div>
  );
}
