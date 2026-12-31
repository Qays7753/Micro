/**
 * د4 (أمر phase3-general — 27/12/2026): صورة للمشروع وصورة منفصلة للشخص —
 * كلاهما اختياري (رفع/استبدال وحذف) في صفحة الحساب. التصغير على الجهاز
 * أولاً (resizeImageForUpload) ثم الرفع بالغرض الصحيح ثم الوصل — الاستبدال
 * وحذف الملف القديمة خادمياً، والفشل يُبقي القديمة (رسالة بلا مسح). القراءة
 * لصاحب الصورة وحده الآن (عرض صورة المشروع لغيره يأتي مع ديليفري 6.2).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Notice } from "@/components/primitives";
import { t } from "@/application/profile/strings";
import { resizeImageForUpload } from "@/application/market";
import {
  fetchAccountPhotos,
  removeAccountPhoto,
  setAccountPhoto,
  type AccountPhotos,
} from "@/application/network";

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

type PhotoKind = "project" | "identity";

function kindLabel(kind: PhotoKind): string {
  return kind === "project" ? t("pf.photos.project_label") : t("pf.photos.identity_label");
}

function mediaIdOf(photos: AccountPhotos | null, kind: PhotoKind): string | null {
  if (photos === null) return null;
  return kind === "project" ? photos.projectPhotoMediaId : photos.identityPhotoMediaId;
}

/** خانة صورة واحدة: رفع/استبدال/حذف + معاينة المالك + رسالة صادقة. */
function PhotoSlot({
  kind,
  photos,
  onRefresh,
}: {
  kind: PhotoKind;
  photos: AccountPhotos | null;
  onRefresh: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const currentId = mediaIdOf(photos, kind);

  async function upload(file: File) {
    setError(null);
    setNotice(null);
    if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      setError("يجب أن تكون الصورة بصيغة JPG أو PNG أو WebP. لم تتغير صورتك الحالية.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("حجم الصورة أكبر من 5 ميغابايت. لم تتغير صورتك الحالية.");
      return;
    }
    setBusy(true);
    try {
      const resized = await resizeImageForUpload(file);
      await setAccountPhoto(kind, resized.blob);
      setNotice(currentId === null ? "أُضيفت الصورة." : "استُبدلت الصورة.");
      onRefresh();
    } catch {
      setError("تعذّر حفظ الصورة. تحقّق من اتصالك وحاول مرة أخرى. لم تتغير صورتك الحالية.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await removeAccountPhoto(kind);
      setNotice("أُزيلت الصورة.");
      onRefresh();
    } catch {
      setError("تعذّر حذف الصورة الآن — أعد المحاولة.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="micro-profile-photo" data-testid={`account-photo-${kind}`}>
      <span>{kindLabel(kind)}</span>
      {currentId !== null ? (
        <img
          src={`/api/media/${currentId}`}
          alt={kindLabel(kind)}
          className="micro-profile-photo-preview"
          data-testid={`account-photo-${kind}-preview`}
        />
      ) : (
        <span className="micro-profile-photo-empty">لا توجد صورة. إضافتها اختيارية.</span>
      )}
      <div className="micro-form-actions">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="micro-photo-input"
          data-testid={`account-photo-${kind}-input`}
          onChange={event => {
            const file = event.target.files?.[0];
            if (file !== undefined) void upload(file);
            event.target.value = "";
          }}
        />
        <Button action="quiet" disabled={busy} onClick={() => fileRef.current?.click()}>
          {currentId === null ? t("pf.photos.upload") : t("pf.photos.replace")}
        </Button>
        {currentId !== null ? (
          <Button action="secondary" disabled={busy} onClick={() => void remove()}>
            احذف الصورة
          </Button>
        ) : null}
      </div>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      {notice !== null ? (
        <p className="micro-save-note" role="status">
          {notice}
        </p>
      ) : null}
    </div>
  );
}

export function AccountPhotosSection() {
  const [photos, setPhotos] = useState<AccountPhotos | null>(null);
  /* مراجعة الكود على PR رقم 479 (27/12/2026 — الخطأ 1): refresh ثابتة
   * بuseCallback — كانت تُنشأ في كل رسم وهي نفسها في اعتماديات
   * useEffect فتتكرر نداءات /api/account/photos بلا توقف. */
  const refresh = useCallback(() => {
    void fetchAccountPhotos()
      .then(setPhotos)
      .catch(() => setPhotos(null));
  }, []);
  useEffect(refresh, [refresh]);
  return (
    <section className="micro-profile-account" aria-label={t("pf.photos.aria")} data-testid="account-photos">
      <h2>{t("pf.photos.title")}</h2>
      <p className="micro-profile-future-note">{t("pf.photos.note")}</p>
      <PhotoSlot kind="project" photos={photos} onRefresh={refresh} />
      <PhotoSlot kind="identity" photos={photos} onRefresh={refresh} />
    </section>
  );
}
