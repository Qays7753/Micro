/**
 * 6.7 (SYS-50 — أمر ما قبل الإطلاق): عقد حوار أوراق التوصيل. التصريح
 * (role="dialog" وaria-modal="true") يكتب في السطح نفسه ليصرحه الحارس
 * (check-a11y-dialog-surfaces)؛ هذا الخطاف يملك التركيز الأولي وEsc
 * وعودة التركيز بعد الإغلاق. يبقى في بيوت التوصيل (D-002: لا نقل
 * لمكونات التوصيل إلى المكتبة) وبلا فخ Tab بقرار OD-A11Y (الفخ للقفل
 * الأمني وحده).
 */
import { useEffect, useRef, type KeyboardEvent } from "react";

/** تركيز أولي + Esc + عودة التركيز — يُنشر على عنصر الورقة. */
export function useSheetDialog(onEscape: () => void) {
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  /* عودة التركيز: تُلتقط عند أول رسم — قبل أن يركّز المرجع الورقة —
   * (undefined = لم تُلتقط بعد؛ null = لا عنصر مركّز قبل الفتح). */
  const restoreRef = useRef<HTMLElement | null | undefined>(undefined);
  if (restoreRef.current === undefined) {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  const captured = restoreRef.current;

  useEffect(
    () => () => {
      captured?.focus();
    },
    [captured],
  );

  return {
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (event.key === "Escape") {
        event.stopPropagation();
        escapeRef.current();
      }
    },
    /** مرجع يستدعى على العنصر: يركّز الورقة أولًا (tabIndex=-1 في السطح). */
    focusRef(node: HTMLElement | null) {
      node?.focus();
    },
  };
}
