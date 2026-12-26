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

/* سوق-3 (أمر المرحلة 1-ب): علامة دخيل — آخر ورقة أُغلقت برمجياً ولم
 * يُستهلك أثر تاريخها بعد. إغلاق الأولى يستدعي history.back() وهو غير
 * فوري، فتضيف الثانية سجلها ثم يصل الرجوع فيزيل سجل الثانية ويغلقها
 * لحظة ظهورها (إعلاناتي ← «⋯» ← «أوقف»/«احذف»، والإعلان ← «المزيد» ←
 * «أبلغ»، وكل الفلاتر ← «الموقع»). الحل: الثانية تستبدل أثر اليتيم
 * بدل الدفع فوقه، والرجوع المؤجل لا يعمل إلا إن بقي أثر اليتيم هو
 * الحالي، وأول سطر في onPopState يمنع إغلاق الورقتين معاً حين تكون
 * واحدة فوق أخرى. */
let orphanMarker: string | null = null;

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
    if (orphanMarker !== null && window.history.state?.mkSheet === orphanMarker) {
      /* ورقة فوق أثر يتيم: استبدال أثر اليتيم بأثرنا — لا دفع فوقه،
       * فالرجوع المؤجل لليتيم لن يمسنا. */
      orphanMarker = null;
      window.history.replaceState({ mkSheet: marker }, "");
    } else {
      window.history.pushState({ mkSheet: marker }, "");
    }
    const onPopState = () => {
      /* رجوع وصلنا ونحن أثر التاريخ الحالي: ورقة تحتنا أغلقت (دخيلها
       * استُبدل أو استُهلك) — لا يغلق الرجوع الورقتين معاً. */
      if (window.history.state?.mkSheet === marker) return;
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
         * كي لا يبقى رجوع ميت بعدها — مؤجل إلى نهاية القرص كي لا يزيل
         * سجل ورقة فُتحت في نفس اللحظة (سوق-3). */
        sentinel.current = null;
        orphanMarker = marker;
        window.setTimeout(() => {
          if (orphanMarker !== marker) return;
          orphanMarker = null;
          if (window.history.state?.mkSheet === marker) window.history.back();
        }, 0);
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
