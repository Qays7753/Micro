/**
 * OrderRow (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 4؛ مواصفة الشاشات 2.1.9 «مانج 2.6»): صف إعلاناتي — علامة الغلاف
 * (64) بعمود النص (العنوان مقصوصاً بسطر، فالكابتن [السعر بصيغة البطاقة
 * و«الإعلان {الرقم}»]، فالشارة في سطر خاص ومعها extraStatus، فأسطر
 * الـmeta بحسب الحالة)، وسطر الإجراءات تحت العمود: الزر السريع أوله
 * وزر «⋯» آخره (320: الزر والعمود لا يتسعان في سطر واحد — قاعدة
 * 2.1.9 نفسها). قارئ الشاشة يقرأ الصف رابطاً بصيغته. كل قيمة تمر جاهزة
 * من الأب؛ المكوّن عرض خالص بلا حساب.
 */

import { t, tf } from "@/application/market/strings";
import { formatMarketDate } from "@/components/market";
import { formatMarketDays } from "@/application/market";
import { MARKET_ICONS } from "./marketIcons";
import { ListingStatusBadge } from "./ListingStatusBadge";
import { formatRelativeTime } from "./marketFormat";
import type { MyListingRowDto } from "@/application/market";
import { metaLinesOf, statusKeyOf } from "@/application/market";

export interface OrderRowAction {
  /** تسمية الزر السريع (مفتاح الكتالوج مصوغاً في الأب). */
  label: string;
  onAction: () => void;
  /** ✓ في الزر بعد النجاح (ح40). */
  done?: boolean;
}

export interface OrderRowProps {
  row: MyListingRowDto;
  /** السعر المصوغ (النص الجاهز بصيغة البطاقة — 3.4 يحسمه الخادم). */
  priceText: string;
  /** الزر السريع بحسب الحالة (3.1) — أو لا شيء. */
  action: OrderRowAction | null;
  /** زر «⋯» (أفعال الحالة تفتح الورقة في الأب) — أو لا شيء. */
  more: { open: boolean; onOpen: () => void } | null;
  /** فتح الصف نفسه (المحرر للمسودة والتفاصيل بعرض المالك لما عداها). */
  onOpenRow: () => void;
  /** اليوم بمللي للوقت النسبي. */
  now: number;
  testId?: string;
}

export function OrderRow({ row, priceText, action, more, onOpenRow, now, testId }: OrderRowProps) {
  const meta: string[] = metaLinesOf(row).map(line => {
    if (line.kind === "stats") {
      return tf("mk.ml.meta_stats", {
        N: String(row.stats30.views),
        M: String(row.stats30.contacts),
      });
    }
    if (line.kind === "hide_in") {
      /* سوق-67: المدة بصيغة العدد والمعدود. */
      return tf("mk.ml.meta_hide_in", { المدة: formatMarketDays(row.hideInDays ?? 0) });
    }
    if (line.kind === "hidden_at") {
      /* سوق-68: التاريخ بصيغة dd/mm/yyyy عبر formatMarketDate. */
      return tf("mk.ml.meta_hidden_at", {
        التاريخ: formatMarketDate(row.hiddenAt ?? now),
      });
    }
    if (line.kind === "reason") {
      return tf("mk.ml.meta_reason", { السبب: row.reason ?? "" });
    }
    return tf("mk.ml.meta_edited", { الوقت: formatRelativeTime(row.updatedAt, now) });
  });
  /* caption = نص السعر الجاهز بصيغة البطاقة (3.4) — orderPriceText يشمل
   * الوحدة للمنتجات أصلاً «12.500 د / كرتونة» فلا تُكرر هنا (خطوة 5:
   * فحوص الواجهة كشفت تكرار الوحدة مرتين عند الثابت بمنتج ذي وحدة). */
  const caption = priceText;
  const aria = tf("mk.ml.a11y_row", {
    العنوان: row.title,
    الحالة: t(statusKeyOf(row.status) ?? "mk.ml.status_admin"),
    السعر: caption,
    الرقم: String(row.listingNo),
    التفاصيل: meta.join("، "),
  });
  return (
    <div className="market-order-row" data-testid={testId ?? `market-order-row-${row.id}`}>
      <button type="button" className="market-order-row__main" onClick={onOpenRow} aria-label={aria}>
        {row.coverUrl ? (
          <img
            src={row.coverUrl}
            alt=""
            loading="lazy"
            className="market-order-row__mark"
            onError={event => {
              (event.currentTarget as HTMLImageElement).style.visibility = "hidden";
            }}
          />
        ) : (
          <span className="market-order-row__mark market-order-row__mark--fallback">
            <MARKET_ICONS.image size={24} strokeWidth={1.5} aria-hidden="true" />
          </span>
        )}
        <span className="market-order-row__text">
          <span className="market-order-row__label">{row.title}</span>
          <span className="market-order-row__caption">
            {caption} · {tf("mk.ml.ad_no", { الرقم: String(row.listingNo) })}
          </span>
          <ListingStatusBadge status={row.status} revisionPending={row.revisionStatus === "pending"} />
          {meta.map((line, index) => (
            <span key={index} className="market-order-row__meta">
              {line}
            </span>
          ))}
        </span>
      </button>
      <div className="market-order-row__actions">
        {action ? (
          <button
            type="button"
            className="market-order-row__action"
            data-testid={`market-order-action-${row.id}`}
            onClick={action.onAction}
            disabled={action.done}
          >
            {action.done === true ? t("mk.ml.done") : action.label}
          </button>
        ) : null}
        {more ? (
          <button
            type="button"
            className="market-order-row__more"
            data-testid={`market-order-more-${row.id}`}
            aria-label={tf("mk.ml.a11y_more", { العنوان: row.title })}
            aria-expanded={more.open}
            onClick={more.onOpen}
          >
            <MARKET_ICONS.moreHorizontal size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
