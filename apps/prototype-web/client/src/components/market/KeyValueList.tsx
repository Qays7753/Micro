/**
 * KeyValueList — قائمة معلومات التعامل والخصائص (سوق Micro — الموجة 3،
 * أمر docs/market/orders/wave-3.md الخطوة 2؛ مواصفة 2.1.5 وجدول M-09-7):
 * نسختان — icon: الأيقونة 20 بلون ثانوي مكان المفتاح المرئي ثم القيمة
 * بلا حد للأسطر مع trailing بعد 8، والمفتاح مخفي بصرياً وظاهر لقارئ
 * الشاشة «المفتاح: القيمة»؛ وdefault: «المادة: كرتون». بين الصفوف 12
 * وبلا فواصل. القيمة شارات (طرق الدفع): صف شارات ينكسر. النصوص من
 * كتالوج mk.* والأيقونات من خريطة السوق.
 */

import type { LucideIcon } from "lucide-react";

/** مفتاح القارئ (المخفي بصرياً في icon) — نص الكتالوج مع القيمة. */
export interface KeyValueItem {
  /** مفتاح قارئ الشاشة (نص كتالوج جاهز بالمتغيرات — أو فارغ للاقتصاص). */
  ariaKey: string;
  icon?: LucideIcon;
  /** القيمة المرئية — نص أو عناصر (شارات الدفع مثلاً). */
  children: React.ReactNode;
  /** شارة بعد القيمة (متاح الآن / خارج الساعات). */
  trailing?: React.ReactNode;
}

export interface KeyValueListProps {
  variant: "default" | "icon";
  items: KeyValueItem[];
  testId?: string;
}

export function KeyValueList({ variant, items, testId }: KeyValueListProps) {
  return (
    <ul
      className={variant === "icon" ? "market-kv market-kv--icon" : "market-kv"}
      data-testid={testId ?? "market-kv-list"}
    >
      {items.map((item, index) => (
        <li className="market-kv__row" key={item.ariaKey || index}>
          {variant === "icon" && item.icon !== undefined ? (
            <span className="market-kv__icon" aria-hidden="true">
              <item.icon size={20} strokeWidth={1.5} />
            </span>
          ) : null}
          {variant === "default" ? (
            <span className="market-kv__key">{item.ariaKey}:</span>
          ) : (
            <span className="market-sr-only">{item.ariaKey}: </span>
          )}
          <span className="market-kv__value">
            {item.children}
            {item.trailing !== undefined ? (
              <span className="market-kv__trailing">{item.trailing}</span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
