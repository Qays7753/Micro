/**
 * SupplierHeader — سطر المورد داخل التفاصيل (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 2؛ مواصفة 2.1.6 size=sm): الاسم
 * بسطرين، وشارة «موثّق» بجانبه إن كان، و«{نوع المورد} · عضو منذ
 * {MM/YYYY}» تحته، ورابط «إعلانات أخرى من {الاسم} ({N})» بلا رابط إن لم
 * يوجد غيره — السطر نفسه لا يُضغط (يفتح M-04 بالرابط وحده لا صفحة
 * متجر). قارئ الشاشة: «المورد: {الاسم}، موثّق، {النوع}، عضو منذ
 * {الشهر والسنة}» — الاسم ليس heading. النصوص من كتالوج mk.*.
 */

import { MARKET_ICONS } from "./marketIcons";
import { t, tf } from "@/application/market/strings";
import { formatMarketDate } from "./marketFormat";

/** تسمية نوع المورد من قيمة عمود mk_vendor.vendor_type الكانونية. */
export function vendorTypeLabel(vendorType: string): string {
  const map: Record<string, string> = {
    manufacturer: "مصنّع",
    importer: "مستورد",
    distributor: "موزّع",
    wholesaler: "تاجر جملة",
    shop: "محل",
    local_maker: "منتج محلي",
    service_provider: "مقدم خدمة",
  };
  return map[vendorType] ?? vendorType;
}

export interface SupplierHeaderProps {
  displayName: string;
  verified: boolean;
  vendorType: string;
  /** وقت إنشاء المورد (epoch ms) — «عضو منذ {MM/YYYY}». */
  memberSince: number;
  /** عدد إعلاناته المنشورة الأخرى — الرابط يظهر فقط حين > 0. */
  otherPublishedCount: number;
  /** الرابط يفتح M-04 (تُمرر التنقلة من الصفحة). */
  onOpenOtherListings?: () => void;
  testId?: string;
}

export function SupplierHeader({
  displayName,
  verified,
  vendorType,
  memberSince,
  otherPublishedCount,
  onOpenOtherListings,
  testId,
}: SupplierHeaderProps) {
  const VerifiedIcon = MARKET_ICONS.verified;
  const ForwardIcon = MARKET_ICONS.forward;
  const monthYear = formatMarketDate(memberSince).slice(3);
  const sinceLabel = tf("mk.d.member_since", { "MM/YYYY": monthYear });
  const aria = tf("mk.d.supplier_aria", {
    الاسم: displayName,
    النوع: vendorTypeLabel(vendorType),
    العضوية: monthYear,
  });
  return (
    <div className="market-supplier" data-testid={testId ?? "market-supplier"}>
      <p className="market-supplier__name-line">
        <span className="market-supplier__name">{displayName}</span>
        {verified ? (
          <span className="market-supplier__verified">
            <VerifiedIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{t("mk.card.verified")}</span>
          </span>
        ) : null}
      </p>
      <p className="market-supplier__meta">{`${vendorTypeLabel(vendorType)} · ${sinceLabel}`}</p>
      {otherPublishedCount > 0 && onOpenOtherListings !== undefined ? (
        <button
          type="button"
          className="market-supplier__link"
          onClick={onOpenOtherListings}
          data-testid="market-supplier-other-listings"
        >
          {tf("mk.d.other_listings", { الاسم: displayName, N: otherPublishedCount })}
          <ForwardIcon size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      ) : null}
      <span className="market-sr-only">{aria}</span>
    </div>
  );
}
