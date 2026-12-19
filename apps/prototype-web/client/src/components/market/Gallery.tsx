/**
 * Gallery — معرض تفاصيل الإعلان (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 2؛ مواصفة الشاشات 2.1.3 وM-09):
 * صورة بعرض الشاشة (bleed) بنسبة 4:3 تحت الشريط مباشرة، سحب أفقي بتمرير
 * مغناطيسي (snap)، ونقاط الصورة الحالية تحت الصورة داخل هامش الصفحة،
 * وصورة واحدة بلا نقاط ولا تمرير. الضغط على صورة يفتح M-10 (GalleryViewer)
 * بانتقال متصل. فشل تحميل صورة → بديل القسم في مكانها (2.1.1). الأزرار
 * فوق الصورة (overlays: الحفظ وحده في M-09) تتمر مع الصورة ولا تثبت.
 * قارئ الشاشة: الأزرار قبل الصور في ترتيب التركيز. النصوص من كتالوج mk.*.
 */

import { useRef, useState } from "react";
import { t, tf } from "@/application/market/strings";
import { categoryIconByName } from "./marketIcons";

/** صورة المعرض كما تصل من الخادم — الغلاف أولاً بترتيب المورد، حتى 6. */
export interface GalleryImage {
  url: string;
  mediaId: string;
}

export interface GalleryProps {
  images: GalleryImage[];
  /** أيقونة القسم الرئيسي (اسم قاعدة البيانات) — بديل فشل الصورة. */
  categoryIcon: string | null;
  /** أزرار فوق الصورة (start/end) — تتمر مع الصورة (2.1.3). */
  overlays?: { start?: React.ReactNode; end?: React.ReactNode };
  /** الضغط على صورة يفتح M-10 بداية من الصورة نفسها. */
  onOpenViewer: (index: number) => void;
  /** للتمييز في الاختبارات. */
  testId?: string;
}

/** صورة واحدة ببديل القسم عند فشلها. */
function GallerySlide({
  image,
  index,
  categoryIcon,
  onOpenViewer,
}: {
  image: GalleryImage;
  index: number;
  categoryIcon: string | null;
  onOpenViewer: (index: number) => void;
}) {
  const [failed, setFailed] = useState(false);
  const FallbackIcon = categoryIconByName(categoryIcon);
  if (failed) {
    return (
      <div className="market-gallery__fallback" aria-hidden="true" data-testid="market-gallery-fallback">
        <FallbackIcon size={48} strokeWidth={1.5} />
      </div>
    );
  }
  return (
    <button
      type="button"
      className="market-gallery__slide"
      onClick={() => onOpenViewer(index)}
      aria-label={tf("mk.d.image_aria", { N: index + 1 })}
      data-testid="market-gallery-slide"
    >
      <img
        src={image.url}
        alt=""
        className="market-gallery__image"
        loading={index === 0 ? "eager" : "lazy"}
        onError={() => setFailed(true)}
      />
    </button>
  );
}

export function Gallery({ images, categoryIcon, overlays, onOpenViewer, testId }: GalleryProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const single = images.length <= 1;

  function onTrackScroll() {
    const track = trackRef.current;
    if (track === null || track.clientWidth === 0) return;
    /* RTL: scrollLeft يتراكم سالباً في المتصفحات الحديثة — القيمة المطلقة
     * هي الإزاحة نفسها أياً كان الاتجاه فالصورة الحالية حتمية. */
    const offset = Math.abs(track.scrollLeft);
    const next = Math.min(images.length - 1, Math.round(offset / track.clientWidth));
    if (next !== activeIndex) setActiveIndex(next);
  }

  if (images.length === 0) {
    /* بلا صور: بديل القسم بعرض كامل (4:3) — المعرض نفسه يبقى للهيكل. */
    const FallbackIcon = categoryIconByName(categoryIcon);
    return (
      <div className="market-gallery market-gallery--empty" data-testid={testId ?? "market-gallery"}>
        <div className="market-gallery__fallback" aria-hidden="true">
          <FallbackIcon size={48} strokeWidth={1.5} />
        </div>
        {overlays?.start ?? null}
      </div>
    );
  }
  return (
    <div className="market-gallery" data-testid={testId ?? "market-gallery"}>
      {/* الأزرار قبل الصور في ترتيب التركيز (2.1.3). */}
      {overlays?.start ?? null}
      {overlays?.end ?? null}
      <div
        ref={trackRef}
        onScroll={onTrackScroll}
        className={single ? "market-gallery__track market-gallery__track--single" : "market-gallery__track"}
        role={single ? undefined : "list"}
        aria-label={t("mk.d.gallery_label")}
      >
        {images.map((image, index) => (
          <div role={single ? undefined : "listitem"} key={image.mediaId} className="market-gallery__item">
            <GallerySlide
              image={image}
              index={index}
              categoryIcon={categoryIcon}
              onOpenViewer={onOpenViewer}
            />
          </div>
        ))}
      </div>
      {single ? null : (
        <div className="market-gallery__dots" aria-hidden="true" data-testid="market-gallery-dots">
          {images.map((image, index) => (
            <span
              key={image.mediaId}
              className={
                index === activeIndex
                  ? "market-gallery__dot market-gallery__dot--active"
                  : "market-gallery__dot"
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
