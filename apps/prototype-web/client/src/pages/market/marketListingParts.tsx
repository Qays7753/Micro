/**
 * أجزاء صفحة تفاصيل الإعلان (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 3): أقسام M-09 الفرعية — الوسوم،
 * وسطر التعريف بقالب المشاهدات (10.6)، وتنبيه الحداثة الوحيد، والخيارات
 * (أول 3 ثم «عرض كل الخيارات»)، والوصف (6 أسطر ثم «عرض المزيد»)،
 * والخصائص، وشريط الإعلانات المشابهة ببطاقات مصغرة (120)، وسطر
 * «عضو منذ» للمورد، وإحصاءات المالك 7/30 (§15.2) — فصل DOC-034 ليبقى
 * الملفان في الشريط الطبيعي. النصوص من كتالوج mk.* وحدها.
 */

import { useState } from "react";
import { QuickUpdateSheet } from "./marketMyListingsQuick";
import { categoryIconByName } from "@/components/market/marketIcons";
import { t, tf } from "@/application/market/strings";
import { formatRelativeTime } from "@/components/market/marketFormat";
import type { BrowseListingCardDto, ListingDetailDto, OwnerListingDetailDto } from "@/application/market";

/** الوسوم: القسم الفرعي (بأيقونة القسم الرئيسي 14)، و«جديد/مستعمل»، و«صنع في الأردن». */
export function TagsRow({ detail }: { detail: ListingDetailDto }) {
  const MainIcon = categoryIconByName(detail.mainCategoryIcon);
  return (
    <div className="market-tags">
      {detail.subcategoryName !== null ? (
        <span className="market-tag">
          {detail.mainCategoryIcon !== null ? (
            <MainIcon size={14} strokeWidth={1.5} aria-hidden="true" />
          ) : null}
          {detail.subcategoryName}
        </span>
      ) : null}
      {detail.condition !== null ? (
        <span className="market-tag">
          {detail.condition === "new" ? t("mk.card.tag_new") : t("mk.card.tag_used")}
        </span>
      ) : null}
      {detail.madeInJordan ? <span className="market-tag">{t("mk.card.tag_made_in_jordan")}</span> : null}
    </div>
  );
}

/** المشاهدات بقاعدة 10.6: 1/2/3-10/11+ — الصفر لا تُكتب. */
export function viewsText(views: number): string | null {
  if (views <= 0) return null;
  if (views === 1) return t("mk.d.views_one");
  if (views === 2) return t("mk.d.views_two");
  if (views >= 3 && views <= 10) return tf("mk.d.views_few", { N: views });
  return tf("mk.d.views_many", { N: views });
}

/** سطر التعريف: «الإعلان 20931 · منذ 3 ساعات · شوهد 320 مرة». */
export function IdentityLine({ detail, now }: { detail: ListingDetailDto; now: number }) {
  const views = viewsText(detail.views);
  return (
    <p className="market-detail__meta">
      {tf("mk.d.ad_no", { الرقم: detail.listingNo })} · {formatRelativeTime(detail.publishedAt, now)}
      {views !== null ? ` · ${views}` : ""}
    </p>
  );
}

/** تنبيه الحداثة الوحيد (واحد فقط لا يجتمعان). */
export function FreshnessAlert({ detail }: { detail: ListingDetailDto }) {
  if (detail.freshness === null) return null;
  const text =
    detail.freshness === "needs_confirm"
      ? t("mk.d.fresh_confirm")
      : detail.freshness === "temporarily_unavailable"
        ? t("mk.d.fresh_out")
        : t("mk.d.fresh_busy");
  return <p className="market-detail__freshness">{text}</p>;
}

/** الخيارات: أول 3 ثم «عرض كل الخيارات ({N})» (ح14) و«اعرض أقل». */
export function OptionsSection({ detail }: { detail: ListingDetailDto }) {
  const [all, setAll] = useState(false);
  if (detail.options.length === 0) return null;
  const shown = all ? detail.options : detail.options.slice(0, 3);
  return (
    <section className="market-detail__section">
      <h3>{tf("mk.d.options_title", { N: detail.options.length })}</h3>
      <ul className="market-detail__options">
        {shown.map(option => (
          <li key={option.id}>
            <span className="market-detail__option-name">{option.name}</span>
            {option.price !== null ? (
              <bdi dir="ltr" className="market-detail__option-price">
                {option.price}
              </bdi>
            ) : null}
          </li>
        ))}
      </ul>
      {detail.options.length > 3 ? (
        <button type="button" className="market-detail__text-btn" onClick={() => setAll(!all)}>
          {all ? t("mk.d.show_less") : tf("mk.d.show_all_options", { N: detail.options.length })}
        </button>
      ) : null}
    </section>
  );
}

/** الوصف: 6 أسطر ثم «عرض المزيد» — الأسطر الجديدة تبقى والروابط نص. */
export function DescriptionSection({ detail }: { detail: ListingDetailDto }) {
  const [all, setAll] = useState(false);
  if (detail.description === null) return null;
  return (
    <section className="market-detail__section">
      <h3>{t("mk.d.description_title")}</h3>
      <p
        className={
          all
            ? "market-detail__description"
            : "market-detail__description market-detail__description--clamped"
        }
      >
        {detail.description}
      </p>
      <button type="button" className="market-detail__text-btn" onClick={() => setAll(!all)}>
        {all ? t("mk.d.show_less") : t("mk.d.show_more")}
      </button>
    </section>
  );
}

/** الخصائص: «المادة: كرتون» (قائمة افتراضية). */
export function PropertiesSection({ detail }: { detail: ListingDetailDto }) {
  if (detail.properties.length === 0) return null;
  return (
    <section className="market-detail__section">
      <ul className="market-detail__properties">
        {detail.properties.map(property => (
          <li key={`${property.name}:${property.value}`}>
            <span className="market-detail__property-name">{property.name}:</span> {property.value}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** بطاقة مصغرة للمشابهة (120 — 2.3.1). */
function MiniCard({ listing }: { listing: BrowseListingCardDto }) {
  return (
    <article className="market-mini">
      <span className="market-mini__media">
        {listing.coverUrl !== null ? (
          <img src={listing.coverUrl} alt="" className="market-mini__image" loading="lazy" />
        ) : null}
      </span>
      <span className="market-mini__title">{listing.title}</span>
      <span className="market-mini__price">
        {listing.price === null ? t("mk.price.on_contact") : `${listing.price} ${t("mk.price.currency")}`}
      </span>
    </article>
  );
}

/** شريط «إعلانات مشابهة» — بلا «عرض الكل»، حتى 10. */
export function SimilarStrip({
  items,
  onOpen,
}: {
  items: BrowseListingCardDto[];
  onOpen: (listing: BrowseListingCardDto) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="market-detail__section">
      <h3>{t("mk.d.similar_title")}</h3>
      <div className="market-detail__similar">
        {items.map(listing => (
          <button
            type="button"
            key={listing.id}
            className="market-mini__press"
            onClick={() => onOpen(listing)}
          >
            <MiniCard listing={listing} />
          </button>
        ))}
      </div>
    </section>
  );
}

/** إحصاءات المالك 7/30 (§15.2) — أرقام فقط بلا رسوم. */
export function OwnerStats({ stats }: { stats: OwnerListingDetailDto["stats"] }) {
  return (
    <div className="market-owner-stats">
      <p className="market-owner-stats__numbers">
        {tf("mk.d.stats_views", { N: stats.days30.views })}
        {" · "}
        {tf("mk.d.stats_contacts", { N: stats.days30.calls + stats.days30.whatsapp })}
        {" · "}
        {tf("mk.d.stats_saves", { N: stats.days30.saves })}
      </p>
      <p className="market-owner-stats__split">
        {tf("mk.d.stats_calls", { N: stats.days30.calls })} ·{" "}
        {tf("mk.d.stats_whatsapp", { N: stats.days30.whatsapp })}
      </p>
    </div>
  );
}

/* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4): ورقة التحديث السريع S-02
 * من شريط المورد في M-09 — تجميع سطر الإعلان الذي تحتاجه الورقة عن
 * تفاصيل المالك (فصل DOC-034 عن الصفحة). */
export function OwnerQuickUpdateSheet({
  detail,
  owner,
  open,
  onDismiss,
  onSaved,
}: {
  detail: ListingDetailDto;
  owner: OwnerListingDetailDto | null;
  open: boolean;
  onDismiss: () => void;
  onSaved: () => void;
}) {
  return (
    <QuickUpdateSheet
      open={open}
      row={{
        id: detail.id,
        listingNo: detail.listingNo,
        title: detail.title,
        status: owner?.status ?? "published",
        revisionStatus: "none",
        priceMode: detail.priceMode,
        price: detail.price,
        showFrom: false,
        unitId: detail.unitId,
        unitOther: detail.unitOther,
        coverUrl: null,
        reason: null,
        hiddenAt: null,
        hideInDays: null,
        updatedAt: detail.publishedAt,
        stats30: {
          views: owner?.stats.days30.views ?? 0,
          contacts: (owner?.stats.days30.calls ?? 0) + (owner?.stats.days30.whatsapp ?? 0),
        },
      }}
      onDismiss={onDismiss}
      onSaved={onSaved}
    />
  );
}
