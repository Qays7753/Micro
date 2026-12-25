/**
 * GalleryViewer — المعرض بملء الشاشة (M-10، سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 2؛ مواصفة 2.1.3 mode=viewer):
 * عرض ملء الشاشة فوق الصفحة، سحب أفقي مغناطيسي بين الصور، زر «✕» للإغلاق
 * ورجوع النظام يغلق (يستهلك أثر تاريخ واحداً كالورق — نمط MarketSheet
 * نفسه)، والوصف لقارئ الشاشة «صورة {N} من {العدد}، {العنوان}». يفتح من
 * معرض التفاصيل بانتقال متصل (نفس الصورة الحالية). النصوص من كتالوج mk.*.
 */

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { t, tf } from "@/application/market/strings";
import type { GalleryImage } from "./Gallery";

export interface GalleryViewerProps {
  open: boolean;
  images: GalleryImage[];
  /** فهرس الصورة الابتدائية (الصورة المضغوطة من المعرض). */
  initialIndex: number;
  /** عنوان الإعلان — يُقرأ في وصف قارئ الشاشة. */
  title: string;
  onClose: () => void;
  testId?: string;
}

let viewerSequence = 0;

export function GalleryViewer({ open, images, initialIndex, title, onClose, testId }: GalleryViewerProps) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const sentinel = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const marker = `mk-viewer-${++viewerSequence}`;
    sentinel.current = marker;
    window.history.pushState({ mkViewer: marker }, "");
    const onPopState = () => {
      sentinel.current = null;
      closeRef.current();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (sentinel.current === marker && window.history.state?.mkViewer === marker) {
        sentinel.current = null;
        window.history.back();
      } else {
        sentinel.current = null;
      }
    };
  }, [open]);

  const start = Math.max(0, Math.min(initialIndex, images.length - 1));
  /* سوق-25 (أمر المرحلة 1-ب): الحوار لا يُرسم إلا مفتوحاً — بعد كل
   * الخطافات وقبل الرسم الأخير؛ قبله كانت الطبقة السوداء تغطي صفحة
   * الإعلان دائماً للزائر والمسجّل، بصورة أو بدونها، وزر الإغلاق لا
   * يغيّر open إلا بعد أن يكون الحوار قد غطى الصفحة أصلاً. */
  if (!open) return null;
  return (
    <div className="market-viewer" role="dialog" aria-modal="true" data-testid={testId ?? "market-viewer"}>
      <button
        type="button"
        className="market-viewer__close"
        onClick={onClose}
        aria-label={t("mk.d.viewer_close")}
        data-testid="market-viewer-close"
      >
        <X size={24} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <div className="market-viewer__track">
        {images.map((image, index) => (
          <img
            key={image.mediaId}
            src={image.url}
            alt={tf("mk.d.viewer_count", { N: index + 1, العدد: images.length, العنوان: title })}
            className="market-viewer__image"
            ref={
              index === start
                ? (node: HTMLImageElement | null) => {
                    /* الانطلاق من الصورة المضغوطة نفسها — انتقال متصل (M-09). */
                    node?.scrollIntoView?.({ behavior: "instant", inline: "center" });
                  }
                : undefined
            }
          />
        ))}
      </div>
    </div>
  );
}
