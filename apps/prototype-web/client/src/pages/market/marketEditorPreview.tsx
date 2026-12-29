/**
 * المعاينة S-06 (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 4؛ المواصفة S-06 والكونسبت §16 و§17.3): بطاقة الإعلان كما ستظهر
 * في الشبكة تُبنى من حالة المحرر نفسها، وزر «اعرض الإعلان كما سيظهر» يفتح
 * M-09 بوضع المعاينة (بلا تواصل فعّال ولا حفظ ولا مشاركة ولا بلاغ)،
 * وزر النشر بحسب الثقة (3.3) وخطه تحته — «انشر» للموثوق و«إرسال للمراجعة»
 * لغيره، والانقطاء يعطّل الإرسال. فصل DOC-034 عن الصفحة.
 */

import { t, tf } from "@/application/market/strings";
import { ListingCard, type ListingCardData } from "@/components/market/ListingCard";
import type { BrowseCategoryNodeDto, MarketCityDto } from "@/application/market";
import type { ListingEditorInput } from "@/application/market";
import type { PhotoTile } from "@/components/market/PhotoUploader";

export interface BuildPreviewCardArgs {
  input: ListingEditorInput;
  photos: PhotoTile[];
  categories: BrowseCategoryNodeDto[];
  cities: MarketCityDto[];
  kind: "product" | "service" | null;
  verified: boolean;
  listingId: string | null;
}

/** المبلغ بثلاث منازل نصاً — قاعدة الخادم نفسها في marketQuery.priceText. */
function previewPriceText(raw: string | null): string | null {
  if (raw === null) return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  return value.toFixed(3);
}

/** بطاقة المعاينة من حالة المحرر نفسها (S-06: كما ستظهر في الشبكة). */
export function buildPreviewCard({
  input,
  photos,
  categories,
  cities,
  kind,
  verified,
  listingId,
}: BuildPreviewCardArgs): ListingCardData {
  const mainCategory =
    input.categoryId !== null ? categories.find(category => category.id === input.categoryId) : null;
  const cover = photos.find(photo => photo.status === "done" && photo.url !== null) ?? null;
  const city = cities.find(entry => entry.id === input.cityId);
  const area = city?.areas.find(entry => entry.id === input.areaId) ?? null;
  /* ص12 (أمر 29/12/2026): السعر من وضع التسعير لا من بقايا الإدخال —
   * «حسب الكمية» يأخذ أدنى سعر شريحة وحده (قاعدة نص المشاركة نفسها،
   * سوق-29: أدنى unitPrice) متجاهلاً سعراً ثابتاً قديماً لم يمسحه تغيير
   * الوضع («من 5» الزائفة)، و«حسب التواصل» بلا سعر، والثابت و«يبدأ من»
   * يأخذان input.price. وينسّق بثلاث منازل كما يفعل الخادم للبطاقة
   * الحقيقية (marketQuery.priceText). والشريحة بلا سعر أو بغير رقم لا
   * تُحسب صفراً — تُستبعد قبل اختيار الأدنى وإلا ظهر «من 0.000»
   * لشرائح ناقصة الإدخال، وشرائح بلا شرائح رقمية تبقى بلا سعر. */
  const tiers = Array.isArray(input.tiers) ? input.tiers : [];
  const numericTiers = tiers.filter(
    tier => tier.unitPrice.trim() !== "" && Number.isFinite(Number(tier.unitPrice)),
  );
  const lowestTierPrice =
    input.priceMode === "tiered" && numericTiers.length > 0
      ? numericTiers.reduce(
          (min, tier) => (Number(tier.unitPrice) < Number(min.unitPrice) ? tier : min),
          numericTiers[0]!,
        ).unitPrice
      : null;
  return {
    id: listingId ?? "preview",
    listingNo: 0,
    title: input.title ?? "",
    priceMode: input.priceMode ?? "contact",
    price:
      input.priceMode === "tiered"
        ? previewPriceText(lowestTierPrice)
        : input.priceMode === "contact"
          ? null
          : (input.price ?? null),
    showFrom: input.priceMode === "tiered" || (input.options ?? []).length > 0,
    unitId: input.unitId ?? null,
    unitOther: input.unitOther ?? null,
    minQty: kind === "product" ? (input.minQty ?? null) : null,
    areaName: area?.nameAr ?? null,
    cityName: city?.nameAr ?? "",
    publishedAt: Date.now(),
    verified,
    badge: input.condition === "used" ? "used" : input.madeInJordan ? "made_in_jordan" : null,
    stale: false,
    coverUrl: cover?.url ?? null,
    categoryIcon: mainCategory?.icon ?? null,
    delivers: input.deliveryMode === "deliver",
  };
}

export interface EditorPreviewProps {
  card: ListingCardData;
  onOpenFull: () => void;
}

/** جسم المعاينة: «في السوق» والبطاقة بعرض عمود الشبكة وزر العرض الكامل. */
export function EditorPreview({ card, onOpenFull }: EditorPreviewProps) {
  return (
    <div className="market-editor-preview" data-testid="market-editor-preview">
      <p className="market-editor-preview__body">{t("mk.ed.preview_body")}</p>
      <p className="market-editor-preview__label">{t("mk.ed.preview_in_market")}</p>
      <div className="market-editor-preview__card">
        <ListingCard listing={card} onOpen={() => undefined} now={Date.now()} />
      </div>
      <button
        type="button"
        className="market-editor-preview__open"
        onClick={onOpenFull}
        data-testid="market-editor-open-full"
      >
        {t("mk.ed.preview_open_full")}
      </button>
    </div>
  );
}

export interface EditorUnavailableViewProps {
  onBack: () => void;
}

/** «لم يعد هذا الإعلان متاحاً للتعديل» (S-06: حُذف أو أوقف أثناء التعديل). */
export function EditorUnavailableView({ onBack }: EditorUnavailableViewProps) {
  return (
    <section className="market-editor" data-testid="market-editor-unavailable">
      {/* سوق-71: كان العنوان حرفياً «الخطوة {العدد} من 3» — صار الرسالة
       * الصادقة نفسها بلا قوس ولا متغير. */}
      <h1 className="market-editor__title">{t("mk.ed.unavailable")}</h1>
      <button type="button" className="market-editor__next" onClick={onBack}>
        {t("mk.ed.unavailable_back")}
      </button>
    </section>
  );
}

export interface EditorPublishBarProps {
  onPublish: () => void;
  /** النشر الفوري متاح: مورد موثوق وأرقام الإعلان كلها ضمن متحققاته
   * (3.3/سوق-14 — «مورد موثوق ورقم متحقق منه»). */
  publishNow: boolean;
  /** أول رقم إعلان غير متحقق — سطر «سنتصل بك على {الرقم} للتحقق قبل
   * النشر.» تحته (جدول 3.3: أول إعلان أو رقم جديد). */
  unverifiedPhone: string | null;
  /** تعديل إعلان ظاهر — «احفظ التعديل»/«أرسل التعديل» بدل أزرار النشر (3.3). */
  publishedEdit: boolean;
  offline: boolean;
  saving: boolean;
  publishDone: boolean;
}

/** شريط النشر (S-06/3.3): الزر بحسب الثقة والتحقق والسطر تحته، والانقطاء يعطّل. */
export function EditorPublishBar({
  onPublish,
  publishNow,
  unverifiedPhone,
  publishedEdit,
  offline,
  saving,
  publishDone,
}: EditorPublishBarProps) {
  const label = publishDone
    ? "✓"
    : publishedEdit
      ? t(publishNow ? "mk.ed.publish_edit_save" : "mk.ed.publish_edit_send")
      : t(publishNow ? "mk.ed.publish_trusted" : "mk.ed.publish_review");
  return (
    <div className="market-editor__publish">
      <button
        type="button"
        className="market-editor__publish-button"
        onClick={onPublish}
        disabled={offline || saving || publishDone}
        data-testid="market-editor-publish"
      >
        {label}
      </button>
      <p className="market-editor__publish-line">
        {offline
          ? t("mk.ed.publish_offline")
          : publishNow
            ? t("mk.ed.publish_trusted_line")
            : t("mk.ed.publish_review_line")}
      </p>
      {!offline && !publishNow && unverifiedPhone !== null ? (
        <p className="market-editor__publish-line" data-testid="market-editor-publish-verify">
          {tf("mk.ed.publish_phone_verify", { الرقم: unverifiedPhone })}
        </p>
      ) : null}
    </div>
  );
}
