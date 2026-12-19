/**
 * MarketSheet — ورقة السوق (سوق Micro — الموجة 2، أمر docs/market/orders/
 * wave-2.md الخطوة 4؛ مواصفة الشاشات 2.1.12): الورقة من الأسفل على vaul
 * Drawer القائم في components/ui/drawer.tsx (الاعتماد موجود — لا تثبيت)،
 * RTL بميراث اتجاه المستند، ارتفاع المحتوى حتى 92% أو 92% ثابتاً مع
 * الصفحات (لا تقفز الورقة بين الصفحات)، رأس بعنوان و«✕»، ورجوع النظام
 * وسحب الحافة يعودان صفحة أولاً (عبر onSystemBack) ثم يغلقان من الأولى —
 * كل ورقة تدفع حالتَي تاريخ واحدة عند الفتح وتستهلكها عند الإغلاق فلا
 * يبقى أثر ميت. التركيز ينتقل لأول عنصر (Radix Dialog) ويعلن Radix عنوان
 * الورقة لقارئ الشاشة (DrawerTitle)، و«تقليل الحركة» تلاشٍ (market.css).
 * نص الواجهة من الكتالوج وحده.
 */

import { useEffect, useRef } from "react";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { X } from "lucide-react";
import { t } from "@/application/market/strings";

export interface MarketSheetProps {
  /** عنوان الورقة — يُعلن لقارئ الشاشة (DrawerTitle). */
  title: string;
  open: boolean;
  /** إغلاق الورقة (سحب/«✕»/ESC/رجوع النظام من الصفحة الأولى). */
  onDismiss: () => void;
  /** رجوع النظام داخل الورقة: يعيد صفحة إن عاد true (ثم تبقى الحالة) —
   * يغلق الورقة إن عاد false أو لم يوجد (2.1.12). */
  onSystemBack?: () => boolean;
  /** صفحات مكدسة (M-08): ارتفاع ثابت 92% بلا قفزة بين الصفحات. */
  pages?: boolean;
  /** للتمييز في الاختبارات. */
  testId?: string;
  children: React.ReactNode;
}

let sheetSequence = 0;

export function MarketSheet({
  title,
  open,
  onDismiss,
  onSystemBack,
  pages = false,
  testId,
  children,
}: MarketSheetProps) {
  /* مراجع لأحدث نداءات الإغلاق/الرجوع كي لا يعاد أثر التاريخ بكل رسم. */
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const systemBackRef = useRef(onSystemBack);
  systemBackRef.current = onSystemBack;
  const sentinel = useRef<string | null>(null);
  /* عدد حالات التاريخ المدفوعة: واحدة لكل فتح (المستهلكة عند الإغلاق). */
  useEffect(() => {
    if (!open) return;
    const marker = `mk-sheet-${++sheetSequence}`;
    sentinel.current = marker;
    window.history.pushState({ mkSheet: marker }, "");
    const onPopState = () => {
      if (systemBackRef.current?.() === true) {
        /* الصفحة الثانية استهلكت الرجوع — تبقى الحالة للأثر التالي. */
        window.history.pushState({ mkSheet: marker }, "");
        return;
      }
      sentinel.current = null;
      dismissRef.current();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (sentinel.current === marker && window.history.state?.mkSheet === marker) {
        /* إغلاق برمجي (✕ أو سحب أو تطبيق): استهلاك الحالة المدفوعة
         * كي لا يبقى رجوع ميت بعدها. */
        sentinel.current = null;
        window.history.back();
      } else {
        sentinel.current = null;
      }
    };
  }, [open]);

  return (
    /* autoFocus: التركيز على أول عنصر عند الفتح (2.1.12) — vaul يعطّله
     * افتراضياً فيمنع رادكس تركيز أول عنصر؛ أمر الموجة 2 الخطوة 4 يطلبه،
     * وكشفته اختبارات لوحة المفاتيح في الخطوة 7. */
    <Drawer open={open} onOpenChange={next => (next ? undefined : onDismiss())} autoFocus>
      <DrawerContent
        className={pages ? "market-sheet market-sheet--pages" : "market-sheet"}
        data-testid={testId ?? "market-sheet"}
      >
        <div className="market-sheet__head">
          <DrawerTitle asChild>
            <h2 className="market-sheet__title">{title}</h2>
          </DrawerTitle>
          <button
            type="button"
            className="market-sheet__close"
            onClick={onDismiss}
            aria-label={t("mk.sheet.close")}
          >
            <X size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
        <div className="market-sheet__body">{children}</div>
      </DrawerContent>
    </Drawer>
  );
}
