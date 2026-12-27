/**
 * ListingCard — بطاقة الإعلان الموحدة (الموجة 1؛ مواصفة الشاشات 2.1.1
 * والكونسبت §9): مربعة، الصورة أولاً، وفوقها ثلاثة فقط (زر الحفظ معطلاً
 * حتى M-11، وشارة التحقق، ووسم حالة واحد)، ثم العنوان سطران، فالسعر
 * أبرز سطر نصي («المبلغ لا يُقص أبداً» والوحدة تنكسر سطراً)، فأقل طلب،
 * فالمكان والوقت النسبي وأيقونة التوصيل، وسطر «قد لا يكون محدّثاً»
 * لإعلان «يحتاج تأكيد التوفر». بلا أزرار تواصل إطلاقاً [قرار 8].
 * كل النصوص من كتالوج mk.*؛ الأيقونات من خريطة السوق (lucide بمكافئاتها).
 * زر الحفظ أخ للزر الرئيسي (لا تداخل أزرار في DOM) ومثبت فوق الصورة.
 *
 * الموجة 6 (أمر docs/market/orders/wave-6.md الخطوة 3؛ M-11/§13.1): خيارات
 * المحفوظة فوق البطاقة نفسها — saved/onSave (بلا onSave يبقى الزر معطلاً
 * كما في التصفح)، وstate="unavailable" (صورة رمادية ووسم «لم يعد متاحاً»
 * وزر «أزل» — البطاقة لا تُفتح)، وnotice «تغيّر السعر» تحت السعر.
 */

import { useState } from "react";
import { quantityWithUnit, t, tf, unitFormsFor, type MarketUnitForms } from "@/application/market";
import { formatRelativeTime, priceToWords } from "./marketFormat";
import { MARKET_ICONS, categoryIconByName } from "./marketIcons";

/** وسم الحالة الواحد فوق الصورة — أولوية §9: التوفر ثم «مستعمل» ثم الأردن. */
export type ListingBadge = "unavailable" | "busy" | "used" | "made_in_jordan";

/** وسم «تغيّر السعر» تحت السعر (2.1.1 notice) — نغمة معروضة. */
export interface ListingNotice {
  label: string;
}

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
  /** سوق-50: إعلان المشاهد نفسه — «إعلانك» بلا زر حفظ. */
  own?: boolean;
}

export interface ListingCardProps {
  listing: ListingCardData;
  /** فتح التفاصيل (M-09 في موجته) — البطاقة كلها قابلة للضغط. */
  onOpen: (listing: ListingCardData) => void;
  /** «الآن» للاختبار — افتراضاً ساعة الجهاز (طبقة عرض). */
  now?: number;
  /* ─── الموجة 6 (M-11): خيارات المحفوظة — كلها اختيارية، وبلا onSave
   * يبقى زر الحفظ معطلاً كما هو في أسطح التصفح (نطاق الموجة نفسها). ─── */
  /** محفوظ؟ — يعرض زر الحفظ ممتلئاً (Fill) عند true. */
  saved?: boolean;
  /** تبديل الحفظ من البطاقة (المحفوظة وحدها — M-11/§13.1). */
  onSave?: (listing: ListingCardData) => void;
  /** «لم يعد متاحاً» (M-11): رمادية ووسم و«أزل» — البطاقة لا تُفتح. */
  state?: "default" | "unavailable";
  /** وسم تحت السعر («تغيّر السعر»). */
  notice?: ListingNotice | null;
  /** «أزل» للإعلان غير المتاح (يستدعى بدل الفتح). */
  onRemove?: (listing: ListingCardData) => void;
  /* ✓ في زر «أزل» (ح15) — «تم» ثم يغادر الصف (الموجة 6، الخطوة 3). */
  removeDone?: boolean;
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

export function ListingCard({
  listing,
  onOpen,
  now,
  saved,
  onSave,
  state,
  notice,
  onRemove,
  removeDone,
}: ListingCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const at = now ?? Date.now();
  const FallbackIcon = categoryIconByName(listing.categoryIcon);
  const SaveIcon = MARKET_ICONS.save;
  const VerifiedIcon = MARKET_ICONS.verified;
  const DeliveryIcon = MARKET_ICONS.delivery;
  const NoticeIcon = MARKET_ICONS.sort;
  const unavailable = state === "unavailable";
  const badge = unavailable
    ? { label: t("mk.m11.unavailable"), fullLabel: t("mk.m11.unavailable") }
    : listing.badge === null
      ? null
      : badgeTexts(listing.badge);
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
    unavailable ? t("mk.m11.unavailable") : listing.title,
    priceWords,
    minOrderText,
    listing.areaName === null ? listing.cityName : `${listing.areaName} ${listing.cityName}`,
    relative,
    badge?.fullLabel,
    listing.verified ? t("mk.card.verified") : null,
    listing.delivers ? t("mk.card.delivery_aria") : null,
  ].filter(part => part !== null && part !== "");
  return (
    <article className={unavailable ? "market-card market-card--unavailable" : "market-card"}>
      {unavailable ? (
        /* غير المتاح: البطاقة لا تُفتح — وسم «لم يعد متاحاً» وزر «أزل» وحده
         * (تختفي أسطر السعر والوقت — §13.1/2.1.1). */
        <div className="market-card__press" data-testid="market-card-unavailable">
          <span className="market-card__media">
            <span
              className="market-card__image-fallback market-card__image-fallback--faded"
              aria-hidden="true"
            >
              {listing.coverUrl !== null && !imageFailed ? (
                <img
                  src={listing.coverUrl}
                  alt=""
                  className="market-card__image market-card__image--faded"
                  loading="lazy"
                  onError={() => setImageFailed(true)}
                />
              ) : (
                <FallbackIcon size={32} strokeWidth={1.5} />
              )}
            </span>
            <span className="market-card__tag" data-testid="market-card-tag">
              {t("mk.m11.unavailable")}
            </span>
          </span>
          <span className="market-card__body">
            <span className="market-card__title">{listing.title}</span>
          </span>
        </div>
      ) : (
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
            {notice !== null && notice !== undefined ? (
              <span className="market-card__notice" data-testid="market-card-notice">
                <NoticeIcon size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>{notice.label}</span>
              </span>
            ) : null}
            {minOrderText !== null ? <span className="market-card__line">{minOrderText}</span> : null}
            <span className="market-card__line market-card__place">
              {listing.areaName !== null ? (
                <span className="market-card__area">{listing.areaName}</span>
              ) : null}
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
      )}
      {unavailable ? (
        /* «أزل» يزيله فوراً (ح15) — زر نصي داخل البطاقة غير القابلة للفتح؛
         * «تم» في الزر (0.7) قبل مغادرة الصف. */
        <button
          type="button"
          className="market-card__remove"
          disabled={removeDone === true}
          onClick={() => onRemove?.(listing)}
          data-testid="market-card-remove"
        >
          {removeDone === true ? t("mk.ml.done") : t("mk.m11.remove")}
        </button>
      ) : listing.own === true ? (
        /* سوق-50: إعلان المشاهد نفسه — «إعلانك» بلا زر حفظ. */
        <span className="market-card__own" data-testid="market-card-own">
          {t("mk.card.own")}
        </span>
      ) : (
        /* زر الحفظ — أخ للزر الرئيسي (لا أزرار متداخلة) ومثبت فوق الصورة.
         * بلا onSave معطل (أسطح التصفح — أمر الموجة 1)؛ وفي المحفوظة (M-11)
         * ممتلئ للمحفوظ وعادي لغيره (BookmarkSimple Fill/Regular). */
        <button
          type="button"
          className={saved === true ? "market-card__save market-card__save--filled" : "market-card__save"}
          disabled={onSave === undefined}
          aria-pressed={saved === true}
          aria-label={tf("mk.card.save_aria", { العنوان: listing.title })}
          onClick={onSave === undefined ? undefined : () => onSave(listing)}
          data-testid="market-card-save"
        >
          <SaveIcon size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    </article>
  );
}
