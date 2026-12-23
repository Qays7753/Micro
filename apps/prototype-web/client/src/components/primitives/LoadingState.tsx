/**
 * مكوّن التحميل الواحد (أمر ما قبل الإطلاق 6.6 — SYS-46): كل أسطح التحميل
 * تعرضه — role="status" للقارئ + aria-busy + نص ظاهر؛ المرئيات الخاصة
 * بالسطح تمرَّر أبناءً (العنقود الهيكلية مثلاً) والنص من كتالوج السطح.
 * ورقة فقط: لا استيراد من app/application/storage.
 */
import type { ReactNode } from "react";

export interface LoadingStateProps {
  label: string;
  className?: string;
  children?: ReactNode;
  "data-testid"?: string;
}

export function LoadingState({ label, className, children, ...rest }: LoadingStateProps) {
  return (
    <div className={className ?? "micro-prim-loading"} role="status" aria-busy="true" {...rest}>
      {children}
      <span className="micro-prim-loading__label">{label}</span>
    </div>
  );
}
