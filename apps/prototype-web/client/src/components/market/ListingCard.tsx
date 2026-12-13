/**
 * ListingCard — بطاقة الإعلان الموحدة (الموجة 1؛ مواصفة الشاشات 2.1.1
 * والكونسبت §9): مربعة، الصورة أولاً، وفوقها ثلاثة فقط (زر الحفظ معطلاً
 * حتى M-11، وشارة التحقق، ووسم حالة واحد)، ثم العنوان سطران، فالسعر
 * أبرز سطر نصي («المبلغ لا يُقص أبداً» والوحدة تنكسر سطراً)، فأقل طلب،
 * فالمكان والوقت النسبي وأيقونة التوصيل، وسطر «قد لا يكون محدّثاً»
 * لإعلان «يحتاج تأكيد التوفر». بلا أزرار تواصل إطلاقاً [قرار 8].
 * كل النصوص من كتالوج mk.*؛ الأيقونات من خريطة السوق (lucide بمكافئاتها).
 * زر الحفظ أخ للزر الرئيسي (لا تداخل أزرار في DOM) ومثبت فوق الصورة.
 */

import { useState } from "react";
import { quantityWithUnit, t, tf, unitFormsFor, type MarketUnitForms } from "@/application/market";
import { formatRelativeTime, priceToWords } from "./marketFormat";
import { MARKET_ICONS, categoryIconByName } from "./marketIcons";

/** وسم الحالة الواحد فوق الصورة — أولوية §9: التوفر ثم «مستعمل» ثم الأردن. */
export type ListingBadge = "unavailable" | "busy" | "used" | "made_in_jordan";

export interface ListingCardData {
  id: string;
  listingNo: number;
  title: string;
  /** طريقة التسعير — تحدد شكل سطر السعر (3.4). */
  priceMode: "fixed" | "tiered" | "from" | "contact";
  /** المبلغ بثلاث منازل نصاً («12.500») — null عند التواصل. */
  price: string | null;
  /** بادئة «من» — حسب الكمية أو أقل سعر بين الخيارات (يحسبه الخادم). */
  showFrom: boolean;
  unitId: string | null;
  /** نص وحدة «أخرى» (حتى 15 حرفاً). */
  unitOther: string | null;
  /** أقل طلب بالوحدة نصاً («10») — المنتجات وحدها. */
  minQty: string | null;
  areaName: string | null;
  cityName: string;
  /** وقت النشر (epoch ms) — للوقت النسبي. */
  publishedAt: number;
  verified: boolean;
  /** الوسم الواحد — يحسمه الخادم بالأولوية. */
  badge: ListingBadge | null;
  /** «يحتاج تأكيد التوفر» — سطر «قد لا يكون محدّثاً». */
  stale: boolean;
  coverUrl: string | null;
  /** أيقونة القسم الرئيسي — بديل فشل الصورة (اسم قاعدة البيانات). */
  categoryIcon: string | null;
  delivers: boolean;
}

export interface ListingCardProps {
  listing: ListingCardData;
  /** فتح التفاصيل (M-09 في موجته) — البطاقة كلها قابلة للضغط. */
  onOpen: (listing: ListingCardData) => void;
  /** «الآن» للاختبار — افتراضاً ساعة الجهاز (طبقة عرض). */
  now?: number;
}

/** شارة الوسم: التسمية القصيرة والتسمية الكاملة من الكتالوج. */
function badgeTexts(badge: ListingBadge): { label: string; fullLabel: string } {
  switch (badge) {
    case "unavailable":
      return { label: t("mk.card.tag_unavailable"), fullLabel: t("mk.card.tag_unavailable_full") };
    case "busy":
      return { label: t("mk.card.tag_busy"), fullLabel: t("mk.card.tag_busy_full") };
    case "used":
      return { label: t("mk.card.tag_used"), fullLabel: t("mk.card.tag_used") };
    case "made_in_jordan":
      return { label: t("mk.card.tag_made_in_jordan"), fullLabel: t("mk.card.tag_made_in_jordan") };
  }
}

/** سطر السعر (3.4): ثابت «12.500 د / كرتونة»، وحسب الكمية «من 0.220 د / حبة»،
 * و«يبدأ من 15.000 د»، و«السعر عند التواصل». المبلغ لا يُقص أبداً. */
function PriceLine({ listing }: { listing: ListingCardData }) {
  if (listing.priceMode === "contact" || listing.price === null) {
    return (
      <span className="market-card__price-text market-card__price-text--contact">
        {t("mk.price.on_contact")}
      </span>
    );
  }
  const unitForms: MarketUnitForms | null =
    listing.unitId === null ? null : unitFormsFor(listing.unitId, listing.unitOther);
  const prefix =
    listing.priceMode === "from" ? t("mk.price.starts_at") : listing.showFrom ? t("mk.price.from") : "";
  return (
    <span className="market-card__price-line">
      {prefix !== "" ? <span className="market-card__price-prefix">{prefix}</span> : null}
      <span className="market-card__price-text">
        <bdi dir="ltr" className="market-card__price-amount">
          {listing.price}
        </bdi>
        <span className="market-card__price-currency">{t("mk.price.currency")}</span>
      </span>
      {unitForms !== null ? <span className="market-card__price-unit"> / {unitForms.singular}</span> : null}
    </span>
  );
}

export function ListingCard({ listing, onOpen, now }: ListingCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const at = now ?? Date.now();
  const FallbackIcon = categoryIconByName(listing.categoryIcon);
  const SaveIcon = MARKET_ICONS.save;
  const VerifiedIcon = MARKET_ICONS.verified;
  const DeliveryIcon = MARKET_ICONS.delivery;
  const badge = listing.badge === null ? null : badgeTexts(listing.badge);
  const unitForms = listing.unitId === null ? null : unitFormsFor(listing.unitId, listing.unitOther);
  const minOrderText =
    listing.minQty !== null && unitForms !== null
      ? tf("mk.card.min_order", { الكمية: quantityWithUnit(listing.minQty, unitForms) })
      : null;
  const relative = formatRelativeTime(listing.publishedAt, at);
  const priceWords =
    listing.priceMode === "contact" || listing.price === null
      ? t("mk.price.on_contact")
      : priceToWords(listing.price);
  const ariaParts = [
    listing.title,
    priceWords,
    minOrderText,
    listing.areaName === null ? listing.cityName : `${listing.areaName} ${listing.cityName}`,
    relative,
    badge?.fullLabel,
    listing.verified ? t("mk.card.verified") : null,
    listing.delivers ? t("mk.card.delivery_aria") : null,
  ].filter(part => part !== null && part !== "");
  return (
    <article className="market-card">
      <button
        type="button"
        className="market-card__press"
        onClick={() => onOpen(listing)}
        aria-label={ariaParts.join("، ")}
        data-testid="market-card"
      >
        <span className="market-card__media">
          {listing.coverUrl !== null && !imageFailed ? (
            <img
              src={listing.coverUrl}
              alt=""
              className="market-card__image"
              loading="lazy"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <span className="market-card__image-fallback" aria-hidden="true">
              <FallbackIcon size={32} strokeWidth={1.5} />
            </span>
          )}
          {listing.verified ? (
            <span className="market-card__verified" title={t("mk.card.verified")}>
              <VerifiedIcon size={16} strokeWidth={1.5} aria-hidden="true" />
              <span className="market-sr-only">{t("mk.card.verified")}</span>
            </span>
          ) : null}
          {badge !== null ? (
            <span className="market-card__tag" data-testid="market-card-tag">
              {badge.label}
            </span>
          ) : null}
        </span>
        <span className="market-card__body">
          <span className="market-card__title">{listing.title}</span>
          <PriceLine listing={listing} />
          {minOrderText !== null ? <span className="market-card__line">{minOrderText}</span> : null}
          <span className="market-card__line market-card__place">
            {listing.areaName !== null ? <span className="market-card__area">{listing.areaName}</span> : null}
            <span className="market-card__city">{listing.cityName}</span>
          </span>
          <span className="market-card__line market-card__time">
            <span>{relative}</span>
            {listing.delivers ? (
              <>
                <DeliveryIcon size={16} strokeWidth={1.5} aria-hidden="true" />
                <span className="market-sr-only">{t("mk.card.delivery_aria")}</span>
              </>
            ) : null}
          </span>
          {listing.stale ? (
            <span className="market-card__line market-card__stale">{t("mk.card.stale")}</span>
          ) : null}
        </span>
      </button>
      {/* زر الحفظ — أخ للزر الرئيسي (لا أزرار متداخلة) ومثبت فوق الصورة.
          معطل حتى M-11 (أمر الموجة 1): بلا إجراء ولا حفظ. */}
      <button
        type="button"
        className="market-card__save"
        disabled
        aria-pressed="false"
        aria-label={tf("mk.card.save_aria", { العنوان: listing.title })}
        data-testid="market-card-save"
      >
        <SaveIcon size={20} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </article>
  );
}
