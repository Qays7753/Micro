/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 2): معاينة الإعلان في شاشة القرار — «الإعلان كما يراه المشتري»
 * (منشئ تفاصيل الموجة 3 نفسه: الخادم يعيد ListingDetailView حرفياً في
 * التفاصيل الإدارية) تُعرض هنا للمراجع: العنوان ورقم الإعلان والسعر
 * بأسلوبه (ثابت/حسب الكمية/يبدأ من/عند التواصل) والموقع والوصف
 * والتوفر والوحدة وأقل طلب والمعرض. مكوّن عرض خالص من بيانات DTO —
 * كل النصوص من كتالوج mk.* القائم (لا نص جديد).
 */
import { t, tf } from "@/application/market/strings";
import type { ListingDetailDto } from "@/application/market";

/** صور المعرض — الغلاف أولاً بترتيب المورد (حتى 6 كما في M-10). */
function PreviewGallery({ gallery, title }: { gallery: ListingDetailDto["gallery"]; title: string }) {
  if (gallery.length === 0) return null;
  return (
    <div className="admin-market-preview__gallery" aria-label={t("mk.d.gallery_label")}>
      {gallery.slice(0, 6).map(media => (
        <img
          key={media.mediaId}
          src={media.url}
          alt={title}
          className="admin-market-preview__shot"
          loading="lazy"
        />
      ))}
    </div>
  );
}

/** سطر السعر الرئيسی (3.4) — نفس أسلوب المفهوم بلا قص للمبلغ. */
function PreviewPrice({ d }: { d: ListingDetailDto }) {
  if (d.priceMode === "contact" || d.price === null) {
    return (
      <p className="admin-market-preview__price admin-market-preview__price--contact">
        {t("mk.price.on_contact")}
      </p>
    );
  }
  const prefix = d.priceMode === "from" ? t("mk.price.starts_at") : "";
  return (
    <p className="admin-market-preview__price">
      {prefix !== "" ? <span className="admin-market-preview__price-prefix">{prefix}</span> : null}
      <bdi dir="ltr" className="admin-market-preview__price-amount">
        {d.price}
      </bdi>
      <span className="admin-market-preview__price-currency">{t("mk.price.currency")}</span>
      {d.priceNote !== null ? <span className="admin-market-preview__price-note">{d.priceNote}</span> : null}
    </p>
  );
}

/** الشرائح (سعر الوحدة حسب الكمية) كما يراها المشتري في M-09. */
function PreviewTiers({ d }: { d: ListingDetailDto }) {
  if (d.priceMode !== "tiered" || d.tiers.length === 0) return null;
  return (
    <ul className="admin-market-preview__tiers" data-testid="admin-market-preview-tiers">
      <li className="admin-market-preview__tier admin-market-preview__tier--head">
        <span>{t("mk.d.tier_qty_col")}</span>
        <span>{t("mk.d.tier_unit_price")}</span>
      </li>
      {d.tiers.map(tier => (
        <li key={`${tier.fromQty}-${tier.unitPrice}`} className="admin-market-preview__tier">
          <span>{tier.fromQty}</span>
          <bdi dir="ltr">{tier.unitPrice}</bdi>
        </li>
      ))}
    </ul>
  );
}

/** معاينة الإعلان كما يراها المشتري — من بيانات منشئ الموجة 3 نفسها. */
export function AdminMarketListingPreview({ d }: { d: ListingDetailDto }) {
  const location = [d.areaName, d.cityName].filter(part => part !== null && part !== "").join(" · ");
  return (
    <div className="admin-market-preview" data-testid="admin-market-preview">
      <p className="admin-market-preview__adno">{tf("mk.d.ad_no", { الرقم: d.listingNo })}</p>
      <h3 className="admin-market-preview__title">{d.title}</h3>
      <PreviewGallery gallery={d.gallery} title={d.title} />
      <PreviewPrice d={d} />
      <PreviewTiers d={d} />
      {location !== "" ? (
        <p className="admin-market-preview__line">
          <span className="admin-market-preview__label">{t("mk.d.loc_label")}</span>
          <span>{location}</span>
        </p>
      ) : null}
      {d.unitId !== null || d.unitOther !== null ? (
        <p className="admin-market-preview__line">
          <span className="admin-market-preview__label">
            {tf("mk.d.qty_label", { الوحدة: d.unitOther ?? d.unitId ?? "" })}
          </span>
        </p>
      ) : null}
      {d.minQty !== null && (d.unitId !== null || d.unitOther !== null) ? (
        <p className="admin-market-preview__line">
          {tf("mk.d.kv_min_order", { القيمة: `${d.minQty} ${d.unitOther ?? d.unitId ?? ""}` })}
        </p>
      ) : null}
      {d.availability !== null ? (
        <p className="admin-market-preview__line">
          <span className="admin-market-preview__label">{t("mk.d.avail_label")}</span>
          <span>{d.availability}</span>
        </p>
      ) : null}
      {d.description !== null ? (
        <div className="admin-market-preview__description">
          <p className="admin-market-preview__label">{t("mk.d.description_title")}</p>
          <p className="admin-market-preview__text">{d.description}</p>
        </div>
      ) : null}
    </div>
  );
}
