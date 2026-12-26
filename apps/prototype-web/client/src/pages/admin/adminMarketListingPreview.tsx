/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 2): معاينة الإعلان في شاشة القرار — «الإعلان كما يراه المشتري»
 * (منشئ تفاصيل الموجة 3 نفسه: الخادم يعيد ListingDetailView حرفياً في
 * التفاصيل الإدارية) تُعرض هنا للمراجع: العنوان ورقم الإعلان والسعر
 * بأسلوبه (ثابت/حسب الكمية/يبدأ من/عند التواصل) والموقع والوصف
 * والتوفر والوحدة وأقل طلب والمعرض — سوق-22 (أمر market-part1): الوحدة
 * والتوفر بمفاتيح mk.* العربية لا الرموز الخام، والسعر «يبدأ من» أقل شريحة
 * لحسب الكمية، وأقسام الدفع والتوصيل أو «يخدم في» والساعات والخيارات
 * وخصائص القسم. مكوّن عرض خالص من بيانات DTO —
 * كل النصوص من كتالوج mk.* القائم (لا نص جديد).
 */
import { t, tf, type MkStringKey } from "@/application/market/strings";
import { unitFormsFor } from "@/application/market/marketUnits";
import type { ListingDetailDto } from "@/application/market";

/** سوق-22 (أمر market-part1): تسميات التوفر من كتالوج mk.d.avail_* — لا
 * الرمز الخام (available/on_order/out_of_stock/busy). */
const AVAILABILITY_LABEL: Record<string, MkStringKey> = {
  available: "mk.d.avail_available",
  on_order: "mk.d.avail_on_order",
  out_of_stock: "mk.d.avail_out",
  busy: "mk.d.avail_busy",
};

function availabilityLabel(value: string | null): string | null {
  if (value === null) return null;
  const key = AVAILABILITY_LABEL[value];
  return key === undefined ? value : t(key);
}

/** سوق-22: الوحدة بصيغتها المفردة العربية (كرتون...) لا الرمز الإنجليزي. */
function unitText(d: ListingDetailDto): string | null {
  if (d.unitId === null && d.unitOther === null) return null;
  if (d.unitId === "other") return d.unitOther;
  return unitFormsFor(d.unitId ?? "", d.unitOther)?.singular ?? d.unitOther ?? d.unitId;
}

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
  /* سوق-22 (أمر market-part1): «السعر عند التواصل» لcontact وحده — حسب
   * الكمية كان يظهره (price فيه null) فوق جدول الشرائح بدل «يبدأ من»
   * بأقل شريحة. */
  if (d.priceMode === "contact") {
    return (
      <p className="admin-market-preview__price admin-market-preview__price--contact">
        {t("mk.price.on_contact")}
      </p>
    );
  }
  if (d.priceMode === "tiered" && d.tiers.length > 0) {
    const lowest = d.tiers.reduce(
      (min, tier) => (Number(tier.unitPrice) < Number(min.unitPrice) ? tier : min),
      d.tiers[0]!,
    );
    return (
      <p className="admin-market-preview__price">
        <span className="admin-market-preview__price-prefix">{t("mk.price.starts_at")}</span>
        <bdi dir="ltr" className="admin-market-preview__price-amount">
          {lowest.unitPrice}
        </bdi>
        <span className="admin-market-preview__price-currency">{t("mk.price.currency")}</span>
        {d.priceNote !== null ? <span className="admin-market-preview__price-note">{d.priceNote}</span> : null}
      </p>
    );
  }
  if (d.price === null) {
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

/** التوصيل أو «يخدم في» — حسب نمط الإعلان (منتج/خدمة) (سوق-22). */
function PreviewDelivery({ d }: { d: ListingDetailDto }) {
  const deliverNames = d.deliverCities.map(city => city.name).join("، ");
  const servesNames = d.servesCities.map(city => city.name).join("، ");
  const text =
    d.deliveryMode === "pickup"
      ? t("mk.d.pickup_only")
      : d.deliveryMode === "deliver_services"
        ? servesNames !== ""
          ? tf("mk.d.serves_in", { المدن: servesNames })
          : t("mk.d.serves_all_cities")
        : deliverNames !== ""
          ? `${t("mk.f.name.deliver")} ${deliverNames}`
          : t("mk.d.pickup_only");
  return (
    <p className="admin-market-preview__line">
      <span className="admin-market-preview__label">{t("mk.adm.delivery_label")}</span>
      <span data-testid="admin-market-preview-delivery">{text}</span>
    </p>
  );
}

/** ساعات التواصل — «في أي وقت» أو الأيام والمدى (سوق-22). */
function PreviewHours({ d }: { d: ListingDetailDto }) {
  if (d.contactHours.always) {
    return (
      <p className="admin-market-preview__line">
        <span className="admin-market-preview__label">{t("mk.adm.hours_label")}</span>
        <span data-testid="admin-market-preview-hours">{t("mk.d.hours_any")}</span>
      </p>
    );
  }
  const days = (d.contactHours.days ?? []).join("، ");
  const range =
    d.contactHours.from !== null && d.contactHours.to !== null
      ? tf("mk.adm.hours_range", { الأيام: days, من: d.contactHours.from, إلى: d.contactHours.to })
      : days;
  if (range === "") return null;
  return (
    <p className="admin-market-preview__line">
      <span className="admin-market-preview__label">{t("mk.adm.hours_label")}</span>
      <span data-testid="admin-market-preview-hours">{range}</span>
    </p>
  );
}

/** الخيارات — الاسم والسعر وتوفر الخيار بمفاتيحه العربية (سوق-22). */
function PreviewOptions({ d }: { d: ListingDetailDto }) {
  if (d.options.length === 0) return null;
  return (
    <div className="admin-market-preview__description" data-testid="admin-market-preview-options">
      <p className="admin-market-preview__label">{tf("mk.d.options_title", { N: d.options.length })}</p>
      <ul className="admin-market-preview__tiers">
        {d.options.map(option => (
          <li key={option.id} className="admin-market-preview__tier">
            <span>{option.name}</span>
            {option.price !== null ? <bdi dir="ltr">{option.price}</bdi> : null}
            {availabilityLabel(option.availability) !== null ? (
              <span>{availabilityLabel(option.availability)}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** خصائص القسم — «المادة: كرتون» (سوق-22). */
function PreviewProperties({ d }: { d: ListingDetailDto }) {
  if (d.properties.length === 0) return null;
  return (
    <div className="admin-market-preview__description" data-testid="admin-market-preview-properties">
      <ul className="admin-market-preview__tiers">
        {d.properties.map(property => (
          <li key={`${property.name}:${property.value}`} className="admin-market-preview__tier">
            <span>{property.name}:</span>
            <span>{property.value}</span>
          </li>
        ))}
      </ul>
    </div>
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
      {unitText(d) !== null ? (
        <p className="admin-market-preview__line">
          <span className="admin-market-preview__label">
            {tf("mk.d.qty_label", { الوحدة: unitText(d) ?? "" })}
          </span>
        </p>
      ) : null}
      {d.minQty !== null && unitText(d) !== null ? (
        <p className="admin-market-preview__line">
          {tf("mk.d.kv_min_order", { القيمة: `${d.minQty} ${unitText(d)}` })}
        </p>
      ) : null}
      {availabilityLabel(d.availability) !== null ? (
        <p className="admin-market-preview__line">
          <span className="admin-market-preview__label">{t("mk.d.avail_label")}</span>
          <span data-testid="admin-market-preview-availability">
            {availabilityLabel(d.availability)}
          </span>
        </p>
      ) : null}
      {d.paymentMethods.length > 0 ? (
        <p className="admin-market-preview__line">
          <span className="admin-market-preview__label">{t("mk.adm.pay_label")}</span>
          <span data-testid="admin-market-preview-payment">
            {d.paymentMethods
              .map(method => t(method === "cash" ? "mk.f.pay.cash" : "mk.f.pay.deferred"))
              .join("، ")}
          </span>
        </p>
      ) : null}
      {d.deliveryMode !== null ? <PreviewDelivery d={d} /> : null}
      <PreviewHours d={d} />
      <PreviewOptions d={d} />
      <PreviewProperties d={d} />
      {d.description !== null ? (
        <div className="admin-market-preview__description">
          <p className="admin-market-preview__label">{t("mk.d.description_title")}</p>
          <p className="admin-market-preview__text">{d.description}</p>
        </div>
      ) : null}
    </div>
  );
}
